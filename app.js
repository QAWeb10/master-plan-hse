const $ = (id) => document.getElementById(id),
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

const today = () => {
  let d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const diff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);

const seed = {
  companies: ["DHL", "P&G"],
  areas: [
    "Calidad",
    "Controles Internos",
    "CRyD",
    "Customizado",
    "Entrenamiento",
    "HSE",
    "Inventarios",
    "Mantenimiento",
    "OMS",
    "Operaciones",
    "PFCT Ops",
    "Proyectos",
    "RRHH",
    "Sistemas",
    "Caseta",
    "Ingeniería",
  ],
  processes: [
    "Incidente",
    "Auditoría 9 Pasos",
    "Recorrido GEMBA",
    "Análisis de Riesgo",
  ],
  people: [
    {
      name: "Octavio Alarcón",
      company: "DHL",
      area: "HSE",
      email: "alarcon.nopalo@dhl.com",
    },
  ],
  events: [],
  actions: [],
  seq: 0,
  eseq: 0,
};

let db = structuredClone(seed);
let page = "Máster Plan",
  filters = {};

const admin = () =>
  !currentUser().inactive &&
  ["Administrador", "Gestor HSE"].includes(currentUser().role);
const isOwner = () =>
  !currentUser().inactive && currentUser().role === "Administrador";

let revision = 0,
  saving = false;
async function save() {
  if (saving) {
    notify("Espera a que termine el guardado.");
    return;
  }
  migrateFolios();
  if (practice) {
    render();
    return;
  }
  saving = true;
  document.body.style.pointerEvents = "none";
  try {
    const { users, ...payload } = db;
    delete db._reason;
    const { data, error } = await sb.rpc("hse_save", {
      payload,
      expected: revision,
    });
    if (error) throw error;
    revision = data;
  } catch (e) {
    notify(
      "No se guardó: " +
        e.message +
        ". Se recargará la información del servidor.",
    );
    await loadState();
  } finally {
    saving = false;
    document.body.style.pointerEvents = "";
    render();
  }
}

function status(a) {
  return a.end
    ? "Cerrado"
    : a.due < today()
      ? "Retrasado"
      : a.validation === "partial"
        ? "Cierre parcial"
        : "En Proceso";
}

function statusControl(a) {
  const st = status(a);
  const color = a.end
    ? "closed"
    : st === "Retrasado"
      ? "late"
      : diff(a.due, today()) <= 3
        ? "soon"
        : "in-progress";
  const label =
    st === "Retrasado" && a.validation === "partial"
      ? "Parcial · Retrasado"
      : st;
  if (!admin()) return `<span class="pill ${color}">${label}</span>`;
  return `<select title="${label}" class="status-select pill ${color}" aria-label="Validar estatus ${esc(folio(a))}" onchange="changeValidation('${a.id}',this.value);this.selectedIndex=0"><option value="" selected>${label === "Parcial · Retrasado" ? "Parcial venc." : label}</option><option value="pending">Pendiente</option><option value="partial">Cierre parcial</option><option value="closed">Cierre</option></select>`;
}

async function changeValidation(id, value) {
  if (!admin() || !value) return;
  const a = db.actions.find((x) => x.id === id);
  if (!a) return;
  if (value === "closed" && !a.end) return finish(id);
  if (value === "closed") return;
  if (a.end && !db.people.some((p) => p.name === a.person && !p.inactive)) {
    render();
    return notify(
      "Reasigna la acción a un responsable activo antes de reabrir.",
    );
  }
  if (a.end && !(await confirmHse("¿Reabrir esta acción cerrada?"))) return;
  closeModal();
  openModal(
    `<h2>${value === "partial" ? "Validar cierre parcial" : "Confirmar pendiente"}</h2><form><p>${esc(a.plan)}</p>${value === "partial" ? "<p>Confirma que revisaste y aprobaste la evidencia parcial disponible en la carpeta compartida.</p>" : "<p>La acción seguirá abierta y conservará su fecha compromiso.</p>"}${text("reason", value === "partial" ? "Avance y trabajo pendiente" : "Motivo o comentario", "", value === "partial" || !!a.end)}${field("evidence", "Referencia de evidencia", "", "text", false)}${buttons("Confirmar")}</form>`,
    (d) => {
      if ((value === "partial" || a.end) && !d.reason.trim())
        return notify("Indica el motivo o avance.");
      recordHistory(
        a,
        "Validación de avance",
        [
          {
            label: "Validación",
            before: a.end ? "Cierre" : a.validation || "Pendiente",
            after: value === "partial" ? "Cierre parcial" : "Pendiente",
          },
          { label: "Fecha término", before: a.end, after: "" },
          { label: "Referencia", before: a.evidence, after: d.evidence },
        ],
        d.reason,
      );
      a.checked = false;
      a.validation = value;
      a.end = "";
      a.evidence = d.evidence;
      a.closeComment = "";
      closeModal();
      save();
    },
  );
}

let eventsById = new Map();
function ev(a) {
  return eventsById.get(a.event) || {};
}

function options(arr, v = "") {
  return arr
    .map((x) => `<option ${x === v ? "selected" : ""}>${esc(x)}</option>`)
    .join("");
}

function field(n, label, val = "", type = "text", required = true) {
  return `<label>${label}<input name="${n}" type="${type}" value="${esc(val)}" ${required ? "required" : ""}></label>`;
}

function sel(n, label, arr, v = "") {
  return `<label>${label}<select name="${n}" required><option value="">Seleccionar</option>${options(arr, v)}</select></label>`;
}

function text(n, label, v = "", req = true) {
  return `<label>${label}<textarea name="${n}" ${req ? "required" : ""}>${esc(v)}</textarea></label>`;
}

function openModal(html, fn) {
  $("modal").innerHTML = html;
  $("modal").showModal();
  $("modal").querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    if (!admin()) return;
    fn(Object.fromEntries(new FormData(e.target)), e.target);
  };
}

function closeModal() {
  $("modal").close();
}

function buttons(label = "Guardar") {
  return `<p><button class="primary">${label}</button> <button type="button" onclick="closeModal()">Cancelar</button></p>`;
}

function render() {
  ordenarCatalogos();
  renderProfile();
  $("global-cut").textContent = "Corte al " + formatDate(today());
  if (!admin() && page === "Administración") page = "Dashboard";
  $("nav").innerHTML = [
    "Dashboard",
    "Máster Plan",
    ...(admin() ? ["Administración"] : []),
  ]
    .map(
      (p) =>
        `<button class="${p === page ? "active" : ""}" aria-current="${p === page ? "page" : "false"}" onclick="page='${p}';render()">${uiIcon({ Dashboard: "dashboard", "Máster Plan": "actions", Administración: "settings" }[p])}<span>${p}</span></button>`,
    )
    .join("");
  if (page === "Dashboard") dashboard();
  else if (page === "Máster Plan") master();
  else catalogs();
}

const sb = supabase.createClient(
  "https://ockhsmzzokndlxgxkmab.supabase.co",
  "sb_publishable_EeMjOlVrs68u9A9LRWwssA_UWV5t6lr",
);
let currentUserId = null;
function currentUser() {
  return (
    db.users?.find((u) => u.id === currentUserId) || {
      inactive: true,
      role: "Visualizador",
    }
  );
}
function canManageUser(u) {
  return (
    admin() &&
    u &&
    u.id !== currentUserId &&
    u.role !== "Administrador" &&
    (isOwner() || u.role === "Visualizador")
  );
}
function generateHsePassword() {
  const words = [
    "Agua",
    "Aire",
    "Alba",
    "Alce",
    "Alma",
    "Alto",
    "Arco",
    "Arena",
    "Arte",
    "Atlas",
    "Avena",
    "Azul",
    "Balsa",
    "Barco",
    "Base",
    "Bisonte",
    "Boca",
    "Bosque",
    "Brisa",
    "Brote",
    "Bruno",
    "Burro",
    "Cable",
    "Cacao",
    "Caja",
    "Calma",
    "Campo",
    "Canal",
    "Canto",
    "Capa",
    "Carpa",
    "Carta",
    "Casa",
    "Cedro",
    "Cebra",
    "Cerro",
    "Cielo",
    "Cisne",
    "Claro",
    "Cobre",
    "Coco",
    "Colina",
    "Coral",
    "Corcho",
    "Costa",
    "Crema",
    "Cueva",
    "Dado",
    "Dalia",
    "Delta",
    "Duna",
    "Eco",
    "Eje",
    "Faro",
    "Fauna",
    "Feria",
    "Ficha",
    "Finca",
    "Flora",
    "Foca",
    "Fresa",
    "Fruta",
    "Fuego",
    "Gafas",
    "Gallo",
    "Gato",
    "Gema",
    "Globo",
    "Golfo",
    "Gota",
    "Grano",
    "Grillo",
    "Hada",
    "Heno",
    "Hielo",
    "Higo",
    "Hoja",
    "Horno",
    "Hotel",
    "Humo",
    "Isla",
    "Jade",
    "Jarra",
    "Joya",
    "Jugo",
    "Lago",
    "Lana",
    "Lata",
    "Laurel",
    "Lazo",
    "Leche",
    "Lente",
    "Lima",
    "Lince",
    "Lirio",
    "Lobo",
    "Loma",
    "Loro",
    "Loto",
    "Luna",
    "Madera",
    "Mago",
    "Maiz",
    "Malla",
    "Mango",
    "Mapa",
    "Marca",
    "Marea",
    "Marte",
    "Mate",
    "Menta",
    "Mesa",
    "Metro",
    "Miel",
    "Mirlo",
    "Mora",
    "Motor",
    "Muelle",
    "Muro",
    "Nacar",
    "Nardo",
    "Nata",
    "Nave",
    "Nido",
    "Nieve",
    "Nopal",
    "Norte",
    "Nube",
    "Oasis",
    "Ocre",
    "Olivo",
    "Onda",
    "Onza",
    "Orbe",
    "Oro",
    "Oso",
    "Ostra",
    "Otoño",
    "Pala",
    "Palma",
    "Panda",
    "Papel",
    "Parque",
    "Pasta",
    "Pato",
    "Pausa",
    "Pera",
    "Perla",
    "Piano",
    "Pico",
    "Piedra",
    "Pino",
    "Pista",
    "Plata",
    "Playa",
    "Pluma",
    "Polo",
    "Pomelo",
    "Prado",
    "Prisma",
    "Pulpo",
    "Puma",
    "Punto",
    "Queso",
    "Radio",
    "Rama",
    "Rana",
    "Rayo",
    "Red",
    "Reno",
    "Rima",
    "Rio",
    "Risa",
    "Roca",
    "Rosa",
    "Rubi",
    "Rueda",
    "Ruta",
    "Sable",
    "Saco",
    "Sal",
    "Salsa",
    "Salto",
    "Sauce",
    "Sello",
    "Selva",
    "Senda",
    "Seda",
    "Sierra",
    "Silo",
    "Sirena",
    "Sobre",
    "Sol",
    "Sombra",
    "Sopa",
    "Sur",
    "Tabla",
    "Tallo",
    "Tango",
    "Taza",
    "Tecla",
    "Tela",
    "Tema",
    "Templo",
    "Tigre",
    "Tinta",
    "Tiza",
    "Torre",
    "Trigo",
    "Trono",
    "Trueno",
    "Tubo",
    "Tulipan",
    "Tuna",
    "Uva",
    "Valle",
    "Vapor",
    "Vela",
    "Verde",
    "Viento",
    "Vino",
    "Viola",
    "Vista",
    "Yate",
    "Yema",
    "Yoga",
    "Zafiro",
    "Zorro",
  ];
  const pick = (n) => {
    const a = new Uint32Array(1),
      limit = 4294967296 - (4294967296 % n);
    do {
      crypto.getRandomValues(a);
    } while (a[0] >= limit);
    return a[0] % n;
  };
  let result;
  do {
    result =
      words[pick(words.length)] +
      "!" +
      words[pick(words.length)] +
      Array.from({ length: 5 }, () => "23456789"[pick(8)]).join("");
  } while (result.length < 12);
  return result;
}
const HSE_DOMAIN = "@masterplan-hse.example";
function shortUser(email) {
  return String(email || "")
    .toLowerCase()
    .endsWith(HSE_DOMAIN)
    ? email.slice(0, -HSE_DOMAIN.length)
    : email || "";
}
function loginEmail(value) {
  const v = String(value || "")
    .trim()
    .toLowerCase();
  return v.includes("@") ? v : v + HSE_DOMAIN;
}
function generic(n) {
  return (
    n
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, ".")
      .replace(/^\.|\.$/g, "") + HSE_DOMAIN
  );
}
function suggestUser(name) {
  const base = shortUser(generic(name));
  if (!base) return "";
  let v = base,
    i = 2;
  while (db.users.some((u) => u.email?.toLowerCase() === loginEmail(v)))
    v = base + "." + i++;
  return v;
}
async function manage(body) {
  if (practice) {
    if (!admin()) return;
    const { id, action, password, ...fields } = body;
    const u = db.users.find((x) => x.id === id);
    if (id && !canManageUser(u)) return;
    if (action === "toggle") u.inactive = fields.inactive;
    else if (isOwner() || fields.role === "Visualizador") {
      if (u) Object.assign(u, fields);
      else
        db.users.push({
          ...fields,
          id: crypto.randomUUID(),
          initials: fields.name[0],
        });
    }
    return;
  }
  const { data, error } = await sb.functions.invoke("hse-users", { body });
  if (error || data?.error) {
    let detail = data?.error;
    if (!detail && error?.context instanceof Response) {
      try {
        detail = (await error.context.json()).error;
      } catch {}
    }
    throw new Error(
      detail || error?.message || "La función no devolvió un resultado válido",
    );
  }
  return data;
}
async function refreshUsers() {
  if (practice) return;
  const { data, error } = await sb.from("hse_profiles").select("*");
  if (error) throw error;
  db.users = data.map((u) => ({
    ...u,
    initials: u.name
      .split(/\s+/)
      .slice(0, 2)
      .map((x) => x[0])
      .join("")
      .toUpperCase(),
    lastAccess: u.last_access,
  }));
}
function credentials(name, email, pw) {
  const value = `Máster Plan HS&E\nNombre: ${name}\nUsuario: ${shortUser(email)}\nContraseña: ${pw}\nAcceso: https://qaweb10.github.io/master-plan-hse/`;
  openModal(
    `<h2>Credenciales</h2><form><textarea readonly rows="5">${esc(value)}</textarea><button type="button" onclick="navigator.clipboard.writeText(this.previousElementSibling.value).then(()=>notify('Credenciales copiadas. Compártelas solo con el titular.')).catch(()=>notify('Selecciona y copia el texto manualmente'))">Copiar credenciales</button>${buttons("Cerrar")}</form>`,
    () => closeModal(),
  );
}
function userForm(id = null) {
  const u = db.users.find((x) => x.id === id);
  if (!admin() || (id && !canManageUser(u))) return;
  const roles = isOwner() ? ["Visualizador", "Gestor HSE"] : ["Visualizador"];
  openModal(
    `<h2>${u ? "Editar usuario" : "Nuevo usuario"}</h2><form>${field("name", "Nombre", u?.name || "")}${field("username", "Usuario de acceso", shortUser(u?.email))}${!u ? "<button type=\"button\" onclick=\"this.form.elements.namedItem('username').value=suggestUser(this.form.elements.namedItem('name').value)\">Generar usuario</button>" : ""}${field("notification_email", "Correo real de notificaciones", u?.notification_email || "", "email", false)}${sel("role", "Rol", roles, u?.role || "Visualizador")}${field("password", u ? "Nueva contraseña (opcional)" : "Contraseña", u ? "" : generateHsePassword(), "text", !u)}<button type="button" onclick="this.form.elements.namedItem('password').value=generateHsePassword()">Generar contraseña</button>${buttons()}</form>`,
    async (d, f) => {
      if (f.dataset.busy) return;
      const username = d.username.trim().toLowerCase();
      if (
        !/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/.test(username) &&
        !(u && username === u.email?.toLowerCase())
      )
        return notify(
          "Escribe un usuario válido, por ejemplo adrian.chao. No uses espacios ni acentos.",
        );
      d.email = loginEmail(username);
      if (
        db.users.some((x) => x.id !== id && x.email?.toLowerCase() === d.email)
      )
        return notify(
          "El usuario " + username + " ya existe. Elige otro nombre de acceso.",
        );
      delete d.username;
      if (d.password && d.password.length < 12)
        return notify(
          "La contraseña debe tener al menos 12 caracteres. Usa Generar contraseña o escribe una más larga.",
        );
      f.dataset.busy = "1";
      try {
        await manage({ ...d, id, action: u ? "edit" : "create" });
        await refreshUsers();
        closeModal();
        render();
        if (practice)
          notify(
            "Cuenta de simulación actualizada. No se generó un acceso real.",
          );
        else if (d.password) credentials(d.name, d.email, d.password);
        else notify("Se actualizó el perfil de " + d.name + ".");
      } catch (e) {
        notify(
          "No se pudo " +
            (u ? "actualizar" : "crear") +
            " la cuenta de " +
            d.name +
            ": " +
            e.message,
        );
      } finally {
        delete f.dataset.busy;
      }
    },
  );
  if (!u) {
    const form = $("modal").querySelector("form"),
      name = form.elements.namedItem("name"),
      username = form.elements.namedItem("username");
    let manual = false;
    username.addEventListener("input", () => {
      manual = !!username.value.trim();
    });
    name.addEventListener("input", () => {
      if (!manual) username.value = suggestUser(name.value);
    });
  }
}
async function toggleUser(id) {
  const u = db.users.find((x) => x.id === id);
  if (
    !canManageUser(u) ||
    !(await confirmHse(
      "¿" +
        (u.inactive ? "Reactivar" : "Desactivar") +
        " el acceso de " +
        u.name +
        "?",
    ))
  )
    return;
  try {
    await manage({ action: "toggle", id, inactive: !u.inactive });
    await refreshUsers();
    render();
  } catch (e) {
    notify(e.message);
  }
}
async function loadState() {
  const { data, error } = await sb
    .from("hse_state")
    .select("*")
    .eq("id", 1)
    .single();
  if (error) throw error;
  db = { ...structuredClone(seed), ...data.payload };
  revision = data.revision;
  migrateFolios();
  await refreshUsers();
}
async function start() {
  document.body.classList.remove("login-screen");
  const {
    data: { session },
  } = await sb.auth.getSession();
  if (!session) return login();
  currentUserId = session.user.id;
  await refreshUsers();
  const u = currentUser();
  if (u.inactive) {
    await sb.auth.signOut();
    login();
    return notify(
      "Tu cuenta está desactivada o sin perfil HS&E. Pide al administrador que revise tu acceso.",
    );
  }
  await loadState();
  await sb.rpc("hse_touch");
  $("account-name").textContent = u.name;
  $("account-avatar").textContent = u.initials;
  $("account-role").textContent = u.role.replace("HSE", "HS&E");
  document.querySelector(".workspace").hidden = false;
  document.querySelector(".global-hero").hidden = false;
  render();
}
function login() {
  document.body.classList.add("login-screen");
  document.querySelector(".workspace").hidden = true;
  document.querySelector(".global-hero").hidden = true;
  const m = $("modal");
  m.innerHTML = `<div class="login-layout"><div class="guardian"><b>SAFETY FIRST</b><div class="character"><img src="shero.png" alt="SHERO"><svg class="grip" viewBox="0 0 36 76" aria-hidden="true">
<defs><linearGradient id="leather" x1="0" y1="0" x2=".15" y2="1"><stop stop-color="#777884"/><stop offset=".28" stop-color="#444550"/><stop offset=".75" stop-color="#26252e"/><stop offset="1" stop-color="#111016"/></linearGradient>
<g id="finger"><path d="M2 12Q2 4 10 3L22 2C34 1 35 17 24 18L11 19Q2 19 2 12Z" stroke="#17141a" stroke-width="2" fill="url(#leather)"/><path d="M8 7Q12 5 23 5" stroke="white" stroke-opacity=".28" stroke-linecap="round" fill="none" stroke-width="1.4"/></g></defs>
<use href="#finger" transform="translate(1 0) rotate(-8 12 12)"/><use href="#finger" transform="translate(0 16) scale(1.09 1)"/><use href="#finger" transform="translate(0 32) rotate(5 10 10)"/><use href="#finger" transform="translate(1 48) rotate(12 10 10) scale(.84 .94)"/></svg></div></div><div class="crystal"><div class="glass-heading"><div class="login-brand" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3 27 7v9c0 6-5 10-11 13C10 26 5 22 5 16V7z"/><path d="m10 16 4 4 8-9"/></svg></div><span class="login-kicker">SEGURIDAD · SALUD · MEDIO AMBIENTE</span></div><h2>Máster Plan HS&E</h2><p class="login-sub">Control de compromisos y seguimiento de acciones</p><form><label for="hse-login-email">Usuario</label><div class="glass-input"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg><input id="hse-login-email" name="email" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Ej. felix.montoya" required></div><label for="hse-login-password">Contraseña</label><div class="glass-input"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg><input id="hse-login-password" name="password" type="password" autocomplete="current-password" placeholder="Tu contraseña" required><button type="button" class="glass-toggle" aria-label="Mostrar contraseña" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg></button></div><button class="primary" type="submit">Ingresar</button></form><div class="glass-credit">Diseño y desarrollo · Félix Montoya</div></div></div>`;
  if (!m.open) m.showModal();
  m.oncancel = (e) => e.preventDefault();
  const toggle = m.querySelector(".glass-toggle"),
    pass = m.querySelector("[name=password]");
  toggle.onclick = () => {
    const visible = pass.type === "password";
    pass.type = visible ? "text" : "password";
    toggle.setAttribute("aria-pressed", String(visible));
    toggle.setAttribute(
      "aria-label",
      visible ? "Ocultar contraseña" : "Mostrar contraseña",
    );
  };
  m.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target)),
      button = e.target.querySelector("[type=submit]");
    button.disabled = true;
    button.textContent = "Verificando acceso…";
    try {
      const { error } = await sb.auth.signInWithPassword({
        ...d,
        email: loginEmail(d.email),
      });
      if (error) {
        notify(
          error.message.includes("Invalid login")
            ? "Revisa tu usuario y contraseña. Los datos no coinciden."
            : "No se pudo iniciar sesión. " + error.message,
        );
        return;
      }
      m.oncancel = null;
      m.close();
      m.replaceChildren();
      await start();
    } catch (err) {
      fatal(err);
    } finally {
      button.disabled = false;
      button.textContent = "Ingresar";
    }
  };
}
async function logout() {
  await sb.auth.signOut();
  location.reload();
}
function fatal(e) {
  login();
  notify("No se pudo consultar la sesión de HS&E. " + e.message);
}
function userRows() {
  return db.users
    .map(
      (u) =>
        `<tr><td><div class="user-identity"><span class="user-initials">${esc(u.initials)}</span><strong>${esc(u.name)}</strong></div></td><td>${esc(shortUser(u.email) || "Sin registrar")}</td><td>${esc(u.notification_email || "Sin registrar")}</td><td>${esc(u.role.replace("HSE", "HS&E"))}</td><td><span class="pill ${u.inactive ? "" : "closed"}">${u.inactive ? "Inactivo" : "Activo"}</span></td><td>${u.lastAccess ? esc(new Date(u.lastAccess).toLocaleString("es-MX")) : "Sin acceso registrado"}</td><td><div class="row-tools">${canManageUser(u) ? `<button onclick="userForm('${u.id}')">Editar</button><button onclick="toggleUser('${u.id}')">${u.inactive ? "Reactivar" : "Desactivar"}</button>` : "—"}</div></td></tr>`,
    )
    .join("");
}

let dashCompany = "",
  dashProcess = "";
function uiIcon(name) {
  const paths = {
    dashboard: '<path d="M4 19.5h16M6 15v-4m6 4V4m6 11V8" stroke-width="2.7"/>',
    settings:
      '<path d="M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10"/><g fill="currentColor"><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/></g>',
    findings:
      '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h4"/>',
    actions:
      '<rect x="4.5" y="4" width="15" height="17" rx="2.5"/><rect x="8" y="2" width="8" height="4" rx="1.5" fill="currentColor"/><path d="m8.5 13 2.5 2.5 5-5"/>',
    closed: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    pending: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    late: '<path d="M12 3 2 20h20L12 3zM12 9v4M12 16v1"/>',
    soon: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M12 13v4l3 1"/>',
    trend: '<path d="M3 3v18h18M6 16l5-5 4 3 6-8M16 6h5v5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',

    reset: '<path d="M3 11a9 9 0 1 1 3 7M3 5v6h6"/>',
    search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
    pencil: '<path d="m15 5 4 4M4 20l4-1L20 7l-4-4L4 15z"/>',
    history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7"/>',
    upload: '<path d="M12 15V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  };
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[name] || ""}</svg>`;
}

function dashboard() {
  const corte = periodo.tipo === "corte",
    fecha = corte ? periodo.hasta : today();
  const a = accionesPeriodo().filter(
    (x) =>
      (!dashCompany || x.company === dashCompany) &&
      (!dashProcess || ev(x).process === dashProcess),
  );
  const colors = ["#16836b", "#397bc1", "#e4aa36", "#c84953"];
  const labels = ["Cerradas", "En proceso", "Por vencer", "Retrasadas"];
  const bucket = (x) =>
    x.end ? 0 : x.due < fecha ? 3 : diff(x.due, fecha) <= 3 ? 2 : 1;
  const counts = (rows) =>
    labels.map((_, i) => rows.filter((x) => bucket(x) === i).length);
  const [c, open, soon, late] = counts(a),
    n = a.length,
    pct = n ? Math.round((c / n) * 100) : 0;
  const ontime = a.filter((x) => x.end && x.end <= x.due).length;
  const metrics = [
    [
      "Hallazgos",
      new Set(a.map((x) => x.event)).size,
      "Hallazgos con acciones",
      "findings",
      "#397bc1",
    ],
    ["Acciones", n, "Compromisos registrados", "actions", "#397bc1"],
    ["Cerradas", c, "Acciones terminadas", "closed", colors[0]],
    ["Pendientes", n - c, "Incluye vencidas", "pending", colors[1]],
    ["Retrasadas", late, "Requieren atención", "late", colors[3]],
    ["Por vencer", soon, "Próximos 3 días", "soon", colors[2]],
    [
      "Cierre en plazo",
      c ? Math.round((ontime / c) * 100) + "%" : "—",
      `${ontime} de ${c} cierres`,
      "trend",
      colors[0],
    ],
  ];
  function stack(rows) {
    return `<div class="exec-stack">${counts(rows)
      .map(
        (v, i) =>
          `<i title="${labels[i]}: ${v}" style="width:${rows.length ? (100 * v) / rows.length : 0}%;background:${colors[i]}"></i>`,
      )
      .join("")}</div>`;
  }
  function breakdown(title, get, order) {
    const names = order
      ? order.filter((k) => a.some((x) => get(x) === k))
      : [...new Set(a.map(get).filter(Boolean))];
    return `<section class="exec-panel"><h3>${title}</h3><div class="exec-breakdown">${
      names
        .map((name) => {
          const rows = a.filter((x) => get(x) === name),
            v = counts(rows);
          return `<div class="exec-group"><div><b>${esc(name)}</b><strong>${Math.round((v[0] / rows.length) * 100)}%</strong></div>${stack(rows)}<small>${v[0]} de ${rows.length} cerradas · ${v[3]} retrasadas</small></div>`;
        })
        .join("") || '<p class="muted">Sin acciones registradas</p>'
    }</div></section>`;
  }
  let cursor = 0;
  const gradient = counts(a)
    .map((v, i) => {
      const start = cursor;
      cursor += n ? (100 * v) / n : 0;
      return `${colors[i]} ${start}% ${cursor}%`;
    })
    .join(",");
  const urgent = a
    .filter((x) => bucket(x) >= 2)
    .sort((x, y) => x.due.localeCompare(y.due));
  grupos = [
    a,
    a,
    a.filter((x) => x.end),
    a.filter((x) => !x.end),
    a.filter((x) => bucket(x) === 3),
    a.filter((x) => bucket(x) === 2),
    a.filter((x) => x.end && x.end <= x.due),
  ].map((list, i) => [
    metrics[i][0] + (corte ? " al corte · detalle actual" : ""),
    list,
  ]);
  $("view").innerHTML =
    `<div class="exec-dashboard"><div class="exec-toolbar"><div class="exec-title"><h2>Resumen ejecutivo</h2></div>
    <div class="exec-filters">${controlPeriodo()}<label>Compañía <select onchange="dashCompany=this.value;dashboard()"><option value="">Todas</option>${options(db.companies, dashCompany)}</select></label><label>Proceso <select onchange="dashProcess=this.value;dashboard()"><option value="">Todos</option>${options(db.processes, dashProcess)}</select></label><button onclick="dashCompany='';dashProcess='';elegirPeriodo('todo')" aria-label="Restablecer filtros" title="Restablecer filtros">${uiIcon("reset")}</button></div></div>
${periodo.hasta ? `<div class="periodNote">${corte ? "Corte estimado al " + formatDate(fecha) + " · Registros vigentes y cambios disponibles. El detalle abre los datos actuales." : "Fecha del hallazgo · " + formatDate(periodo.desde) + " – " + formatDate(periodo.hasta)} <button onclick="elegirPeriodo('${corte ? "corte" : "rango"}')">Editar fechas</button></div>` : ""}
 <div class="exec-metrics">${metrics.map(([k, v, sub, icon, color], i) => `<div class="exec-kpi" role="button" tabindex="0" onclick="desglose(${i})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" style="--accent:${color}"><div><span>${k}</span><i>${uiIcon(icon)}</i></div><strong>${v}</strong><small>${sub}</small></div>`).join("")}</div>
${seguimiento(a, bucket, fecha)}<div class="exec-main"><div class="exec-summary-row"><section class="exec-panel exec-overview"><h3>Avance global <small>Acciones por estado</small></h3><div class="exec-ring-layout"><div class="exec-ring" style="background:${n ? "conic-gradient(" + gradient + ")" : "#e4eaf1"}"><div><strong>${n ? pct + "%" : "—"}</strong><small>Avance de cierre</small></div></div><div class="exec-legend">${counts(
      a,
    )
      .map(
        (v, i) =>
          `<div><i style="background:${colors[i]}"></i><span>${labels[i]}</span><b>${v}</b><small>${n ? Math.round((v / n) * 100) : 0}%</small></div>`,
      )
      .join(
        "",
      )}</div></div><div class="exec-note">${n - c} acciones abiertas · ${late + soon} requieren atención inmediata</div></section><section class="exec-panel exec-critical"><h3>Prioridad por criticidad <small>Acciones abiertas</small></h3>${[
      "Crítica",
      "Mayor",
      "Menor",
      "Observación",
    ]
      .map((k) => {
        const rows = a.filter((x) => ev(x).critical === k && !x.end),
          v = counts(rows);
        return `<div class="exec-risk"><b>${k}</b><strong>${rows.length}</strong><span>${v[3]} vencidas</span>${stack(rows)}</div>`;
      })
      .join(
        "",
      )}</section>${breakdown("Avance por proceso", (x) => ev(x).process, db.processes)}</div>
    <div class="exec-work-row"><section class="exec-panel exec-urgent"><h3>Agenda de atención <small>${urgent.length} acciones · vencidas y próximos 3 días</small></h3><div class="scroll"><table><thead><tr><th>Folio</th><th>Acción</th><th>Responsable</th><th>Fecha límite</th><th>Prioridad</th><th></th></tr></thead><tbody>${
      urgent
        .map((x) => {
          const d = diff(x.due, fecha);
          return `<tr><td>${esc(folio(x))}</td><td>${esc(x.plan)}</td><td>${esc(x.person)}</td><td>${formatDate(x.due)}</td><td><span class="exec-due ${d < 0 ? "late" : "soon"}">${d < 0 ? Math.abs(d) + " d de retraso" : d === 0 ? "Vence hoy" : "En " + d + " d"}</span></td><td>${corte ? "" : statusControl(x) + actionOptions(x)}</td></tr>`;
        })
        .join("") ||
      '<tr><td colspan="6" class="muted">Sin acciones que requieran atención.</td></tr>'
    }</tbody></table></div></section><div class="exec-dimensions">${breakdown("Por compañía", (x) => x.company)}${breakdown("Por área", (x) => x.area)}${breakdown("Por responsable", (x) => x.person)}</div></div></div></div>`;
}

function formatDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || "")
    ? value.split("-").reverse().join("/")
    : esc(value || "—");
}

function folio(a) {
  return a.displayFolio || a.id;
}

const defaultPrefixes = new Map([
  ["Incidente", "INC"],
  ["Auditoría 9 Pasos", "A9P"],
  ["Recorrido GEMBA", "GEM"],
  ["Análisis de Riesgo", "ADR"],
]);

function processPrefix(name) {
  return Object.hasOwn(db.prefixes, name) ? db.prefixes[name] : "";
}

function initializePrefixes() {
  db.prefixes = Object.assign(Object.create(null), db.prefixes || {});
  for (const name of db.processes) {
    if (processPrefix(name)) continue;
    const used = new Set(Object.values(db.prefixes));
    let prefix = defaultPrefixes.get(name);
    if (!prefix || used.has(prefix)) {
      let n = 1;
      do {
        prefix = "P" + String(n++).padStart(3, "0");
      } while (used.has(prefix));
    }
    db.prefixes[name] = prefix;
  }
}

function migrateFolios() {
  initializePrefixes();
  eventsById = new Map(db.events.map((e) => [e.id, e]));
  db.eseq = Math.max(
    db.eseq || 0,
    ...db.events.map((e) => Number(e.id.split("-").pop()) || 0),
  );
  db.seq = Math.max(
    db.seq || 0,
    ...db.actions.map((a) => Number(a.id.split("-").pop()) || 0),
  );
  const counters = new Map(),
    byEvent = new Map();
  for (const a of db.actions) {
    if (!byEvent.has(a.event)) byEvent.set(a.event, []);
    byEvent.get(a.event).push(a);
  }
  for (const event of db.events) {
    const number = (counters.get(event.process) || 0) + 1;
    counters.set(event.process, number);
    event.displayFolio =
      processPrefix(event.process) + "-" + String(number).padStart(4, "0");
    const actions = byEvent.get(event.id) || [];
    actions.forEach((action, position) => {
      action.displayFolio =
        event.displayFolio + "-" + String(position + 1).padStart(2, "0");
    });
  }
}

function master() {
  $("view").innerHTML = `
        <div class="page-heading master-heading"><div>
        <h2>Máster Plan</h2></div><div class="master-tools">
        ${admin() ? `<button class="primary tool-button" onclick="newEvent()">${uiIcon("plus")} Nuevo hallazgo</button>` : ""}</div></div>
        <section class="register">
            <div class="sheetBar" hidden><div id="chips"></div><button id="clearFilters" onclick="filters={};master()">${uiIcon("reset")} Limpiar filtros</button></div>
<div id="rows"></div>
        </section>`;
  rows();
}

function actionRow(a) {
  const e = ev(a),
    st = status(a);
  return `<tr class="action-row">
        <td class="folio" title="${esc(a.source || folio(a))}"><span class="relation-mark" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2v6a3 3 0 0 0 3 3h5"/><path d="m9 8 3 3-3 3"/></svg></span> ${esc(folio(a))}</td><td>${esc(a.company)}</td><td class="process-cell context-cell">${esc(e.process)}</td>
        <td class="long finding-description context-cell">${esc(e.description)}</td><td class="context-cell"><span class="critical ${e.critical === "Crítica" ? "late" : ""}">${esc(e.critical)}</span></td>
        <td class="long action-plan">${esc(a.plan)}</td><td>${esc(a.area)}</td><td class="action-owner">${esc(a.person)}</td>
        <td class="date">${formatDate(a.start)}</td><td class="date action-due">${formatDate(a.due)}</td><td class="date">${formatDate(a.end)}</td>
        <td>${statusControl(a)}</td>
        <td class="long">${esc(a.comments || "—")}</td><td>${actionOptions(a)}</td></tr>`;
}

function orderedActions(actions) {
  return [...actions].sort((a, b) =>
    folio(a).localeCompare(folio(b), "es", { numeric: true }),
  );
}

const expandedFindings = new Set();

function toggleFinding(id) {
  if (expandedFindings.has(id)) {
    expandedFindings.delete(id);
  } else {
    expandedFindings.add(id);
  }
  rows();
  document.getElementById("toggle-" + id)?.focus({ preventScroll: true });
}

function expandVisibleFindings(expand) {
  for (const action of filtered()) {
    if (expand) expandedFindings.add(action.event);
    else expandedFindings.delete(action.event);
  }
  rows();
}

function rows() {
  showFilters();
  const scrollTop = $("rows").querySelector(".master-scroll")?.scrollTop || 0;
  const scrollLeft = $("rows").querySelector(".master-scroll")?.scrollLeft || 0;
  const actions = orderedActions(filtered());
  const events = new Set(actions.map((a) => a.event));
  let previous = null;
  let previousProcess = null;
  const counts = new Map(),
    visible = new Map(),
    total = new Map();
  for (const a of db.actions) total.set(a.event, (total.get(a.event) || 0) + 1);
  for (const a of actions) {
    if (!visible.has(a.event)) visible.set(a.event, []);
    visible.get(a.event).push(a);
    const name = ev(a).process;
    if (!counts.has(name)) counts.set(name, { events: new Set(), actions: 0 });
    counts.get(name).events.add(a.event);
    counts.get(name).actions++;
  }
  const content = actions
    .map((a) => {
      const first = a.event !== previous;
      previous = a.event;
      const e = ev(a);
      let heading = "";
      if (e.process !== previousProcess) {
        const c = counts.get(e.process);
        heading += `<tr class="process-heading"><td colspan="14"><div class="hierarchy-label"><span class="process-prefix">${esc(processPrefix(e.process))}</span><strong>${esc(e.process)}</strong><small>${c.events.size} ${c.events.size === 1 ? "hallazgo" : "hallazgos"} · ${c.actions} ${c.actions === 1 ? "acción" : "acciones"}</small></div></td></tr>`;
        previousProcess = e.process;
      }
      if (first) {
        const matching = visible.get(a.event);

        const open = expandedFindings.has(a.event);
        const closed = matching.filter((x) => status(x) === "Cerrado").length;
        const late = matching.filter((x) => status(x) === "Retrasado").length;
        const pending = matching.length - closed - late;
        heading += `<tr class="finding-heading"><td colspan="14"><div class="hierarchy-label"><button id="toggle-${esc(a.event)}" class="finding-toggle" aria-expanded="${open}" onclick="toggleFinding('${a.event}')" title="${open ? "Contraer" : "Expandir"} acciones"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg><span>${esc(e.displayFolio || e.id)}</span></button><strong>${esc(e.description)} ${e.antecedente ? `<small>Reincidencia de ${esc(eventsById.get(e.antecedente)?.displayFolio || e.antecedente)}</small>` : ""} ${e.source ? `<small> · Origen ${esc(e.source)}</small>` : ""}</strong><div class="finding-summary" ${open ? "hidden" : ""}><small>${esc(e.critical)} · ${matching.length}/${total.get(a.event)} acciones</small><span class="summary-status closed" title="Cerradas">${closed} cerr.</span><span class="summary-status in-progress" title="En proceso">${pending} proc.</span><span class="summary-status late" title="Retrasadas">${late} retr.</span></div>${admin() ? ` <div class="finding-tools"><button type="button" class="related-button" title="Agregar acción" aria-label="Agregar acción al hallazgo ${esc(e.displayFolio || e.id)}" onclick="newAction('${a.event}')">${uiIcon("plus")}</button><button type="button" class="finding-delete" title="Eliminar hallazgo" aria-label="Eliminar hallazgo ${esc(e.displayFolio || e.id)}" onclick="deleteEvent('${a.event}')">${uiIcon("trash")}</button></div>` : ""}</div></td></tr>`;
      }
      return heading + (expandedFindings.has(a.event) ? actionRow(a) : "");
    })
    .join("");
  $("rows").innerHTML =
    `<div class="result-count">${actions.length} ${actions.length === 1 ? "acción" : "acciones"} · ${events.size} ${events.size === 1 ? "hallazgo" : "hallazgos"} <div class="finding-controls"><button type="button" onclick="expandVisibleFindings(true)">Expandir todos</button><button type="button" onclick="expandVisibleFindings(false)">Contraer todos</button><button class="tool-button export-button" onclick="exportCSV()">${uiIcon("download")} Exportar CSV</button></div></div>
        <div class="scroll master-scroll"><table class="master-table"><colgroup>${[7.6, 6, 6.5, 10, 6, 10, 5, 7, 6, 6.5, 6, 9, 8, 6.4].map((n) => `<col style="width:${n}%">`).join("")}</colgroup><thead><tr>${[...encabezados, "Opciones"].map(sheetHeader).join("")}</tr></thead><tbody>${content || '<tr><td colspan="14" class="empty">No hay registros para mostrar.</td></tr>'}</tbody></table></div>`;
  const scroll = $("rows").querySelector(".master-scroll");
  scroll
    .querySelectorAll(".action-row")
    .forEach((row) =>
      [...row.cells].forEach(
        (td, i) => (td.dataset.title = encabezados[i] || "Opciones"),
      ),
    );
  scroll.scrollTop = scrollTop;
  scroll.scrollLeft = scrollLeft;
}

function newEvent() {
  if (!admin()) return;
  capture(null);
}

function capture(eventId, draft = {}) {
  if (!admin()) return;
  const existing = db.events.find((e) => e.id === eventId);
  const pending = draft.actions || [{}];
  openModal(
    `<h2>${existing ? "Agregar acción relacionada" : "Nuevo hallazgo HSE"}</h2><form>
        ${existing ? `<p><b>${esc(existing.displayFolio || existing.id)}</b> · ${esc(existing.description)}</p>` : `<div class="grid">${sel("process", "Proceso", db.processes, draft.process)}${sel("critical", "Criticidad", ["Crítica", "Mayor", "Menor", "Observación"], draft.critical)}${field("date", "Fecha del hallazgo", draft.date || today(), "date")}</div>${text("description", "Descripción del hallazgo", draft.description || "")}<label>Reincidencia de otro hallazgo (opcional)<select name="antecedente"><option value="">Sin antecedente</option>${db.events.map((e) => `<option value="${esc(e.id)}" ${draft.antecedente === e.id ? "selected" : ""}>${esc(e.displayFolio + " · " + e.description)}</option>`).join("")}</select></label>`}
        <div id="actionFields"></div>
        <button type="button" id="moreAction">Agregar otra acción</button>
        ${buttons("Guardar registro")}</form>`,
    (_, form) => {
      const actions = collect();
      if (
        actions.some(
          (a) =>
            !a.plan.trim() ||
            a.due < a.start ||
            !db.people.some(
              (p) =>
                !p.inactive &&
                p.name === a.person &&
                p.company === a.company &&
                p.area === a.area,
            ),
        )
      )
        return notify("Revisa las acciones, responsables y fechas.");
      const id = existing
        ? existing.id
        : "HSE-" + String(++db.eseq).padStart(5, "0");
      if (!existing) db.events.push({ id, ...headerData() });
      for (const a of actions)
        db.actions.push({
          ...a,
          id: "AC-" + String(++db.seq).padStart(5, "0"),
          event: id,
          original: a.due,
          end: "",
          history: [
            {
              type: "Creación de acción",
              role: currentUser().name + " · " + currentUser().role,
              timestamp: new Date().toISOString(),
            },
          ],
        });
      closeModal();
      save();
    },
  );
  const form = $("modal").querySelector("form");
  function headerData() {
    return Object.fromEntries(
      ["process", "critical", "date", "description", "antecedente"]
        .filter((k) => form.elements.namedItem(k))
        .map((k) => [k, form.elements.namedItem(k).value]),
    );
  }
  function collect() {
    return [...$("actionFields").children].map((block) =>
      Object.fromEntries(
        [...block.querySelectorAll("[data-field]")].map((el) => [
          el.dataset.field,
          el.value,
        ]),
      ),
    );
  }
  function append(a = {}) {
    const block = document.createElement("section");
    block.className = "capture-action";
    block.innerHTML = `<h3>Plan de acción</h3>${text("plan", "Acción requerida", a.plan || "")}<div class="grid">${sel("company", "Compañía", db.companies, a.company || "DHL")}${sel("area", "Área", db.areas, a.area || "HSE")}${sel("person", "Responsable", [])}${field("start", "Fecha inicio", a.start || today(), "date")}${field("due", "Fecha compromiso", a.due || "", "date")}</div>${text("comments", "Comentarios", a.comments || "", false)}<div class="inline-tools"><button type="button" class="quick">Agregar responsable</button><button type="button" class="remove danger">Quitar acción</button></div>`;
    for (const el of block.querySelectorAll("[name]")) {
      el.dataset.field = el.name;
      el.removeAttribute("name");
    }
    const get = (k) => block.querySelector(`[data-field="${k}"]`);
    function sync(preferred = "") {
      const matches = db.people.filter(
        (p) =>
          !p.inactive &&
          p.company === get("company").value &&
          p.area === get("area").value,
      );
      get("person").innerHTML =
        '<option value="">Seleccionar</option>' +
        options(
          matches.map((p) => p.name),
          preferred || (matches.length === 1 ? matches[0].name : ""),
        );
    }
    get("company").onchange = () => sync();
    get("area").onchange = () => sync();
    sync(a.person);
    block.querySelector(".remove").onclick = () => {
      if ($("actionFields").children.length > 1) block.remove();
      else notify("Debe existir al menos una acción.");
    };
    block.querySelector(".quick").onclick = () => {
      const actions = collect(),
        header = headerData(),
        index = [...$("actionFields").children].indexOf(block);
      closeModal();
      personForm(
        null,
        (person) => {
          actions[index] = {
            ...actions[index],
            company: person.company,
            area: person.area,
            person: person.name,
          };
          capture(eventId, { ...header, actions });
        },
        () => capture(eventId, { ...header, actions }),
        actions[index],
      );
    };
    $("actionFields").append(block);
  }
  pending.forEach(append);
  $("moreAction").onclick = () => append();
}

function newAction(id) {
  capture(id);
}

function actionOptions(a) {
  const id = a.id;
  const iconButton = (icon, label, handler) =>
    `<button type="button" class="row-icon ${icon}" title="${label}" aria-label="${label} ${esc(folio(a))}" onclick="${handler}('${id}')">${uiIcon(icon)}</button>`;
  return `<div class="action-options compact-action-options">${admin() ? iconButton("pencil", "Editar", "edit") : ""}${iconButton("history", "Historial", "historyView")}${admin() ? iconButton("trash", "Eliminar", "deleteAction") : ""}</div>`;
}

function recordHistory(a, type, changes, reason = "") {
  if (!Array.isArray(a.history)) a.history = [];
  a.history.push({
    timestamp: new Date().toISOString(),
    role: currentUser().name + " · " + currentUser().role,
    type,
    changes,
    reason,
  });
}

function historyView(id) {
  const a = db.actions.find((x) => x.id === id);
  if (!a) return;
  const entries = (a.history || [])
    .slice()
    .reverse()
    .map((h) => {
      if (typeof h === "string")
        return `<article class="history-entry"><p>${esc(h)}</p><small>Registro anterior · usuario y hora no disponibles</small></article>`;
      return `<article class="history-entry"><strong>${esc(h.type)}</strong><small>${esc(new Date(h.timestamp).toLocaleString("es-MX"))} · ${esc(h.role)}</small>
            ${(h.changes || []).map((c) => `<p><b>${esc({ company: "Compañía", person: "Responsable", area: "Área", start: "Inicio", due: "Compromiso", plan: "Acción", comments: "Comentarios" }[c.label] || c.label)}</b>: ${esc(c.before || "—")} → ${esc(c.after || "—")}</p>`).join("")}
            ${h.reason ? `<p><b>Justificación:</b> ${esc(h.reason)}</p>` : ""}</article>`;
    })
    .join("");
  closeModal();
  $("modal").innerHTML = `<h2>Historial · ${esc(folio(a))}</h2>
        ${resumenHistorial(a)}<div class="history-dates"><p><b>Compromiso original:</b> ${esc(formatDate(a.original || a.due))}</p><p><b>Compromiso actual:</b> ${esc(formatDate(a.due))}</p></div>
        ${a.validation === "partial" ? `<p><b>Validación:</b> Cierre parcial · ${esc(a.evidence || "Sin enlace")}</p>` : ""}
        ${a.end ? `<p><b>Fecha de cierre:</b> ${esc(formatDate(a.end))}</p>${a.checked ? "<p>Evidencia revisada y cumplimiento confirmado.</p>" : ""}${a.evidence ? `<p>${esc(a.evidence)}</p>` : ""}` : ""}
        <div class="history-list">${entries || "<p>Sin movimientos registrados.</p>"}</div>
        <p><button onclick="closeModal()">Cerrar</button></p>`;
  $("modal").showModal();
}

function edit(id) {
  if (!admin()) return;
  const a = db.actions.find((x) => x.id === id);
  if (!a) return;
  const e = ev(a);
  closeModal();
  openModal(
    `<h2>Editar · ${esc(folio(a))}</h2><form><div class="grid">${sel("company", "Compañía", db.companies, a.company)}${sel("area", "Área", db.areas, a.area)}${sel("person", "Responsable", [a.person], a.person)}${field("start", "Fecha inicio", a.start, "date")}${field("due", "Fecha compromiso", a.due, "date")}</div>${campoAntecedente(e)}${text("plan", "Plan de acción", a.plan)}${text("comments", "Comentarios", a.comments, false)}${text("reason", "Justificación si cambia el compromiso", "", false)}${buttons()}</form>`,
    (d) => {
      if (!d.plan.trim() || d.due < d.start || (a.end && d.start > a.end))
        return notify("Revisa las fechas y el plan.");
      if (d.due !== a.due && !d.reason.trim())
        return notify("Justifica el cambio de compromiso.");
      if (
        !db.people.some(
          (p) =>
            !p.inactive &&
            p.name === d.person &&
            p.company === d.company &&
            p.area === d.area,
        ) &&
        !(d.person === a.person && d.company === a.company && d.area === a.area)
      )
        return notify("Selecciona un responsable válido.");
      if ((e.antecedente || "") !== d.antecedente) {
        for (const x of db.actions.filter((x) => x.event === a.event))
          recordHistory(x, "Reincidencia", [
            {
              label: "Antecedente",
              before: e.antecedente,
              after: d.antecedente,
            },
          ]);
        e.antecedente = d.antecedente;
      }
      const fields = [
        ["company", "Compañía"],
        ["area", "Área"],
        ["person", "Responsable"],
        ["start", "Fecha inicio"],
        ["due", "Fecha compromiso"],
        ["plan", "Plan de acción"],
        ["comments", "Comentarios"],
      ];
      const changes = fields
        .filter(([k]) => (a[k] || "") !== d[k])
        .map(([k, label]) => ({ label, before: a[k], after: d[k] }));
      if (changes.length)
        recordHistory(
          a,
          d.due !== a.due ? "Reprogramación y edición" : "Actualización",
          changes,
          d.reason,
        );
      for (const [k] of fields) a[k] = d[k];
      closeModal();
      save();
    },
  );
  const form = $("modal").querySelector("form");
  const sync = () => {
    const names = db.people
      .filter(
        (p) =>
          !p.inactive &&
          p.company === form.elements.company.value &&
          p.area === form.elements.area.value,
      )
      .map((p) => p.name);
    if (
      form.elements.company.value === a.company &&
      form.elements.area.value === a.area &&
      !names.includes(a.person)
    )
      names.push(a.person);
    const previous = form.elements.person.value;
    form.elements.person.innerHTML =
      '<option value="">Seleccionar</option>' +
      options(
        names.sort(ordenar),
        names.includes(previous)
          ? previous
          : names.length === 1
            ? names[0]
            : "",
      );
  };
  form.elements.company.onchange = sync;
  form.elements.area.onchange = sync;
  sync();
}

function finish(id) {
  if (!admin()) return;
  const a = db.actions.find((x) => x.id === id);
  if (!a || a.end) return;
  closeModal();
  openModal(
    `<h2>Cerrar acción · ${esc(folio(a))}</h2>
        <form class="quick-close-form">
            <p class="close-plan">${esc(a.plan)}</p>
            ${field("end", "Fecha de término", today(), "date")}
<label class="confirmEvidence"><input type="checkbox" name="checked" required>Confirmo que revisé la evidencia y que la acción cumple con lo solicitado.</label>${text("closeComment", "Comentario de cierre", "", false)}
            <div class="close-buttons"><button type="button" onclick="closeModal()">Cancelar</button><button type="submit" class="quick-close-confirm">${uiIcon("closed")} Confirmar cierre</button></div>
        </form>`,
    (d) => {
      if (!admin() || a.end || !d.checked) return;
      if (!d.end || d.end < a.start || d.end > today())
        return notify("Fecha de término inválida.");
      recordHistory(
        a,
        "Cierre validado",
        [
          { label: "Fecha de término", before: a.end, after: d.end },
          { label: "Evidencia validada", before: "", after: "Sí" },
          {
            label: "Comentario de cierre",
            before: a.closeComment,
            after: d.closeComment,
          },
        ],
        "Evidencia revisada y cumplimiento confirmado.",
      );
      a.end = d.end;
      a.validation = "closed";
      a.checked = true;
      a.closeComment = d.closeComment;
      closeModal();
      save();
    },
  );
  const date = $("modal").querySelector('[name="end"]');
  date.min = a.start;
  date.max = today();
}

let catalogTab = "people";
let catalogPage = 1;
let catalogSize = 10;
let catalogQuery = "";
const catalogChoices = new Map();
function resetCatalog() {
  catalogChoices.clear();
  catalogPage = 1;
  catalogQuery = "";
}
function selectCatalog(key) {
  catalogTab = key;
  resetCatalog();
  catalogs();
}
function catalogCells(row) {
  return [...row.cells]
    .slice(0, -1)
    .map((td) =>
      (td.querySelector(".user-identity strong") || td).textContent.trim(),
    );
}
function catalogRows(skip = -1) {
  const rows = [...document.querySelectorAll("#catalogData tbody tr")];
  const query = norm(catalogQuery);
  return rows.filter((row) => {
    const values = catalogCells(row);
    return (
      (!query || values.some((v) => norm(v).includes(query))) &&
      [...catalogChoices].every(([i, set]) => i === skip || set.has(values[i]))
    );
  });
}
function catalogHeader(label, i) {
  return label === "Opciones"
    ? "<th>Opciones</th>"
    : filterButton(label, i, catalogChoices.has(i), "catalogMenu");
}
function catalogMenu(btn, i) {
  const values = [
    ...new Set([
      ...catalogRows(i).map((row) => catalogCells(row)[i]),
      ...(catalogChoices.get(i) || []),
    ]),
  ].sort(ordenar);
  valuePicker(
    btn,
    btn.textContent.trim(),
    values,
    catalogChoices.get(i),
    (v) => v || "(Vacías)",
    (set) => {
      if (set) catalogChoices.set(i, set);
      else catalogChoices.delete(i);
      catalogPage = 1;
      paginateCatalog();
    },
  );
}
function paginateCatalog() {
  const table = $("catalogData");
  const rows = [...table.tBodies[0].rows];
  const headers = table.querySelectorAll("thead .filterHead");
  headers.forEach((btn, i) => {
    const selected = catalogChoices.get(i);
    if (selected) {
      const available = new Set(rows.map((row) => catalogCells(row)[i]));
      for (const v of selected) if (!available.has(v)) selected.delete(v);
      if (!selected.size) catalogChoices.delete(i);
    }
    const active = catalogChoices.has(i);
    btn.classList.toggle("applied", active);
    btn.setAttribute("aria-pressed", String(active));
    btn.querySelector("path").setAttribute("d", filterSymbol(active));
  });
  $("resetCatalog").hidden = !catalogQuery && !catalogChoices.size;
  $("catalogTags").innerHTML = [...catalogChoices]
    .map(
      ([i, set]) =>
        `<button type="button" onclick="catalogChoices.delete(${i});catalogPage=1;paginateCatalog()">${esc(headers[i].textContent.trim())} · ${esc([...set].map((x) => x || "(Vacías)").join(", "))} ×</button>`,
    )
    .join("");
  const matching = catalogRows();
  const pages = Math.max(1, Math.ceil(matching.length / catalogSize));
  catalogPage = Math.min(pages, Math.max(1, catalogPage));
  const visible = new Set(
    matching.slice((catalogPage - 1) * catalogSize, catalogPage * catalogSize),
  );
  rows.forEach((row) => (row.hidden = !visible.has(row)));
  $("catalogCount").textContent =
    `${matching.length} registros · Página ${catalogPage} de ${pages}`;
  $("catalogPrev").disabled = catalogPage === 1;
  $("catalogNext").disabled = catalogPage === pages;
}

function catalogs() {
  if (["audit", "trash"].includes(catalogTab)) {
    if (isOwner() && !practice) return registros(catalogTab === "trash");
    catalogTab = "people";
  }
  if (catalogTab === "import" && admin() && !practice) return importPanel();
  if (catalogTab === "import") catalogTab = "people";

  const tabs = [
    ["people", "Responsables"],
    ["companies", "Compañías"],
    ["areas", "Áreas"],
    ["processes", "Procesos"],
    ["users", "Usuarios y accesos"],
  ];
  const label = tabs.find((x) => x[0] === catalogTab)[1];
  const people = catalogTab === "people";
  const users = catalogTab === "users";
  $("view").innerHTML =
    `<div class="page-heading"><div><h2>Administración</h2><p>Catálogos y accesos del Máster Plan</p></div></div>
        <section class="catalog-panel"><div class="catalog-tabs">${tabs.map(([k, l]) => `<button class="${k === catalogTab ? "selected" : ""}" onclick="selectCatalog('${k}')">${l} <small>${db[k].length}</small></button>`).join("")}${isOwner() && !practice ? "<button onclick=\"selectCatalog('audit')\">Bitácora</button><button onclick=\"selectCatalog('trash')\">Papelera</button>" : ""}${admin() && !practice ? `<button class="import-btn" onclick="selectCatalog('import')">${uiIcon("upload")} Importar Excel</button>` : ""}</div>
        <div class="catalog-heading"><h3>${label}</h3>${people ? '<button onclick="reasignar()">Reasignar pendientes</button>' : ""}<button class="primary" onclick="${users ? "userForm()" : people ? "personForm()" : `catalogForm('${catalogTab}')`}">${users ? (isOwner() ? "Nuevo usuario" : "Nuevo visualizador") : "Agregar"}</button></div>${users ? '<p class="access-note">Gestión de accesos</p>' : ""}
        <div><div class="catalogFilterBar"><input class="catalog-search" value="${esc(catalogQuery)}" placeholder="Buscar en ${label.toLowerCase()}" oninput="filterCatalog(this.value)"><div id="catalogTags"></div><button id="resetCatalog" hidden onclick="resetCatalog();catalogs()">Limpiar filtros</button></div>
        <div class="scroll"><table id="catalogData" class="catalog-table"><thead><tr>${(users ? ["Nombre", "Usuario de acceso", "Correo real", "Rol", "Acceso", "Última entrada", "Opciones"] : people ? ["Nombre", "Compañía", "Área", "Correo", "Estado", "Opciones"] : catalogTab === "processes" ? ["Nombre", "Prefijo", "Opciones"] : ["Nombre", "Opciones"]).map(catalogHeader).join("")}</tr></thead><tbody>${users ? userRows() : people ? db.people.map((p, i) => `<tr><td>${esc(p.name)}</td><td>${esc(p.company)}</td><td>${esc(p.area)}</td><td>${esc(p.email)}</td><td><span class="pill ${p.inactive ? "" : "closed"}">${p.inactive ? "Inactivo" : "Activo"}</span></td><td><div class="row-tools"><button onclick="personForm(${i})">Editar</button><button onclick="${p.inactive ? "reactivate" : "deactivatePerson"}(${i})">${p.inactive ? "Reactivar" : "Desactivar"}</button><button class="danger" onclick="removePerson(${i})">Eliminar</button></div></td></tr>`).join("") : db[catalogTab].map((x, i) => `<tr><td>${esc(x)}</td>${catalogTab === "processes" ? `<td>${esc(processPrefix(x))}</td>` : ""}<td><div class="row-tools"><button onclick="catalogForm('${catalogTab}',${i})">Editar</button><button class="danger" onclick="removeCatalog('${catalogTab}',${i})">Eliminar</button></div></td></tr>`).join("")}</tbody></table></div><div class="catalog-pagination"><span id="catalogCount"></span><label>Por página <select onchange="catalogSize=Number(this.value);catalogPage=1;paginateCatalog()">${[10, 25, 50].map((n) => `<option ${n === catalogSize ? "selected" : ""}>${n}</option>`).join("")}</select></label><button id="catalogPrev" onclick="catalogPage--;paginateCatalog()">Anterior</button><button id="catalogNext" onclick="catalogPage++;paginateCatalog()">Siguiente</button></div></div></section>`;
  paginateCatalog();
}
function filterCatalog(value) {
  catalogQuery = value;
  catalogPage = 1;
  paginateCatalog();
}
function catalogForm(key, index = null) {
  if (!admin()) return;
  const old = index === null ? "" : db[key][index];
  openModal(
    `<h2>${index === null ? "Agregar" : "Editar"} elemento</h2><form>${field("value", "Nombre", old)}${key === "processes" ? field("prefix", "Prefijo único (3 o 4 caracteres)", processPrefix(old)) : ""}${buttons()}</form>`,
    (d) => {
      const value = d.value.trim();
      if (
        !value ||
        db[key].some(
          (x, i) => i !== index && x.toLowerCase() === value.toLowerCase(),
        )
      )
        return notify("Nombre vacío o duplicado.");
      if (key === "processes") {
        const prefix = d.prefix.trim().toUpperCase();
        if (
          !/^[A-Z0-9]{3,4}$/.test(prefix) ||
          Object.entries(db.prefixes).some(
            ([name, p]) => name !== old && p === prefix,
          )
        )
          return notify("Usa un prefijo único de 3 o 4 letras o números.");
        if (old) delete db.prefixes[old];
        db.prefixes[value] = prefix;
      }
      if (index === null) db[key].push(value);
      else {
        const prop = {
          companies: "company",
          areas: "area",
          processes: "process",
        }[key];
        for (const item of [...db.people, ...db.actions, ...db.events])
          if (item[prop] === old) item[prop] = value;
        db[key][index] = value;
        if (filters[prop]?.delete(old)) filters[prop].add(value);
      }
      closeModal();
      save();
    },
  );
}
async function removeCatalog(key, index) {
  if (!admin()) return;
  const value = db[key][index],
    prop = { companies: "company", areas: "area", processes: "process" }[key];
  if (
    [...db.people, ...db.actions, ...db.events].some((x) => x[prop] === value)
  )
    return notify(
      "Este elemento está en uso. Reasigna sus registros antes de eliminarlo.",
    );
  if (await confirmHse("¿Eliminar " + value + "?")) {
    db[key].splice(index, 1);
    if (key === "processes") delete db.prefixes[value];
    if (filters[prop]?.delete(value) && !filters[prop].size)
      delete filters[prop];
    save();
  }
}
async function deactivatePerson(i) {
  if (
    admin() &&
    (await confirmHse(
      "¿Desactivar a " + db.people[i].name + " como responsable?",
    ))
  ) {
    db.people[i].inactive = true;
    save();
  }
}

function personForm(index = null, after = null, cancel = null, defaults = {}) {
  if (!admin()) return;
  const old = index === null ? null : db.people[index];
  const p = old || defaults;
  openModal(
    `<h2>${old ? "Editar" : "Nuevo"} responsable</h2><form>${field("name", "Nombre completo", old?.name || "")}<div class="grid">${sel("company", "Compañía", db.companies, p.company)}${sel("area", "Área", db.areas, p.area)}</div>${field("email", "Correo real de notificaciones (opcional)", old?.email || "", "email", false)}<p><button class="primary">Guardar responsable</button> <button type="button" id="cancelPerson">Cancelar</button></p></form>`,
    (d) => {
      d.name = d.name.trim();
      if (
        !d.name ||
        db.people.some(
          (p, i) =>
            i !== index && p.name.toLowerCase() === d.name.toLowerCase(),
        )
      )
        return notify("Nombre vacío o duplicado.");
      if (old) {
        if (
          old.name !== d.name &&
          db.actions.some((a) => a.person === old.name)
        )
          return notify(
            "No se puede cambiar el nombre de un responsable con historial; desactívalo y crea otro.",
          );
        Object.assign(old, d);
      } else {
        if (!registerPerson(d)) return;
      }
      closeModal();
      save();
      if (after) after(d);
    },
  );
  $("cancelPerson").onclick = () => {
    closeModal();
    if (cancel) cancel();
  };
}

async function removePerson(i) {
  if (!admin()) return;
  const p = db.people[i];
  const pending = db.actions.filter(
    (a) => a.person === p.name && !a.end,
  ).length;
  if (
    !(await confirmHse(
      `¿Eliminar definitivamente a ${p.name}? Su nombre se conservará en las acciones existentes.${pending ? ` Tiene ${pending} acciones pendientes; revisa su asignación.` : ""}`,
    ))
  )
    return;
  db.people.splice(i, 1);
  save();
}

function reactivate(i) {
  if (admin()) {
    db.people[i].inactive = false;
    save();
  }
}

function registerPerson(d) {
  if (!admin()) return false;
  d.name = d.name.trim();
  d.email = (d.email || "").trim();
  if (!d.name) {
    notify("Escribe el nombre del responsable.");
    return false;
  }
  if (db.people.some((p) => p.name.toLowerCase() === d.name.toLowerCase())) {
    notify("El responsable ya existe en el catálogo.");
    return false;
  }
  db.people.push(d);
  return true;
}

function exportCSV() {
  let data = [
    [
      "ID",
      "Compañía",
      "Proceso",
      "Descripción",
      "Criticidad",
      "Plan de Acción",
      "Área",
      "Responsable",
      "Fecha Inicio",
      "Fecha Compromiso",
      "Fecha Término",
      "Estatus",
      "Comentarios",
      "ID Hallazgo",
      "Compromiso original",
      "Validación de evidencia",
      "Folio original",
      "Fecha del hallazgo",
      "Referencia de evidencia",
    ],
    ...orderedActions(filtered()).map((a) => [
      folio(a),
      a.company,
      ev(a).process,
      ev(a).description,
      ev(a).critical,
      a.plan,
      a.area,
      a.person,
      a.start,
      a.due,
      a.end,
      status(a),
      a.comments,
      a.event,
      a.original,
      a.validation || (a.end ? "Cierre histórico" : "Pendiente"),
      a.source || ev(a).source,
      ev(a).date,
      a.evidence,
    ]),
  ];
  let csv = data
    .map((r) =>
      r
        .map(
          (v) =>
            '"' +
            String(v ?? "")
              .replace(/^[=+@-]/, "'$&")
              .replace(/"/g, '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  let url = URL.createObjectURL(
      new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }),
    ),
    link = document.createElement("a");
  link.href = url;
  link.download = "Master-Plan-HSE.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function deleteAction(id) {
  return rectify(id, false);
}
function deleteEvent(id) {
  return rectify(id, true);
}
async function rectify(id, group) {
  if (!admin() || saving) return;
  const removed = db.actions.filter((a) =>
    group ? a.event === id : a.id === id,
  );
  if (!removed.length) return;
  const event = removed[0].event;
  const actions = db.actions.filter((a) =>
    group ? a.event !== id : a.id !== id,
  );
  const events = actions.some((a) => a.event === event)
    ? db.events
    : db.events.filter((e) => e.id !== event);
  const previous = db;
  const old = new Map(actions.map((a) => [a.id, folio(a)]));
  let next;
  try {
    db = next = {
      ...db,
      events: events.map((e) => ({ ...e })),
      actions: actions.map((a) => ({ ...a })),
    };
    migrateFolios();
  } finally {
    db = previous;
    migrateFolios();
  }
  const changed = next.actions.filter((a) => old.get(a.id) !== folio(a));
  const process = ev(removed[0]).process;
  const label = group
    ? `el hallazgo ${ev(removed[0]).displayFolio} y ${removed.length === 1 ? "su acción" : "sus " + removed.length + " acciones"}`
    : "la acción " + folio(removed[0]);
  const details = changed.length
    ? `${changed.length === 1 ? "Se actualizará 1 folio." : "Se actualizarán " + changed.length + " folios."}` +
      " El cambio quedará en el historial de cada acción afectada."
    : next.events.some((e) => e.process === process)
      ? "Los demás folios conservan su número."
      : "El siguiente hallazgo iniciará en " +
        processPrefix(process) +
        "-0001.";
  const reason = await confirmHse(
    `¿Enviar a la papelera ${label}?\n${details}`,
    "Rectificación de folios",
    changed.map((a) => [old.get(a.id), folio(a)]),
  );
  if (!reason) return;
  if (!practice) {
    const { data, error } = await sb.rpc("hse_papelera_activa");
    if (error || data !== true)
      return notify(
        "No se eliminó el registro. Verifica la conexión y ejecuta instalar.sql para activar la papelera.",
      );
    if (practice || db !== previous || saving) return;
    next._reason = reason;
  }
  for (const a of changed)
    recordHistory(
      a,
      "Rectificación de folio",
      [{ label: "Folio", before: old.get(a.id), after: folio(a) }],
      "Se eliminó " + label,
    );
  db = next;
  delete filters.folio;
  closeModal();
  await save();
  if (db === next)
    notify(
      "Se eliminó " + label + ". Folios rectificados: " + changed.length + ".",
    );
}
function notify(message) {
  const host = $("modal").open
    ? $("modal").querySelector(".crystal") || $("modal")
    : document.body;
  let box = host.querySelector(".hse-notice");
  if (!box) {
    box = document.createElement("div");
    box.className = "hse-notice";
    box.setAttribute("role", "alert");
    host.prepend(box);
  }
  box.replaceChildren();
  const text = document.createElement("span");
  text.textContent = String(message);
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "×";
  close.setAttribute("aria-label", "Cerrar aviso");
  close.onclick = () => box.remove();
  const portrait = document.createElement("div");
  portrait.className = "guide";
  portrait.append(shero());
  box.append(portrait, text, close);
  clearTimeout(box.timer);
  if (
    /^(Se eliminó|Se actualizó|Mensaje copiado|Credenciales copiadas)/.test(
      message,
    )
  )
    box.timer = setTimeout(() => box.remove(), 5000);
  box.classList.toggle(
    "success",
    /^(Se eliminó|Mensaje copiado|Histórico guardado|Se retiraron|Se actualizó|Credenciales copiadas|Minuta en|Correos en)/.test(
      message,
    ),
  );
  if (host !== document.body) box.scrollIntoView({ block: "nearest" });
}

start().catch(fatal);

function confirmHse(message, title = "Confirmar operación", changes = []) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "hse-confirm";
    const remove = title === "Rectificación de folios";
    d.innerHTML = `<div class="askHead"><div class="guide"><img src="shero.png" alt="Shero"></div><div><small>${remove ? "ELIMINAR REGISTRO" : "MÁSTER PLAN HS&E"}</small><h2>${esc(title)}</h2></div></div>
 <p>${esc(message)}</p>${changes.length ? `<div class="changes"><table><thead><tr><th>Folio actual</th><th>Nuevo folio</th></tr></thead><tbody>${changes.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("")}</tbody></table></div>` : ""}
 ${remove ? '<label>Motivo de eliminación<input id="whyRemove" maxlength="500" required></label>' : ""}<div class="confirm-actions"><button type="button" data-cancel>Cancelar</button><button type="button" class="primary" data-ok>${remove ? (changes.length ? "Eliminar y rectificar" : "Eliminar") : "Confirmar"}</button></div>`;
    document.body.append(d);
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      d.close();
      d.remove();
      resolve(value);
    };
    d.querySelector("[data-cancel]").onclick = () => finish(false);
    d.querySelector("[data-ok]").onclick = () => {
      if (!remove) return finish(true);
      const input = d.querySelector("#whyRemove");
      if (!input.value.trim()) {
        input.placeholder = "Escribe el motivo para continuar";
        input.focus();
        return;
      }
      finish(input.value.trim());
    };
    d.oncancel = (e) => {
      e.preventDefault();
      finish(false);
    };
    d.showModal();
    d.querySelector("[data-cancel]").focus();
  });
}
