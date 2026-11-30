require("dotenv").config({ quiet: true });

const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");
const db = require("./db");

const app = express();
const production = process.env.NODE_ENV === "production";

if (production && !process.env.SESSION_SECRET)
  throw Error("Configura SESSION_SECRET para publicar");

app.set("trust proxy", 1);
app.use(
  express.json({ limit: "12kb" }),
  session({
    secret:
      process.env.SESSION_SECRET ||
      crypto.randomBytes(32).toString("hex"),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: production,
      maxAge: 7200000,
    },
  }),
);
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "geolocation=()",
    "Content-Security-Policy":
      "default-src 'self'; base-uri 'self'; img-src 'self' data:; script-src 'self'; style-src 'self'",
  });
  if (production)
    res.set("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  next();
});
app.use(express.static(__dirname + "/public"));

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

const clean = (value, max) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

app.get("/api/csrf", (req, res) => {
  req.session.csrf ||= crypto.randomBytes(32).toString("hex");
  res.json({ token: req.session.csrf });
});

app.use("/api", (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (!req.session.csrf || req.get("X-CSRF-Token") !== req.session.csrf)
    return fail(403, "Solicitud de seguridad rechazada");
  next();
});

const attempts = new Map();
function limit(req, res, next, max, windowMs) {
  const key = req.ip + ":" + req.path;
  const now = Date.now();
  const found = attempts.get(key);
  for (const [attemptKey, times] of attempts)
    if (!times.some((time) => now - time < windowMs))
      attempts.delete(attemptKey);
  const recent = found?.filter((time) => now - time < windowMs) || [];
  if (recent.length >= max) {
    res.set("Retry-After", String(Math.ceil(windowMs / 1000)));
    return res.status(429).json({
      error: "Demasiados intentos. Espera antes de volver a intentar.",
    });
  }
  recent.push(now);
  attempts.set(key, recent);
  next();
}

async function user(req, role) {
  const account = req.session.uid && (await db.getUserById(req.session.uid));
  if (!account) fail(401, "Inicia sesión");
  if (role && account.role !== role)
    fail(403, "Esta función corresponde a otro perfil");
  return account;
}

app.post("/api/register", (req, res, next) =>
  limit(req, res, next, 5, 10 * 60 * 1000),
);
app.post("/api/register", async (req, res) => {
  const password = req.body?.password;
  const role = req.body?.role;
  const email = clean(req.body?.email, 190).toLowerCase();
  const name = clean(req.body?.name, 100);
  if (
    !name ||
    !/^\S+@\S+\.\S+$/.test(email) ||
    typeof password !== "string" ||
    password.length < 8 ||
    Buffer.byteLength(password) > 72 ||
    !["Ciudadano", "Inmobiliaria"].includes(role)
  )
    fail(400, "Revisa nombre, correo, perfil y contraseña (8 a 72 bytes).");

  try {
    await db.createUser({
      email,
      name,
      hash: await bcrypt.hash(password, 10),
      role,
      createdAt: Date.now(),
    });
  } catch (error) {
    if (error.code === "EMAIL_EXISTS")
      fail(409, "Este correo ya tiene una cuenta");
    throw error;
  }
  res.status(201).json({ message: "Cuenta creada. Inicia sesión." });
});

app.post("/api/login", (req, res, next) =>
  limit(req, res, next, 8, 10 * 60 * 1000),
);
app.post("/api/login", async (req, res) => {
  const account = await db.getUserByEmail(
    clean(req.body?.email, 190).toLowerCase(),
  );
  if (
    !account ||
    !(await bcrypt.compare(String(req.body?.password || ""), account.hash))
  )
    fail(401, "Correo o contraseña incorrectos");
  await new Promise((resolve, reject) =>
    req.session.regenerate((error) =>
      error ? reject(error) : resolve(),
    ),
  );
  req.session.csrf = crypto.randomBytes(32).toString("hex");
  req.session.uid = account.id;
  res.json({ name: account.name, role: account.role, csrf: req.session.csrf });
});

app.get("/api/me", async (req, res) => {
  const account = await user(req);
  res.json({
    id: account.id,
    name: account.name,
    email: account.email,
    role: account.role,
  });
});
function profileView(account) {
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    role: account.role,
    phone: account.phone || "",
    zone: account.zone || "",
    bio: account.bio || "",
    preference: account.preference || "",
    createdAt: account.createdAt || null,
    updatedAt: account.updatedAt || null,
    hasPhoto: Boolean(account.photoContentType),
    photoUpdatedAt: account.photoUpdatedAt || null,
  };
}
app.get("/api/profile", async (req, res) => {
  const account = await user(req);
  res.json({
    profile: profileView(account),
    photoStorageConfigured: db.isProfilePhotoConfigured(),
  });
});
app.post("/api/profile", async (req, res) => {
  const account = await user(req);
  const name = clean(req.body?.name, 100);
  const phone = clean(req.body?.phone, 24);
  const zone = clean(req.body?.zone, 80);
  const bio = clean(req.body?.bio, 400);
  const preference = clean(req.body?.preference, 20);
  if (!name) fail(400, "El nombre del perfil es obligatorio.");
  if (phone && !/^[+()\d\s.-]{7,24}$/.test(phone))
    fail(400, "Revisa el teléfono; usa solo números y símbolos comunes.");
  if (!["", "Compra", "Renta", "Ambas"].includes(preference))
    fail(400, "Selecciona una preferencia válida.");
  const updated = await db.updateUserProfile(account.id, {
    name,
    phone,
    zone,
    bio,
    preference,
  });
  if (!updated) fail(404, "No se encontró el perfil.");
  res.json({ profile: profileView(updated) });
});
app.get("/api/profile/photo", async (req, res) => {
  const account = await user(req);
  const photo = await db.getProfilePhoto(account.id);
  if (!photo) fail(404, "Aún no has subido una foto de perfil.");
  res.set({
    "Cache-Control": "private, no-store",
    "Content-Type": photo.contentType,
  });
  res.send(photo.contents);
});
app.post(
  "/api/profile/photo",
  express.raw({
    type: ["image/jpeg", "image/png", "image/webp"],
    limit: "2mb",
  }),
  async (req, res) => {
    const account = await user(req);
    if (!db.isProfilePhotoConfigured())
      fail(
        503,
        "Configura FIREBASE_STORAGE_BUCKET para habilitar fotos de perfil.",
      );
    if (!Buffer.isBuffer(req.body) || req.body.length === 0)
      fail(400, "Selecciona una imagen JPG, PNG o WebP.");
    const declaredType = req.get("Content-Type")?.split(";")[0];
    const jpeg =
      req.body.length >= 3 &&
      req.body[0] === 0xff &&
      req.body[1] === 0xd8 &&
      req.body[2] === 0xff;
    const png =
      req.body.length >= 8 &&
      req.body.subarray(0, 8).equals(
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      );
    const webp =
      req.body.length >= 12 &&
      req.body.toString("ascii", 0, 4) === "RIFF" &&
      req.body.toString("ascii", 8, 12) === "WEBP";
    const detectedType = jpeg
      ? "image/jpeg"
      : png
        ? "image/png"
        : webp
          ? "image/webp"
          : "";
    if (!detectedType || detectedType !== declaredType)
      fail(415, "El archivo no coincide con una imagen JPG, PNG o WebP válida.");
    if (!(await db.saveProfilePhoto(account.id, req.body, detectedType)))
      fail(503, "No se pudo guardar la foto en Firebase Storage.");
    res.json({ profile: profileView(await db.getUserById(account.id)) });
  },
);
let paypalStatusCache = null;
let paypalStatusCheck = null;
const paypalOrders = new Map();
const paypalDemoAmount = "10.00";

function paypalApiBase() {
  return process.env.NODE_ENV === "test" && process.env.PAYPAL_TEST_API_URL
    ? process.env.PAYPAL_TEST_API_URL
    : "https://api-m.sandbox.paypal.com";
}

async function paypalAccessToken() {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const secret = process.env.PAYPAL_SECRET;
  if (!clientId || !secret) fail(503, "PayPal Sandbox no está configurado.");

  let response;
  try {
    response = await fetch(paypalApiBase() + "/v1/oauth2/token", {
      method: "POST",
      headers: {
        Authorization:
          "Basic " + Buffer.from(clientId + ":" + secret).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    fail(502, "No se pudo conectar con PayPal Sandbox.");
  }
  if (!response.ok) fail(502, "PayPal rechazó la autenticación de Sandbox.");
  const result = await response.json();
  if (typeof result.access_token !== "string" || !result.access_token)
    fail(502, "PayPal no devolvió un token de acceso válido.");
  return result.access_token;
}

async function paypalRequest(path, accessToken, body) {
  let response;
  try {
    response = await fetch(paypalApiBase() + path, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + accessToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    fail(502, "No se pudo completar la solicitud con PayPal Sandbox.");
  }
  const result = await response.json();
  if (!response.ok)
    fail(502, "PayPal no pudo procesar el pago de demostración.");
  return result;
}

app.get("/api/paypal/checkout/config", (req, res) => {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const configured = Boolean(clientId && process.env.PAYPAL_SECRET);
  res.set("Cache-Control", "no-store");
  res.json({
    configured,
    clientId: configured ? clientId : null,
    currency: "MXN",
    amount: paypalDemoAmount,
  });
});

app.post(
  "/api/paypal/order",
  (req, res, next) => limit(req, res, next, 5, 10 * 60 * 1000),
);
app.post("/api/paypal/order", async (req, res) => {
  const accessToken = await paypalAccessToken();
  const baseUrl = req.protocol + "://" + req.get("host");
  const order = await paypalRequest("/v2/checkout/orders", accessToken, {
    intent: "CAPTURE",
    purchase_units: [
      {
        description: "Pago de demostración HogarFácil (Sandbox)",
        amount: { currency_code: "MXN", value: paypalDemoAmount },
      },
    ],
    application_context: {
      brand_name: "HogarFácil",
      user_action: "PAY_NOW",
      return_url: baseUrl + "/?paypal=return",
      cancel_url: baseUrl + "/?paypal=cancel",
    },
  });
  if (
    typeof order.id !== "string" ||
    order.status !== "CREATED" ||
    !Array.isArray(order.links)
  )
    fail(502, "PayPal no devolvió una orden de pago válida.");

  for (const [id, pending] of paypalOrders)
    if (Date.now() - pending.createdAt > 20 * 60 * 1000)
      paypalOrders.delete(id);
  paypalOrders.set(order.id, {
    sessionId: req.sessionID,
    createdAt: Date.now(),
  });
  res.status(201).json({
    id: order.id,
    approveUrl:
      order.links.find((link) => link.rel === "approve")?.href || null,
  });
});

app.post(
  "/api/paypal/order/:id/capture",
  (req, res, next) => limit(req, res, next, 5, 10 * 60 * 1000),
);
app.post("/api/paypal/order/:id/capture", async (req, res) => {
  const orderId = clean(req.params.id, 100);
  const pending = paypalOrders.get(orderId);
  if (!/^[A-Z0-9]+$/.test(orderId) || !pending)
    fail(404, "No se encontró la orden de demostración.");
  if (pending.sessionId !== req.sessionID)
    fail(403, "Esta orden pertenece a otra sesión.");

  const accessToken = await paypalAccessToken();
  const result = await paypalRequest(
    `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`,
    accessToken,
    {},
  );
  const capture = result.purchase_units?.[0]?.payments?.captures?.[0];
  if (
    result.status !== "COMPLETED" ||
    capture?.status !== "COMPLETED" ||
    capture.amount?.currency_code !== "MXN" ||
    capture.amount?.value !== paypalDemoAmount
  )
    fail(502, "PayPal no confirmó el pago de demostración.");

  paypalOrders.delete(orderId);
  res.json({
    status: "COMPLETED",
    captureId: capture.id,
    amount: paypalDemoAmount,
    currency: "MXN",
  });
});

app.post(
  "/api/paypal/order/:id/cancel",
  (req, res, next) => limit(req, res, next, 5, 10 * 60 * 1000),
);
app.post("/api/paypal/order/:id/cancel", (req, res) => {
  const pending = paypalOrders.get(clean(req.params.id, 100));
  if (pending?.sessionId === req.sessionID)
    paypalOrders.delete(clean(req.params.id, 100));
  res.json({ ok: true });
});

app.get("/api/paypal/status", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const secret = process.env.PAYPAL_SECRET;
  const environment = "Sandbox";
  if (!clientId || !secret)
    return res.json({
      configured: false,
      connected: false,
      environment,
      message: "PayPal Sandbox no está configurado en el servidor.",
    });

  if (
    paypalStatusCache &&
    Date.now() - paypalStatusCache.checkedAt < 30_000
  )
    return res.json(paypalStatusCache);

  if (!paypalStatusCheck) {
    paypalStatusCheck = (async () => {
      const apiBase =
        process.env.NODE_ENV === "test" && process.env.PAYPAL_TEST_API_URL
          ? process.env.PAYPAL_TEST_API_URL
          : "https://api-m.sandbox.paypal.com";
      let connected = false;
      try {
        const response = await fetch(apiBase + "/v1/oauth2/token", {
          method: "POST",
          headers: {
            Authorization:
              "Basic " +
              Buffer.from(clientId + ":" + secret).toString("base64"),
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: "grant_type=client_credentials",
          signal: AbortSignal.timeout(8000),
        });
        if (response.ok) {
          const token = await response.json();
          connected =
            typeof token.access_token === "string" &&
            token.access_token.length > 0;
        }
      } catch (error) {
        console.error("No se pudo verificar PayPal Sandbox:", error.name);
      }

      paypalStatusCache = {
        configured: true,
        connected,
        environment,
        checkedAt: Date.now(),
        message: connected
          ? "Conexión confirmada con PayPal Sandbox."
          : "No se pudo confirmar la conexión. Verifica las credenciales de Sandbox.",
      };
      return paypalStatusCache;
    })();
  }
  const currentCheck = paypalStatusCheck;
  try {
    res.json(await currentCheck);
  } finally {
    if (paypalStatusCheck === currentCheck) paypalStatusCheck = null;
  }
});
app.post("/api/logout", (req, res, next) =>
  req.session.destroy((error) => {
    if (error) return next(error);
    res.json({ ok: true });
  }),
);

app.get("/api/homes", async (req, res) => res.json(await db.listHomes()));
app.post("/api/homes/:id/view", async (req, res) => {
  const home = await db.getHome(req.params.id);
  if (home?.available) await db.incrementHomeVisits(home.id);
  res.json({ ok: true });
});
app.post("/api/homes/:id/contact", async (req, res) => {
  const citizen = await user(req, "Ciudadano");
  const message = clean(req.body?.message, 500);
  if (!message) fail(400, "Escribe tu consulta");
  const home = await db.getHome(req.params.id);
  if (!home?.available) fail(404, "Anuncio no disponible");

  await db.createLead({
    home: home.id,
    owner: home.owner,
    citizen: citizen.id,
    citizenEmail: citizen.email,
    message,
    state: "Nuevo",
    createdAt: Date.now(),
  });
  res.json({
    message:
      home.owner === "piloto"
        ? "Consulta registrada en el catálogo de demostración."
        : "Consulta enviada a la inmobiliaria.",
  });
});

function localChatReply(message, catalog) {
  const normalize = (value) =>
    String(value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const query = normalize(message);
  const zones = [...new Set(catalog.map((home) => home.zone))];
  const zone = zones.find((item) => query.includes(normalize(item)));
  const operation = /\b(renta|rentar|alquiler|alquilar)\b/.test(query)
    ? "Renta"
    : /\b(venta|vender|comprar|compra)\b/.test(query)
      ? "Venta"
      : "";
  const kind = /\b(departamento|departamentos|depa|depas)\b/.test(query)
    ? "Departamento"
    : /\b(casa|casas)\b/.test(query)
      ? "Casa"
      : "";
  const roomMatch = query.match(/\b(\d{1,2})\s*(?:hab(?:itaciones?)?|recamaras?)\b/);
  const rooms = roomMatch ? Number(roomMatch[1]) : 0;
  const budgetMatch = query.match(
    /(?:hasta|menos de|maximo|maxima|presupuesto(?: de)?|no mas de)\s*\$?\s*([\d,.]+)/,
  );
  const budget = budgetMatch
    ? Number(budgetMatch[1].replace(/[.,]/g, ""))
    : 0;
  const matches = catalog.filter(
    (home) =>
      (!zone || normalize(home.zone) === normalize(zone)) &&
      (!operation || home.operation === operation) &&
      (!kind || home.kind === kind) &&
      (!rooms || home.rooms >= rooms) &&
      (!budget || home.price <= budget),
  );
  const wantsZones = /\b(zona|zonas|colonias|ubicaciones|barrios)\b/.test(query);
  const isSearch =
    zone ||
    operation ||
    kind ||
    rooms ||
    budget ||
    /\b(busco|buscar|busqueda|vivienda|viviendas|propiedad|propiedades|catalogo|opciones|disponible|disponibles|recomienda|recomendar|hay)\b/.test(
      query,
    );

  if (wantsZones && !zone)
    return {
      reply: zones.length
        ? "Las zonas disponibles en el catálogo son: " + zones.join(", ") + "."
        : "Aún no hay zonas disponibles en el catálogo.",
      ids: [],
    };
  if (matches.length && isSearch) {
    const options = matches.slice(0, 3);
    const formatMoney = (amount) =>
      new Intl.NumberFormat("es-MX", {
        style: "currency",
        currency: "MXN",
        maximumFractionDigits: 0,
      }).format(amount);
    return {
      reply:
        `Encontré ${matches.length === 1 ? "esta opción" : `${matches.length} opciones`} en el catálogo: ` +
        options
          .map(
            (home) =>
              `${home.title}, ${home.zone}: ${home.operation.toLowerCase()} por ${formatMoney(home.price)}${home.operation === "Renta" ? " al mes" : ""}, ${home.rooms} habitaciones`,
          )
          .join("; ") +
        ". Abre una ficha para consultar o enviar un mensaje.",
      ids: options.map((home) => home.id),
    };
  }
  if (isSearch)
    return {
      reply:
        "No encontré viviendas que coincidan con esos criterios. Puedes probar otra zona, operación, presupuesto o número de habitaciones.",
      ids: [],
    };
  if (/\b(hola|buenas|buenos dias|buenas tardes|buenas noches)\b/.test(query))
    return {
      reply:
        "¡Hola! Puedo ayudarte a buscar viviendas del catálogo por zona, venta o renta, tipo, presupuesto y habitaciones.",
      ids: [],
    };
  return {
    reply:
      "Puedo responder preguntas sobre las viviendas disponibles. Dime si buscas venta o renta, la zona, el tipo, tu presupuesto o cuántas habitaciones necesitas.",
    ids: [],
  };
}

app.post(
  "/api/chat",
  (req, res, next) => limit(req, res, next, 12, 10 * 60 * 1000),
  async (req, res) => {
    const message = clean(req.body?.message, 500);
    if (!message) fail(400, "Escribe tu consulta");
    const catalog = (await db.listHomes()).map((home) => ({
      id: home.id,
      title: home.title,
      zone: home.zone,
      kind: home.kind,
      operation: home.operation,
      price: Number(home.price),
      rooms: home.rooms,
    }));
    res.json(localChatReply(message, catalog));
  },
);

app.get("/api/panel", async (req, res) => {
  const agency = await user(req, "Inmobiliaria");
  res.json({
    homes: await db.listAgencyHomes(agency.id),
    leads: await db.listAgencyLeads(agency.id),
  });
});
app.post("/api/panel/home", async (req, res) => {
  const agency = await user(req, "Inmobiliaria");
  const values = {
    id: clean(req.body?.id, 40),
    title: clean(req.body?.title, 120),
    zone: clean(req.body?.zone, 100),
    kind: req.body?.kind,
    operation: req.body?.operation,
    price: Number(req.body?.price),
    rooms: Number(req.body?.rooms),
    available: Boolean(req.body?.available),
  };
  if (
    !values.title ||
    !values.zone ||
    !["Casa", "Departamento"].includes(values.kind) ||
    !["Venta", "Renta"].includes(values.operation) ||
    !Number.isSafeInteger(values.price) ||
    values.price < 1 ||
    !Number.isInteger(values.rooms) ||
    values.rooms < 1 ||
    values.rooms > 30
  )
    fail(400, "Revisa los datos del anuncio");
  if (!(await db.saveHome(values, agency.id)))
    fail(404, "Anuncio desconocido");
  res.json({ message: "Anuncio guardado" });
});
app.post("/api/panel/lead/:id", async (req, res) => {
  const agency = await user(req, "Inmobiliaria");
  if (!(await db.markLeadAttended(req.params.id, agency.id)))
    fail(404, "Consulta desconocida");
  res.json({ ok: true });
});

app.use("/api", (req, res) => res.status(404).json({ error: "Ruta desconocida" }));
app.use((error, req, res, next) => {
  if (!error.status) console.error(error.code || error.name);
  res.status(error.status || 500).json({
    error: error.status ? error.message : "Servicio temporalmente no disponible",
  });
});

db.init()
  .then(() =>
    app.listen(process.env.PORT || 3001, () =>
      console.log("HogarFácil listo"),
    ),
  )
  .catch((error) => {
    console.error("No se pudo iniciar Firestore:", error.code || error.name);
    process.exit(1);
  });
