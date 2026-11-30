const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createServer } = require("node:http");
const { once } = require("node:events");
const path = require("node:path");

const port = 3317;
const base = `http://127.0.0.1:${port}`;
let server;
let paypalServer;
let paypalAuthorization;
let paypalRequests = 0;
const paypalApiCalls = [];

before(async () => {
  paypalServer = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      response.setHeader("Content-Type", "application/json");
      if (request.url === "/v1/oauth2/token") {
        paypalRequests += 1;
        paypalAuthorization = request.headers.authorization;
        response.writeHead(200);
        response.end(
          JSON.stringify({
            access_token: "mock-sandbox-access-token",
            token_type: "Bearer",
            expires_in: 900,
          }),
        );
        return;
      }

      paypalApiCalls.push({
        url: request.url,
        body: body ? JSON.parse(body) : {},
      });
      if (request.url === "/v2/checkout/orders") {
        response.writeHead(201);
        response.end(
          JSON.stringify({
            id: "TESTORDER123456",
            status: "CREATED",
            links: [
              {
                rel: "approve",
                href: "https://www.sandbox.paypal.com/checkoutnow?token=TESTORDER123456",
              },
            ],
          }),
        );
        return;
      }
      if (request.url === "/v2/checkout/orders/TESTORDER123456/capture") {
        response.writeHead(201);
        response.end(
          JSON.stringify({
            id: "TESTORDER123456",
            status: "COMPLETED",
            purchase_units: [
              {
                payments: {
                  captures: [
                    {
                      id: "TESTCAPTURE123",
                      status: "COMPLETED",
                      amount: { currency_code: "MXN", value: "10.00" },
                    },
                  ],
                },
              },
            ],
          }),
        );
        return;
      }
      response.writeHead(404);
      response.end(JSON.stringify({ error: "not_found" }));
    });
  });
  paypalServer.listen(0, "127.0.0.1");
  await once(paypalServer, "listening");

  server = spawn(process.execPath, ["server.js"], {
    cwd: path.resolve(__dirname, ".."),
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(port),
      SESSION_SECRET: "prueba-node-test-solo-local",
      PAYPAL_CLIENT_ID: "sandbox-test-client",
      PAYPAL_SECRET: "sandbox-test-secret",
      PAYPAL_TEST_API_URL: `http://127.0.0.1:${paypalServer.address().port}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      const response = await fetch(base + "/api/homes");
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw Error("El servidor de pruebas no inició");
});

after(async () => {
  if (server && !server.killed) server.kill();
  if (paypalServer) await new Promise((resolve) => paypalServer.close(resolve));
});

async function createAccount(name, email, role) {
  const csrfResponse = await fetch(base + "/api/csrf");
  const csrf = await csrfResponse.json();
  const cookie = csrfResponse.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);

  const register = await fetch(base + "/api/register", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrf.token,
      Cookie: cookie,
    },
    body: JSON.stringify({
      name,
      email,
      password: "secreto123",
      role,
    }),
  });
  assert.equal(register.status, 201);

  const login = await fetch(base + "/api/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrf.token,
      Cookie: cookie,
    },
    body: JSON.stringify({ email, password: "secreto123" }),
  });
  assert.equal(login.status, 200);
  return {
    cookie: login.headers.get("set-cookie")?.split(";")[0],
    ...(await login.json()),
  };
}

test("sirve la página y el catálogo público sin exponer datos internos", async () => {
  const page = await fetch(base + "/");
  assert.equal(page.status, 200);
  const pageHtml = await page.text();
  assert.match(pageHtml, /HogarFácil/);
  assert.match(pageHtml, /chatForm/);
  assert.match(pageHtml, /paypalConnection/);
  assert.ok(page.headers.get("content-security-policy"));

  const homes = await (await fetch(base + "/api/homes")).json();
  assert.ok(homes.length >= 3);
  assert.equal(homes.find((home) => home.id === "alamos").zone, "Álamos");
  assert.equal("owner" in homes[0], false);

  const removedRoute = await fetch(base + "/api/products");
  assert.equal(removedRoute.status, 404);
});

test("confirma la conexión de Sandbox con PayPal sin exponer el token", async () => {
  let status;
  for (let attempt = 0; attempt < 12; attempt++) {
    const response = await fetch(base + "/api/paypal/status");
    assert.equal(response.status, 200);
    status = await response.json();
  }
  assert.equal(status.configured, true);
  assert.equal(status.connected, true);
  assert.equal(status.environment, "Sandbox");
  assert.match(status.message, /Conexión confirmada/);
  assert.equal("access_token" in status, false);
  assert.equal(
    paypalAuthorization,
    "Basic " +
      Buffer.from("sandbox-test-client:sandbox-test-secret").toString("base64"),
  );
  assert.equal(paypalRequests, 1);
});

test("crea y captura un pago de demostración en PayPal Sandbox", async () => {
  const csrfResponse = await fetch(base + "/api/csrf");
  const csrf = await csrfResponse.json();
  const cookie = csrfResponse.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);

  const config = await (await fetch(base + "/api/paypal/checkout/config")).json();
  assert.equal(config.configured, true);
  assert.equal(config.clientId, "sandbox-test-client");
  assert.equal(config.amount, "10.00");
  assert.equal(config.currency, "MXN");

  const orderResponse = await fetch(base + "/api/paypal/order", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrf.token,
      Cookie: cookie,
    },
    body: JSON.stringify({ amount: "0.01", currency: "USD" }),
  });
  assert.equal(orderResponse.status, 201);
  const order = await orderResponse.json();
  assert.equal(order.id, "TESTORDER123456");
  assert.match(order.approveUrl, /^https:\/\/www\.sandbox\.paypal\.com\//);

  const createRequest = paypalApiCalls.find(
    (call) => call.url === "/v2/checkout/orders",
  );
  assert.deepEqual(createRequest.body.purchase_units[0].amount, {
    currency_code: "MXN",
    value: "10.00",
  });
  assert.match(
    createRequest.body.application_context.return_url,
    /\\?paypal=return$/,
  );

  const captureResponse = await fetch(
    base + "/api/paypal/order/TESTORDER123456/capture",
    {
      method: "POST",
      headers: {
        "X-CSRF-Token": csrf.token,
        Cookie: cookie,
      },
    },
  );
  assert.equal(captureResponse.status, 200);
  assert.deepEqual(await captureResponse.json(), {
    status: "COMPLETED",
    captureId: "TESTCAPTURE123",
    amount: "10.00",
    currency: "MXN",
  });

  const repeatedCapture = await fetch(
    base + "/api/paypal/order/TESTORDER123456/capture",
    {
      method: "POST",
      headers: {
        "X-CSRF-Token": csrf.token,
        Cookie: cookie,
      },
    },
  );
  assert.equal(repeatedCapture.status, 404);
});

test("protege las escrituras y crea cuentas con contraseña cifrada", async () => {
  const rejected = await fetch(base + "/api/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Prueba",
      email: "prueba@example.test",
      password: "secreto123",
      role: "Ciudadano",
    }),
  });
  assert.equal(rejected.status, 403);

  const citizen = await createAccount(
    "Ciudadana de prueba",
    "ciudadana@example.test",
    "Ciudadano",
  );
  assert.ok(citizen.cookie);
  assert.ok(citizen.csrf);

  const me = await fetch(base + "/api/me", {
    headers: { Cookie: citizen.cookie },
  });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).role, "Ciudadano");

  const logout = await fetch(base + "/api/logout", {
    method: "POST",
    headers: {
      "X-CSRF-Token": citizen.csrf,
      Cookie: citizen.cookie,
    },
  });
  assert.equal(logout.status, 200);
});

test("permite editar el perfil privado y subir una foto de perfil validada", async () => {
  const citizen = await createAccount(
    "Perfil inicial",
    "perfil@example.test",
    "Ciudadano",
  );
  const headers = { Cookie: citizen.cookie };
  const privateProfile = await fetch(base + "/api/profile", { headers });
  assert.equal(privateProfile.status, 200);
  const initial = await privateProfile.json();
  assert.equal(initial.profile.name, "Perfil inicial");
  assert.equal(initial.photoStorageConfigured, true);
  assert.equal("hash" in initial.profile, false);

  const anonymousProfile = await fetch(base + "/api/profile");
  assert.equal(anonymousProfile.status, 401);
  const forbiddenPhoto = await fetch(base + "/api/profile/photo");
  assert.equal(forbiddenPhoto.status, 401);

  const saveProfile = (values) =>
    fetch(base + "/api/profile", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": citizen.csrf,
        Cookie: citizen.cookie,
      },
      body: JSON.stringify(values),
    });
  const updated = await saveProfile({
    name: "Perfil actualizado",
    phone: "+52 656 123 4567",
    zone: "Centro",
    bio: "Busco un lugar tranquilo.",
    preference: "Renta",
    email: "intruso@example.test",
    role: "Inmobiliaria",
    hash: "no-debe-guardarse",
  });
  assert.equal(updated.status, 200);
  const profile = (await updated.json()).profile;
  assert.equal(profile.name, "Perfil actualizado");
  assert.equal(profile.email, "perfil@example.test");
  assert.equal(profile.role, "Ciudadano");
  assert.equal(profile.zone, "Centro");
  assert.equal(profile.preference, "Renta");
  assert.equal("hash" in profile, false);

  const invalidPhone = await saveProfile({
    name: "Perfil actualizado",
    phone: "teléfono inválido",
  });
  assert.equal(invalidPhone.status, 400);
  const invalidPreference = await saveProfile({
    name: "Perfil actualizado",
    preference: "Venta de cuentas",
  });
  assert.equal(invalidPreference.status, 400);

  const photoBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==",
    "base64",
  );
  const uploadPhoto = (contents, contentType = "image/png") =>
    fetch(base + "/api/profile/photo", {
      method: "POST",
      headers: {
        "Content-Type": contentType,
        "X-CSRF-Token": citizen.csrf,
        Cookie: citizen.cookie,
      },
      body: contents,
    });
  const mismatchedImage = await uploadPhoto(photoBytes, "image/jpeg");
  assert.equal(mismatchedImage.status, 415);
  const missingCsrf = await fetch(base + "/api/profile/photo", {
    method: "POST",
    headers: { "Content-Type": "image/png", Cookie: citizen.cookie },
    body: photoBytes,
  });
  assert.equal(missingCsrf.status, 403);

  const uploaded = await uploadPhoto(photoBytes);
  assert.equal(uploaded.status, 200);
  assert.equal((await uploaded.json()).profile.hasPhoto, true);
  const photoResponse = await fetch(base + "/api/profile/photo", { headers });
  assert.equal(photoResponse.status, 200);
  assert.equal(photoResponse.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await photoResponse.arrayBuffer()), photoBytes);

  const tooLarge = await uploadPhoto(
    Buffer.concat([photoBytes, Buffer.alloc(2 * 1024 * 1024)]),
  );
  assert.equal(tooLarge.status, 413);
});

test("el panel administra anuncios y consultas de su inmobiliaria", async () => {
  const agency = await createAccount(
    "Agencia de prueba",
    "agencia@example.test",
    "Inmobiliaria",
  );
  const citizen = await createAccount(
    "Ciudadana de consultas",
    "consultas@example.test",
    "Ciudadano",
  );
  const listing = await fetch(base + "/api/panel/home", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": agency.csrf,
      Cookie: agency.cookie,
    },
    body: JSON.stringify({
      title: "Casa de prueba",
      zone: "Centro",
      kind: "Casa",
      operation: "Venta",
      price: 1200000,
      rooms: 2,
      available: true,
    }),
  });
  assert.equal(listing.status, 200);

  const panel = await fetch(base + "/api/panel", {
    headers: { Cookie: agency.cookie },
  });
  assert.equal(panel.status, 200);
  const data = await panel.json();
  const home = data.homes.find((item) => item.title === "Casa de prueba");
  assert.ok(home);

  const contact = await fetch(base + "/api/homes/" + home.id + "/contact", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": citizen.csrf,
      Cookie: citizen.cookie,
    },
    body: JSON.stringify({ message: "Quiero más información." }),
  });
  assert.equal(contact.status, 200);

  const updatedPanel = await fetch(base + "/api/panel", {
    headers: { Cookie: agency.cookie },
  });
  const updatedData = await updatedPanel.json();
  const lead = updatedData.leads.find(
    (item) => item.email === "consultas@example.test",
  );
  assert.ok(lead);

  const attended = await fetch(base + "/api/panel/lead/" + lead.id, {
    method: "POST",
    headers: {
      "X-CSRF-Token": agency.csrf,
      Cookie: agency.cookie,
    },
  });
  assert.equal(attended.status, 200);
});

test("el chatbot busca recomendaciones en el catálogo sin servicios externos", async () => {
  const csrfResponse = await fetch(base + "/api/csrf");
  const csrf = await csrfResponse.json();
  const cookie = csrfResponse.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);

  const response = await fetch(base + "/api/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrf.token,
      Cookie: cookie,
    },
    body: JSON.stringify({ message: "Busco renta de 2 habitaciones" }),
  });
  assert.equal(response.status, 200);
  const answer = await response.json();
  assert.match(answer.reply, /Álamos/);
  assert.ok(answer.ids.includes("alamos"));
});
