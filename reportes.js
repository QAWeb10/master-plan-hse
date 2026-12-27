function minuta() {
  if (!admin() || practice) return;
  const people = db.people.filter((p) => !p.inactive);
  const addresses = new Map(),
    missing = [];
  for (const person of people) {
    const mail = String(person.email || "")
      .trim()
      .toLowerCase();
    if (
      !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(mail) ||
      mail.endsWith(".example")
    )
      missing.push(person.name);
    else addresses.set(mail, [...(addresses.get(mail) || []), person.name]);
  }
  openModal(
    `<h2>Minutas y resúmenes</h2><form>
 <div class="grid"><label>Reporte<select id="type"><option>Minuta de seguimiento</option><option>Resumen diario</option><option>Resumen semanal</option></select></label>${field("cut", "Fecha de corte", today(), "date")}</div>
 <details class="recipients"><summary id="count"></summary><button type="button" id="all">Seleccionar todos</button> <button type="button" id="none">Quitar selección</button>
 ${[...addresses].map(([email, names]) => `<label><input type="checkbox" checked value="${esc(email)}">${esc(names.join(", ") + " · " + email)}</label>`).join("")}</details>
 ${missing.length ? `<div class="warning">Sin correo válido en Responsables · ${esc(missing.join(", "))}. Se excluirán del borrador.</div>` : ""}
 ${field("subject", "Asunto")}${text("body", "Contenido")}
 <details class="reportMore"><summary>Imprimir o copiar</summary><div class="tools"><button type="button" id="pdf">Imprimir / PDF</button><button type="button" id="copy">Copiar minuta</button><button type="button" id="mails">Copiar correos</button></div></details>
 <small>El correo se abre como borrador. Revisa los destinatarios y envía desde tu aplicación de correo.</small>
 ${buttons("Abrir correo")}</form>`,
    (d) => {
      if (!selected().length)
        return notify(
          "Selecciona al menos un destinatario con correo real en Responsables.",
        );
      if (/[\r\n]/.test(d.subject))
        return notify("El asunto debe ocupar una sola línea.");
      const href =
        "mailto:" +
        selected().map(encodeURIComponent).join(",") +
        "?subject=" +
        encodeURIComponent(d.subject) +
        "&body=" +
        encodeURIComponent(d.body);
      if (href.length > 1800)
        return notify(
          "Este borrador supera el tamaño del enlace. Usa Copiar correos y Copiar minuta para pegar ambos en Outlook.",
        );
      location.href = href;
    },
  );
  const f = $("modal").querySelector("form"),
    cut = f.elements.cut,
    body = f.elements.body;
  body.rows = 10;
  const checks = [...f.querySelectorAll("input[type=checkbox]")];
  const selected = () => checks.filter((c) => c.checked).map((c) => c.value);
  const count = () =>
    ($("count").textContent =
      `Destinatarios · ${selected().length} de ${checks.length} correos reales`);
  checks.forEach((c) => (c.onchange = count));
  count();
  for (const key of ["all", "none"])
    $(key).onclick = () => {
      checks.forEach((c) => (c.checked = key === "all"));
      count();
    };
  function update() {
    const day = cut.value,
      mode = $("type").selectedIndex;
    if (!day) return;
    const from = new Date(Date.parse(day) - (mode === 2 ? 6 : 0) * 86400000)
      .toISOString()
      .slice(0, 10);
    const within = (v) => v && v >= from && v <= day;
    const pending = db.actions
      .filter((a) => a.start <= day && (!a.end || a.end > day))
      .sort((a, b) => a.due.localeCompare(b.due));
    const closed = db.actions.filter((a) => within(a.end));
    const items = [...pending, ...(mode ? closed : [])];
    const past = pending.filter((a) => a.due < day).length;
    const header =
      $("type").value + " · " + (mode === 2 ? from + " al " : "") + day;
    f.elements.subject.value = "Máster Plan HS&E | " + header;
    body.value = [
      header,
      "",
      `Pendientes al corte · ${pending.length}   |   Vencidas · ${past}`,
      ...(mode
        ? [
            `Hallazgos del periodo · ${db.events.filter((e) => within(e.date)).length}   |   Cierres · ${closed.length}`,
          ]
        : []),
      "",
      ...items.flatMap((a) => [
        `${folio(a)} · ${ev(a).process} · ${a.person}`,
        a.plan,
        `Compromiso ${a.due} · ${a.end && a.end <= day ? "Cierre " + a.end : a.due < day ? "Vencida" : a.validation === "partial" && day === today() ? "Cierre parcial" : "Pendiente"}`,
        "",
      ]),
      "Favor de revisar los compromisos y actualizar los avances.",
    ].join("\n");
  }
  cut.onchange = $("type").onchange = update;
  update();
  async function copy(value, what) {
    if (!value) return notify("Selecciona los destinatarios antes de copiar.");
    try {
      await navigator.clipboard.writeText(value);
      notify(what + " en el portapapeles.");
    } catch {
      notify(
        "El navegador bloqueó el portapapeles. Selecciona el texto y usa Ctrl + C.",
      );
    }
  }
  $("copy").onclick = () => copy(body.value, "Minuta");
  $("mails").onclick = () => copy(selected().join("; "), "Correos");
  $("pdf").onclick = () => {
    const w = window.open("", "_blank");
    if (!w)
      return notify(
        "Permite ventanas emergentes para imprimir o guardar el PDF.",
      );
    w.document.title = f.elements.subject.value;
    w.document.body.innerHTML = `<style>body{font:11pt/1.55 Arial;margin:8%;border-top:8px solid #fc0}h1{color:#b90019;font-size:19pt}p{white-space:pre-wrap;overflow-wrap:anywhere}@page{margin:15mm}</style><h1>${esc(f.elements.subject.value)}</h1><p>${esc(body.value)}</p>`;
    w.focus();
    w.print();
  };
}
