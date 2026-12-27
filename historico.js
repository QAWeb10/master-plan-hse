const campos = [
  ["source", "Folio", "ID", "folio hallazgo", "id hallazgo", "folio original"],
  ["process", "Proceso", "tipo de auditoría"],
  ["date", "Fecha del hallazgo", "fecha", "fecha hallazgo"],
  ["description", "Descripción del hallazgo", "Hallazgo", "descripción"],
  ["critical", "Criticidad", "severidad"],
  ["company", "Compañía", "empresa"],
  ["area", "Área", "departamento"],
  ["person", "Responsable", "asignado a"],
  ["plan", "Plan de acción", "Acción", "compromiso"],
  ["due", "Fecha compromiso", "fecha límite"],
  ["start", "Fecha inicio", "inicio"],
  ["state", "Estatus", "Estado"],
  ["end", "Fecha término", "Fecha de cierre", "fecha final"],
  ["comments", "Comentarios", "notas"],
  ["evidence", "Referencia de evidencia", "evidencia", "enlace"],
  ["original", "Compromiso original"],
];
const orden = [
  "source",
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
  "state",
  "comments",
];
const encabezados = orden.map((k) => campos.find((c) => c[0] === k)[1]);
const norm = (x) =>
  String(x ?? "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
function libro(rows, title) {
  const book = XLSX.utils.book_new(),
    ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = rows[0].map(() => ({ wch: 26 }));
  XLSX.utils.book_append_sheet(book, ws, "Datos");
  XLSX.writeFile(book, title + ".xlsx");
}
function fechaExcel(x, epoch) {
  if (!x) return "";
  let d = String(x).trim();
  if (/^\d{1,5}(\.\d+)?$/.test(d)) {
    const p = XLSX.SSF.parse_date_code(Number(d), { date1904: epoch });
    if (!p) return "";
    d = [p.y, p.m, p.d].join("-");
  }
  let a = d.split(/[\/.-]/);
  if (a.length !== 3) return "";
  if (a[2].length === 4) a.reverse();
  d = a.map((n) => n.padStart(2, "0")).join("-");
  return /^\d{4}-\d\d-\d\d$/.test(d) &&
    Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().startsWith(d)
    ? d
    : "";
}
function importPanel() {
  if (!admin() || practice) return;
  $("view").innerHTML =
    `<div class="page-heading"><h2>Importar histórico</h2><button onclick="selectCatalog('people')">Volver a Administración</button></div>
<section class="batch upload"><div class="stepLine">1 · Elegir archivo　 /　 2 · Revisar filas　 /　 3 · Confirmar</div>
<div class="uploadActions"><button id="fileLabel">${uiIcon("download")}<strong>Seleccionar Excel</strong><span id="filename">Arrastra tu archivo aquí o haz clic para elegirlo</span></button><input hidden type="file" id="file" accept=".xlsx,.xls">
<div class="uploadHelp"><strong>Una fila por acción</strong><p>Usa los encabezados del Máster Plan. Podrás revisar todo antes de guardar.</p><button id="template">Descargar plantilla</button></div></div>
<div id="sourceOptions" hidden><label id="chooseSheet">Hoja<select id="sheet"></select></label><details id="advanced"><summary>Ajustar encabezados</summary><label>Fila de títulos<input type="number" id="line" value="1" min="1"></label></details></div>
<progress hidden id="progress"></progress><div id="mapping"></div><div id="review"></div></section>
<details class="batch logBox"><summary>Historial de importaciones</summary><p>Solo el administrador puede deshacer la última carga si no hay cambios posteriores.</p><div id="log">Consultando cargas…</div></details>`;
  const log = $("log"),
    progress = $("progress"),
    sheet = $("sheet"),
    line = $("line"),
    map = $("mapping"),
    review = $("review"),
    input = $("file");
  let bookName,
    book,
    rows,
    head,
    first,
    run = 0;
  $("template").onclick = () => libro([encabezados], "Plantilla-HSE");
  async function write(name, args) {
    if (
      saving ||
      practice ||
      !admin() ||
      (name === "hse_revertir" && !isOwner())
    )
      return;
    saving = true;
    document.body.inert = true;
    progress.hidden = false;
    progress.removeAttribute("value");
    try {
      const { error } = await sb.rpc(name, args);
      if (error) throw error;
      review.replaceChildren();
      try {
        await loadState();
        render();
        notify(
          name.startsWith("hse_importar")
            ? "Histórico guardado. Consulta el detalle en el historial."
            : "Se retiraron las acciones y hallazgos del lote seleccionado.",
        );
      } catch {
        notify(
          "Supabase confirmó la operación. Recarga la página para consultar el plan actualizado.",
        );
      }
    } catch (e) {
      notify(
        "Verifica el historial antes de repetir la operación. " + e.message,
      );
    } finally {
      saving = false;
      document.body.inert = false;
      progress.hidden = true;
    }
  }
  sb.from("hse_importaciones")
    .select("*")
    .order("fecha", { ascending: false })
    .then(({ data, error }) => {
      if (error) {
        log.textContent =
          "No se pudo leer el historial. Comprueba la instalación de instalar.sql. " +
          error.message;
        log.prepend(shero());
        return;
      }
      log.innerHTML = data.length
        ? tabla(
            [
              "Archivo / hoja",
              "Fecha",
              "Importado por",
              "Hallazgos",
              "Acciones",
              "Estado",
            ],
            data.map((x) => [
              x.archivo + " / " + x.hoja,
              new Date(x.fecha).toLocaleString("es-MX"),
              x.nombre,
              x.hallazgos,
              x.acciones,
              x.revertida ? "Revertida" : "Aplicada",
            ]),
          )
        : "Aún no hay cargas.";
      const last = data.find((x) => !x.revertida && x.revision === revision);
      if (last && isOwner()) {
        const b = document.createElement("button");
        b.textContent = "Revertir última carga";
        log.append(b);
        b.onclick = async () => {
          if (
            await confirmHse(
              `¿Retirar ${last.acciones} acciones de ${last.archivo}? Se restaurarán los folios previos a la carga.`,
            )
          )
            write("hse_revertir", { carga: last.lote });
        };
      }
    });
  function reset() {
    document.querySelector("body>.hse-notice")?.remove();
    run++;
    review.replaceChildren();
    progress.hidden = true;
  }
  const pick = $("fileLabel");
  pick.onclick = () => input.click();
  pick.ondragover = (e) => {
    e.preventDefault();
    pick.classList.add("dragging");
  };
  pick.ondragleave = () => pick.classList.remove("dragging");
  pick.ondrop = (e) => {
    e.preventDefault();
    pick.classList.remove("dragging");
    read(e.dataTransfer.files[0]);
  };
  input.onchange = () => read(input.files[0]);
  async function read(file) {
    if (!file) return;
    if (!/\.xlsx?$/i.test(file.name))
      return notify("Selecciona un archivo de Excel .xlsx o .xls.");

    line.value = 1;
    $("sourceOptions").hidden = true;
    $("advanced").open = false;
    map.hidden = false;
    reset();
    sheet.replaceChildren();
    map.replaceChildren();
    book = null;
    const ticket = run;
    input.value = "";
    $("filename").textContent = file?.name || "Seleccionar Excel";
    if (!file) return;
    progress.hidden = false;
    progress.removeAttribute("value");
    try {
      bookName = file.name;
      const bytes = await file.arrayBuffer();
      if (ticket !== run || !map.isConnected) return;
      book = XLSX.read(bytes, { type: "array", cellHTML: false });
      book.SheetNames.forEach((n, i) => sheet.add(new Option(n, i)));
      $("sourceOptions").hidden = false;
      $("chooseSheet").hidden = book.SheetNames.length === 1;
      const best = book.SheetNames.findIndex((n) => {
        const ref = book.Sheets[n]["!ref"];
        return ref && XLSX.utils.decode_range(ref).e.r > 0;
      });
      if (best >= 0) sheet.selectedIndex = best;
      columns();
    } catch {
      notify(
        "No se pudo leer el libro. Selecciona un Excel sin contraseña con datos en celdas.",
      );
    } finally {
      progress.hidden = true;
    }
  }
  let pending = [],
    overrides = new Map();
  function columns() {
    pending = [];
    overrides.clear();
    reset();
    map.replaceChildren();
    if (!book) return;
    const ws = book.Sheets[book.SheetNames[sheet.value]];
    if (!ws?.["!ref"]) return notify("La hoja seleccionada está vacía.");
    const range = XLSX.utils.decode_range(ws["!ref"]);
    first = Number(line.value) - 1;
    if (!Number.isInteger(first) || first < 0 || first >= range.e.r)
      return notify("Elige una fila con encabezados y datos debajo.");
    rows = XLSX.utils.sheet_to_json(ws, {
      header: 1,
      range: first,
      blankrows: true,
      raw: true,
      defval: "",
    });
    head = rows[0];
    const standard = encabezados.every(
      (name) => head.filter((h) => norm(name) === norm(h)).length === 1,
    );
    map.hidden = standard;
    map.innerHTML = `<details ${standard ? "" : "open"}><summary>${standard ? "Encabezados del Máster Plan reconocidos · Revisar columnas" : "Relacionar columnas"}</summary><p>* Obligatorio. Se requiere Fecha inicio o Fecha del hallazgo. La fecha de cierre es obligatoria para acciones cerradas.</p><div class="grid"></div></details><p>Si falta la fecha del hallazgo, se usa el primer inicio de sus acciones. Verifica los folios y fechas antes de confirmar.</p><button class="primary">Validar y previsualizar</button>`;
    for (const [i, [key, ...names]] of campos.entries()) {
      const label = document.createElement("label"),
        select = document.createElement("select");
      label.textContent = names[0] + (i < 10 && key !== "date" ? " *" : "");
      select.name = key;
      select.add(new Option("Sin asignar", ""));
      const match = names.map(norm).find((n) => head.map(norm).includes(n));
      head.forEach((h, j) =>
        select.add(
          new Option(
            XLSX.utils.encode_col(range.s.c + j) + " · " + h,
            j,
            false,
            match === norm(h),
          ),
        ),
      );
      select.onchange = reset;
      label.append(select);
      map.querySelector(".grid").append(label);
    }
    map.querySelector("button").onclick = async () => {
      reset();
      const ticket = run,
        expected = revision,
        idx = {},
        used = new Set();
      for (const [i, el] of [...map.querySelectorAll("select")].entries()) {
        if (!el.value) {
          if (i < 10 && el.name !== "date")
            return notify("Asigna la columna " + campos[i][1] + ".");
          continue;
        }
        if (used.has(el.value))
          return notify("La columna de " + campos[i][1] + " ya está asignada.");
        idx[el.name] = Number(el.value);
        used.add(el.value);
      }
      progress.hidden = false;
      if (idx.start == null && idx.date == null) {
        progress.hidden = true;
        return notify("Asigna Fecha inicio o Fecha del hallazgo.");
      }
      progress.max = rows.length - 1;
      progress.value = 0;
      const errors = [],
        groups = new Map(),
        actions = [],
        seen = new Set(),
        prior = new Set(
          db.events.flatMap((e) =>
            [e.source, e.id, e.displayFolio].filter(Boolean).map(norm),
          ),
        );
      const persons = new Map(
        [...db.people, ...pending].map((p) => [
          JSON.stringify([norm(p.name), p.area, p.company]),
          p,
        ]),
      );
      let seq = db.seq,
        eseq = db.eseq;
      const sourceIds = new Set();
      const identity = (e, a) =>
        [e.process, e.date, e.description, a.person, a.plan, a.start]
          .map(norm)
          .join("|");
      for (const a of db.actions) seen.add(identity(ev(a), a));
      for (let i = 1; i < rows.length; i++) {
        if (i % 150 === 1) {
          progress.value = i;
          await new Promise((r) => setTimeout(r, 0));
          if (ticket !== run || !map.isConnected) return;
        }
        const row = rows[i];
        if (!row.some((v) => String(v).trim())) continue;
        const d = Object.fromEntries(
          campos.map(([k]) => [k, String(row[idx[k]] ?? "").trim()]),
        );
        if (idx.evidence != null) {
          const link =
            ws[
              XLSX.utils.encode_cell({
                r: first + i,
                c: range.s.c + idx.evidence,
              })
            ]?.l?.Target;
          if (/^https?:/i.test(link)) d.evidence = link;
        }
        if (idx.source != null) {
          const c =
            ws[
              XLSX.utils.encode_cell({
                r: first + i,
                c: range.s.c + idx.source,
              })
            ];
          if (c?.w) d.source = c.w.trim();
        }
        if (overrides.has(i)) Object.assign(d, overrides.get(i));
        const fail = (k, msg) =>
          errors.push([
            first + i + 1,
            idx[k] == null
              ? k
              : XLSX.utils.encode_col(range.s.c + idx[k]) +
                " · " +
                head[idx[k]],
            msg,
          ]);
        const n = errors.length;
        const inferred = !d.date;
        if (inferred) d.date = d.start;
        if (!d.start && !d.date) fail("start", "Falta la fecha de inicio");
        for (const [k] of campos.slice(0, 10))
          if (!d[k] && k !== "date") fail(k, "Falta el dato obligatorio");
        for (const [k, list] of Object.entries({
          process: db.processes,
          company: db.companies,
          area: db.areas,
          critical: ["Crítica", "Mayor", "Menor", "Observación"],
        })) {
          const found = list.find((x) => norm(x) === norm(d[k]));
          if (found) d[k] = found;
          else if (d[k]) fail(k, "Fuera del catálogo · " + d[k]);
        }
        const p = persons.get(
          JSON.stringify([norm(d.person), d.area, d.company]),
        );
        if (!p || (p.inactive && !d.end))
          fail(
            "person",
            "Verifica compañía y área. Solo se admite un responsable inactivo en acciones cerradas · " +
              d.person,
          );
        else d.person = p.name;
        for (const k of ["date", "start", "due", "end", "original"])
          if (d[k]) {
            d[k] = fechaExcel(d[k], book.Workbook?.WBProps?.date1904);
            if (!d[k]) fail(k, "Fecha inválida");
          }
        d.start ||= d.date;
        d.original ||= d.due;
        if (d.start < d.date || d.due < d.start)
          fail("due", "Verifica el orden de hallazgo, inicio y compromiso");
        if (d.end && (d.end < d.start || d.end > today()))
          fail("end", "El cierre debe estar entre el inicio y hoy");
        const st = norm(d.state);
        if (
          st &&
          ![
            "cerrado",
            "cerrada",
            "cierre",
            "finalizada",
            "finalizado",
            "abierta",
            "abierto",
            "pendiente",
            "en proceso",
            "cierre parcial",
            "parcial",
            "vencida",
            "vencido",
            "retrasado",
            "retrasada",
          ].includes(st)
        )
          fail("state", "Estado desconocido · " + d.state);
        if (st && /^(cerrad[oa]|cierre|finalizad[oa])$/.test(st) !== !!d.end)
          fail("state", "El estado y la fecha de cierre no coinciden");
        const parentFolio =
          norm(head[idx.source]) === "folio"
            ? d.source.replace(/^([A-Za-z0-9]{3,4}-[0-9]{4,})-[0-9]{2,}$/, "$1")
            : d.source;
        const key = norm(parentFolio),
          finger = identity(d, d);
        if (parentFolio !== d.source) {
          if (sourceIds.has(norm(d.source)))
            fail("source", "Folio de acción repetido");
          sourceIds.add(norm(d.source));
        }
        if (!key) fail("source", "Escribe un folio identificable");
        if (prior.has(key)) fail("source", "El folio ya existe en el plan");
        if (seen.has(finger))
          fail(
            "plan",
            "Posible acción duplicada. Revisa la descripción y el responsable.",
          );
        if (errors.length > n) continue;
        const e = {
          source: parentFolio,
          process: d.process,
          description: d.description,
          critical: d.critical,
          date: d.date,
        };
        if (!groups.has(key))
          groups.set(key, {
            ...e,
            id: "HSE-" + String(++eseq).padStart(5, "0"),
          });
        const parent = groups.get(key);
        if (idx.date == null) {
          parent.date = parent.date < e.date ? parent.date : e.date;
          e.date = parent.date;
        }
        if (Object.keys(e).some((k) => norm(e[k]) !== norm(parent[k]))) {
          fail("source", "El mismo folio tiene datos de hallazgo distintos");
          continue;
        }
        seen.add(finger);
        actions.push({
          ...d,
          event: parent.id,
          id: "AC-" + String(++seq).padStart(5, "0"),
          validation: d.end
            ? "closed"
            : st.includes("parcial")
              ? "partial"
              : "pending",
          history: [
            {
              type: "Importación · " + d.source,
              role: currentUser().name,
              timestamp: new Date().toISOString(),
            },
          ],
        });
      }
      progress.value = progress.max;
      const headers = ["Fila", "Columna", "Motivo"];
      review.innerHTML = `<div class="batchStatus ${errors.length ? "bad" : ""}">${errors.length ? "Corrige aquí las filas o selecciona otro archivo." : "Vista previa · Aún no se ha guardado nada."}</div><h3>Hallazgos ${groups.size} · Acciones válidas ${actions.length} · Errores ${errors.length}</h3>${errors.length ? tabla(headers, errors.slice(0, 50)) + '<button id="issues">Descargar todos los errores</button><p>Corrige el Excel y vuelve a cargarlo. Ninguna fila se guardó.</p>' : ""}<div id="sample"></div><button id="apply" class="primary" ${errors.length || !actions.length ? "disabled" : ""}>${"Confirmar importación"}</button>`;
      const bad = [...new Set(errors.map((e) => e[0]))];
      review.insertAdjacentHTML(
        "afterbegin",
        `<p class="stepLine">${bad.length + actions.length} filas · ${bad.length} por corregir · ${pending.length} ${pending.length === 1 ? "alta pendiente" : "altas pendientes"}</p>`,
      );
      if (errors.length) {
        const fix = document.createElement("div");
        fix.className = "fixList";
        for (const n of bad) {
          const button = document.createElement("button");
          button.textContent = "Corregir fila " + n;
          button.onclick = () => corregir(n - first - 1, n);
          fix.append(button);
        }
        $("issues").after(fix);
      }
      function corregir(i, n) {
        const row = rows[i],
          values = Object.fromEntries(
            campos.map(([k]) => [k, String(row[idx[k]] ?? "").trim()]),
          );
        const source =
          ws[
            XLSX.utils.encode_cell({ r: first + i, c: range.s.c + idx.source })
          ];
        if (source?.w) values.source = source.w.trim();
        Object.assign(values, overrides.get(i));
        const lists = {
          process: db.processes,
          area: db.areas,
          company: db.companies,
          critical: ["Crítica", "Mayor", "Menor", "Observación"],
        };
        const people = [...db.people, ...pending].sort(ordenar);
        openModal(
          `<h2>Corregir fila ${n}</h2><p>${esc(
            errors
              .filter((e) => e[0] === n)
              .map((e) => e[2])
              .join(" · "),
          )}</p><form><div class="grid">${campos
            .filter(([k]) => idx[k] != null || k === "start")
            .map(([k, title]) => {
              if (lists[k])
                return sel(
                  k,
                  title + " · " + values[k],
                  lists[k],
                  lists[k].find((x) => norm(x) === norm(values[k])),
                );
              if (["start", "date", "due", "end", "original"].includes(k))
                return field(
                  k,
                  title,
                  fechaExcel(
                    values[k] || (k === "start" ? values.date : ""),
                    book.Workbook?.WBProps?.date1904,
                  ),
                  "date",
                  k === "due" || k === "start",
                );
              return field(k, title, values[k], "text", false);
            })
            .join("")}</div>
        <label>Vincular responsable y su área<select id="linkPerson"><option value="">Conservar lo escrito</option>${people.map((p, j) => `<option value="${j}">${esc(p.name + " · " + p.area + (p.inactive ? " · Inactivo" : ""))}</option>`).join("")}</select></label>
        <label>Si el responsable es nuevo<select name="alta"><option value="">Usar catálogo</option><option value="active">Registrar como activo</option><option value="past">Registrar como inactivo histórico</option></select></label>
        <label class="confirmEvidence"><input type="checkbox" name="allNames">Homologar este nombre en filas de la misma compañía y área</label>${buttons("Volver a validar")}</form>`,
          (d) => {
            const { alta, allNames, ...changes } = d;
            changes.person = changes.person.trim();
            if (alta) {
              if (
                !changes.person ||
                people.some((p) => norm(p.name) === norm(changes.person))
              )
                return notify(
                  "Elige un responsable existente o escribe un nombre nuevo.",
                );
              if (alta === "past" && !changes.end)
                return notify(
                  "Indica el cierre antes de registrar un responsable histórico.",
                );
              pending.push({
                name: changes.person,
                company: d.company,
                area: d.area,
                inactive: alta === "past",
                email: "",
              });
            }
            if (allNames && values.person)
              for (let j = 1; j < rows.length; j++) {
                if (
                  ["company", "area", "person"].every(
                    (k) =>
                      norm(overrides.get(j)?.[k] ?? rows[j][idx[k]]) ===
                      norm(values[k]),
                  )
                )
                  overrides.set(j, {
                    ...overrides.get(j),
                    person: changes.person,
                    area: d.area,
                    company: d.company,
                  });
              }
            overrides.set(i, changes);
            closeModal();
            map.querySelector("button").click();
          },
        );
        $("linkPerson").onchange = (e) => {
          const person = people[e.target.value];
          if (!person) return;
          const f = e.target.form.elements;
          for (const k of ["company", "area"]) f[k].value = person[k];
          f.person.value = person.name;
          f.alta.value = "";
        };
      }
      if (errors.length)
        $("issues").onclick = () => libro([headers, ...errors], "Errores-HSE");
      const previewFields = standard
        ? orden.map((k) => campos.find((c) => c[0] === k))
        : campos;
      function preview(offset) {
        $("sample").innerHTML =
          tabla(
            previewFields.map((x) => x[1]),
            actions
              .slice(offset, offset + 25)
              .map((a) =>
                previewFields.map(([k]) => (k === "state" ? status(a) : a[k])),
              ),
          ) +
          `<button ${offset ? "" : "disabled"}>Anterior</button> Página ${1 + offset / 25} <button ${offset + 25 >= actions.length ? "disabled" : ""}>Siguiente</button>`;
        $("sample")
          .querySelectorAll("button")
          .forEach(
            (b, j) => (b.onclick = () => preview(offset + (j ? 25 : -25))),
          );
      }
      if (actions.length) preview(0);
      $("apply").onclick = async () => {
        if (
          ticket !== run ||
          !map.isConnected ||
          errors.length ||
          !actions.length
        )
          return;

        if (
          !errors.length &&
          actions.length &&
          (await confirmHse(
            `¿Agregar ${actions.length} acciones de ${bookName} al plan compartido? ${
              pending.length
                ? "Altas de responsables: " +
                  pending
                    .filter((p) => actions.some((a) => a.person === p.name))
                    .map((p) => p.name)
                    .join(", ")
                : ""
            }`,
          )) &&
          ticket === run
        )
          write(pending.length ? "hse_importar_catalogo" : "hse_importar", {
            ...(pending.length
              ? {
                  personas: pending.filter((p) =>
                    actions.some((a) => a.person === p.name),
                  ),
                }
              : {}),
            esperada: expected,
            archivo: bookName,
            hoja: book.SheetNames[sheet.value],
            nuevos: [...groups.values()],
            tareas: actions,
          });
      };
      if (review.getBoundingClientRect().top > innerHeight - 140)
        review.scrollIntoView({ block: "start" });
    };
    if (standard) map.querySelector("button").click();
  }
  sheet.onchange = columns;
  line.onchange = columns;
}
function tabla(cols, rows) {
  return (
    '<div class="scroll"><table><thead><tr>' +
    cols.map((c) => "<th>" + esc(c) + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (r) =>
          "<tr>" + r.map((c) => "<td>" + esc(c) + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>"
  );
}
