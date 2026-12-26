const $ = id => document.getElementById(id), esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const today = () => { let d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const diff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);

const seed = { companies: ['DHL', 'P&G'], areas: ['Calidad', 'Controles Internos', 'CRyD', 'Customizado', 'Entrenamiento', 'HSE', 'Inventarios', 'Mantenimiento', 'OMS', 'Operaciones', 'PFCT Ops', 'Proyectos', 'RRHH', 'Sistemas', 'Caseta', 'Ingeniería'], processes: ['Incidente', 'Auditoría 9 Pasos', 'Recorrido GEMBA', 'Análisis de Riesgo'], people: [{ name: 'Octavio Alarcón', company: 'DHL', area: 'HSE', email: 'alarcon.nopalo@dhl.com' }], events: [], actions: [], seq: 0, eseq: 0 };

let db;

db = structuredClone(seed);
// Recuperar catálogos de versiones anteriores sin borrar registros.
if (!Array.isArray(db.people)) db.people = [];
if (!db.peopleInitialized) for (const person of seed.people) {
    if (!db.people.some(p => p.name === person.name)) db.people.push({ ...person });
}
db.peopleInitialized = true;
let page = 'Máster Plan', filters = {};

const admin = () => !currentUser().inactive && currentUser().role !== 'Visualizador';
const isOwner = () => !currentUser().inactive && currentUser().role === 'Administrador';

let revision=0, saving=false;
async function save() {
 if(saving) { alert('Espera a que termine el guardado.'); return; }
 migrateFolios(); saving=true; document.body.style.pointerEvents='none';
 try { const {users,...payload}=db; const {data,error}=await sb.rpc('hse_save',{payload,expected:revision}); if(error) throw error; revision=data; }
 catch(e){ alert('No se guardó: '+e.message+'. Se recargará la información del servidor.'); await loadState(); }
 finally {saving=false;document.body.style.pointerEvents='';render();}
}

function status(a) {
    return a.end ? 'Cerrado' : a.due < today() ? 'Retrasado' : a.validation === 'partial' ? 'Cierre parcial' : 'En Proceso';
}

function statusControl(a) {
    const st = status(a);
    const color = a.end ? 'closed' : st === 'Retrasado' ? 'late' : diff(a.due,today()) <= 3 ? 'soon' : 'in-progress';
    const label = st === 'Retrasado' && a.validation === 'partial' ? 'Parcial · Retrasado' : st;
    if (!admin()) return `<span class="pill ${color}">${label}</span>`;
    return `<select class="status-select pill ${color}" aria-label="Validar estatus ${esc(folio(a))}" onchange="changeValidation('${a.id}',this.value);this.selectedIndex=0"><option value="" selected>${label}</option><option value="pending">Pendiente</option><option value="partial">Cierre parcial</option><option value="closed">Cierre</option></select>`;
}

function changeValidation(id, value) {
    if (!admin() || !value) return;
    const a = db.actions.find(x => x.id === id);
    if (!a) return;
    if (value === 'closed' && !a.end) return finish(id);
    if (value === 'closed') return;
    if (a.end && !confirm('¿Reabrir esta acción cerrada?')) return;
    closeModal();
    openModal(`<h2>${value === 'partial' ? 'Validar cierre parcial' : 'Confirmar pendiente'}</h2><form><p>${esc(a.plan)}</p>${value === 'partial' ? '<p>Confirma que revisaste y aprobaste la evidencia parcial disponible en la carpeta compartida.</p>' : '<p>La acción seguirá abierta y conservará su fecha compromiso.</p>'}${text('reason',value === 'partial' ? 'Avance y trabajo pendiente' : 'Motivo o comentario', '', value === 'partial' || !!a.end)}${field('evidence','Referencia de evidencia','', 'text',false)}${buttons('Confirmar')}</form>`, d => {
        if ((value === 'partial' || a.end) && !d.reason.trim()) return alert('Indica el motivo o avance.');
        recordHistory(a,'Validación de avance',[{label:'Validación',before:a.end?'Cierre':a.validation||'Pendiente',after:value==='partial'?'Cierre parcial':'Pendiente'},{label:'Fecha término',before:a.end,after:''},{label:'Referencia',before:a.evidence,after:d.evidence}],d.reason);
        a.validation=value;
        a.end='';
        a.evidence=d.evidence;
        a.closeComment='';
        closeModal(); save();
    });
}

function ev(a) { return db.events.find(e => e.id === a.event) || {}; }

function options(arr, v = '') { return arr.map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join(''); }

function field(n, label, val = '', type = 'text', required = true) { return `<label>${label}<input name="${n}" type="${type}" value="${esc(val)}" ${required ? 'required' : ''}></label>`; }

function sel(n, label, arr, v = '') { return `<label>${label}<select name="${n}" required><option value="">Seleccionar</option>${options(arr, v)}</select></label>`; }

function text(n, label, v = '', req = true) { return `<label>${label}<textarea name="${n}" ${req ? 'required' : ''}>${esc(v)}</textarea></label>`; }

function openModal(html, fn) { $('modal').innerHTML = html; $('modal').showModal(); $('modal').querySelector('form').onsubmit = e => { e.preventDefault(); if (!admin())
    return; fn(Object.fromEntries(new FormData(e.target)), e.target); }; }

function closeModal() { $('modal').close(); }

function buttons(label = 'Guardar') { return `<p><button class="primary">${label}</button> <button type="button" onclick="closeModal()">Cancelar</button></p>`; }

function render() { $('global-cut').textContent = 'Corte al ' + formatDate(today()); if (!admin() && page === 'Administración')
    page = 'Dashboard'; $('nav').innerHTML = ['Dashboard', 'Máster Plan', ...(admin() ? ['Administración'] : [])].map(p => `<button class="${p === page ? 'active' : ''}" aria-current="${p === page ? 'page' : 'false'}" onclick="page='${p}';render()">${uiIcon(({Dashboard:'dashboard','Máster Plan':'actions','Administración':'settings'})[p])}<span>${p}</span></button>`).join(''); if (page === 'Dashboard')
    dashboard();
else if (page === 'Máster Plan')
    master();
else
    catalogs(); }

$('role').onchange = () => { closeModal(); render(); };

// Identidades simuladas: no representan sesiones autenticadas.
const sb=supabase.createClient('https://ockhsmzzokndlxgxkmab.supabase.co','sb_publishable_EeMjOlVrs68u9A9LRWwssA_UWV5t6lr');
let currentUserId=null;
function currentUser(){return db.users?.find(u=>u.id===currentUserId)||{inactive:true,role:'Visualizador'};}
function canManageUser(u){return admin()&&u&&u.id!==currentUserId&&u.role!=='Administrador'&&(isOwner()||u.role==='Visualizador');}
function password(){const a=crypto.getRandomValues(new Uint8Array(16));return 'Hs!7'+Array.from(a,x=>'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[x%57]||'K').join('');}
function generic(n){return n.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'.').replace(/^\.|\.$/g,'')+'@masterplan-hse.example';}
async function manage(body){const {data,error}=await sb.functions.invoke('hse-users',{body});if(error||data?.error)throw new Error(data?.error||error.message);return data;}
async function refreshUsers(){const {data,error}=await sb.from('hse_profiles').select('*');if(error)throw error;db.users=data.map(u=>({...u,initials:u.name.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase(),lastAccess:u.last_access}));}
function credentials(name,email,pw){const value=`Máster Plan HS&E\nUsuario: ${name}\nCorreo: ${email}\nContraseña temporal: ${pw}`;openModal(`<h2>Credenciales temporales</h2><form><textarea readonly rows="5">${esc(value)}</textarea><button type="button" onclick="navigator.clipboard.writeText(this.previousElementSibling.value).catch(()=>alert('Selecciona y copia el texto manualmente'))">Copiar credenciales</button>${buttons('Cerrar')}</form>`,()=>closeModal());}
function userForm(id=null){const u=db.users.find(x=>x.id===id);if(!admin()||(id&&!canManageUser(u)))return;const roles=isOwner()?['Visualizador','Gestor HSE']:['Visualizador'];openModal(`<h2>${u?'Editar usuario':'Nuevo usuario'}</h2><form>${field('name','Nombre',u?.name||'')}${field('email','Correo de acceso',u?.email||'','email')}${!u?'<button type="button" onclick="this.form.email.value=generic(this.form.name.value)">Generar correo</button>':''}${field('notification_email','Correo real de notificaciones',u?.notification_email||'','email',false)}${sel('role','Rol',roles,u?.role||'Visualizador')}${field('password',u?'Nueva contraseña (opcional)':'Contraseña temporal',u?'':password(),'text',!u)}<button type="button" onclick="this.form.password.value=password()">Generar contraseña</button>${buttons()}</form>`,async(d,f)=>{if(f.dataset.busy)return;f.dataset.busy='1';try{await manage({...d,id,action:u?'edit':'create'});await refreshUsers();closeModal();render();if(d.password)credentials(d.name,d.email,d.password);}catch(e){alert(e.message);}finally{delete f.dataset.busy;}});}
async function toggleUser(id){const u=db.users.find(x=>x.id===id);if(!canManageUser(u)||!confirm('¿Cambiar acceso de '+u.name+'?'))return;try{await manage({action:'toggle',id,inactive:!u.inactive});await refreshUsers();render();}catch(e){alert(e.message);}}
async function loadState(){const {data,error}=await sb.from('hse_state').select('*').eq('id',1).single();if(error)throw error;db={...structuredClone(seed),...data.payload};revision=data.revision;await refreshUsers();}
async function start(){const {data:{session}}=await sb.auth.getSession();if(!session)return login();currentUserId=session.user.id;await refreshUsers();const u=currentUser();if(u.inactive){await sb.auth.signOut();return login();}if(u.must_change){return changePassword();}await loadState();await sb.rpc('hse_touch');$('account-name').textContent=u.name;$('account-avatar').textContent=u.initials;$('account-role').textContent=u.role.replace('HSE','HS&E');document.querySelector('.workspace').hidden=false;document.querySelector('.global-hero').hidden=false;render();}
function login(){document.querySelector('.workspace').hidden=true;document.querySelector('.global-hero').hidden=true;const m=$('modal');m.innerHTML=`<h2>Máster Plan HS&E</h2><form>${field('email','Correo de acceso','','email')}${field('password','Contraseña','','password')}<button class="primary">Ingresar</button></form>`;if(!m.open)m.showModal();m.oncancel=e=>e.preventDefault();m.querySelector('form').onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));const {error}=await sb.auth.signInWithPassword(d);if(error)return alert(error.message);m.close();start().catch(fatal);};}
function changePassword(){const m=$('modal');m.innerHTML=`<h2>Cambiar contraseña temporal</h2><form>${field('password','Nueva contraseña','','password')}<button class="primary">Guardar</button></form>`;if(!m.open)m.showModal();m.oncancel=e=>e.preventDefault();m.querySelector('form').onsubmit=async e=>{e.preventDefault();try{await manage({action:'change',password:e.target.password.value});m.close();await start();}catch(err){alert(err.message);}};}
async function logout(){await sb.auth.signOut();location.reload();}
function fatal(e){alert('Error de conexión: '+e.message);login();}
function userRows() {
    return db.users.map(u=>`<tr><td><div class="user-identity"><span class="user-initials">${esc(u.initials)}</span><strong>${esc(u.name)}</strong></div></td><td>${esc(u.email||'Sin registrar')}<br><small>${esc(u.notification_email||'')}</small></td><td>${esc(u.role.replace('HSE','HS&E'))}</td><td><span class="pill ${u.inactive?'':'closed'}">${u.inactive?'Inactivo':'Activo'}</span></td><td>${u.lastAccess?esc(new Date(u.lastAccess).toLocaleString('es-MX')):'Sin acceso registrado'}</td><td><div class="row-tools">${canManageUser(u)?`<button onclick="userForm('${u.id}')">Editar</button><button onclick="toggleUser('${u.id}')">${u.inactive?'Reactivar':'Desactivar'}</button>`:'—'}</div></td></tr>`).join('');
}

let dashCompany = '', dashProcess = '';
// Iconos vectoriales de línea, sin dependencias externas.
function uiIcon(name) {
    const paths = {
        dashboard:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
        settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
        findings:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h4"/>',
        actions:'<path d="M9 6h11M9 12h11M9 18h11M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2"/>',
        closed:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
        pending:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
        late:'<path d="M12 3 2 20h20L12 3zM12 9v4M12 16v1"/>',
        soon:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M12 13v4l3 1"/>',
        trend:'<path d="M3 3v18h18M6 16l5-5 4 3 6-8M16 6h5v5"/>',
        plus:'<path d="M12 5v14M5 12h14"/>',
        flask:'<path d="M9 3h6M10 3v7L4 19a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-9V3M7 15h10"/>',
        reset:'<path d="M3 11a9 9 0 1 1 3 7M3 5v6h6"/>',
        search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
        pencil:'<path d="m15 5 4 4M4 20l4-1L20 7l-4-4L4 15z"/>',
        history:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
        trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7"/>',
        download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>'
    };
    return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[name] || ''}</svg>`;
}

function dashboard() {
    const a = db.actions.filter(x => (!dashCompany || x.company === dashCompany) && (!dashProcess || ev(x).process === dashProcess));
    const colors = ['#16836b','#397bc1','#e4aa36','#c84953'];
    const labels = ['Cerradas','En proceso','Por vencer','Retrasadas'];
    const bucket = x => x.end ? 0 : status(x) === 'Retrasado' ? 3 : diff(x.due,today()) <= 3 ? 2 : 1;
    const counts = rows => labels.map((_,i)=>rows.filter(x=>bucket(x)===i).length);
    const [c,open,soon,late] = counts(a), n = a.length, pct = n ? Math.round(c/n*100) : 0;
    const ontime = a.filter(x=>x.end && x.end<=x.due).length;
    const metrics = [['Hallazgos',new Set(a.map(x=>x.event)).size,'Hallazgos con acciones','▤','#397bc1'],['Acciones',n,'Compromisos registrados','≡','#397bc1'],['Cerradas',c,'Acciones terminadas','✓',colors[0]],['Pendientes',n-c,'Incluye vencidas','◷',colors[1]],['Retrasadas',late,'Requieren atención','! ',colors[3]],['Por vencer',soon,'Próximos 3 días','◷',colors[2]],['Cierre en plazo',c?Math.round(ontime/c*100)+'%':'—',`${ontime} de ${c} cierres`,'↗',colors[0]]];
    function stack(rows) { return `<div class="exec-stack">${counts(rows).map((v,i)=>`<i title="${labels[i]}: ${v}" style="width:${rows.length?100*v/rows.length:0}%;background:${colors[i]}"></i>`).join('')}</div>`; }
    function breakdown(title,get,order) {
        const names = order ? order.filter(k=>a.some(x=>get(x)===k)) : [...new Set(a.map(get).filter(Boolean))];
        return `<section class="exec-panel"><h3>${title}</h3><div class="exec-breakdown">${names.map(name=>{const rows=a.filter(x=>get(x)===name), v=counts(rows);return `<div class="exec-group"><div><b>${esc(name)}</b><strong>${Math.round(v[0]/rows.length*100)}%</strong></div>${stack(rows)}<small>${v[0]} de ${rows.length} cerradas · ${v[3]} retrasadas</small></div>`;}).join('')||'<p class="muted">Sin acciones registradas</p>'}</div></section>`;
    }
    let cursor=0; const gradient=counts(a).map((v,i)=>{const start=cursor;cursor+=n?100*v/n:0;return `${colors[i]} ${start}% ${cursor}%`;}).join(',');
    const urgent=a.filter(x=>bucket(x)>=2).sort((x,y)=>x.due.localeCompare(y.due));
    $('view').innerHTML=`<div class="exec-dashboard"><div class="exec-toolbar"><div class="exec-title"><h2>Resumen ejecutivo</h2></div>
    <div class="exec-filters"><label>Compañía <select onchange="dashCompany=this.value;dashboard()"><option value="">Todas</option>${options(db.companies,dashCompany)}</select></label><label>Proceso <select onchange="dashProcess=this.value;dashboard()"><option value="">Todos</option>${options(db.processes,dashProcess)}</select></label><button onclick="dashCompany='';dashProcess='';dashboard()" aria-label="Restablecer filtros" title="Restablecer filtros">${uiIcon('reset')}</button></div></div>
    <div class="exec-metrics">${metrics.map(([k,v,sub,icon,color],index)=>`<div class="exec-kpi" style="--accent:${color}"><div><span>${k}</span><i>${uiIcon(['findings','actions','closed','pending','late','soon','trend'][index])}</i></div><strong>${v}</strong><small>${sub}</small></div>`).join('')}</div>
    <div class="exec-main"><div class="exec-summary-row"><section class="exec-panel exec-overview"><h3>Avance global <small>Acciones por estado</small></h3><div class="exec-ring-layout"><div class="exec-ring" style="background:${n?'conic-gradient('+gradient+')':'#e4eaf1'}"><div><strong>${n?pct+'%':'—'}</strong><small>Avance de cierre</small></div></div><div class="exec-legend">${counts(a).map((v,i)=>`<div><i style="background:${colors[i]}"></i><span>${labels[i]}</span><b>${v}</b><small>${n?Math.round(v/n*100):0}%</small></div>`).join('')}</div></div><div class="exec-note">${n-c} acciones abiertas · ${late+soon} requieren atención inmediata</div></section><section class="exec-panel exec-critical"><h3>Prioridad por criticidad <small>Acciones abiertas</small></h3>${['Crítica','Mayor','Menor','Observación'].map(k=>{const rows=a.filter(x=>ev(x).critical===k&&!x.end), v=counts(rows);return `<div class="exec-risk"><b>${k}</b><strong>${rows.length}</strong><span>${v[3]} vencidas</span>${stack(rows)}</div>`;}).join('')}</section>${breakdown('Avance por proceso',x=>ev(x).process,db.processes)}</div>
    <div class="exec-work-row"><section class="exec-panel exec-urgent"><h3>Agenda de atención <small>${urgent.length} acciones · vencidas y próximos 3 días</small></h3><div class="scroll"><table><thead><tr><th>Folio</th><th>Acción</th><th>Responsable</th><th>Fecha límite</th><th>Prioridad</th><th></th></tr></thead><tbody>${urgent.map(x=>{const d=diff(x.due,today());return `<tr><td>${esc(folio(x))}</td><td>${esc(x.plan)}</td><td>${esc(x.person)}</td><td>${formatDate(x.due)}</td><td><span class="exec-due ${d<0?'late':'soon'}">${d<0?Math.abs(d)+' d de retraso':d===0?'Vence hoy':'En '+d+' d'}</span></td><td>${statusControl(x)} ${actionOptions(x)}</td></tr>`;}).join('')||'<tr><td colspan="6" class="muted">Sin acciones que requieran atención.</td></tr>'}</tbody></table></div></section><div class="exec-dimensions">${breakdown('Por compañía',x=>x.company)}${breakdown('Por área',x=>x.area)}${breakdown('Por responsable',x=>x.person)}</div></div></div></div>`;
}

function formatDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value.split('-').reverse().join('/') : esc(value || '—');
}

function filtered() { return db.actions.filter(a => { let e = ev(a); return (!filters.q || [folio(a), a.id, e.id, e.description, a.plan, a.person].join(' ').toLowerCase().includes(filters.q.toLowerCase())) && ['company', 'area', 'person', 'status', 'process', 'critical'].every(k => !filters[k] || filters[k] === (k === 'status' ? status(a) : ['process', 'critical'].includes(k) ? e[k] : a[k])); }); }

// Folios visibles relacionados; las claves internas no cambian.
function folio(a) {
    return a.displayFolio || a.id;
}

const defaultPrefixes = new Map([
    ['Incidente', 'INC'],
    ['Auditoría 9 Pasos', 'A9P'],
    ['Recorrido GEMBA', 'GEM'],
    ['Análisis de Riesgo', 'ADR']
]);

function processPrefix(name) {
    return Object.hasOwn(db.prefixes, name) ? db.prefixes[name] : '';
}

function initializePrefixes() {
    db.prefixes = Object.assign(Object.create(null), db.prefixes || {});
    for (const name of db.processes) {
        if (processPrefix(name)) continue;
        const used = new Set(Object.values(db.prefixes));
        let prefix = defaultPrefixes.get(name);
        if (!prefix || used.has(prefix)) {
            let n = 1;
            do { prefix = 'P' + String(n++).padStart(3, '0'); } while (used.has(prefix));
        }
        db.prefixes[name] = prefix;
    }
}

function migrateFolios() {
    initializePrefixes();
    db.eseq = Math.max(db.eseq || 0, ...db.events.map(e => Number(e.id.split('-').pop()) || 0));
    db.seq = Math.max(db.seq || 0, ...db.actions.map(a => Number(a.id.split('-').pop()) || 0));
    const counters = new Map();
    for (const event of db.events) {
        const number = (counters.get(event.process) || 0) + 1;
        counters.set(event.process, number);
        event.displayFolio = processPrefix(event.process) + '-' + String(number).padStart(4, '0');
        const actions = db.actions.filter(action => action.event === event.id);
        actions.forEach((action, position) => {
            action.displayFolio = event.displayFolio + '-' + String(position + 1).padStart(2, '0');
        });
    }
}

function loadExamples() {
    if (!admin() || !confirm('¿Cargar 12 hallazgos ficticios y 24 acciones? Se reemplazarán únicamente los ejercicios ficticios anteriores.')) return;
    const person = seed.people[0];
    const existing = db.people.find(p => p.name === person.name);
    if (existing && (existing.inactive || existing.company !== person.company || existing.area !== person.area)) {
        return alert('Activa a Octavio Alarcón en DHL / HSE antes de cargar los ejercicios.');
    }
    if (!existing) db.people.push({...person});
    for (const [key, value] of [['companies',person.company],['areas',person.area]]) {
        if (!db[key].includes(value)) db[key].push(value);
    }
    const dateOffset = days => {
        const date = new Date(today() + 'T12:00:00Z');
        date.setUTCDate(date.getUTCDate() + days);
        return date.toISOString().slice(0,10);
    };
    const examples = [
    [
        "Incidente",
        "Crítica",
        "Caída simulada de material",
        [
            [
                "Revisar estabilidad de tarimas",
                -3,
                false
            ],
            [
                "Validar medidas de contención",
                7,
                false
            ]
        ]
    ],
    [
        "Incidente",
        "Mayor",
        "Golpe simulado a rack",
        [
            [
                "Inspeccionar estructura",
                2,
                false
            ],
            [
                "Actualizar ruta de montacargas",
                -1,
                true
            ]
        ]
    ],
    [
        "Incidente",
        "Menor",
        "Tropiezo simulado en pasillo",
        [
            [
                "Retirar obstáculos",
                -4,
                true
            ],
            [
                "Verificar orden del pasillo",
                10,
                false
            ]
        ]
    ],
    [
        "Auditoría 9 Pasos",
        "Mayor",
        "Registro de inspección incompleto",
        [
            [
                "Actualizar formato",
                -3,
                false
            ],
            [
                "Verificar registros",
                7,
                false
            ]
        ]
    ],
    [
        "Auditoría 9 Pasos",
        "Menor",
        "Capacitación sin registro",
        [
            [
                "Completar evidencia",
                2,
                false
            ],
            [
                "Revisar matriz de capacitación",
                -1,
                true
            ]
        ]
    ],
    [
        "Auditoría 9 Pasos",
        "Observación",
        "Control visual desactualizado",
        [
            [
                "Actualizar tablero",
                -4,
                true
            ],
            [
                "Validar actualización",
                10,
                false
            ]
        ]
    ],
    [
        "Recorrido GEMBA",
        "Mayor",
        "Señalización poco visible",
        [
            [
                "Reubicar señalética",
                -3,
                false
            ],
            [
                "Inspeccionar visibilidad",
                7,
                false
            ]
        ]
    ],
    [
        "Recorrido GEMBA",
        "Menor",
        "Material fuera de ubicación",
        [
            [
                "Ordenar zona",
                2,
                false
            ],
            [
                "Verificar ubicación",
                -1,
                true
            ]
        ]
    ],
    [
        "Recorrido GEMBA",
        "Observación",
        "Demarcación desgastada",
        [
            [
                "Repintar líneas",
                -4,
                true
            ],
            [
                "Validar demarcación",
                10,
                false
            ]
        ]
    ],
    [
        "Análisis de Riesgo",
        "Crítica",
        "Riesgo de interacción peatón vehículo",
        [
            [
                "Revisar segregación",
                -3,
                false
            ],
            [
                "Validar controles",
                7,
                false
            ]
        ]
    ],
    [
        "Análisis de Riesgo",
        "Mayor",
        "Riesgo ergonómico en manejo manual",
        [
            [
                "Evaluar tarea",
                2,
                false
            ],
            [
                "Definir ayudas mecánicas",
                -1,
                true
            ]
        ]
    ],
    [
        "Análisis de Riesgo",
        "Menor",
        "Riesgo de tropiezo por cableado",
        [
            [
                "Reubicar cableado",
                -4,
                true
            ],
            [
                "Verificar ruta segura",
                10,
                false
            ]
        ]
    ]
];
    const oldDemoIds = new Set(db.events.filter(e => e.demo).map(e => e.id));
    db.actions = db.actions.filter(a => !oldDemoIds.has(a.event));
    db.events = db.events.filter(e => !oldDemoIds.has(e.id));
    for (const [process, critical, description, actions] of examples) {
        if (!db.processes.includes(process)) db.processes.push(process);
        const id = 'HSE-' + String(++db.eseq).padStart(5,'0');
        db.events.push({id,process,critical,description:'[FICTICIO] ' + description,date:dateOffset(-7),demo:true});
        for (const [plan, offset, closed] of actions) {
            const due = dateOffset(offset);
            db.actions.push({id:'AC-'+String(++db.seq).padStart(5,'0'),event:id,plan,company:person.company,area:person.area,person:person.name,start:dateOffset(-7),due,original:due,end:closed?dateOffset(-2):'',comments:'Ejercicio ficticio; no corresponde a un evento real.',history:[],evidence:closed?'Simulación de cierre':''});
        }
    }
    save();
}

function master() {
    $('view').innerHTML = `
        <div class="page-heading master-heading"><div>
        <h2>Máster Plan</h2></div><div class="master-tools">
        ${admin() ? `<button class="tool-button demo-button" onclick="loadExamples()">${uiIcon('flask')} Ejercicios ficticios</button><button class="primary tool-button" onclick="newEvent()">${uiIcon('plus')} Nuevo hallazgo</button>` : ''}</div></div>
        <section class="register">
            <div class="filters">
                <label class="filter-field search-field"><span>Búsqueda</span><div class="search-shell">${uiIcon('search')}<input id="search" placeholder="Folio, hallazgo o responsable" value="${esc(filters.q || '')}" oninput="filters.q=this.value;rows()"></div></label>
                ${[['company','Compañía',db.companies],['process','Proceso',db.processes],['area','Área',db.areas],['person','Responsable',[...new Set([...db.people.map(p=>p.name),...db.actions.map(a=>a.person)])]],['critical','Criticidad',['Crítica','Mayor','Menor','Observación']],['status','Estatus',['En Proceso','Cierre parcial','Retrasado','Cerrado']]].map(([k,l,arr])=>`<label class="filter-field"><span>${l}</span><select aria-label="${l}" onchange="filters.${k}=this.value;this.classList.toggle('selected-filter',!!this.value);rows()" class="${filters[k]?'selected-filter':''}"><option value="">Todos</option>${options(arr,filters[k])}</select></label>`).join('')}
                <button class="tool-button reset-button" onclick="filters={};master()" title="Limpiar filtros" aria-label="Limpiar filtros">${uiIcon('reset')} Limpiar</button>
            </div>
            
            <div id="rows"></div>
        </section>`;
    rows();
}

function actionRow(a) {
    const e = ev(a), st = status(a);
    return `<tr class="action-row">
        <td class="folio"><span class="relation-mark" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2v6a3 3 0 0 0 3 3h5"/><path d="m9 8 3 3-3 3"/></svg></span> ${esc(folio(a))}</td><td>${esc(a.company)}</td><td class="process-cell context-cell">${esc(e.process)}</td>
        <td class="long finding-description context-cell">${esc(e.description)}</td><td class="context-cell"><span class="critical ${e.critical==='Crítica'?'late':''}">${esc(e.critical)}</span></td>
        <td class="long action-plan">${esc(a.plan)}</td><td>${esc(a.area)}</td><td class="action-owner">${esc(a.person)}</td>
        <td class="date">${formatDate(a.start)}</td><td class="date action-due">${formatDate(a.due)}</td><td class="date">${formatDate(a.end)}</td>
        <td>${statusControl(a)}</td>
        <td class="long">${esc(a.comments || '—')}</td><td>${actionOptions(a)}</td></tr>`;
}

function orderedActions(actions) {
    return [...actions].sort((a, b) => folio(a).localeCompare(folio(b), 'es', {numeric: true}));
}

// La expansión es un estado de presentación, no modifica los registros.
const expandedFindings = new Set();

function toggleFinding(id) {
    if (expandedFindings.has(id)) {
        expandedFindings.delete(id);
    } else {
        expandedFindings.add(id);
    }
    rows();
    document.getElementById('toggle-' + id)?.focus({preventScroll: true});
}

function expandVisibleFindings(expand) {
    for (const action of filtered()) {
        if (expand) expandedFindings.add(action.event);
        else expandedFindings.delete(action.event);
    }
    rows();
}

function rows() {
    const scrollTop = $('rows').querySelector('.master-scroll')?.scrollTop || 0;
    const scrollLeft = $('rows').querySelector('.master-scroll')?.scrollLeft || 0;
    const actions = orderedActions(filtered());
    const events = new Set(actions.map(a => a.event));
    let previous = null;
    let previousProcess = null;
    const counts = new Map();
    for (const a of actions) {
        const name = ev(a).process;
        if (!counts.has(name)) counts.set(name, {events: new Set(), actions: 0});
        counts.get(name).events.add(a.event);
        counts.get(name).actions++;
    }
    const content = actions.map(a => {
        const first = a.event !== previous;
        previous = a.event;
        const e = ev(a);
        let heading = '';
        if (e.process !== previousProcess) {
            const c = counts.get(e.process);
            heading += `<tr class="process-heading"><td colspan="14"><div class="hierarchy-label"><span class="process-prefix">${esc(processPrefix(e.process))}</span><strong>${esc(e.process)}</strong><small>${c.events.size} hallazgo(s) · ${c.actions} acción(es)</small></div></td></tr>`;
            previousProcess = e.process;
        }
        if (first) {
            const matching = actions.filter(x => x.event === a.event);
            const all = db.actions.filter(x => x.event === a.event);
            const open = expandedFindings.has(a.event);
            const closed = matching.filter(x => status(x) === 'Cerrado').length;
            const late = matching.filter(x => status(x) === 'Retrasado').length;
            const pending = matching.length - closed - late;
            heading += `<tr class="finding-heading"><td colspan="14"><div class="hierarchy-label"><button id="toggle-${esc(a.event)}" class="finding-toggle" aria-expanded="${open}" onclick="toggleFinding('${a.event}')" title="${open?'Contraer':'Expandir'} acciones"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg><span>${esc(e.displayFolio || e.id)}</span></button><strong>${esc(e.description)}</strong><div class="finding-summary" ${open ? 'hidden' : ''}><small>${esc(e.critical)} · ${matching.length}/${all.length} acciones</small><span class="summary-status closed" title="Cerradas">${closed} cerr.</span><span class="summary-status in-progress" title="En proceso">${pending} proc.</span><span class="summary-status late" title="Retrasadas">${late} retr.</span></div>${admin() ? ` <div class="finding-tools"><button type="button" class="related-button" title="Agregar acción" aria-label="Agregar acción al hallazgo ${esc(e.displayFolio || e.id)}" onclick="newAction('${a.event}')">${uiIcon('plus')}</button><button type="button" class="finding-delete" title="Eliminar hallazgo" aria-label="Eliminar hallazgo ${esc(e.displayFolio || e.id)}" onclick="deleteEvent('${a.event}')">${uiIcon('trash')}</button></div>` : ''}</div></td></tr>`;
        }
        return heading + (expandedFindings.has(a.event) ? actionRow(a) : '');
    }).join('');
    $('rows').innerHTML = `<div class="result-count">${actions.length} ${actions.length===1?'acción':'acciones'} · ${events.size} ${events.size===1?'hallazgo':'hallazgos'} <div class="finding-controls"><button type="button" onclick="expandVisibleFindings(true)">Expandir todos</button><button type="button" onclick="expandVisibleFindings(false)">Contraer todos</button><button class="tool-button export-button" onclick="exportCSV()">${uiIcon('download')} Exportar CSV</button></div></div>
        <div class="scroll master-scroll"><table class="master-table"><thead><tr>${['Folio','Compañía','Proceso','Descripción del hallazgo','Criticidad','Plan de acción','Área','Responsable','Fecha inicio','Fecha compromiso','Fecha término','Estatus','Comentarios','Opciones'].map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${content || '<tr><td colspan="14" class="empty">No hay registros para mostrar.</td></tr>'}</tbody></table></div>`;
    const scroll = $('rows').querySelector('.master-scroll');
    scroll.scrollTop = scrollTop;
    scroll.scrollLeft = scrollLeft;
}

function newEvent() {
    if (!admin()) return;
    capture(null);
}

function capture(eventId, draft = {}) {
    if (!admin()) return;
    const existing = db.events.find(e => e.id === eventId);
    const pending = draft.actions || [{}];
    openModal(`<h2>${existing ? 'Agregar acción relacionada' : 'Nuevo hallazgo HSE'}</h2><form>
        ${existing ? `<p><b>${esc(existing.displayFolio || existing.id)}</b> · ${esc(existing.description)}</p>` : `<div class="grid">${sel('process','Proceso',db.processes,draft.process)}${sel('critical','Criticidad',['Crítica','Mayor','Menor','Observación'],draft.critical)}${field('date','Fecha del hallazgo',draft.date || today(),'date')}</div>${text('description','Descripción del hallazgo',draft.description || '')}`}
        <div id="actionFields"></div>
        <button type="button" id="moreAction">＋ Agregar otra acción</button>
        ${buttons('Guardar registro')}</form>`, (_, form) => {
        const actions = collect();
        if (actions.some(a => !a.plan.trim() || a.due < a.start || !db.people.some(p => !p.inactive && p.name === a.person && p.company === a.company && p.area === a.area))) return alert('Revisa las acciones, responsables y fechas.');
        const id = existing ? existing.id : 'HSE-' + String(++db.eseq).padStart(5,'0');
        if (!existing) db.events.push({id, ...headerData()});
        for (const a of actions) db.actions.push({...a, id:'AC-'+String(++db.seq).padStart(5,'0'),event:id,original:a.due,end:'',history:[]});
        closeModal(); save();
    });
    const form = $('modal').querySelector('form');
    function headerData() {
        return Object.fromEntries(['process','critical','date','description'].filter(k => form.elements.namedItem(k)).map(k => [k,form.elements.namedItem(k).value]));
    }
    function collect() {
        return [...$('actionFields').children].map(block => Object.fromEntries([...block.querySelectorAll('[data-field]')].map(el => [el.dataset.field,el.value])));
    }
    function append(a = {}) {
        const block = document.createElement('section');
        block.className = 'capture-action';
        block.innerHTML = `<h3>Plan de acción</h3>${text('plan','Acción requerida',a.plan || '')}<div class="grid">${sel('company','Compañía',db.companies,a.company || 'DHL')}${sel('area','Área',db.areas,a.area || 'HSE')}${sel('person','Responsable',[])}${field('start','Fecha inicio',a.start || today(),'date')}${field('due','Fecha compromiso',a.due || '','date')}</div>${text('comments','Comentarios',a.comments || '',false)}<div class="inline-tools"><button type="button" class="quick">＋ Responsable</button><button type="button" class="remove danger">Quitar acción</button></div>`;
        for (const el of block.querySelectorAll('[name]')) { el.dataset.field = el.name; el.removeAttribute('name'); }
        const get = k => block.querySelector(`[data-field="${k}"]`);
        function sync(preferred = '') {
            const matches = db.people.filter(p => !p.inactive && p.company === get('company').value && p.area === get('area').value);
            get('person').innerHTML = '<option value="">Seleccionar</option>' + options(matches.map(p=>p.name),preferred || (matches.length===1?matches[0].name:''));
        }
        get('company').onchange = () => sync(); get('area').onchange = () => sync(); sync(a.person);
        block.querySelector('.remove').onclick = () => { if ($('actionFields').children.length > 1) block.remove(); else alert('Debe existir al menos una acción.'); };
        block.querySelector('.quick').onclick = () => {
            const actions = collect(), header = headerData(), index = [...$('actionFields').children].indexOf(block);
            closeModal();
            personForm(null, person => { actions[index] = {...actions[index],company:person.company,area:person.area,person:person.name}; capture(eventId,{...header,actions}); }, () => capture(eventId,{...header,actions}), actions[index]);
        };
        $('actionFields').append(block);
    }
    pending.forEach(append);
    $('moreAction').onclick = () => append();
}

function newAction(id) { capture(id); }

function actionOptions(a) {
    const id = a.id;
    const iconButton = (icon,label,handler) => `<button type="button" class="row-icon ${icon}" title="${label}" aria-label="${label} ${esc(folio(a))}" onclick="${handler}('${id}')">${uiIcon(icon)}</button>`;
    return `<div class="action-options compact-action-options">${admin() ? iconButton('pencil','Editar','edit') : ''}${iconButton('history','Historial','historyView')}${admin() ? iconButton('trash','Eliminar','deleteAction') : ''}</div>`;
}

function recordHistory(a, type, changes, reason = '') {
    if (!Array.isArray(a.history)) a.history = [];
    a.history.push({ timestamp: new Date().toISOString(), role: $('role').value, type, changes, reason });
}

function historyView(id) {
    const a = db.actions.find(x => x.id === id);
    if (!a) return;
    const entries = (a.history || []).slice().reverse().map(h => {
        if (typeof h === 'string') return `<article class="history-entry"><p>${esc(h)}</p><small>Registro anterior · usuario y hora no disponibles</small></article>`;
        return `<article class="history-entry"><strong>${esc(h.type)}</strong><small>${esc(new Date(h.timestamp).toLocaleString('es-MX'))} · ${esc(h.role)} (rol local, sin identidad verificada)</small>
            ${(h.changes || []).map(c => `<p><b>${esc(c.label)}</b>: ${esc(c.before || '—')} → ${esc(c.after || '—')}</p>`).join('')}
            ${h.reason ? `<p><b>Justificación:</b> ${esc(h.reason)}</p>` : ''}</article>`;
    }).join('');
    closeModal();
    $('modal').innerHTML = `<h2>Historial · ${esc(folio(a))}</h2>
        <div class="history-dates"><p><b>Compromiso original:</b> ${esc(formatDate(a.original || a.due))}</p><p><b>Compromiso actual:</b> ${esc(formatDate(a.due))}</p></div>
        ${a.validation === 'partial' ? `<p><b>Validación:</b> Cierre parcial · ${esc(a.evidence || 'Sin enlace')}</p>` : ''}
        ${a.end ? `<p><b>Fecha de cierre:</b> ${esc(formatDate(a.end))}</p><p><b>Referencia de evidencia:</b> ${esc(a.evidence || '—')}</p>` : ''}
        <div class="history-list">${entries || '<p>Sin movimientos registrados.</p>'}</div>
        <p><button onclick="closeModal()">Cerrar</button></p>`;
    $('modal').showModal();
}

function edit(id) {
    if (!admin()) return;
    const a = db.actions.find(x => x.id === id);
    if (!a) return;
    const e = ev(a);
    closeModal();
    openModal(`<h2>Editar · ${esc(folio(a))}</h2><form><div class="grid">${sel('company','Compañía',db.companies,a.company)}${sel('area','Área',db.areas,a.area)}${sel('person','Responsable',[a.person],a.person)}${field('start','Fecha inicio',a.start,'date')}${field('due','Fecha compromiso',a.due,'date')}</div>${text('plan','Plan de acción',a.plan)}${text('comments','Comentarios',a.comments,false)}${text('reason','Justificación si cambia el compromiso','',false)}${buttons()}</form>`, d => {
        if (!d.plan.trim() || d.due < d.start || (a.end && d.start > a.end)) return alert('Revisa las fechas y el plan.');
        if (d.due !== a.due && !d.reason.trim()) return alert('Justifica el cambio de compromiso.');
        if (!db.people.some(p=>!p.inactive && p.name===d.person && p.company===d.company && p.area===d.area) && !(d.person===a.person && d.company===a.company && d.area===a.area)) return alert('Selecciona un responsable válido.');
        const fields = [['company','Compañía'],['area','Área'],['person','Responsable'],['start','Fecha inicio'],['due','Fecha compromiso'],['plan','Plan de acción'],['comments','Comentarios']];
        const changes = fields.filter(([k])=>(a[k]||'')!==d[k]).map(([k,label])=>({label,before:a[k],after:d[k]}));
        if (changes.length) recordHistory(a,d.due!==a.due?'Reprogramación y edición':'Actualización',changes,d.reason);
        for (const [k] of fields) a[k]=d[k];
        closeModal(); save();
    });
    const form = $('modal').querySelector('form');
    const sync = () => {
        const names = db.people.filter(p=>!p.inactive && p.company===form.elements.company.value && p.area===form.elements.area.value).map(p=>p.name);
        if (form.elements.company.value===a.company && form.elements.area.value===a.area && !names.includes(a.person)) names.push(a.person);
        const previous=form.elements.person.value;
        form.elements.person.innerHTML='<option value="">Seleccionar</option>'+options(names,names.includes(previous)?previous:names.length===1?names[0]:'');
    };
    form.elements.company.onchange=sync;
    form.elements.area.onchange=sync;
    sync();
}

function finish(id) {
    if (!admin()) return;
    const a = db.actions.find(x => x.id === id);
    if (!a || a.end) return;
    closeModal();
    openModal(`<h2>Cerrar acción · ${esc(folio(a))}</h2>
        <form class="quick-close-form">
            <p class="close-plan">${esc(a.plan)}</p>
            ${field('end', 'Fecha de término', today(), 'date')}
            <details class="close-extra">
                <summary>Agregar evidencia o comentario (opcional)</summary>
                ${field('evidence', 'Referencia o enlace de evidencia', '', 'text', false)}
                ${text('closeComment', 'Comentario de cierre', '', false)}
            </details>
            <p class="close-confirm-note">Al confirmar, declaras que revisaste la evidencia y que está en la carpeta compartida con P&amp;G.</p>
            <div class="close-buttons"><button type="button" onclick="closeModal()">Cancelar</button><button type="submit" class="quick-close-confirm">${uiIcon('closed')} Confirmar cierre</button></div>
        </form>`, d => {
        if (!admin() || a.end) return;
        if (!d.end || d.end < a.start || d.end > today()) return alert('Fecha de término inválida.');
        recordHistory(a, 'Cierre validado', [
            {label:'Fecha de término',before:a.end,after:d.end},
            {label:'Evidencia',before:a.evidence,after:d.evidence},
            {label:'Comentario de cierre',before:a.closeComment,after:d.closeComment}
        ], 'Evidencia revisada y disponible en la carpeta compartida con P&G.');
        a.end = d.end;
        a.validation = 'closed';
        a.evidence = d.evidence;
        a.closeComment = d.closeComment;
        closeModal();
        save();
    });
    const date = $('modal').querySelector('[name="end"]');
    date.min = a.start;
    date.max = today();
}

let catalogTab = 'people';
let catalogPage = 1;
let catalogSize = 10;
let catalogQuery = '';
function selectCatalog(key) {
    catalogTab = key;
    catalogPage = 1;
    catalogQuery = '';
    catalogs();
}
function paginateCatalog() {
    const rows = [...document.querySelectorAll('.catalog-table tbody tr')];
    const matching = rows.filter(row => row.textContent.toLowerCase().includes(catalogQuery.toLowerCase()));
    const pages = Math.max(1, Math.ceil(matching.length / catalogSize));
    catalogPage = Math.min(pages, Math.max(1, catalogPage));
    const visible = new Set(matching.slice((catalogPage - 1) * catalogSize, catalogPage * catalogSize));
    rows.forEach(row => row.hidden = !visible.has(row));
    $('catalogCount').textContent = `${matching.length} registros · Página ${catalogPage} de ${pages}`;
    $('catalogPrev').disabled = catalogPage === 1;
    $('catalogNext').disabled = catalogPage === pages;
}

function catalogs() {
    const tabs = [['people','Responsables'],['companies','Compañías'],['areas','Áreas'],['processes','Procesos'],['users','Usuarios y accesos']];
    const label = tabs.find(x=>x[0]===catalogTab)[1];
    const people = catalogTab === 'people';
    const users = catalogTab === 'users';
    $('view').innerHTML = `<div class="page-heading"><div><h2>Administración</h2><p>Catálogos y accesos del Máster Plan</p></div></div>
        <section class="catalog-panel"><div class="catalog-tabs">${tabs.map(([k,l])=>`<button class="${k===catalogTab?'selected':''}" onclick="selectCatalog('${k}')">${l} <small>${db[k].length}</small></button>`).join('')}</div>
        <div class="catalog-heading"><h3>${label}</h3><button class="primary" onclick="${users?'userForm()':people?'personForm()':`catalogForm('${catalogTab}')`}">${users?(isOwner()?"＋ Nuevo usuario":"＋ Nuevo visualizador"):"＋ Agregar"}</button></div>${users?'<p class="access-note">Accesos reales · Supabase</p>':''}
        <div><input class="catalog-search" value="${esc(catalogQuery)}" placeholder="Buscar en ${label.toLowerCase()}" oninput="filterCatalog(this.value)">
        <div class="scroll"><table class="catalog-table"><thead><tr>${(users?['Usuario','Correo','Rol','Acceso','Última entrada','Opciones']:people?['Nombre','Compañía','Área','Correo','Estado','Opciones']:(catalogTab==='processes'?['Nombre','Prefijo','Opciones']:['Nombre','Opciones'])).map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${users?userRows():people?db.people.map((p,i)=>`<tr><td>${esc(p.name)}</td><td>${esc(p.company)}</td><td>${esc(p.area)}</td><td>${esc(p.email)}</td><td><span class="pill ${p.inactive?'':'closed'}">${p.inactive?'Inactivo':'Activo'}</span></td><td><div class="row-tools"><button onclick="personForm(${i})">Editar</button><button onclick="${p.inactive?'reactivate':'deactivatePerson'}(${i})">${p.inactive?'Reactivar':'Desactivar'}</button><button class="danger" onclick="removePerson(${i})">Eliminar</button></div></td></tr>`).join(''):db[catalogTab].map((x,i)=>`<tr><td>${esc(x)}</td>${catalogTab==='processes'?`<td>${esc(processPrefix(x))}</td>`:''}<td><div class="row-tools"><button onclick="catalogForm('${catalogTab}',${i})">Editar</button><button class="danger" onclick="removeCatalog('${catalogTab}',${i})">Eliminar</button></div></td></tr>`).join('')}</tbody></table></div><div class="catalog-pagination"><span id="catalogCount"></span><label>Por página <select onchange="catalogSize=Number(this.value);catalogPage=1;paginateCatalog()">${[10,25,50].map(n=>`<option ${n===catalogSize?'selected':''}>${n}</option>`).join('')}</select></label><button id="catalogPrev" onclick="catalogPage--;paginateCatalog()">Anterior</button><button id="catalogNext" onclick="catalogPage++;paginateCatalog()">Siguiente</button></div></div></section>`;
    paginateCatalog();
}
function filterCatalog(value) {
    catalogQuery = value;
    catalogPage = 1;
    paginateCatalog();
}
function catalogForm(key,index=null) {
    if (!admin()) return;
    const old = index===null?'':db[key][index];
    openModal(`<h2>${index===null?'Agregar':'Editar'} elemento</h2><form>${field('value','Nombre',old)}${key==='processes'?field('prefix','Prefijo único (3 o 4 caracteres)',processPrefix(old)):''}${buttons()}</form>`,d=>{
        const value=d.value.trim();
        if (!value || db[key].some((x,i)=>i!==index && x.toLowerCase()===value.toLowerCase())) return alert('Nombre vacío o duplicado.');
        if (key === 'processes') {
            const prefix = d.prefix.trim().toUpperCase();
            if (!/^[A-Z0-9]{3,4}$/.test(prefix) || Object.entries(db.prefixes).some(([name,p]) => name !== old && p === prefix)) return alert('Usa un prefijo único de 3 o 4 letras o números.');
            if (old) delete db.prefixes[old];
            db.prefixes[value] = prefix;
        }
        if(index===null) db[key].push(value);
        else {
            const prop={companies:'company',areas:'area',processes:'process'}[key];
            for(const item of [...db.people,...db.actions,...db.events]) if(item[prop]===old) item[prop]=value;
            db[key][index]=value;
            if(filters[prop]===old) filters[prop]=value;
        }
        closeModal();save();
    });
}
function removeCatalog(key,index) {
    if(!admin()) return;
    const value=db[key][index], prop={companies:'company',areas:'area',processes:'process'}[key];
    if([...db.people,...db.actions,...db.events].some(x=>x[prop]===value)) return alert('Este elemento está en uso. Reasigna sus registros antes de eliminarlo.');
    if(confirm('¿Eliminar '+value+'?')) {db[key].splice(index,1); if(key==='processes') delete db.prefixes[value]; if(filters[prop]===value) delete filters[prop]; save();}
}
function deactivatePerson(i) {
    if(admin() && confirm('¿Desactivar responsable?')) {db.people[i].inactive=true;save();}
}

function personForm(index = null, after = null, cancel = null, defaults = {}) {
    if (!admin()) return;
    const old = index === null ? null : db.people[index];
    const p = old || defaults;
    openModal(`<h2>${old?'Editar':'Nuevo'} responsable</h2><form>${field('name','Nombre completo',old?.name || '')}<div class="grid">${sel('company','Compañía',db.companies,p.company)}${sel('area','Área',db.areas,p.area)}</div>${field('email','Correo (opcional en pruebas)',old?.email || '','email',false)}<p><button class="primary">Guardar responsable</button> <button type="button" id="cancelPerson">Cancelar</button></p></form>`, d => {
        d.name = d.name.trim();
        if (!d.name || db.people.some((p,i)=>i!==index && p.name.toLowerCase()===d.name.toLowerCase())) return alert('Nombre vacío o duplicado.');
        if (old) { if (old.name !== d.name && db.actions.some(a=>a.person===old.name)) return alert("No se puede cambiar el nombre de un responsable con historial; desactívalo y crea otro."); Object.assign(old,d); } else { if (!registerPerson(d)) return; }
        closeModal(); save(); if (after) after(d);
    });
    $('cancelPerson').onclick = () => { closeModal(); if(cancel) cancel(); };
}

function removePerson(i) {
    if (!admin()) return;
    const p = db.people[i];
    const pending = db.actions.filter(a=>a.person===p.name && !a.end).length;
    if (!confirm(`¿Eliminar definitivamente a ${p.name}? Su nombre se conservará en las acciones existentes.${pending ? ` Tiene ${pending} acciones pendientes; revisa su asignación.` : ''}`)) return;
    db.people.splice(i,1);
    save();
}

function reactivate(i) { if (admin()) { db.people[i].inactive = false; save(); } }

function registerPerson(d) {
    if (!admin()) return false;
    d.name = d.name.trim();
    d.email = (d.email || '').trim();
    if (!d.name) { alert('Escribe el nombre del responsable.'); return false; }
    if (db.people.some(p => p.name.toLowerCase() === d.name.toLowerCase())) {
        alert('El responsable ya existe en el catálogo.');
        return false;
    }
    db.people.push(d);
    return true;
}

function exportCSV() { let data = [['ID', 'Compañía', 'Proceso', 'Descripción', 'Criticidad', 'Plan de Acción', 'Área', 'Responsable', 'Fecha Inicio', 'Fecha Compromiso', 'Fecha Término', 'Estatus', 'Comentarios', 'ID Hallazgo', 'Compromiso original','Validación de evidencia'], ...orderedActions(filtered()).map(a => [folio(a), a.company, ev(a).process, ev(a).description, ev(a).critical, a.plan, a.area, a.person, a.start, a.due, a.end, status(a), a.comments, a.event, a.original, a.validation || (a.end ? 'Cierre histórico' : 'Pendiente')])]; let csv = data.map(r => r.map(v => '"' + String(v ?? '').replace(/^[=+@-]/, "'$&").replace(/"/g, '""') + '"').join(',')).join('\r\n'); let url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })), link = document.createElement('a'); link.href = url; link.download = 'Master-Plan-HSE.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }

function deleteAction(id) {
    if (!admin() || !confirm('¿Eliminar definitivamente esta acción?')) return;
    const eventId = db.actions.find(action => action.id === id)?.event;
    db.actions = db.actions.filter(action => action.id !== id);
    if (!db.actions.some(action => action.event === eventId)) {
        db.events = db.events.filter(event => event.id !== eventId);
    }
    closeModal();
    save();
}

function deleteEvent(id) {
    if (!admin()) return;
    const count = db.actions.filter(action => action.event === id).length;
    if (!confirm(`¿Eliminar definitivamente el hallazgo y sus ${count} acciones?`)) return;
    db.actions = db.actions.filter(action => action.event !== id);
    db.events = db.events.filter(event => event.id !== id);
    closeModal();
    save();
}

start().catch(fatal);
