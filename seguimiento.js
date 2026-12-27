const ordenar = (a, b) =>
  String(a.name ?? a).localeCompare(String(b.name ?? b), "es-MX", {
    numeric: true,
    sensitivity: "base",
  });
function ordenarCatalogos() {
  for (const key of ["people", "companies", "areas", "processes", "users"])
    db[key]?.sort(ordenar);
}
function resumenHistorial(a) {
  const lista = (a.history || []).filter((h) => h?.timestamp);
  const linea = (h) =>
    h
      ? `${esc(h.role)} · ${new Date(h.timestamp).toLocaleString("es-MX")}<br>${esc(h.type)}`
      : "Sin información previa";
  return `<div class="grid trace"><div><b>Creación o importación</b>${linea(lista.find((h) => /^(Creación|Importación)/.test(h.type)))}</div><div><b>Último movimiento</b>${linea(lista.at(-1))}</div></div>`;
}
async function registros(papelera) {
  if (!isOwner() || practice) return;
  const titulo = papelera ? "Papelera" : "Bitácora";
  $("view").innerHTML =
    `<div class="page-heading"><h2>${titulo}</h2><button onclick="selectCatalog('people')">Volver a Administración</button></div><section class="catalog-panel"><div id="auditList">Consultando registros…</div></section>`;
  const host = $("auditList");
  try {
    const rows = [];
    for (let i = 0; ; i += 200) {
      let q = sb.from(papelera ? "hse_papelera" : "hse_bitacora").select("*");
      if (papelera) q = q.is("recuperado", null);
      const { data, error } = await q
        .order("fecha", { ascending: false })
        .order("id", { ascending: false })
        .range(i, i + 199);
      if (error) throw error;
      if (!host.isConnected || !isOwner() || practice) return;
      rows.push(...data);
      if (data.length < 200) break;
    }
    const lista = (k) =>
      options(
        [...new Set(rows.map((r) => r[k]).filter(Boolean))].sort(ordenar),
      );
    host.innerHTML = `<div class="auditBar"><label>Buscar<input type="search" placeholder="Folio, proceso o detalle"></label><label>Usuario<select><option value="">Todos</option>${lista("usuario")}</select></label>${papelera ? "" : `<label>Movimiento<select><option value="">Todos</option>${lista("movimiento")}</select></label>`}<label>Desde<input type="date"></label><label>Hasta<input type="date"></label></div><div class="scroll"><table class="catalog-table"><thead><tr><th>Fecha</th><th>Usuario</th>${papelera ? "<th>Hallazgo y acciones</th><th>Motivo</th><th>Opciones</th>" : "<th>Movimiento</th><th>Registro</th><th>Detalle</th>"}</tr></thead><tbody></tbody></table></div>`;
    const [search, from, to] = host.querySelectorAll("input"),
      [user, type] = host.querySelectorAll("select");
    function show() {
      host.querySelector("tbody").innerHTML =
        rows
          .map((r, i) => {
            const fecha = new Date(r.fecha),
              dia = fechaLocal(fecha);
            if (
              (from.value && dia < from.value) ||
              (to.value && dia > to.value) ||
              (user.value && user.value !== r.usuario) ||
              (type?.value && type.value !== r.movimiento) ||
              !norm(JSON.stringify(r)).includes(norm(search.value))
            )
              return "";
            const e = r.hallazgo;
            return `<tr><td>${fecha.toLocaleString("es-MX")}</td><td>${esc(r.usuario)}</td>${papelera ? `<td>${esc(e.process)} · ${esc(e.description)}${r.acciones.map((a) => `<p>${esc(folio(a))} · ${esc(a.plan)}</p>`).join("")}</td><td>${esc(r.motivo)}</td><td><button data-restore="${i}">Restaurar</button></td>` : `<td>${esc(r.movimiento)}</td><td>${esc(r.folio)}<br><small>${esc(r.referencia)}</small></td><td><details><summary>Ver detalle</summary><div class="auditDetail">${esc(r.detalle)}</div></details></td>`}</tr>`;
          })
          .join("") ||
        '<tr><td colspan="5">Sin registros para esta consulta.</td></tr>';
    }
    host.oninput = show;
    show();
    host.onclick = async (e) => {
      const row = rows[e.target.dataset.restore];
      if (!row || !papelera || !isOwner() || practice || saving) return;
      if (
        !(await confirmHse(
          `Se recuperarán ${row.acciones.length} acciones de «${row.hallazgo.description}». Se asignarán los siguientes folios disponibles del proceso.`,
          "Restaurar desde papelera",
        ))
      )
        return;
      saving = true;
      document.body.inert = true;
      try {
        const { error } = await sb.rpc("hse_recuperar", {
          registro: row.id,
          esperada: revision,
        });
        if (error) throw error;
        await loadState();
        render();
        notify("Se recuperaron las acciones y se actualizaron los folios.");
      } catch (err) {
        notify("Revisa la recuperación en la papelera. " + err.message);
      } finally {
        saving = false;
        document.body.inert = false;
      }
    };
  } catch (e) {
    host.textContent = "No se pudo consultar " + titulo + ". " + e.message;
  }
}
function reasignar() {
  if (!admin()) return;
  const names = [
    ...new Set(db.actions.filter((a) => !a.end).map((a) => a.person)),
  ].sort(ordenar);
  if (!names.length) return notify("No hay acciones abiertas para transferir.");
  openModal(
    `<h2>Reasignar pendientes</h2><form>${sel("old", "Responsable actual", names, names[0])}${sel(
      "target",
      "Nuevo responsable",
      db.people.filter((p) => !p.inactive).map((p) => p.name),
    )}<p id="transferInfo"></p>${text("why", "Motivo")}${buttons("Revisar transferencia")}</form>`,
    async (d) => {
      const p = db.people.find((x) => x.name === d.target && !x.inactive),
        list = db.actions.filter((a) => a.person === d.old && !a.end);
      if (!p || !d.why.trim() || !list.length || p.name === d.old)
        return notify("Elige dos responsables distintos e indica el motivo.");
      if (
        !(await confirmHse(
          `¿Transferir ${list.length} acciones abiertas a ${p.name}? Se actualizarán compañía y área a ${p.company} · ${p.area}. Los cierres se conservan.`,
          "Reasignar pendientes",
        ))
      )
        return;
      for (const a of list) {
        const changes = ["person", "area", "company"].map((k) => ({
          label: k,
          before: a[k],
          after: k === "person" ? p.name : p[k],
        }));
        recordHistory(a, "Reasignación", changes, d.why);
        Object.assign(a, { person: p.name, area: p.area, company: p.company });
      }
      closeModal();
      await save();
    },
  );
  const f = $("modal").querySelector("form");
  f.onchange = () => {
    $("transferInfo").textContent = db.actions
      .filter((a) => !a.end && a.person === f.elements.old.value)
      .map(folio)
      .join(" · ");
  };
  f.onchange();
}
let periodo = { tipo: "todo", desde: "", hasta: "" },
  grupos = [];
function elegirPeriodo(tipo) {
  const now = today(),
    ym = now.slice(0, 7);
  if (tipo === "mesElegido") {
    const m = $("modal");
    m.innerHTML = `<h2>Elegir mes</h2><form>${field("mes", "Mes y año", (periodo.desde || now).slice(0, 7), "month")}${buttons("Aplicar")}</form>`;
    m.showModal();
    m.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      const mes = e.target.elements.mes.value;
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes))
        return notify("Escribe el mes en formato AAAA-MM.");
      const [y, n] = mes.split("-").map(Number);
      periodo = {
        tipo,
        desde: mes + "-01",
        hasta: new Date(Date.UTC(y, n, 0)).toISOString().slice(0, 10),
      };
      closeModal();
      dashboard();
    };
    dashboard();
    return;
  }
  if (tipo === "rango" || tipo === "corte") {
    const m = $("modal"),
      corte = tipo === "corte";
    m.innerHTML = `<h2>${corte ? "Situación al corte" : "Hallazgos del periodo"}</h2><form>${corte ? "" : field("desde", "Desde", periodo.desde || ym + "-01", "date")}${field("hasta", corte ? "Fecha de corte" : "Hasta", corte && periodo.hasta > now ? now : periodo.hasta || now, "date")}${buttons("Aplicar")}</form>`;
    m.showModal();
    const f = m.querySelector("form");
    f.onsubmit = (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      if (d.desde > d.hasta || (corte && d.hasta > now))
        return notify("Revisa el orden de las fechas y el corte.");
      periodo = { tipo, desde: "", ...d };
      closeModal();
      dashboard();
    };
    dashboard();
    return;
  }
  const date = new Date(now + "T12:00:00Z"),
    month = date.getUTCMonth(),
    year = date.getUTCFullYear();
  const iso = (y, m, d) =>
    new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
  const [desde, hasta] = {
    todo: ["", ""],
    mes: [ym + "-01", iso(year, month + 1, 0)],
    previo: [iso(year, month - 1, 1), iso(year, month, 0)],
    anio: [year + "-01-01", year + "-12-31"],
    dias: [iso(year, month, date.getUTCDate() - 29), now],
  }[tipo] || [tipo + "-01-01", tipo + "-12-31"];
  periodo = { tipo, desde, hasta };
  dashboard();
}
function controlPeriodo() {
  const years = [
    ...new Set(
      db.events
        .map((e) => e.date?.slice(0, 4))
        .filter((y) => /^\d{4}$/.test(y)),
    ),
  ]
    .sort()
    .reverse();
  return `<label>Periodo<select id="periodo" onchange="elegirPeriodo(this.value)">${Object.entries(
    {
      todo: "Todo el histórico",
      mes: "Este mes",
      previo: "Mes anterior",
      anio: "Este año",
      dias: "Últimos 30 días",
      mesElegido: "Elegir mes…",
      rango: "Elegir fechas…",
      corte: "Situación al corte…",
    },
  )
    .map(
      ([k, v]) =>
        `<option value="${k}" ${k === periodo.tipo ? "selected" : ""}>${v}</option>`,
    )
    .join("")}${options(years, periodo.tipo)}</select></label>`;
}
function accionesPeriodo() {
  const { tipo, desde, hasta } = periodo;
  return db.actions.flatMap((a) => {
    const fecha = ev(a).date || a.start;
    if ((desde && fecha < desde) || (hasta && fecha > hasta)) return [];
    if (tipo !== "corte") return [a];
    const copy = { ...a };
    for (const h of [...(a.history || [])].reverse()) {
      if (!h.timestamp || fechaLocal(h.timestamp) <= hasta) continue;
      for (const c of h.changes || []) {
        const key = {
          due: "due",
          "Fecha término": "end",
          "Fecha de término": "end",
          start: "start",
          person: "person",
          area: "area",
          company: "company",
          plan: "plan",
        }[c.label];
        if (key) copy[key] = c.before || "";
      }
    }
    if (copy.start > hasta) return [];
    if (copy.end > hasta) copy.end = "";
    return [copy];
  });
}
function desglose(i) {
  const [label, list] = grupos[i];
  if (!list.length) return notify("Sin registros para " + label + ".");
  filters = { subset: new Set(list.map((a) => a.id)), label };
  page = "Máster Plan";
  list.forEach((a) => expandedFindings.add(a.event));
  render();
}
function seguimiento(a, bucket, fecha) {
  const late = a.filter((x) => bucket(x) === 3);
  const repetir = a.filter((x) => ev(x).antecedente);
  const gruposDias = [
    [1, 7],
    [8, 15],
    [16, 30],
    [31, 60],
    [61, Infinity],
  ];
  function link(label, list) {
    const i = grupos.push([label, list]) - 1;
    return `<button onclick="desglose(${i})">${esc(label)} <b>${list.length}</b></button>`;
  }
  return `<div class="ageStrip"><strong>Días de retraso</strong>${gruposDias
    .map(([min, max]) =>
      link(
        max === Infinity ? "Más de 60" : min + "–" + max,
        late.filter(
          (x) => diff(fecha, x.due) >= min && diff(fecha, x.due) <= max,
        ),
      ),
    )
    .join("")}${link("Acciones reincidentes", repetir)}</div>`;
}

function campoAntecedente(e) {
  const disponibles = db.events.filter((x) => {
    const vistos = new Set([e.id]);
    let m = x;
    while (m) {
      if (vistos.has(m.id)) return false;
      vistos.add(m.id);
      m = eventsById.get(m.antecedente);
    }
    return true;
  });
  return `<label>Reincidencia del hallazgo<select name="antecedente"><option value="">Sin antecedente</option>${e.antecedente && !eventsById.has(e.antecedente) ? `<option selected value="${esc(e.antecedente)}">${esc(e.antecedente)} · En papelera</option>` : ""}${disponibles.map((x) => `<option value="${esc(x.id)}" ${e.antecedente === x.id ? "selected" : ""}>${esc(x.displayFolio + " · " + x.description)}</option>`).join("")}</select></label>`;
}
function fechaLocal(value) {
  const d = new Date(value);
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0")
  );
}
