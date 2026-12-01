const $ = (s) => document.querySelector(s),
  esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
let me = null,
  homes = [],
  plans = [],
  inventory = [],
  installPrompt,
  csrfToken = "";
const money = (n) =>
  new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    maximumFractionDigits: 0,
  }).format(n);
async function api(path, data, retriedCsrf = false) {
  const r = await fetch(
    "/api/" + path,
    data
      ? {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrfToken,
          },
          body: JSON.stringify(data),
        }
      : {},
  );
  const v = await r.json();
  if (
    !r.ok &&
    data &&
    !retriedCsrf &&
    r.status === 403 &&
    v.error === "Solicitud de seguridad rechazada"
  ) {
    const csrfResponse = await fetch("/api/csrf", { cache: "no-store" });
    const csrf = await csrfResponse.json();
    if (csrfResponse.ok && csrf.token) {
      csrfToken = csrf.token;
      return api(path, data, true);
    }
  }
  if (!r.ok) throw Error(v.error || "No se completó la operación");
  return v;
}
function note(m) {
  const e = $("#notice");
  e.hidden = false;
  e.textContent = m;
}
const viewForHash = {
  inicio: "inicio",
  viviendas: "viviendas",
  reels: "viviendas",
  clima: "clima",
  productos: "productos",
  pagos: "pagos",
  panel: "panel",
  acerca: "acerca",
};
function routeView(scroll = true) {
  const hash = location.hash.slice(1) || "inicio";
  let view = viewForHash[hash] || "inicio";
  if (view === "panel" && $("#panel").hidden) {
    view = "inicio";
    history.replaceState(null, "", location.pathname + location.search + "#inicio");
  }
  document.querySelectorAll(".page-view").forEach((page) => {
    page.hidden = page.dataset.view !== view;
  });
  document.querySelectorAll("nav a[href^='#']").forEach((link) => {
    const active = link.hash === "#" + hash ||
      (link.hash === "#viviendas" && hash === "reels");
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (scroll) requestAnimationFrame(() => {
    const target = hash === "reels" ? $("#reels") : null;
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    else window.scrollTo({ top: 0, behavior: "smooth" });
  });
}
window.addEventListener("hashchange", () => routeView());
function modal(html) {
  $("#content").innerHTML = html;
  $("#feedback").textContent = "";
  if (!$("#modal").open) $("#modal").showModal();
}
$("#close").onclick = () => $("#modal").close();
function report(e) {
  if ($("#modal").open) $("#feedback").textContent = e.message;
  else note(e.message);
}
function auth(register = false) {
  modal(
    "<h2>" +
      (register ? "Crea tu cuenta" : "Inicia sesión") +
      '</h2><form id="auth">' +
      (register
        ? '<label>Nombre o agencia<input name="name" required></label><label>Perfil<select name="role"><option>Ciudadano</option><option>Inmobiliaria</option></select></label>'
        : "") +
      '<label>Correo<input type="email" name="email" required></label><label>Contraseña<input type="password" minlength="8" name="password" required></label><button>' +
      (register ? "Registrarme" : "Ingresar") +
      '</button></form><p><button class="light" id="switch">' +
      (register ? "Ya tengo cuenta" : "Crear cuenta") +
      "</button></p>",
  );
  $("#switch").onclick = () => auth(!register);
  $("#auth").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const d = Object.fromEntries(new FormData(e.target));
      const result = await api(register ? "register" : "login", d);
      if (register) {
        auth();
        $("#auth").elements.email.value = d.email;
        $("#feedback").textContent =
          "Cuenta creada. Ingresa con tus credenciales.";
        return;
      }
      csrfToken = result.csrf;
      $("#modal").close();
      await sessionState();
      weather();
    } catch (err) {
      report(err);
    }
  };
}
$("#account").onclick = async () => {
  if (!me) return auth();
  try {
    await api("logout", {});
    location.replace("/");
  } catch (e) {
    report(e);
  }
};
async function sessionState() {
  try {
    me = await api("me");
  } catch {
    me = null;
  }
  $("#account").textContent = me ? "Salir · " + me.name : "Ingresar";
  const agency = me?.role === "Inmobiliaria";
  $("#panel").hidden = $("#panelLink").hidden = !agency;
  if (agency) await panel();
  $("#retry").hidden = !me;
}
const img = (h) =>
  "/img/" +
  (["casa1", "casa2", "portada"].includes(h.photo) ? h.photo : "casa1") +
  ".jpg";
function renderHomes() {
  const f = Object.fromEntries(new FormData($("#filters")));
  const items = homes.filter(
    (h) =>
      (!f.op || h.operation === f.op) &&
      (!f.kind || h.kind === f.kind) &&
      (!f.max || h.price <= Number(f.max)) &&
      (!f.rooms || h.rooms >= Number(f.rooms)) &&
      h.zone.toLowerCase().includes(f.zone.toLowerCase()),
  );
  $("#homes").innerHTML =
    items
      .map(
        (h) =>
          '<article class="card"><img src="' +
          img(h) +
          '" alt="Imagen ilustrativa de vivienda"><div class="pad"><span class="meta">' +
          esc(h.operation) +
          " · " +
          esc(h.zone) +
          "</span><h3>" +
          esc(h.title) +
          '</h3><span class="price">' +
          money(h.price) +
          "</span>" +
          (h.operation === "Renta" ? " / mes" : "") +
          "<p>" +
          esc(h.kind) +
          " · " +
          h.rooms +
          ' hab.</p><button data-home="' +
          esc(h.id) +
          '">Ver ficha</button></div></article>',
      )
      .join("") || "Sin viviendas que coincidan.";
}
function renderHouseCarousel() {
  $("#houseCarousel").innerHTML = homes
    .slice(0, 6)
    .map(
      (h) =>
        '<article class="house-slide"><img src="' +
        img(h) +
        '" alt="Imagen ilustrativa de ' +
        esc(h.title) +
        '"><div><span class="meta">' +
        esc(h.operation) +
        " · " +
        esc(h.zone) +
        '</span><h3>' +
        esc(h.title) +
        '</h3><strong>' +
        money(h.price) +
        (h.operation === "Renta" ? " / mes" : "") +
        '</strong><button data-featured="' +
        esc(h.id) +
        '">Ver propiedad</button></div></article>',
    )
    .join("");
}
function renderHomeReels() {
  const featured = homes.slice(0, 4);
  const container = $("#homeReels");
  container.innerHTML =
    featured
      .map(
        (h) =>
          '<article class="home-reel"><span class="reel-kicker">RECORRIDO DE VIVIENDA</span><span class="meta">' +
          esc(h.operation) +
          " · " +
          esc(h.zone) +
          "</span><h3>" +
          esc(h.title) +
          "</h3><p>" +
          esc(h.kind) +
          " · " +
          h.rooms +
          " habitaciones</p><strong>" +
          money(h.price) +
          (h.operation === "Renta" ? " / mes" : "") +
          '</strong><button type="button" data-reel="' +
          esc(h.id) +
          '">Ver vivienda</button></article>',
      )
      .join("") || '<p class="empty-reels">Pronto habrá viviendas destacadas.</p>';
  container.querySelectorAll(".home-reel").forEach((reel, index) => {
    reel.style.setProperty("--reel-image", 'url("' + img(featured[index]) + '")');
  });
}
$("#homeReels").onclick = (e) => {
  const h = homes.find((x) => x.id === e.target.dataset.reel);
  openHome(h);
};
$("#houseCarousel").onclick = (e) => {
  const h = homes.find((x) => x.id === e.target.dataset.featured);
  openHome(h);
};
$("#housePrev").onclick = () =>
  $("#houseCarousel").scrollBy({ left: -340, behavior: "smooth" });
$("#houseNext").onclick = () =>
  $("#houseCarousel").scrollBy({ left: 340, behavior: "smooth" });
$("#filters").oninput = renderHomes;
$("#filters").onsubmit = (e) => e.preventDefault();
async function catalog() {
  homes = await api("homes");
  renderHomes();
  renderHouseCarousel();
  renderHomeReels();
  plans = await api("products");
  $("#plans").innerHTML = plans
    .map(
      (p) =>
        '<article class="card pad plan"><h3>' +
        esc(p.name) +
        '</h3><span class="price">' +
        money(p.price) +
        "</span> MXN<p>" +
        esc(p.detail) +
        '</p><button data-plan="' +
        esc(p.id) +
        '">Seleccionar plan</button></article>',
    )
    .join("");
}
function openHome(h) {
  if (!h) return;
  api("homes/" + h.id + "/view", {}).catch(() => {});
  modal(
    "<small>" +
      esc(h.zone) +
      "</small><h2>" +
      esc(h.title) +
      "</h2><p>" +
      esc(h.operation) +
      " · " +
      money(h.price) +
      " MXN · " +
      h.rooms +
      ' habitaciones</p><p>Disponible para consulta. Fotografía ilustrativa.</p><form id="contact"><label>Consulta a la inmobiliaria<textarea name="message" required maxlength="500" placeholder="¿Podemos agendar una visita?"></textarea></label><button>Enviar consulta</button></form>',
  );
  $("#contact").onsubmit = async (ev) => {
    ev.preventDefault();
    if (!me) return auth();
    try {
      const r = await api(
        "homes/" + h.id + "/contact",
        Object.fromEntries(new FormData(ev.target)),
      );
      $("#feedback").textContent = r.message;
      ev.target.reset();
    } catch (err) {
      report(err);
    }
  };
}
$("#homes").onclick = (e) => {
  const h = homes.find((x) => x.id === e.target.dataset.home);
  openHome(h);
};
$("#plans").onclick = (e) => {
  const p = plans.find((x) => x.id === e.target.dataset.plan);
  if (!p) return;
  modal(
    "<small>CONTRATACIÓN DE PRUEBA</small><h2>" +
      esc(p.name) +
      "</h2><p>" +
      esc(p.detail) +
      '</p><p class="price">' +
      money(p.price) +
      ' MXN</p><p>Vigencia de 30 días. Pago único con una cuenta compradora de PayPal Sandbox.</p><button id="checkout">Continuar a PayPal Sandbox</button>',
  );
  $("#checkout").onclick = async (ev) => {
    if (!me) return auth();
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const r = await api("orders", { product: p.id });
      location.assign(r.url);
    } catch (err) {
      report(err);
      b.disabled = false;
    }
  };
};
function paypalDemoMessage(message, error = false) {
  const element = $("#paypalDemoMessage");
  element.textContent = message;
  element.classList.toggle("error", error);
}
function paypalDemoResult(message, error = false) {
  const element = $("#paypalDemoResult");
  element.hidden = false;
  element.className = "payment-result" + (error ? " error" : "");
  element.textContent = message;
}
$("#startPaypalDemo").onclick = async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  paypalDemoMessage("Creando una orden segura en PayPal Sandbox…");
  try {
    const order = await api("paypal/demo-order", {});
    const approval = new URL(order.approveUrl);
    if (approval.protocol !== "https:" || approval.hostname !== "www.sandbox.paypal.com")
      throw Error("El enlace de aprobación de PayPal no es válido.");
    location.assign(approval.href);
  } catch (error) {
    paypalDemoMessage(error.message, true);
    button.disabled = false;
  }
};
async function verifyPaypalDemo() {
  const banner = $("#paypalDemoConnection");
  const button = $("#startPaypalDemo");
  banner.className = "paypal-demo-connection checking";
  $("#paypalDemoConnectionTitle").textContent = "Verificando PayPal Sandbox…";
  $("#paypalDemoConnectionMessage").textContent = "Comprobando las credenciales configuradas en el servidor.";
  button.disabled = true;
  try {
    const status = await api("paypal/demo-status");
    if (!status.configured) {
      banner.className = "paypal-demo-connection disconnected";
      $("#paypalDemoConnectionTitle").textContent = "PayPal Sandbox no está configurado";
      $("#paypalDemoConnectionMessage").textContent = "Configura PAYPAL_CLIENT_ID y PAYPAL_SECRET en el servidor.";
      paypalDemoMessage("Faltan las credenciales de PayPal Sandbox.", true);
      return false;
    }
    if (!status.connected) throw Error("PayPal rechazó las credenciales o no está disponible.");
    banner.className = "paypal-demo-connection connected";
    $("#paypalDemoConnectionTitle").textContent = "PayPal Sandbox conectado";
    $("#paypalDemoConnectionMessage").textContent = "Credenciales aceptadas. Este pago es de prueba y no genera cargos reales.";
    button.disabled = false;
    paypalDemoMessage("Puedes iniciar el pago de demostración.");
    return true;
  } catch (error) {
    banner.className = "paypal-demo-connection error";
    $("#paypalDemoConnectionTitle").textContent = "No se pudo confirmar PayPal Sandbox";
    $("#paypalDemoConnectionMessage").textContent = error.message;
    paypalDemoMessage(error.message, true);
    return false;
  }
}
$("#verifyPaypalDemo").onclick = verifyPaypalDemo;
async function handlePaypalDemoReturn() {
  const params = new URLSearchParams(location.search);
  const action = params.get("paypal");
  if (!["return", "cancel"].includes(action)) return;
  const orderId = params.get("token");
  location.hash = "#pagos";
  routeView(false);
  history.replaceState(null, "", location.pathname + "#pagos");
  if (!orderId) {
    paypalDemoResult("PayPal no devolvió el número de la orden.", true);
    return;
  }
  try {
    if (action === "cancel") {
      await api("paypal/demo-order/" + encodeURIComponent(orderId) + "/cancel", {});
      paypalDemoResult("Cancelaste el pago de prueba. No se realizó ningún cargo.");
      return;
    }
    paypalDemoMessage("Confirmando el pago con PayPal Sandbox…");
    const result = await api("paypal/demo-order/" + encodeURIComponent(orderId) + "/capture", {});
    paypalDemoResult("¡Pago de prueba completado! PayPal confirmó $" + result.amount + " MXN.");
    paypalDemoMessage("Transacción confirmada en PayPal Sandbox.");
  } catch (error) {
    paypalDemoResult(error.message, true);
    paypalDemoMessage(error.message, true);
  }
}
async function panel() {
  const p = await api("panel");
  inventory = p.homes;
  $("#promoHome").innerHTML =
    inventory
      .filter((h) => h.available)
      .map(
        (h) =>
          '<option value="' +
          esc(h.id) +
          '">' +
          esc(h.title) +
          " · " +
          esc(h.zone) +
          "</option>",
      )
      .join("") || '<option value="">Primero publica una vivienda disponible</option>';
  $("#createPromo").disabled = !inventory.some((h) => h.available);
  $("#planStatus").textContent =
    me.plan && Number(me.expires) > Date.now()
      ? "Plan activo: " + me.plan
      : "Piloto gratuito · Un anuncio por inmobiliaria.";
  $("#inventory").innerHTML = inventory
    .map(
      (h) =>
        '<div class="row">' +
        esc(h.title) +
        " · " +
        (h.available ? "Disponible" : "Retirado") +
        (me.plan && me.plan !== "basico" && me.expires > Date.now()
          ? " · " + h.visits + " visitas"
          : "") +
        ' <button data-edit="' +
        esc(h.id) +
        '">Editar</button></div>',
    )
    .join("");
  $("#leads").innerHTML =
    p.leads
      .map(
        (l) =>
          '<div class="row"><b>' +
          esc(l.title) +
          "</b> · " +
          esc(l.email) +
          "<p>" +
          esc(l.message) +
          "</p>" +
          esc(l.state) +
          (l.state === "Nuevo"
            ? ' <button data-lead="' + esc(l.id) + '">Marcar atendido</button>'
            : "") +
          "</div>",
      )
      .join("") || "Las consultas de tus anuncios aparecerán aquí.";
}
let promoUrl = "";
$("#createPromo").onclick = async () => {
  const home = inventory.find((h) => h.id === $("#promoHome").value && h.available);
  const status = $("#promoStatus");
  const button = $("#createPromo");
  if (!home) {
    status.textContent = "Selecciona un anuncio disponible.";
    return;
  }
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
    status.textContent = "Este navegador no permite grabar el video. Prueba con Chrome o Edge actualizado.";
    return;
  }
  button.disabled = true;
  status.textContent = "Preparando el video promocional…";
  $("#promoResult").replaceChildren();
  if (promoUrl) URL.revokeObjectURL(promoUrl);

  try {
    const image = new Image();
    image.src = img(home);
    await image.decode();

    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 1280;
    const context = canvas.getContext("2d");
    if (!context) throw Error("No se pudo preparar el lienzo de video.");

    const stream = canvas.captureStream(24);
    const formats = [
      { mimeType: "video/mp4;codecs=avc1.42E01E", extension: "mp4" },
      { mimeType: "video/mp4", extension: "mp4" },
      { mimeType: "video/webm;codecs=vp9", extension: "webm" },
      { mimeType: "video/webm;codecs=vp8", extension: "webm" },
      { mimeType: "video/webm", extension: "webm" },
    ];
    const format = formats.find((option) =>
      MediaRecorder.isTypeSupported(option.mimeType),
    );
    const recorder = new MediaRecorder(
      stream,
      format ? { mimeType: format.mimeType } : {},
    );
    const chunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      button.disabled = false;
      if (!chunks.length) {
        status.textContent = "No se pudo crear el video. Intenta de nuevo.";
        return;
      }
      const blob = new Blob(chunks, { type: recorder.mimeType || "video/webm" });
      promoUrl = URL.createObjectURL(blob);
      const video = document.createElement("video");
      video.controls = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.src = promoUrl;
      const download = document.createElement("a");
      download.href = promoUrl;
      download.download =
        "hogarfacil-" +
        home.id +
        "." +
        (recorder.mimeType.includes("mp4") ? "mp4" : "webm");
      download.textContent = "Descargar video";
      $("#promoResult").replaceChildren(video, download);
      status.textContent = "Video listo. Se creó en tu navegador, sin enviarlo a un servicio externo.";
      video.load();
    };

    const draw = (timestamp) => {
      if (!draw.startedAt) draw.startedAt = timestamp;
      const elapsed = timestamp - draw.startedAt;
      const progress = Math.min(elapsed / 8000, 1);
      const zoom = 1.03 + progress * 0.1;
      const scale = Math.max(canvas.width / image.width, canvas.height / image.height) * zoom;
      const width = image.width * scale;
      const height = image.height * scale;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
      const shade = context.createLinearGradient(0, 280, 0, canvas.height);
      shade.addColorStop(0, "rgba(3, 32, 46, 0.05)");
      shade.addColorStop(0.42, "rgba(3, 32, 46, 0.2)");
      shade.addColorStop(1, "rgba(3, 32, 46, 0.94)");
      context.fillStyle = shade;
      context.fillRect(0, 0, canvas.width, canvas.height);

      context.fillStyle = "#a5eed6";
      context.font = "700 24px Segoe UI, sans-serif";
      context.fillText("HOGARFÁCIL  ·  CIUDAD JUÁREZ", 50, 90);
      context.fillStyle = "white";
      context.font = "700 28px Segoe UI, sans-serif";
      context.fillText(home.operation.toUpperCase() + "  ·  " + home.kind.toUpperCase(), 50, 810);
      context.font = "700 56px Segoe UI, sans-serif";
      const titleLines = [];
      let line = "";
      for (const word of home.title.split(/\s+/)) {
        const test = line ? line + " " + word : word;
        if (context.measureText(test).width > 610 && line) {
          titleLines.push(line);
          line = word;
        } else line = test;
      }
      if (line) titleLines.push(line);
      titleLines.slice(0, 2).forEach((titleLine, index) =>
        context.fillText(titleLine, 50, 900 + index * 68),
      );
      context.fillStyle = "#a5eed6";
      context.font = "700 42px Segoe UI, sans-serif";
      context.fillText(money(home.price) + (home.operation === "Renta" ? " / mes" : ""), 50, 1085);
      context.fillStyle = "white";
      context.font = "400 30px Segoe UI, sans-serif";
      context.fillText(home.zone + "  ·  " + home.rooms + " habitaciones", 50, 1145);
      context.font = "600 24px Segoe UI, sans-serif";
      context.fillText("Consulta esta vivienda en HogarFácil", 50, 1210);

      if (elapsed < 8000) requestAnimationFrame(draw);
      else if (recorder.state === "recording") recorder.stop();
    };

    recorder.start(250);
    status.textContent = "Creando tu video…";
    requestAnimationFrame(draw);
  } catch (error) {
    button.disabled = false;
    status.textContent = error.message || "No se pudo crear el video promocional.";
  }
};
$("#inventory").onclick = (e) => {
  const h = inventory.find((x) => x.id === e.target.dataset.edit);
  if (h)
    for (const k of [
      "id",
      "title",
      "zone",
      "kind",
      "operation",
      "price",
      "rooms",
      "available",
    ])
      $("#listing").elements[k].value = h[k];
};
$("#listing").onsubmit = async (e) => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  d.available = d.available === "1";
  try {
    await api("panel/home", d);
    e.target.reset();
    await panel();
    await catalog();
    note("Anuncio guardado.");
  } catch (err) {
    report(err);
  }
};
$("#leads").onclick = async (e) => {
  if (e.target.dataset.lead)
    try {
      await api("panel/lead/" + e.target.dataset.lead, {});
      await panel();
    } catch (err) {
      report(err);
    }
};
async function showForecast(lat, lon, source) {
  const status = $("#weather");
  try {
    const d = await api("weather?lat=" + lat + "&lon=" + lon);
    status.textContent =
      "Pronóstico para " + d.city + " · " + source + " · hora local del dispositivo";
    $("#forecast").innerHTML = d.forecast
      .map(
        (x) =>
          '<div class="card pad"><b>' +
          new Date(x.time * 1000).toLocaleTimeString("es-MX", {
            hour: "2-digit",
            minute: "2-digit",
          }) +
          '</b><br><img alt="' +
          esc(x.description) +
          '" src="/img/clima/' +
          encodeURIComponent(x.icon) +
          '.png">' +
          Math.round(x.temp) +
          " °C<br>" +
          esc(x.description) +
          "</div>",
      )
      .join("");
  } catch (err) {
    status.textContent = err.message;
  }
}
async function weatherByIp() {
  const status = $("#weather");
  status.textContent = "GPS no disponible. Calculando ubicación aproximada por IP…";
  try {
    const r = await fetch("https://get.geojs.io/v1/ip/geo.json", {
      signal: AbortSignal.timeout(8000),
    });
    const g = await r.json();
    const lat = Number(g.latitude),
      lon = Number(g.longitude);
    if (!r.ok || !Number.isFinite(lat) || !Number.isFinite(lon)) throw Error();
    await showForecast(lat, lon, "ubicación aproximada por IP");
  } catch {
    status.textContent =
      "Ubicación no disponible. Activa el permiso de ubicación para consultar el clima.";
  }
}
function weather() {
  const status = $("#weather");
  $("#forecast").innerHTML = "";
  if (!navigator.geolocation) return weatherByIp();
  status.textContent = "Esperando permiso de ubicación…";
  navigator.geolocation.getCurrentPosition(
    (pos) =>
      showForecast(pos.coords.latitude, pos.coords.longitude, "ubicación por GPS"),
    () => weatherByIp(),
    { timeout: 12000 },
  );
}
$("#retry").onclick = weather;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  $("#install").hidden = false;
});
$("#install").onclick = async () => {
  if (installPrompt) {
    await installPrompt.prompt();
    installPrompt = null;
    $("#install").hidden = true;
  }
};
const chatPanel = $("#chatPanel");
$("#chatToggle").onclick = () => {
  chatPanel.hidden = !chatPanel.hidden;
  $("#chatToggle").setAttribute("aria-expanded", String(!chatPanel.hidden));
  if (!chatPanel.hidden) $("#chatInput").focus();
};
$("#chatClose").onclick = () => {
  chatPanel.hidden = true;
  $("#chatToggle").setAttribute("aria-expanded", "false");
  $("#chatToggle").focus();
};
function appendChatMessage(text, role, ids = []) {
  const bubble = document.createElement("p");
  bubble.className = "chat-message " + role;
  bubble.textContent = text;
  if (role === "assistant" && ids.length) {
    for (const id of ids) {
      const home = homes.find((h) => h.id === id);
      if (!home) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Ver " + home.title;
      button.onclick = () => {
        chatPanel.hidden = true;
        $("#chatToggle").setAttribute("aria-expanded", "false");
        openHome(home);
      };
      bubble.append(document.createElement("br"), button);
    }
  }
  $("#chatMessages").append(bubble);
  $("#chatMessages").scrollTop = $("#chatMessages").scrollHeight;
}
$("#chatForm").onsubmit = async (e) => {
  e.preventDefault();
  const input = $("#chatInput");
  const submit = e.currentTarget.querySelector("button");
  const message = input.value.trim();
  if (!message) return;
  appendChatMessage(message, "user");
  input.value = "";
  submit.disabled = true;
  input.disabled = true;
  appendChatMessage("Consultando el catálogo…", "assistant");
  const loading = $("#chatMessages").lastElementChild;
  try {
    const r = await api("chat", { message });
    loading.remove();
    appendChatMessage(r.reply, "assistant", r.ids);
  } catch (err) {
    loading.remove();
    appendChatMessage(err.message, "assistant");
  } finally {
    submit.disabled = false;
    input.disabled = false;
    input.focus();
  }
};
async function start() {
  if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("/sw.js").catch(report);
  try {
    ({ token: csrfToken } = await api("csrf"));
  } catch {
    report(Error("No se pudo iniciar la protección de seguridad."));
  }
  await sessionState();
  routeView(false);
  await catalog();
  await verifyPaypalDemo();
  await handlePaypalDemoReturn();
  if (!navigator.onLine)
    note("Modo sin conexión · Catálogo guardado en este dispositivo.");
  if (me && navigator.onLine) weather();
  const q = new URLSearchParams(location.search);
  if (q.get("pago") === "volver" && q.get("token")) {
    const r = await api(
      "orders/" + encodeURIComponent(q.get("token")) + "/capture",
      {},
    );
    note(r.message);
    await sessionState();
    history.replaceState(null, "", "/#productos");
  } else if (q.get("pago") === "cancelado")
    note("Pago cancelado. Puedes seleccionar otro plan.");
}
start().catch(report);
