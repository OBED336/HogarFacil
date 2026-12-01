const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdtemp, rm } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const port = 3317;
const base = `http://127.0.0.1:${port}`;
let server;
let tempDir;
let startupOutput = "";

before(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), "hogarfacil-test-"));
  server = spawn(process.execPath, ["server.js"], {
    cwd: path.resolve(__dirname, ".."),
    env: {
      ...process.env,
      LOCAL_DEMO: "1",
      DEMO_DB: path.join(tempDir, "test.sqlite"),
      PORT: String(port),
      SESSION_SECRET: "prueba-node-test-solo-local",
      OPENAI_API_KEY: "",
      OLLAMA_BASE_URL: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (chunk) => (startupOutput += chunk));
  server.stderr.on("data", (chunk) => (startupOutput += chunk));

  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch(base + "/api/homes");
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw Error("El servidor de pruebas no inició:\n" + startupOutput);
});

after(async () => {
  if (server && server.exitCode === null && server.signalCode === null) {
    await new Promise((resolve) => {
      server.once("exit", resolve);
      server.kill();
    });
  }
  // En Windows el archivo SQLite puede tardar en liberarse: se reintenta y,
  // si sigue bloqueado, se deja en la carpeta temporal sin fallar la prueba.
  if (tempDir)
    await rm(tempDir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    }).catch(() => {});
});

test("sirve la aplicación y catálogos públicos", async () => {
  const page = await fetch(base + "/");
  assert.equal(page.status, 200);
  assert.match(await page.text(), /HogarFácil/);
  assert.ok(page.headers.get("content-security-policy"));
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");

  const homes = await (await fetch(base + "/api/homes")).json();
  const products = await (await fetch(base + "/api/products")).json();
  assert.ok(homes.length >= 3);
  assert.equal(products.length, 3);
});

test("rechaza el registro sin token CSRF", async () => {
  const response = await fetch(base + "/api/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Prueba",
      email: "prueba@example.test",
      password: "secreto123",
      role: "Ciudadano",
    }),
  });
  assert.equal(response.status, 403);
});

test("registra e inicia sesión con credenciales protegidas", async () => {
  const csrfResponse = await fetch(base + "/api/csrf");
  const csrf = await csrfResponse.json();
  const cookie = csrfResponse.headers
    .get("set-cookie")
    ?.split(";")[0];
  assert.ok(cookie);

  const register = await fetch(base + "/api/register", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrf.token,
      Cookie: cookie,
    },
    body: JSON.stringify({
      name: "Prueba Citizen",
      email: "prueba@example.test",
      password: "secreto123",
      role: "Ciudadano",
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
    body: JSON.stringify({
      email: "prueba@example.test",
      password: "secreto123",
    }),
  });
  assert.equal(login.status, 200);

  const loginCookie = login.headers.get("set-cookie")?.split(";")[0] || cookie;
  const loginData = await login.json();
  assert.ok(loginData.csrf);
  assert.notEqual(loginData.csrf, csrf.token);
  const me = await fetch(base + "/api/me", {
    headers: { Cookie: loginCookie },
  });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).role, "Ciudadano");

  const invalidWeather = await fetch(
    base + "/api/weather?lat=91&lon=-106.4245",
    { headers: { Cookie: loginCookie } },
  );
  assert.equal(invalidWeather.status, 400);

  const contact = await fetch(base + "/api/homes/mision/contact", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": loginData.csrf,
      Cookie: loginCookie,
    },
    body: JSON.stringify({ message: "¿Podemos agendar una visita?" }),
  });
  assert.equal(contact.status, 200);

  const logout = await fetch(base + "/api/logout", {
    method: "POST",
    headers: {
      "X-CSRF-Token": loginData.csrf,
      Cookie: loginCookie,
    },
  });
  assert.equal(logout.status, 200);
});

test("protege el panel inmobiliario sin sesión", async () => {
  const response = await fetch(base + "/api/panel");
  assert.equal(response.status, 401);
});

test("el chat responde y recomienda viviendas sin servicio externo", async () => {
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
