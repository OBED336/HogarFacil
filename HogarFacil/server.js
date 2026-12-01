require("dotenv").config({ quiet: true });
const express = require("express"),
  session = require("express-session"),
  bcrypt = require("bcryptjs"),
  crypto = require("node:crypto");
const { init, rows, run, id } = require("./db");
const app = express(),
  production = process.env.NODE_ENV === "production";
if (
  production &&
  (!process.env.SESSION_SECRET ||
    !process.env.DATABASE_URL ||
    process.env.LOCAL_DEMO === "1")
)
  throw Error("Configura la base de datos y SESSION_SECRET para publicar");
app.set("trust proxy", 1);
app.use(
  express.json({ limit: "12kb" }),
  session({
    secret:
      process.env.SESSION_SECRET ||
      require("crypto").randomBytes(32).toString("hex"),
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
    "Permissions-Policy": "geolocation=(self)",
    "Content-Security-Policy":
      "default-src 'self'; base-uri 'self'; connect-src 'self' https://get.geojs.io; frame-src https://www.openstreetmap.org; img-src 'self' data:; script-src 'self'; style-src 'self'",
  });
  if (production)
    res.set("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  next();
});
app.use(express.static(__dirname + "/public"));
app.get("/api/health", (req, res) => res.json({ ok: true }));
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
const one = async (sql, args) => (await rows(sql, args))[0];
const clean = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
app.get("/api/csrf", (req, res) => {
  res.set("Cache-Control", "no-store");
  req.session.csrf ||= crypto.randomBytes(32).toString("hex");
  res.json({ token: req.session.csrf });
});
app.use("/api", (req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS")
    return next();
  if (
    !req.session.csrf ||
    req.get("X-CSRF-Token") !== req.session.csrf
  )
    return fail(403, "Solicitud de seguridad rechazada");
  next();
});
const attempts = new Map();
function limit(req, res, next, max, windowMs) {
  const key = req.ip + ":" + req.path,
    now = Date.now(),
    found = attempts.get(key);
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
  const u =
    req.session.uid &&
    (await one("SELECT id,name,email,role,plan,expires FROM users WHERE id=?", [
      req.session.uid,
    ]));
  if (!u) fail(401, "Inicia sesión");
  if (role && u.role !== role)
    fail(403, "Esta función corresponde a otro perfil");
  return u;
}
app.post("/api/register", (req, res, next) =>
  limit(req, res, next, 5, 10 * 60 * 1000),
);
app.post("/api/register", async (req, res) => {
  const { password, role } = req.body,
    email = clean(req.body.email, 190).toLowerCase(),
    name = clean(req.body.name, 100);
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
    await run("INSERT INTO users(id,email,name,hash,role) VALUES (?,?,?,?,?)", [
      id(),
      email,
      name,
      await bcrypt.hash(password, 10),
      role,
    ]);
  } catch (e) {
    if (/unique|duplicate/i.test(e.message))
      fail(409, "Este correo ya tiene una cuenta");
    throw e;
  }
  res.status(201).json({ message: "Cuenta creada. Inicia sesión." });
});
app.post("/api/login", (req, res, next) =>
  limit(req, res, next, 8, 10 * 60 * 1000),
);
app.post("/api/login", async (req, res) => {
  const u = await one("SELECT * FROM users WHERE email=?", [
    clean(req.body.email, 190).toLowerCase(),
  ]);
  if (!u || !(await bcrypt.compare(String(req.body.password || ""), u.hash)))
    fail(401, "Correo o contraseña incorrectos");
  await new Promise((ok, no) =>
    req.session.regenerate((e) => (e ? no(e) : ok())),
  );
  req.session.csrf = crypto.randomBytes(32).toString("hex");
  req.session.uid = u.id;
  res.json({ name: u.name, role: u.role, csrf: req.session.csrf });
});
app.get("/api/me", async (req, res) => res.json(await user(req)));
app.post("/api/logout", (req, res) =>
  req.session.destroy(() => res.json({ ok: true })),
);
app.get("/api/products", async (req, res) =>
  res.json(await rows("SELECT * FROM products ORDER BY price")),
);
app.get("/api/homes", async (req, res) =>
  res.json(
    await rows(
      "SELECT id,title,zone,kind,operation,price,rooms,photo,available FROM homes WHERE available=1 ORDER BY title",
    ),
  ),
);
app.post("/api/homes/:id/view", async (req, res) => {
  await run("UPDATE homes SET visits=visits+1 WHERE id=? AND available=1", [
    req.params.id,
  ]);
  res.json({ ok: true });
});
app.post("/api/homes/:id/contact", async (req, res) => {
  const u = await user(req, "Ciudadano"),
    m = clean(req.body.message, 500);
  if (!m) fail(400, "Escribe tu consulta");
  const h = await one("SELECT * FROM homes WHERE id=? AND available=1", [
    req.params.id,
  ]);
  if (!h) fail(404, "Anuncio no disponible");
  await run("INSERT INTO leads (id,home,citizen,message,state) VALUES (?,?,?,?,?)", [
    id(),
    h.id,
    u.id,
    m,
    "Nuevo",
  ]);
  res.json({
    message:
      h.owner === "piloto"
        ? "Consulta registrada en el catálogo de demostración."
        : "Consulta enviada a la inmobiliaria.",
  });
});
app.post("/api/chat", (req, res, next) =>
  limit(req, res, next, 12, 10 * 60 * 1000),
);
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

  if (wantsZones && !zone) {
    return {
      reply: zones.length
        ? "Las zonas disponibles en el catálogo son: " + zones.join(", ") + "."
        : "Aún no hay zonas disponibles en el catálogo.",
      ids: [],
    };
  }
  if (matches.length && isSearch) {
    const options = matches.slice(0, 3);
    const formatMoney = (amount) =>
      new Intl.NumberFormat("es-MX", {
        style: "currency",
        currency: "MXN",
        maximumFractionDigits: 0,
      }).format(amount);
    const descriptions = options.map(
      (home) =>
        `${home.title}, ${home.zone}: ${home.operation.toLowerCase()} por ${formatMoney(home.price)}${home.operation === "Renta" ? " al mes" : ""}, ${home.rooms} habitaciones`,
    );
    return {
      reply:
        `Encontré ${matches.length === 1 ? "esta opción" : `${matches.length} opciones`} en el catálogo: ` +
        descriptions.join("; ") +
        ". Abre una ficha para consultar o enviar un mensaje.",
      ids: options.map((home) => home.id),
    };
  }
  if (isSearch) {
    return {
      reply:
        "No encontré viviendas que coincidan con esos criterios. Puedes probar otra zona, operación, presupuesto o número de habitaciones.",
      ids: [],
    };
  }
  if (/\b(hola|buenas|buenos dias|buenas tardes|buenas noches)\b/.test(query)) {
    return {
      reply:
        "¡Hola! Puedo ayudarte a buscar viviendas del catálogo por zona, venta o renta, tipo, presupuesto y habitaciones.",
      ids: [],
    };
  }
  return {
    reply:
      "Puedo responder preguntas sobre las viviendas disponibles. Dime si buscas venta o renta, la zona, el tipo, tu presupuesto o cuántas habitaciones necesitas.",
    ids: [],
  };
}
app.post("/api/chat", async (req, res) => {
  const message = clean(req.body.message, 500);
  if (!message) fail(400, "Escribe tu consulta");

  const homeRows = await rows(
    "SELECT id,title,zone,kind,operation,price,rooms,photo,visits FROM homes WHERE available=1 ORDER BY price",
  );
  const catalog = homeRows.map((h) => ({
    id: h.id,
    title: h.title,
    zone: h.zone,
    kind: h.kind,
    operation: h.operation,
    price: Number(h.price),
    rooms: h.rooms,
  }));

  req.session.chat = Array.isArray(req.session.chat)
    ? req.session.chat.slice(-8)
    : [];
  const messages = [
    {
      role: "system",
      content:
        "Eres el agente inmobiliario de HogarFácil en Ciudad Juárez. Responde en español, de forma breve y útil. " +
        "Solo puedes recomendar viviendas presentes en el CATÁLOGO proporcionado; nunca inventes propiedades, precios, zonas o disponibilidad. " +
        "Ayuda a buscar por operación, tipo, zona, presupuesto y habitaciones. Para enviar una consulta o agendar una visita, indica que el usuario debe abrir la ficha y usar el botón Enviar consulta. " +
        "Cuando recomiendes viviendas, devuelve al final una línea JSON exacta con este formato: {\"ids\":[\"id1\",\"id2\"]}. No uses esa línea si no hay recomendaciones. " +
        "No hagas afirmaciones legales ni prometas disponibilidad. Los datos son un catálogo de demostración.",
    },
    ...req.session.chat,
    {
      role: "user",
      content:
        "CATÁLOGO:\n" +
        JSON.stringify(catalog) +
        "\n\nCONSULTA DEL USUARIO:\n" +
        message,
    },
  ];

  let answer = "";
  if (process.env.OPENAI_API_KEY) {
    try {
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + process.env.OPENAI_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || "gpt-4o-mini",
          temperature: 0.3,
          max_tokens: 450,
          messages,
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (r.ok) {
        const data = await r.json();
        answer = clean(data.choices?.[0]?.message?.content, 4000);
      }
    } catch {}
  } else if (process.env.OLLAMA_BASE_URL) {
    const ollamaUrl =
      process.env.OLLAMA_BASE_URL.replace(/\/$/, "") + "/api/chat";
    try {
      const r = await fetch(ollamaUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: process.env.OLLAMA_MODEL || "llama3.2:3b",
          stream: false,
          options: { temperature: 0.3, num_predict: 450 },
          messages,
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (r.ok) {
        const data = await r.json();
        answer = clean(data.message?.content, 4000);
      }
    } catch {}
  }

  let suggestedIds = [];
  let reply;
  if (answer) {
    const match = answer.match(/\{"ids"\s*:\s*\[[^\]]*\]\}/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]);
        suggestedIds = (parsed.ids || []).filter((homeId) =>
          catalog.some((h) => h.id === homeId),
        );
      } catch {}
    }
    reply = answer.replace(match?.[0] || "", "").trim() || answer;
  } else {
    const fallback = localChatReply(message, catalog);
    reply = fallback.reply;
    suggestedIds = fallback.ids;
  }
  req.session.chat.push({ role: "user", content: message });
  req.session.chat.push({ role: "assistant", content: reply });
  res.json({ reply, ids: suggestedIds });
});
app.get("/api/panel", async (req, res) => {
  const u = await user(req, "Inmobiliaria");
  res.json({
    homes: await rows("SELECT * FROM homes WHERE owner=?", [u.id]),
    leads: await rows(
      "SELECT l.id,l.message,l.state,h.title,u.email FROM leads l JOIN homes h ON h.id=l.home JOIN users u ON u.id=l.citizen WHERE h.owner=?",
      [u.id],
    ),
  });
});
app.post("/api/panel/home", async (req, res) => {
  const u = await user(req, "Inmobiliaria"),
    h = req.body;
  const args = [
    clean(h.title, 120),
    clean(h.zone, 100),
    h.kind,
    h.operation,
    Number(h.price),
    Number(h.rooms),
    Number(!!h.available),
  ];
  if (
    !args[0] ||
    !args[1] ||
    !["Casa", "Departamento"].includes(h.kind) ||
    !["Venta", "Renta"].includes(h.operation) ||
    !Number.isSafeInteger(args[4]) ||
    args[4] < 1 ||
    !Number.isInteger(args[5]) ||
    args[5] < 1 ||
    args[5] > 30
  )
    fail(400, "Revisa los datos del anuncio");
  if (h.id) {
    if (
      !(await one("SELECT id FROM homes WHERE id=? AND owner=?", [h.id, u.id]))
    )
      fail(404, "Anuncio desconocido");
    await run(
      "UPDATE homes SET title=?,zone=?,kind=?,operation=?,price=?,rooms=?,available=? WHERE id=? AND owner=?",
      [...args, h.id, u.id],
    );
  } else {
    const plan =
      u.expires > Date.now() &&
      (await one("SELECT capacity FROM products WHERE id=?", [u.plan]));
    const count = await one("SELECT COUNT(*) AS n FROM homes WHERE owner=?", [
      u.id,
    ]);
    if (count.n >= (plan?.capacity || 1))
      fail(
        403,
        "Alcanzaste el límite de tu plan. El piloto incluye un anuncio.",
      );
    await run(
      "INSERT INTO homes(title,zone,kind,operation,price,rooms,available,id,owner,photo) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [...args, id(), u.id, "casa1"],
    );
  }
  res.json({ message: "Anuncio guardado" });
});
app.post("/api/panel/lead/:id", async (req, res) => {
  const u = await user(req, "Inmobiliaria");
  await run(
    "UPDATE leads SET state='Atendido' WHERE id=? AND home IN (SELECT id FROM homes WHERE owner=?)",
    [req.params.id, u.id],
  );
  res.json({ ok: true });
});
app.get("/api/weather", async (req, res) => {
  await user(req);
  const { lat, lon } = req.query;
  if (
    !lat ||
    !lon ||
    !Number.isFinite(+lat) ||
    !Number.isFinite(+lon) ||
    Math.abs(+lat) > 90 ||
    Math.abs(+lon) > 180
  )
    fail(400, "Ubicación inválida");
  if (!process.env.OPENWEATHER_API_KEY)
    fail(503, "Pronóstico pendiente de configurar con OpenWeather.");
  const q = new URLSearchParams({
    lat,
    lon,
    units: "metric",
    lang: "es",
    cnt: "4",
    appid: process.env.OPENWEATHER_API_KEY,
  });
  let r;
  try {
    r = await fetch(
      "https://api.openweathermap.org/data/2.5/forecast?" + q,
      { signal: AbortSignal.timeout(10000) },
    );
  } catch {
    fail(502, "No fue posible conectar con OpenWeather. Intenta más tarde.");
  }
  if (!r.ok) fail(502, "OpenWeather no pudo devolver el pronóstico");
  let d;
  try {
    d = await r.json();
  } catch {
    fail(502, "OpenWeather devolvió una respuesta no válida.");
  }
  if (
    !d.city?.name ||
    !Array.isArray(d.list) ||
    d.list.length === 0 ||
    d.list.some((x) => !x.main || !Array.isArray(x.weather) || !x.weather[0])
  )
    fail(502, "OpenWeather no devolvió datos de pronóstico válidos.");
  res.json({
    city: d.city.name,
    forecast: d.list.map((x) => ({
      time: x.dt,
      temp: x.main.temp,
      description: x.weather[0].description,
      icon: x.weather[0].icon,
    })),
  });
});
const paypal = "https://api-m.sandbox.paypal.com";
const paypalDemoAmount = "10.00";
const paypalDemoOrders = new Map();
let paypalDemoStatus = null;
let paypalDemoStatusCheck = null;
async function pp(path, body, key) {
  if (!process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_SECRET)
    fail(503, "Configura las credenciales Sandbox para iniciar el pago.");
  const auth = Buffer.from(
    process.env.PAYPAL_CLIENT_ID + ":" + process.env.PAYPAL_SECRET,
  ).toString("base64");
  const token = await fetch(paypal + "/v1/oauth2/token", {
    method: "POST",
    headers: { Authorization: "Basic " + auth },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });
  if (!token.ok) fail(502, "Verifica las credenciales de PayPal Sandbox");
  const r = await fetch(paypal + path, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + (await token.json()).access_token,
      "Content-Type": "application/json",
      "PayPal-Request-Id": key,
    },
    body: JSON.stringify(body),
  });
  if (!r.ok)
    fail(
      502,
      "PayPal no completó la operación. Revisa la orden antes de reintentar.",
    );
  return r.json();
}
app.get("/api/paypal/demo-status", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_SECRET)
    return res.json({ configured: false, connected: false });
  if (paypalDemoStatus && Date.now() - paypalDemoStatus.checkedAt < 30_000)
    return res.json(paypalDemoStatus);
  if (!paypalDemoStatusCheck) {
    paypalDemoStatusCheck = (async () => {
      let connected = false;
      try {
        const response = await fetch(paypal + "/v1/oauth2/token", {
          method: "POST",
          headers: {
            Authorization: "Basic " + Buffer.from(
              process.env.PAYPAL_CLIENT_ID + ":" + process.env.PAYPAL_SECRET,
            ).toString("base64"),
          },
          body: new URLSearchParams({ grant_type: "client_credentials" }),
          signal: AbortSignal.timeout(10000),
        });
        connected = response.ok && Boolean((await response.json()).access_token);
      } catch (error) {
        console.error("No se pudo verificar PayPal Sandbox:", error.name);
      }
      paypalDemoStatus = { configured: true, connected, checkedAt: Date.now() };
      return paypalDemoStatus;
    })();
  }
  const check = paypalDemoStatusCheck;
  try {
    const result = await check;
    res.json(result);
  } finally {
    if (paypalDemoStatusCheck === check) paypalDemoStatusCheck = null;
  }
});
app.post("/api/orders", async (req, res) => {
  const u = await user(req, "Inmobiliaria"),
    p = await one("SELECT * FROM products WHERE id=?", [
      clean(req.body.product, 32),
    ]);
  if (!p) fail(404, "Producto desconocido");
  const origin =
    process.env.PUBLIC_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    "http://localhost:3001";
  const order = await pp(
    "/v2/checkout/orders",
    {
      intent: "CAPTURE",
      purchase_units: [
        {
          description: "HogarFácil · " + p.name,
          amount: { currency_code: "MXN", value: Number(p.price).toFixed(2) },
        },
      ],
      application_context: {
        return_url: origin + "/?pago=volver",
        cancel_url: origin + "/?pago=cancelado",
        shipping_preference: "NO_SHIPPING",
      },
    },
    id(),
  );
  const url = order.links?.find((x) => x.rel === "approve")?.href;
  if (!url) fail(502, "Falta la aprobación de PayPal");
  await run("INSERT INTO orders (id,agency,product,price,state,expires) VALUES (?,?,?,?,?,?)", [
    order.id,
    u.id,
    p.id,
    p.price,
    "CREATED",
    0,
  ]);
  res.json({ url });
});
app.post("/api/paypal/demo-order", (req, res, next) =>
  limit(req, res, next, 5, 10 * 60 * 1000),
);
app.post("/api/paypal/demo-order", async (req, res) => {
  const origin =
    process.env.PUBLIC_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    "http://localhost:3001";
  const order = await pp(
    "/v2/checkout/orders",
    {
      intent: "CAPTURE",
      purchase_units: [{
        description: "Pago de demostración HogarFácil (Sandbox)",
        amount: { currency_code: "MXN", value: paypalDemoAmount },
      }],
      application_context: {
        brand_name: "HogarFácil",
        user_action: "PAY_NOW",
        shipping_preference: "NO_SHIPPING",
        return_url: origin + "/?paypal=return#pagos",
        cancel_url: origin + "/?paypal=cancel#pagos",
      },
    },
    id(),
  );
  const approveUrl = order.links?.find((link) => link.rel === "approve")?.href;
  if (!order.id || !approveUrl) fail(502, "PayPal no devolvió una orden de prueba válida.");
  for (const [orderId, pending] of paypalDemoOrders)
    if (Date.now() - pending.createdAt > 20 * 60 * 1000)
      paypalDemoOrders.delete(orderId);
  paypalDemoOrders.set(order.id, { sessionId: req.sessionID, createdAt: Date.now() });
  res.status(201).json({ approveUrl });
});
app.post("/api/paypal/demo-order/:id/capture", async (req, res) => {
  const orderId = clean(req.params.id, 100);
  const pending = paypalDemoOrders.get(orderId);
  if (!/^[A-Z0-9]+$/.test(orderId) || !pending)
    fail(404, "No se encontró la orden de demostración.");
  if (pending.sessionId !== req.sessionID)
    fail(403, "Esta orden pertenece a otra sesión.");
  if (Date.now() - pending.createdAt > 20 * 60 * 1000) {
    paypalDemoOrders.delete(orderId);
    fail(410, "La orden de prueba venció. Inicia otra compra.");
  }
  const result = await pp(
    "/v2/checkout/orders/" + encodeURIComponent(orderId) + "/capture",
    {},
    "hf-demo-" + orderId,
  );
  const capture = result.purchase_units?.[0]?.payments?.captures?.[0];
  if (result.status !== "COMPLETED" || capture?.status !== "COMPLETED" ||
      capture.amount?.currency_code !== "MXN" || capture.amount?.value !== paypalDemoAmount)
    fail(502, "PayPal no confirmó el pago de demostración.");
  paypalDemoOrders.delete(orderId);
  res.json({ status: "COMPLETED", amount: paypalDemoAmount, captureId: capture.id });
});
app.post("/api/paypal/demo-order/:id/cancel", (req, res) => {
  const orderId = clean(req.params.id, 100);
  const pending = paypalDemoOrders.get(orderId);
  if (pending?.sessionId === req.sessionID) paypalDemoOrders.delete(orderId);
  res.json({ ok: true });
});
app.post("/api/orders/:id/capture", async (req, res) => {
  const u = await user(req, "Inmobiliaria"),
    o = await one("SELECT * FROM orders WHERE id=? AND agency=?", [
      req.params.id,
      u.id,
    ]);
  if (!o) fail(404, "Orden desconocida");
  if (o.state !== "COMPLETED") {
    const d = await pp(
      "/v2/checkout/orders/" + encodeURIComponent(o.id) + "/capture",
      {},
      "hf-" + o.id,
    );
    const c = d.purchase_units?.[0]?.payments?.captures?.[0];
    if (
      c?.status !== "COMPLETED" ||
      c.amount.currency_code !== "MXN" ||
      Number(c.amount.value) !== Number(o.price)
    )
      fail(409, "Captura pendiente de verificación");
    await run(
      "UPDATE orders SET state='COMPLETED',expires=? WHERE id=? AND state='CREATED'",
      [Date.now() + 30 * 86400000, o.id],
    );
  }
  const latest = await one(
    "SELECT product,expires FROM orders WHERE agency=? AND state='COMPLETED' ORDER BY expires DESC LIMIT 1",
    [u.id],
  );
  await run("UPDATE users SET plan=?,expires=? WHERE id=?", [
    latest.product,
    latest.expires,
    u.id,
  ]);
  res.json({ message: "Pago Sandbox confirmado. Plan activo por 30 días." });
});
app.use((e, req, res, next) => {
  if (!e.status)
    console.error(`${e.code || e.name} en ${req.method} ${req.path}`);
  res
    .status(e.status || 500)
    .json({
      error: e.status ? e.message : "Servicio temporalmente no disponible",
    });
});
init()
  .then(() =>
    app.listen(process.env.PORT || 3001, () => console.log("HogarFácil listo")),
  )
  .catch((e) => {
    console.error("Revisa la conexión a la base de datos:", e.code || e.name);
    process.exit(1);
  });
