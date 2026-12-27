let practice = null;
const sheetKeys = [
  "folio",
  "company",
  "process",
  "description",
  "critical",
  "plan",
  "area",
  "person",
  "start",
  "due",
  "end",
  "status",
  "comments",
];
const cell = (a, k) =>
  String(
    k === "folio"
      ? folio(a)
      : k === "status"
        ? status(a)
        : ["process", "description", "critical"].includes(k)
          ? ev(a)[k]
          : (a[k] ?? ""),
  );
const prettyCell = (v, k) =>
  !v ? "(Vacías)" : ["start", "due", "end"].includes(k) ? formatDate(v) : v;
function filtered(skip) {
  const active = sheetKeys.filter((k) => k !== skip && filters[k]?.size);
  return db.actions.filter(
    (a) =>
      (!filters.subset || filters.subset.has(a.id)) &&
      active.every((k) => filters[k].has(cell(a, k))),
  );
}
function filterSymbol(active) {
  return active ? "M1 2h14L9 9v5l-3-2V9z" : "M3 6h10l-5 5z";
}
function filterButton(label, i, active, handler) {
  return `<th><button type="button" class="filterHead ${active ? "applied" : ""}" aria-haspopup="dialog" aria-pressed="${active}" title="Filtrar por ${esc(label)}" onclick="${handler}(this,${i})">${esc(label)}<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="${filterSymbol(active)}"/></svg></button></th>`;
}
function sheetHeader(label, i) {
  return sheetKeys[i]
    ? filterButton(label, i, !!filters[sheetKeys[i]], "columnMenu")
    : "<th>Opciones</th>";
}
function showFilters() {
  document.querySelector(".sheetBar").hidden =
    !filters.subset && !sheetKeys.some((k) => filters[k]?.size);
  $("chips").innerHTML =
    (filters.subset
      ? `<button onclick="delete filters.subset; rows()">${esc(filters.label)} ×</button>`
      : "") +
    sheetKeys
      .map((k, i) =>
        filters[k]
          ? `<button onclick="delete filters['${k}'];rows()">${encabezados[i]} · ${esc([...filters[k]].map((v) => prettyCell(v, k)).join(", "))} <b>×</b></button>`
          : "",
      )
      .join("");
}
function columnMenu(btn, i) {
  const key = sheetKeys[i];
  const values = [
    ...new Set([
      ...filtered(key).map((a) => cell(a, key)),
      ...(filters[key] || []),
    ]),
  ].sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
  valuePicker(
    btn,
    encabezados[i],
    values,
    filters[key],
    (v) => prettyCell(v, key),
    (set) => {
      if (set) filters[key] = set;
      else delete filters[key];
      for (const a of filtered()) expandedFindings.add(a.event);
      rows();
    },
  );
}
function valuePicker(btn, title, values, active, format, commit) {
  const chosen = new Set(active || values);
  const menu = document.createElement("dialog");
  menu.className = "sheetMenu";
  menu.setAttribute("aria-label", title);
  menu.innerHTML = `<strong>${esc(title)}</strong><input type="search" placeholder="Buscar valores" aria-label="Buscar en ${esc(title)}"><label><input type="checkbox" id="checkAll">Seleccionar todos</label><div class="choices"></div><div class="sheetActions"><button id="clearOne">Quitar filtro</button><button id="filterOk" class="primary">Aplicar</button></div>`;
  document.body.append(menu);
  const search = menu.querySelector("input"),
    list = menu.querySelector(".choices"),
    all = $("checkAll"),
    apply = $("filterOk");
  let shown = [];
  function refresh() {
    const n = shown.filter((v) => chosen.has(v)).length;
    all.checked = n === shown.length && n > 0;
    all.indeterminate = n > 0 && n < shown.length;
    all.disabled = !shown.length;
    apply.disabled = !chosen.size || !shown.length;
  }
  function draw() {
    shown = values.filter((v) => norm(format(v)).includes(norm(search.value)));
    list.replaceChildren();
    for (const v of shown) {
      const label = document.createElement("label"),
        box = document.createElement("input");
      box.type = "checkbox";
      box.checked = chosen.has(v);
      box.onchange = () => {
        box.checked ? chosen.add(v) : chosen.delete(v);
        refresh();
      };
      label.append(box, document.createTextNode(format(v)));
      list.append(label);
    }
    if (!shown.length) list.textContent = "Sin coincidencias";
    refresh();
  }
  search.oninput = () => {
    chosen.clear();
    values
      .filter((v) => norm(format(v)).includes(norm(search.value)))
      .forEach((v) => chosen.add(v));
    draw();
  };
  all.onchange = () => {
    for (const v of shown) all.checked ? chosen.add(v) : chosen.delete(v);
    draw();
  };

  menu.onclick = (e) => {
    if (e.target === menu) {
      const b = menu.getBoundingClientRect();
      if (
        e.clientX < b.left ||
        e.clientX > b.right ||
        e.clientY < b.top ||
        e.clientY > b.bottom
      )
        menu.close();
    }
  };
  function finish(set) {
    menu.close();
    menu.remove();
    commit(set);
  }
  $("clearOne").onclick = () => finish(null);
  apply.onclick = () => finish(chosen.size === values.length ? null : chosen);
  search.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      apply.click();
    }
  };
  draw();
  menu.showModal();
  function position() {
    const rect = btn.getBoundingClientRect();
    menu.style.left =
      Math.max(8, Math.min(innerWidth - menu.offsetWidth - 10, rect.left)) +
      "px";
    menu.style.top =
      Math.max(
        8,
        Math.min(innerHeight - menu.offsetHeight - 10, rect.bottom + 6),
      ) + "px";
  }
  position();
  const observer = new ResizeObserver(position);
  observer.observe(menu);
  window.addEventListener("resize", position);
  menu.onclose = () => {
    observer.disconnect();
    window.removeEventListener("resize", position);
    menu.remove();
  };
  search.focus({ preventScroll: true });
}
function exampleRows() {
  const active = db.people.filter((x) => !x.inactive);
  if (active.length !== 1) {
    notify(
      "Para generar los ejemplos se requiere un solo responsable activo. Revisa Administración / Responsables.",
    );
    return;
  }
  const { name, company, area } = active[0];
  const date = (n) =>
    new Date(Date.parse(today()) + 86400000 * n).toISOString().slice(0, 10);
  const scenarios = [
    [
      ["Derrame en el acceso", "Reponer el material de contención"],
      ["Golpe en una barrera", "Revisar el anclaje y documentar la reparación"],
      ["Daño en puerta de andén", "Registrar la inspección de la puerta"],
      [
        "Desprendimiento de señal",
        "Verificar la instalación de la señal nueva",
      ],
    ],
    [
      ["Lista de revisión incompleta", "Actualizar la lista de inspección"],
      ["Registro pendiente de firma", "Recabar las firmas faltantes"],
      ["Documento sin revisión", "Confirmar vigencia con el área"],
      ["Falta de trazabilidad", "Vincular registros con su folio"],
    ],
    [
      ["Pasillo sin delimitar", "Renovar las franjas del pasillo"],
      [
        "Área de residuos sin identificar",
        "Completar las etiquetas de los contenedores",
      ],
      ["Señalización poco visible", "Reubicar los avisos"],
      ["Material fuera de lugar", "Organizar y verificar el espacio"],
    ],
    [
      ["Cruce sin visibilidad", "Revisar el diseño del cruce"],
      ["Iluminación insuficiente", "Documentar la medición de luz"],
      ["Cambio de maniobra sin evaluar", "Actualizar la matriz de riesgos"],
      ["Acceso sin control", "Verificar las medidas de acceso"],
    ],
  ];
  return db.processes.flatMap((process, i) =>
    ["En Proceso", "Cierre parcial", "Retrasado", "Cerrado"].map((state, j) => {
      const [desc, plan] = scenarios[seed.processes.indexOf(process)]?.[j] || [
        "Seguimiento de " + process,
        "Revisar compromiso " + (j + 1),
      ];
      return [
        `PRUEBA-${i + 1}-${j + 1}`,
        company,
        process,
        "[Ejemplo] " + desc,
        ["Mayor", "Menor", "Crítica", "Observación"][j],
        plan,
        area,
        name,
        date(-12),
        date([i % 2 ? 6 : 2, i % 2 ? 1 : 0, -3 - i, -1][j]),
        j === 3 ? date(-2) : "",
        state,
        "Ejemplo de práctica · " + state,
      ];
    }),
  );
}

const allowExamples = true;
function startSimulation(role) {
  if (
    practice ||
    !isOwner() ||
    saving ||
    !["Administrador", "Gestor HSE", "Visualizador"].includes(role)
  )
    return;
  resetCatalog();
  practice = {
    db,
    expanded: [...expandedFindings],
    filters,
    dashCompany,
    dashProcess,
    periodo,
    page,
    catalogTab,
  };
  db = structuredClone(db);
  filters = structuredClone(filters);
  migrateFolios();
  if (catalogTab === "import") catalogTab = "people";
  previewRole(role);
}
function createDemo() {
  if (!allowExamples || practice || !isOwner() || saving) return;
  const list = exampleRows();
  if (!list?.length) return;
  resetCatalog();
  practice = {
    examples: true,
    page,
    catalogTab,
    db,
    expanded: [...expandedFindings],
    filters,
    dashCompany,
    dashProcess,
    periodo,
  };
  const users = [
    { ...currentUser() },
    ...["Administrador", "Gestor HSE", "Visualizador"].map((role, i) => ({
      name: ["Alma Demo", "Germán Demo", "Vera Demo"][i],
      role,
      id: "local" + i,
      email: "demo" + i + "@masterplan-hse.example",
      initials: ["AD", "GD", "VD"][i],
    })),
  ];
  db = {
    ...structuredClone(db),
    events: [],
    actions: [],
    users,
    seq: 0,
    eseq: 0,
  };
  expandedFindings.clear();
  for (const [
    ,
    company,
    process,
    description,
    critical,
    plan,
    area,
    person,
    start,
    due,
    end,
    state,
    comments,
  ] of list) {
    const event = "HSE-" + String(++db.eseq).padStart(5, "0");
    db.events.push({ id: event, process, description, critical, date: start });
    expandedFindings.add(event);
    db.actions.push({
      event,
      id: "AC-" + String(++db.seq).padStart(5, "0"),
      company,
      plan,
      area,
      person,
      start,
      due,
      end,
      original: due,
      comments,
      history: [],
      validation: end
        ? "closed"
        : state === "Cierre parcial"
          ? "partial"
          : "pending",
    });
  }
  migrateFolios();
  filters = {};
  dashCompany = dashProcess = "";
  periodo = { tipo: "todo", desde: "", hasta: "" };
  page = "Dashboard";
  catalogTab = "people";
  render();
  window.scrollTo(0, 0);
}
function previewRole(role) {
  if (
    !practice ||
    !["Administrador", "Gestor HSE", "Visualizador"].includes(role)
  )
    return;
  resetCatalog();
  currentUser().role = role;
  if (!admin() && page === "Administración") page = "Dashboard";
  render();
}
async function exitPractice() {
  if (
    !practice ||
    !(await confirmHse(
      "¿Salir de la simulación? Se descartarán los cambios locales y volverás al plan compartido.",
    ))
  )
    return;
  ({ db, filters, dashCompany, dashProcess, page, catalogTab } = practice);
  expandedFindings.clear();
  practice.expanded.forEach((id) => expandedFindings.add(id));
  periodo = practice.periodo || { tipo: "todo", desde: "", hasta: "" };
  resetCatalog();
  practice = null;
  migrateFolios();
  render();
}

function shero() {
  const img = new Image();
  img.className = "helper";
  img.src = "shero.png";
  img.alt = "Shero";
  return img;
}
document.addEventListener(
  "invalid",
  (e) => {
    e.preventDefault();
    if (document.querySelector(".hse-notice")) return;
    const el = e.target;
    const name =
      el.labels?.[0]?.firstChild?.textContent.trim() ||
      el.placeholder ||
      "Campo obligatorio";
    notify(
      name +
        " · " +
        (el.validity.valueMissing
          ? "Completa este campo."
          : el.validationMessage),
    );
    el.focus();
  },
  true,
);

function closeMenus() {
  document
    .querySelectorAll(".global-meta details[open]")
    .forEach((d) => (d.open = false));
}
document.addEventListener("click", (e) => {
  document.querySelectorAll(".global-meta details[open]").forEach((d) => {
    if (!d.contains(e.target) || e.target.closest("button")) d.open = false;
  });
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeMenus();
});
function renderProfile() {
  closeMenus();
  const role = currentUser().role.replace("HSE", "HS&E");
  $("account-role").textContent = (practice ? "Simulación · " : "") + role;
  document
    .querySelector(".account-menu")
    .classList.toggle("simulating", !!practice);
  $("practiceBar").innerHTML = practice
    ? `<strong>${practice.examples ? "Datos ficticios" : "Copia local del plan"}</strong><small>Los cambios se descartan al salir.</small><label>Ver como<select id="simulate" onchange="previewRole(this.value)">${["Administrador", "Gestor HSE", "Visualizador"].map((r) => `<option value="${r}" ${r === currentUser().role ? "selected" : ""}>${r.replace("HSE", "HS&E")}</option>`).join("")}</select></label><button onclick="exitPractice()">Salir de simulación</button>`
    : isOwner()
      ? `<strong>Simulador de roles</strong><small>Prueba los permisos en una copia local del plan actual.</small><label>Ver como<select id="startRole" onchange="startSimulation(this.value)"><option value="">Seleccionar rol</option><option>Administrador</option><option value="Gestor HSE">Gestor HS&E</option><option>Visualizador</option></select></label>${allowExamples ? '<button id="trial" onclick="createDemo()">Crear datos ficticios</button>' : ""}`
      : "";
  $("communications").hidden = !admin();
  $("minutes").hidden = !!practice;
  const n = admin() ? pendingAlerts(3).length : 0;
  $("pendingCount").textContent = n || "";
  $("communications").querySelector("summary").title =
    `Alertas y minutas · ${n} acciones vencidas o con vencimiento de hoy a 3 días`;
}
function pendingAlerts(days) {
  return db.actions
    .filter((a) => !a.end && a.due && diff(a.due, today()) <= days)
    .sort((a, b) => a.due.localeCompare(b.due));
}
function dueMail() {
  if (!admin()) return;
  const modal = $("modal");
  modal.innerHTML = `<div class="mailHead"><img src="shero.png" alt="Shero" class="helper"><div><h2>Alertas de vencimiento</h2><p>${practice ? "Simulación · Solo vista previa, sin envío." : "Todo el plan · Un borrador por responsable. Revisa y envía desde tu correo."}</p></div></div>
 <div class="grid"><label>Periodo<select id="horizon"><option value="3">Próximos 3 días</option><option value="7">Próximos 7 días</option><option value="14">Próximos 14 días</option></select></label>
 <label>Incluir<select id="kind"><option value="all">Todas las alertas</option><option value="late">Vencidas</option><option value="today">Vencen hoy</option><option value="soon">Próximas a vencer</option></select></label></div>
 <p id="stats"></p><label>Responsable<select id="recipient"></select></label><div id="letter"></div><button onclick="closeModal()">Cerrar</button>`;
  modal.showModal();
  function update() {
    const list = pendingAlerts(Number($("horizon").value));
    const groups = { late: [], today: [], soon: [] };
    for (const a of list)
      groups[
        a.due < today() ? "late" : a.due === today() ? "today" : "soon"
      ].push(a);
    $("stats").textContent =
      `${groups.late.length} vencidas · ${groups.today.length} para hoy · ${groups.soon.length} próximas`;
    const items = $("kind").value === "all" ? list : groups[$("kind").value];
    const names = [...new Set(items.map((a) => a.person))];
    const select = $("recipient"),
      previous = select.value;
    select.innerHTML = options(names, previous);
    select.disabled = !names.length;
    function draft() {
      const name = select.value,
        box = $("letter");
      if (!names.length) {
        box.innerHTML = "<p>No hay acciones pendientes para este filtro.</p>";
        return;
      }
      const person = db.people.find((p) => p.name === name && !p.inactive);
      const email = String(person?.email || "").trim();
      const ok =
        /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) &&
        !email.toLowerCase().endsWith(".example");
      const mine = items.filter((a) => a.person === name);
      const subject = `HS&E | Seguimiento de compromisos · ${formatDate(today())}`;
      const lines = [
        `Hola, ${name}.`,
        "",
        "Te comparto las acciones pendientes del Máster Plan HS&E.",
      ];
      for (const [k, label] of [
        ["late", "Vencidas"],
        ["today", "Vencen hoy"],
        ["soon", "Próximas a vencer"],
      ]) {
        const rows = mine.filter((a) => groups[k].includes(a));
        if (rows.length)
          lines.push(
            "",
            label + " (" + rows.length + ")",
            ...rows.map(
              (a) =>
                `• ${folio(a)} · ${ev(a).process} · ${a.plan} · Fecha compromiso: ${formatDate(a.due)}`,
            ),
          );
      }
      lines.push(
        "",
        "Por favor, actualiza el avance y comparte la evidencia de cierre. Si hay retrasos, indica la nueva fecha propuesta.",
        "",
        "Gracias.",
        "Equipo HS&E",
      );
      const body = lines.join("\r\n");
      box.innerHTML = `<p>${practice ? "Vista previa local" : ok ? esc(email) : "Falta un correo válido o el responsable está inactivo. Revisa Administración / Responsables."}</p><label>Asunto<input readonly value="${esc(subject)}"></label><label>Mensaje<textarea id="mailBody" rows="9"></textarea></label>${practice ? "" : '<p><button id="copyDraft">Copiar mensaje</button> <button class="primary" id="compose">Abrir correo</button></p>'}`;
      $("mailBody").value = body;
      if (practice) return;
      $("copyDraft").onclick = async () => {
        try {
          await navigator.clipboard.writeText($("mailBody").value);
          notify("Mensaje copiado.");
        } catch {
          $("mailBody").select();
          notify("Usa Ctrl+C para copiar el texto seleccionado.");
        }
      };
      $("compose").disabled = !ok;
      $("compose").onclick = () => {
        if (practice || !admin() || !ok) return;
        const url =
          "mailto:" +
          email +
          "?subject=" +
          encodeURIComponent(subject) +
          "&body=" +
          encodeURIComponent($("mailBody").value);
        if (url.length > 1900)
          return notify(
            "El mensaje es demasiado largo para abrirlo completo. Usa Copiar mensaje y pégalo en tu correo.",
          );
        location.href = url;
      };
    }
    select.onchange = draft;
    draft();
  }
  $("kind").onchange = $("horizon").onchange = update;
  update();
}
