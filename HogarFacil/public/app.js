const $ = (selector) => document.querySelector(selector);
const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) =>
    ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character],
  );

let me = null;
let homes = [];
let inventory = [];
let csrfToken = "";
let profilePhotoUrl = "";

const money = (amount) =>
  new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    maximumFractionDigits: 0,
  }).format(amount);

async function api(path, data) {
  const response = await fetch(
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
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "No se completó la operación");
  return result;
}

function note(message) {
  const notice = $("#notice");
  notice.hidden = false;
  notice.textContent = message;
}

function modal(html) {
  $("#content").innerHTML = html;
  $("#feedback").textContent = "";
  if (!$("#modal").open) $("#modal").showModal();
}

function report(error) {
  if ($("#modal").open) $("#feedback").textContent = error.message;
  else note(error.message);
}

$("#close").onclick = () => $("#modal").close();

function auth(register = false) {
  modal(
    "<h2>" +
      (register ? "Crea tu cuenta" : "Inicia sesión") +
      '</h2><form id="auth">' +
      (register
        ? '<label>Nombre o agencia<input name="name" required maxlength="100"></label><label>Perfil<select name="role"><option>Ciudadano</option><option>Inmobiliaria</option></select></label>'
        : "") +
      '<label>Correo<input type="email" name="email" required></label><label>Contraseña<input type="password" minlength="8" name="password" required></label><button>' +
      (register ? "Registrarme" : "Ingresar") +
      '</button></form><p><button class="light" id="switch">' +
      (register ? "Ya tengo cuenta" : "Crear cuenta") +
      "</button></p>",
  );
  $("#switch").onclick = () => auth(!register);
  $("#auth").onsubmit = async (event) => {
    event.preventDefault();
    try {
      const values = Object.fromEntries(new FormData(event.currentTarget));
      const result = await api(register ? "register" : "login", values);
      if (register) {
        auth();
        $("#feedback").textContent = "Cuenta creada. Ingresa con tus credenciales.";
        return;
      }
      csrfToken = result.csrf;
      $("#modal").close();
      await sessionState();
    } catch (error) {
      report(error);
    }
  };
}

$("#account").onclick = async () => {
  if (!me) return auth();
  try {
    await api("logout", {});
    location.replace("/");
  } catch (error) {
    report(error);
  }
};

$("#publishLink").onclick = (event) => {
  event.preventDefault();
  if (me?.role === "Inmobiliaria") {
    location.hash = "#panel";
    return;
  }
  if (me) {
    note("Inicia sesión con un perfil de Inmobiliaria para publicar anuncios.");
    return;
  }
  auth(true);
};

async function sessionState() {
  try {
    me = await api("me");
  } catch {
    me = null;
  }
  $("#account").textContent = me ? "Salir · " + me.name : "Ingresar";
  $("#perfil").hidden = $("#profileLink").hidden = !me;
  const agency = me?.role === "Inmobiliaria";
  $("#panel").hidden = $("#panelLink").hidden = !agency;
  if (me) await loadProfile();
  if (agency) await panel();
}

function profileMessage(message, isError = false) {
  const notice = $("#profileNotice");
  notice.hidden = !message;
  notice.textContent = message;
  notice.classList.toggle("error", isError);
}

function updateProfileProgress(profile) {
  const complete = [
    profile.hasPhoto,
    Boolean(profile.name),
    Boolean(profile.phone),
    Boolean(profile.zone),
    Boolean(profile.preference),
    Boolean(profile.bio),
  ].filter(Boolean).length;
  const percent = Math.round((complete / 6) * 100);
  $("#profilePercent").textContent = percent + "%";
  $("#profileProgress").style.width = percent + "%";
  $(".profile-progress-track").setAttribute("aria-valuenow", String(percent));
  $("#profileProgressText").textContent =
    percent === 100
      ? "¡Listo! Tu perfil ya tiene toda la información."
      : "Completa " +
        (6 - complete) +
        (6 - complete === 1 ? " detalle más" : " detalles más") +
        " para personalizar tu cuenta.";
}

function displayProfilePhoto(hasPhoto) {
  const avatar = $("#profileAvatar");
  avatar.replaceChildren();
  if (hasPhoto) {
    const image = document.createElement("img");
    image.alt = "Foto de perfil";
    image.src = "/api/profile/photo?v=" + Date.now();
    image.onerror = () => displayProfilePhoto(false);
    avatar.append(image);
    return;
  }
  const initials = (me?.name || "Hogar Fácil")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toLocaleUpperCase("es-MX"))
    .join("");
  const fallback = document.createElement("span");
  fallback.textContent = initials || "HF";
  avatar.append(fallback);
}

function renderProfile(profile) {
  me = { ...me, name: profile.name };
  $("#account").textContent = "Salir · " + profile.name;
  $("#profileName").value = profile.name || "";
  $("#profileEmail").value = profile.email || "";
  $("#profilePhone").value = profile.phone || "";
  $("#profileZone").value = profile.zone || "";
  $("#profilePreference").value = profile.preference || "";
  $("#profileBio").value = profile.bio || "";
  $("#profileDisplayName").textContent = profile.name || "Mi perfil";
  $("#profileRole").textContent =
    profile.role === "Inmobiliaria" ? "PERFIL INMOBILIARIO" : "PERFIL CIUDADANO";
  const createdAt = Number(profile.createdAt);
  $("#profileMemberSince").textContent =
    Number.isFinite(createdAt) && createdAt > 0
      ? "Miembro desde " +
        new Date(createdAt).toLocaleDateString("es-MX", {
          month: "long",
          year: "numeric",
        })
      : "Tu espacio personal en HogarFácil";
  displayProfilePhoto(profile.hasPhoto);
  updateProfileProgress(profile);
}

async function loadProfile() {
  const result = await api("profile");
  renderProfile(result.profile);
  if (!result.photoStorageConfigured) {
    profileMessage(
      "Tu perfil está listo. Para guardar una foto de forma permanente, configura Firebase Storage.",
    );
  } else {
    profileMessage("");
  }
}

$("#profileForm").onsubmit = async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  profileMessage("Guardando tu perfil…");
  try {
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const result = await api("profile", values);
    renderProfile(result.profile);
    profileMessage("Tu perfil se guardó correctamente.");
  } catch (error) {
    profileMessage(error.message, true);
  } finally {
    button.disabled = false;
  }
};

$("#profilePhotoInput").onchange = async (event) => {
  const input = event.currentTarget;
  const file = input.files?.[0];
  if (!file) return;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    profileMessage("Elige una imagen JPG, PNG o WebP.", true);
    input.value = "";
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    profileMessage("La foto debe pesar como máximo 2 MB.", true);
    input.value = "";
    return;
  }
  const localUrl = URL.createObjectURL(file);
  const previousUrl = profilePhotoUrl;
  profilePhotoUrl = localUrl;
  const avatar = $("#profileAvatar");
  avatar.replaceChildren();
  const preview = document.createElement("img");
  preview.alt = "Vista previa de la foto seleccionada";
  preview.src = localUrl;
  avatar.append(preview);
  if (previousUrl) URL.revokeObjectURL(previousUrl);
  profileMessage("Subiendo tu foto…");
  input.disabled = true;
  try {
    const response = await fetch("/api/profile/photo", {
      method: "POST",
      headers: {
        "Content-Type": file.type,
        "X-CSRF-Token": csrfToken,
      },
      body: file,
    });
    const result = await response.json();
    if (!response.ok)
      throw Error(result.error || "No se pudo guardar la foto.");
    renderProfile(result.profile);
    profileMessage("Tu foto de perfil se guardó correctamente.");
  } catch (error) {
    displayProfilePhoto(false);
    profileMessage(error.message, true);
  } finally {
    input.disabled = false;
    input.value = "";
    if (profilePhotoUrl) URL.revokeObjectURL(profilePhotoUrl);
    profilePhotoUrl = "";
  }
};

const imageFor = (home) =>
  "/img/" +
  (["casa1", "casa2", "portada"].includes(home.photo) ? home.photo : "casa1") +
  ".jpg";

function renderHomes() {
  const filters = Object.fromEntries(new FormData($("#filters")));
  const items = homes.filter(
    (home) =>
      (!filters.op || home.operation === filters.op) &&
      (!filters.kind || home.kind === filters.kind) &&
      (!filters.max || home.price <= Number(filters.max)) &&
      (!filters.rooms || home.rooms >= Number(filters.rooms)) &&
      home.zone.toLowerCase().includes(filters.zone.toLowerCase()),
  );
  $("#homes").innerHTML =
    items
      .map(
        (home) =>
          '<article class="card"><img src="' +
          imageFor(home) +
          '" alt="Imagen ilustrativa de vivienda"><div class="pad"><span class="meta">' +
          esc(home.operation) +
          " · " +
          esc(home.zone) +
          "</span><h3>" +
          esc(home.title) +
          '</h3><span class="price">' +
          money(home.price) +
          (home.operation === "Renta" ? " / mes" : "") +
          "<p>" +
          esc(home.kind) +
          " · " +
          home.rooms +
          ' hab.</p><button data-home="' +
          esc(home.id) +
          '">Ver ficha</button></div></article>',
      )
      .join("") || "<p>Sin viviendas que coincidan.</p>";
}

function renderFeaturedHomes() {
  $("#houseCarousel").innerHTML = homes
    .slice(0, 6)
    .map(
      (home) =>
        '<article class="house-slide"><img src="' +
        imageFor(home) +
        '" alt="Imagen ilustrativa de ' +
        esc(home.title) +
        '"><div><span class="meta">' +
        esc(home.operation) +
        " · " +
        esc(home.zone) +
        "</span><h3>" +
        esc(home.title) +
        "</h3><strong>" +
        money(home.price) +
        (home.operation === "Renta" ? " / mes" : "") +
        '</strong><button data-featured="' +
        esc(home.id) +
        '">Ver propiedad</button></div></article>',
    )
    .join("");
}

async function catalog() {
  homes = await api("homes");
  renderHomes();
  renderFeaturedHomes();
}

function openHome(home) {
  if (!home) return;
  api("homes/" + encodeURIComponent(home.id) + "/view", {}).catch(() => {});
  modal(
    "<small>" +
      esc(home.zone) +
      "</small><h2>" +
      esc(home.title) +
      "</h2><p>" +
      esc(home.operation) +
      " · " +
      money(home.price) +
      (home.operation === "Renta" ? " MXN al mes" : " MXN") +
      " · " +
      home.rooms +
      ' habitaciones</p><p>Fotografía ilustrativa. Consulta la disponibilidad con la inmobiliaria.</p><form id="contact"><label>Consulta a la inmobiliaria<textarea name="message" required maxlength="500" placeholder="¿Podemos agendar una visita?"></textarea></label><button>Enviar consulta</button></form>',
  );
  $("#contact").onsubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!me) return auth();
    if (me.role !== "Ciudadano") {
      $("#feedback").textContent =
        "Inicia sesión con un perfil de Ciudadano para enviar una consulta.";
      return;
    }
    try {
      const result = await api(
        "homes/" + encodeURIComponent(home.id) + "/contact",
        Object.fromEntries(new FormData(form)),
      );
      $("#feedback").textContent = result.message;
      form.reset();
    } catch (error) {
      report(error);
    }
  };
}

$("#homes").onclick = (event) => {
  const button = event.target.closest("[data-home]");
  if (button) openHome(homes.find((home) => home.id === button.dataset.home));
};
$("#houseCarousel").onclick = (event) => {
  const button = event.target.closest("[data-featured]");
  if (button)
    openHome(homes.find((home) => home.id === button.dataset.featured));
};
$("#housePrev").onclick = () =>
  $("#houseCarousel").scrollBy({ left: -340, behavior: "smooth" });
$("#houseNext").onclick = () =>
  $("#houseCarousel").scrollBy({ left: 340, behavior: "smooth" });
$("#filters").oninput = renderHomes;
$("#filters").onsubmit = (event) => event.preventDefault();

async function panel() {
  const result = await api("panel");
  inventory = result.homes;
  $("#inventory").innerHTML =
    inventory
      .map(
        (home) =>
          '<div class="row"><b>' +
          esc(home.title) +
          "</b> · " +
          (home.available ? "Disponible" : "Retirado") +
          ' <button data-edit="' +
          esc(home.id) +
          '">Editar</button></div>',
      )
      .join("") || "<p>Aún no publicas anuncios.</p>";
  $("#leads").innerHTML =
    result.leads
      .map(
        (lead) =>
          '<div class="row"><b>' +
          esc(lead.title) +
          "</b> · " +
          esc(lead.email) +
          "<p>" +
          esc(lead.message) +
          "</p>" +
          esc(lead.state) +
          (lead.state === "Nuevo"
            ? ' <button data-lead="' + esc(lead.id) + '">Marcar atendido</button>'
            : "") +
          "</div>",
      )
      .join("") || "<p>Las consultas de tus anuncios aparecerán aquí.</p>";
}

$("#inventory").onclick = (event) => {
  const button = event.target.closest("[data-edit]");
  const home = inventory.find((item) => item.id === button?.dataset.edit);
  if (!home) return;
  for (const field of [
    "id",
    "title",
    "zone",
    "kind",
    "operation",
    "price",
    "rooms",
    "available",
  ])
    $("#listing").elements[field].value =
      field === "available" ? (home.available ? "1" : "0") : home[field];
};
$("#listing").onsubmit = async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form));
  values.available = values.available === "1";
  try {
    await api("panel/home", values);
    form.reset();
    await panel();
    await catalog();
    note("Anuncio guardado.");
  } catch (error) {
    report(error);
  }
};
$("#listing").onreset = () => setTimeout(() => ($("#listing").elements.id.value = ""), 0);

$("#leads").onclick = async (event) => {
  const button = event.target.closest("[data-lead]");
  if (!button) return;
  try {
    await api("panel/lead/" + encodeURIComponent(button.dataset.lead), {});
    await panel();
  } catch (error) {
    report(error);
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
  if (role === "assistant") {
    for (const id of ids) {
      const home = homes.find((item) => item.id === id);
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

$("#chatForm").onsubmit = async (event) => {
  event.preventDefault();
  const input = $("#chatInput");
  const submit = event.currentTarget.querySelector("button");
  const message = input.value.trim();
  if (!message) return;
  appendChatMessage(message, "user");
  input.value = "";
  submit.disabled = true;
  input.disabled = true;
  appendChatMessage("Buscando en el catálogo…", "assistant");
  const loading = $("#chatMessages").lastElementChild;
  try {
    const result = await api("chat", { message });
    loading.remove();
    appendChatMessage(result.reply, "assistant", result.ids);
  } catch (error) {
    loading.remove();
    appendChatMessage(error.message, "assistant");
  } finally {
    submit.disabled = false;
    input.disabled = false;
    input.focus();
  }
};

async function verifyPaypal() {
  const banner = $("#paypalConnection");
  const button = $("#verifyPaypal");
  banner.className = "paypal-connection checking";
  $("#paypalConnectionTitle").textContent = "Verificando PayPal Sandbox…";
  $("#paypalConnectionMessage").textContent =
    "Comprobando la conexión segura con PayPal.";
  button.disabled = true;
  let connected = false;
  try {
    const status = await api("paypal/status");
    connected = status.connected;
    if (status.connected) {
      banner.className = "paypal-connection connected";
      $("#paypalConnectionTitle").textContent = "PayPal Sandbox conectado";
      $("#paypalConnectionMessage").textContent =
        "PayPal aceptó las credenciales del servidor. Es una conexión de prueba; no confirma pagos reales.";
    } else if (!status.configured) {
      banner.className = "paypal-connection disconnected";
      $("#paypalConnectionTitle").textContent =
        "PayPal Sandbox no está configurado";
      $("#paypalConnectionMessage").textContent =
        "Agrega PAYPAL_CLIENT_ID y PAYPAL_SECRET de Sandbox al entorno del servidor para verificar la conexión.";
    } else {
      banner.className = "paypal-connection error";
      $("#paypalConnectionTitle").textContent =
        "No se pudo confirmar PayPal Sandbox";
      $("#paypalConnectionMessage").textContent =
        status.message ||
        "Comprueba las credenciales de Sandbox y la conexión a internet del servidor.";
    }
  } catch (error) {
    banner.className = "paypal-connection error";
    $("#paypalConnectionTitle").textContent =
      "No se pudo verificar PayPal";
    $("#paypalConnectionMessage").textContent = error.message;
  } finally {
    button.disabled = false;
  }
  return connected;
}

$("#verifyPaypal").onclick = verifyPaypal;

function paymentMessage(message, isError = false) {
  const status = $("#paymentMessage");
  status.textContent = message;
  status.classList.toggle("error", isError);
}

function showPaymentResult(message, isError = false) {
  const result = $("#paymentResult");
  result.hidden = false;
  result.className = "payment-result" + (isError ? " error" : "");
  result.textContent = message;
  result.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function preparePaypalCheckout(connected) {
  const button = $("#startPaypalCheckout");
  if (!connected) {
    $("#paypalCheckoutLabel").textContent = "PayPal no disponible";
    paymentMessage("Verifica la conexión de Sandbox para habilitar el pago.", true);
    return;
  }
  try {
    const config = await api("paypal/checkout/config");
    if (!config.configured || !config.clientId)
      throw Error("Falta configurar PayPal Sandbox en el servidor.");
    button.disabled = false;
    $("#paypalCheckoutLabel").textContent = "Pagar con PayPal";
    paymentMessage(
      "Te enviaremos a PayPal Sandbox para autorizar el pago de prueba.",
    );
  } catch (error) {
    $("#paypalCheckoutLabel").textContent = "PayPal no disponible";
    paymentMessage(error.message, true);
  }
}

$("#startPaypalCheckout").onclick = async () => {
  const button = $("#startPaypalCheckout");
  button.disabled = true;
  paymentMessage("Creando una orden segura en PayPal Sandbox…");
  try {
    const order = await api("paypal/order", {});
    if (!order.approveUrl) throw Error("PayPal no devolvió el enlace de pago.");
    const approval = new URL(order.approveUrl);
    if (
      approval.protocol !== "https:" ||
      approval.hostname !== "www.sandbox.paypal.com"
    )
      throw Error("El enlace de aprobación de PayPal no es válido.");
    paymentMessage("Orden lista. Redirigiendo a PayPal Sandbox…");
    location.assign(approval.href);
  } catch (error) {
    paymentMessage(error.message, true);
    button.disabled = false;
  }
};

async function handlePaypalReturn() {
  const params = new URLSearchParams(location.search);
  const action = params.get("paypal");
  if (!["return", "cancel"].includes(action)) return;
  const orderId = params.get("token");
  history.replaceState(null, "", location.pathname + location.hash);
  if (!orderId) {
    showPaymentResult("PayPal no devolvió el número de la orden.", true);
    return;
  }
  if (action === "cancel") {
    try {
      await api("paypal/order/" + encodeURIComponent(orderId) + "/cancel", {});
    } catch (error) {
      paymentMessage(error.message, true);
    }
    showPaymentResult("Cancelaste el pago de prueba. No se realizó ningún cargo.");
    return;
  }

  const button = $("#startPaypalCheckout");
  button.disabled = true;
  paymentMessage("Confirmando el resultado del pago con PayPal…");
  try {
    const result = await api(
      "paypal/order/" + encodeURIComponent(orderId) + "/capture",
      {},
    );
    showPaymentResult(
      "¡Pago de prueba completado! PayPal confirmó $" +
        result.amount +
        " MXN. Captura: " +
        result.captureId +
        ".",
    );
    paymentMessage("Transacción confirmada en PayPal Sandbox.");
  } catch (error) {
    showPaymentResult(error.message, true);
    button.disabled = false;
  }
}

async function start() {
  if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("/sw.js").catch(report);
  ({ token: csrfToken } = await api("csrf"));
  await sessionState();
  await catalog();
  const connected = await verifyPaypal();
  await preparePaypalCheckout(connected);
  await handlePaypalReturn();
}

start().catch(report);
