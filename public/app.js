/* Panel del simulador de sistemas externos. JavaScript sin dependencias. */
'use strict';

// ---------------------------------------------------------------- utilidades de interfaz
function h(tag, props, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v; // solo para iconos y marcas estáticas
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of hijos.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}
const $ = (s, el = document) => el.querySelector(s);
// replaceChildren sin los null/false de los condicionales (si no, el navegador escribe «null»).
function poner(el, ...hijos) {
  el.replaceChildren(...hijos.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
}
const ICONOS = {
  inicio: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  stock: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 12l9 4 9-4M3 17l9 4 9-4"/>',
  pedidos: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  bici: '<circle cx="6" cy="16" r="4"/><circle cx="18" cy="16" r="4"/><path d="M6 16l4-8h5l3 8M10 8l3 8"/>',
  ticket: '<path d="M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V4H3z" transform="translate(0 2)"/><path d="M14 6v12" stroke-dasharray="2 2"/>',
  pulsera: '<rect x="3" y="8" width="18" height="8" rx="4"/><circle cx="12" cy="12" r="2"/>',
  puerta: '<path d="M5 21V4h10l4 2v15M9 12h.01M3 21h18"/>',
  pago: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>',
  festival: '<path d="M4 20l8-16 8 16zM9 14h6"/>',
  envio: '<path d="M4 12l16-8-6 16-3-7z"/>',
  registro: '<path d="M4 5h16M4 10h16M4 15h10M4 20h7"/>',
  api: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13 6l-2 12"/>',
  rayo: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  ajustes: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  copiar: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
};
const icono = (n) => h('span', { html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="17" height="17">${ICONOS[n] || ''}</svg>`, style: { display: 'inline-flex' } });

function aviso(texto, tipo = '') {
  const t = h('div', { class: 'toast ' + tipo, role: 'status' }, texto);
  $('#avisos').append(t);
  setTimeout(() => t.remove(), tipo === 'error' ? 8000 : 4500);
}

async function api(metodo, ruta, cuerpo) {
  const op = { method: metodo, headers: { 'x-simulador': 'panel' }, credentials: 'same-origin' };
  if (cuerpo !== undefined) {
    op.headers['content-type'] = 'application/json';
    op.body = JSON.stringify(cuerpo);
  }
  const r = await fetch('/admin/api' + ruta, op);
  let d = null;
  try {
    d = await r.json();
  } catch { /* sin cuerpo */ }
  if (r.status === 401 && d && d.sesion === false) {
    pantallaAcceso();
    throw new Error('La sesión ha caducado. Vuelve a entrar.');
  }
  if (!r.ok) throw new Error((d && d.error) || 'Error ' + r.status);
  return d;
}
// Ejecuta una acción con aviso de error y botón bloqueado mientras dura.
async function accion(btn, fn, okTexto) {
  if (btn) btn.disabled = true;
  try {
    const r = await fn();
    if (okTexto) aviso(typeof okTexto === 'function' ? okTexto(r) : okTexto, 'ok');
    return r;
  } catch (e) {
    aviso(e.message, 'error');
    return null;
  } finally {
    if (btn) btn.disabled = false;
  }
}

const fmtFecha = (iso) => {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso.replace(' ', 'T'));
  if (isNaN(d)) return iso;
  return iso.length === 10 ? d.toLocaleDateString('es-ES') : d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
};
const fmtHora = (iso) => (iso ? new Date(iso).toLocaleTimeString('es-ES') : '');
const euros = (n) => (n === null || n === undefined ? '' : Number(n).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' }));
const num = (n) => (n === null || n === undefined ? '' : Number(n).toLocaleString('es-ES'));
function bonito(texto) {
  if (texto === null || texto === undefined || texto === '') return '(vacío)';
  if (typeof texto !== 'string') return JSON.stringify(texto, null, 2);
  try {
    return JSON.stringify(JSON.parse(texto), null, 2);
  } catch {
    return texto;
  }
}
const pre = (t) => h('pre', { class: 'codigo' }, bonito(t));
function copiable(valor, oculto = false) {
  let visible = !oculto;
  const code = h('code', {}, visible ? valor : '•'.repeat(Math.min(String(valor).length, 24)));
  const ver = oculto ? h('button', { class: 'btn mini', onclick: () => { visible = !visible; code.textContent = visible ? valor : '•'.repeat(Math.min(String(valor).length, 24)); ver.textContent = visible ? 'Ocultar' : 'Mostrar'; } }, 'Mostrar') : null;
  return h('div', { class: 'copiable' }, code, ver, h('button', { class: 'btn mini', title: 'Copiar', onclick: async () => {
    try {
      await navigator.clipboard.writeText(valor);
      aviso('Copiado');
    } catch {
      aviso('No se pudo copiar: selecciónalo a mano.', 'error');
    }
  } }, icono('copiar'), 'Copiar'));
}
function insigniaHttp(estado, ok) {
  if (estado === null || estado === undefined) return h('span', { class: 'insignia error' }, 'sin respuesta');
  return h('span', { class: 'insignia ' + (ok ? 'ok' : estado >= 500 || estado === 0 ? 'error' : 'aviso') }, estado);
}
const ESTADO_MSG = { pendiente: ['Pendiente', 'info'], enviando: ['Enviando', 'aviso'], enviado: ['Enviado', 'ok'], error: ['Error', 'error'], descartado: ['Descartado', ''] };
const insigniaMsg = (e) => h('span', { class: 'insignia ' + (ESTADO_MSG[e] || [e, ''])[1] }, (ESTADO_MSG[e] || [e])[0]);

function modal(titulo, contenido, botones = [], ancho = false) {
  const cerrar = () => velo.remove();
  const velo = h('div', { class: 'velo', onclick: (e) => { if (e.target === velo) cerrar(); } },
    h('div', { class: 'modal' + (ancho ? ' ancho' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo },
      h('header', {}, h('h2', {}, titulo), h('button', { class: 'cerrar', 'aria-label': 'Cerrar', onclick: cerrar }, '×')),
      h('div', { class: 'cuerpo' }, contenido),
      botones.length ? h('footer', {}, botones.map((b) => (typeof b === 'function' ? b(cerrar) : b))) : null));
  document.body.append(velo);
  const esc = (e) => { if (e.key === 'Escape') { cerrar(); document.removeEventListener('keydown', esc); } };
  document.addEventListener('keydown', esc);
  const f = velo.querySelector('input, select, textarea');
  if (f) setTimeout(() => f.focus(), 30);
  return cerrar;
}
const campo = (etiqueta, control, ayuda) => h('label', { class: 'campo' }, h('span', {}, etiqueta), control, ayuda ? h('small', {}, ayuda) : null);
const tarjeta = (titulo, sub, ...hijos) => h('section', { class: 'tarjeta' }, titulo ? h('h2', {}, titulo) : null, sub ? h('p', { class: 'sub' }, sub) : null, ...hijos);
function tabla(columnas, filas, alClic) {
  if (!filas.length) return h('div', { class: 'tabla-env' }, h('div', { class: 'vacio' }, 'No hay datos.'));
  return h('div', { class: 'tabla-env' }, h('table', {},
    h('thead', {}, h('tr', {}, columnas.map((c) => h('th', { class: c.num ? 'num' : '' }, c.t)))),
    h('tbody', {}, filas.map((f) => h('tr', { class: alClic ? 'clic' : '', onclick: alClic ? () => alClic(f) : null },
      columnas.map((c) => h('td', { class: (c.num ? 'num ' : '') + (c.cls || '') }, c.v(f))))))));
}
function cabecera(titulo, texto, ...acciones) {
  return h('div', { class: 'cabecera' }, h('div', { class: 'textos' }, h('h1', {}, titulo), texto ? h('p', {}, texto) : null), h('div', { class: 'acciones' }, ...acciones));
}
function pestanas(opciones, actual, alCambiar) {
  return h('div', { class: 'pestanas', role: 'tablist' }, opciones.map(([k, t]) => h('button', { class: k === actual ? 'activo' : '', role: 'tab', onclick: () => alCambiar(k) }, t)));
}
function seleccion(opciones, valor) {
  return h('select', {}, opciones.map(([v, t]) => h('option', { value: v, selected: String(v) === String(valor) }, t)));
}
function progreso(valor, maximo, clase = '') {
  const pct = maximo ? Math.max(0, Math.min(100, (valor / maximo) * 100)) : 0;
  return h('div', { class: 'barra-progreso ' + clase, title: `${valor} de ${maximo}` }, h('div', { style: { width: pct + '%' } }));
}
// Explica qué pasó con los mensajes generados por una acción del panel.
function resultadoEnvio(r) {
  if (!r) return;
  if (r.aviso) aviso(r.aviso, r.encolados ? '' : 'error');
  if (r.encolados) aviso(r.envio === 'automatico'
    ? `${r.encolados} mensaje(s) enviándose a Salesforce. Míralo en Envíos o en el Registro.`
    : `${r.encolados} mensaje(s) en la bandeja de Envíos a Salesforce, esperando a que pulses «Enviar».`, 'ok');
}

// ---------------------------------------------------------------- estado y navegación
const S = { cfg: null, proyecto: 'ziklo', vista: 'inicio', temporizador: null, inactivoDesde: Date.now() };
const MENU = {
  ziklo: [['Datos del ERP', [['inicio', 'Inicio', 'inicio'], ['stock', 'Stock', 'stock'], ['pedidos', 'Pedidos', 'pedidos'], ['bicis', 'Bicicletas y telemetría', 'bici']]]],
  txartela: [['Sistemas de Txartela', [['inicio', 'Inicio', 'inicio'], ['ventas', 'Venta web', 'ticket'], ['pulseras', 'Pulseras y recargas', 'pulsera'], ['tornos', 'Tornos (simulacro)', 'puerta'], ['pagos', 'Pasarela de pago', 'pago'], ['festivales', 'Festivales', 'festival']]]],
  comun: [['Integración', [['envios', 'Envíos a Salesforce', 'envio'], ['registro', 'Registro de llamadas', 'registro'], ['api', 'API y seguridad', 'api'], ['escenarios', 'Escenarios de fallo', 'rayo'], ['config', 'Configuración', 'ajustes']]]],
};
const NOMBRE = { ziklo: ['Ziklo · ERP', 'Stock, pedidos y telemetría'], txartela: ['Txartela · Sistemas', 'Venta web, pulseras, pagos y tornos'] };

['click', 'keydown'].forEach((e) => document.addEventListener(e, () => (S.inactivoDesde = Date.now())));
window.addEventListener('hashchange', () => navegar());

async function iniciar() {
  try {
    const est = await fetch('/admin/api/estado', { credentials: 'same-origin' }).then((r) => r.json());
    if (!est.sesion) return pantallaAcceso(est.configurado);
    S.proyecto = est.proyecto || 'ziklo';
    await cargarConfig();
    montar();
  } catch (e) {
    poner($('#raiz'), h('p', { style: { padding: '24px' } }, 'No se pudo cargar el panel: ' + e.message));
  }
}
async function cargarConfig() {
  S.cfg = await api('GET', '/config');
}

function pantallaAcceso(configurado = true) {
  detener();
  document.body.className = '';
  const clave = h('input', { type: 'password', autocomplete: configurado ? 'current-password' : 'new-password', required: true });
  const clave2 = h('input', { type: 'password', autocomplete: 'new-password' });
  const btn = h('button', { class: 'btn primario', type: 'submit', style: { width: '100%', justifyContent: 'center', marginTop: '4px' } }, configurado ? 'Entrar' : 'Crear contraseña y entrar');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    if (!configurado && clave.value !== clave2.value) return aviso('Las contraseñas no coinciden.', 'error');
    const r = await accion(btn, () => api('POST', configurado ? '/entrar' : '/configurar', { clave: clave.value }));
    if (r) iniciar();
  } },
  campo('Contraseña del panel', clave, configurado ? null : 'Mínimo 8 caracteres. Compártela solo con tu equipo.'),
  configurado ? null : campo('Repite la contraseña', clave2), btn);
  poner($('#raiz'), h('div', { class: 'acceso' }, h('div', { class: 'tarjeta' },
    h('div', { class: 'marca', style: { color: 'var(--tinta)', marginBottom: '18px' } }, h('div', { class: 'logo', html: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"><path d="M5 8h9M5 12h14M5 16h10"/></svg>' }), 'Simulador de sistemas externos'),
    h('h1', {}, configurado ? 'Entrar en el panel' : 'Primera vez: crea la contraseña'),
    h('p', { style: { color: 'var(--tinta-2)', marginBottom: '16px' } }, configurado ? 'El ERP de Ziklo y los sistemas de Txartela, simulados para practicar integraciones con Salesforce.'
      : 'Este simulador acaba de desplegarse y aún no tiene contraseña. Créala ahora: quien la tenga podrá cambiar su configuración.'),
    form, h('p', { style: { color: 'var(--tinta-3)', fontSize: '12px', marginTop: '14px' } }, 'Todos los datos son ficticios. No uses datos reales de clientes.'))));
}

function montar() {
  document.body.className = S.proyecto;
  const nav = h('nav', { class: 'lateral', 'aria-label': 'Menú' });
  const sel = h('div', { class: 'selector', role: 'group', 'aria-label': 'Proyecto' }, ['ziklo', 'txartela'].map((p) => h('button', { class: p === S.proyecto ? 'activo' : '', onclick: () => cambiarProyecto(p) }, p === 'ziklo' ? 'Ziklo' : 'Txartela')));
  const pSf = h('button', { class: 'pastilla', id: 'pSf', onclick: () => (location.hash = '#/config') });
  const pEsc = h('button', { class: 'pastilla oculto', id: 'pEsc', onclick: () => (location.hash = '#/escenarios') });
  poner($('#raiz'), h('div', { class: 'app', id: 'app' },
    h('header', { class: 'barra' },
      h('button', { class: 'menu-movil', 'aria-label': 'Menú', onclick: () => $('#app').classList.toggle('menu') }, icono('menu')),
      h('div', { class: 'marca' }, h('div', { class: 'logo', html: S.proyecto === 'ziklo'
        ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l3 7"/></svg>'
        : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M3 9a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V5H3z"/><path d="M14 6v10" stroke-dasharray="2 2"/></svg>' }),
      h('div', {}, NOMBRE[S.proyecto][0], h('small', {}, NOMBRE[S.proyecto][1]))),
      sel, h('div', { class: 'hueco' }), pEsc, pSf,
      h('button', { class: 'pastilla', onclick: async () => { await api('POST', '/salir', {}); pantallaAcceso(true); } }, h('span', { class: 'txt' }, 'Salir'))),
    nav, h('main', { id: 'principal', tabindex: '-1' })));
  pintarMenu();
  pintarEstado();
  navegar();
}
function pintarMenu() {
  const nav = $('.lateral');
  poner(nav, );
  for (const [grupo, items] of [...MENU[S.proyecto], ...MENU.comun]) {
    nav.append(h('div', { class: 'grupo' }, grupo));
    for (const [k, t, ic] of items) nav.append(h('a', { href: '#/' + k, class: S.vista === k ? 'activo' : '', 'data-v': k, onclick: () => $('#app').classList.remove('menu') }, icono(ic), t, k === 'envios' ? h('span', { class: 'cuenta oculto', id: 'cuentaErr' }) : null));
  }
}
function pintarEstado() {
  const c = S.cfg;
  const pSf = $('#pSf');
  const conectado = c.conexion && c.conexion.instancia;
  const config = c.salesforce.modo === 'token' ? c.salesforce.tokenGuardado : c.salesforce.url && c.salesforce.clientId && c.salesforce.secretoGuardado;
  poner(pSf, h('span', { class: 'punto ' + (conectado ? 'ok' : config ? 'aviso' : 'error') }), h('span', { class: 'txt' }, conectado ? 'Salesforce conectado' : config ? 'Salesforce sin probar' : 'Salesforce sin configurar'));
  const esc = c['escenario_' + S.proyecto];
  const pEsc = $('#pEsc');
  pEsc.classList.toggle('oculto', !esc || esc.modo === 'normal');
  poner(pEsc, h('span', { class: 'punto aviso' }), h('span', { class: 'txt' }, 'Fallo simulado activo'));
}
async function cambiarProyecto(p) {
  await accion(null, () => api('PUT', '/config/proyecto', { proyecto: p }));
  S.proyecto = p;
  await cargarConfig();
  const datos = MENU[p][0][1].map((x) => x[0]);
  if (!datos.includes(S.vista) && !MENU.comun[0][1].some((x) => x[0] === S.vista)) location.hash = '#/inicio';
  montar();
}
function detener() {
  if (S.temporizador) clearInterval(S.temporizador);
  S.temporizador = null;
}
async function navegar() {
  if (!S.cfg) return;
  detener();
  const v = (location.hash.replace(/^#\//, '') || 'inicio').split('?')[0];
  const vistas = { inicio, stock, pedidos, bicis, ventas, pulseras, tornos, pagos, festivales, envios, registro, apiVista, escenarios, config: configuracion };
  const permitidas = [...MENU[S.proyecto][0][1], ...MENU.comun[0][1]].map((x) => x[0]);
  S.vista = permitidas.includes(v) ? v : 'inicio';
  document.querySelectorAll('.lateral a').forEach((a) => a.classList.toggle('activo', a.dataset.v === S.vista));
  const main = $('#principal');
  poner(main, h('p', { class: 'vacio' }, 'Cargando…'));
  try {
    await (vistas[S.vista === 'api' ? 'apiVista' : S.vista] || inicio)(main);
  } catch (e) {
    poner(main, h('div', { class: 'nota error' }, 'No se pudo cargar: ' + e.message));
  }
  actualizarCuentaErrores();
}
async function actualizarCuentaErrores() {
  try {
    const r = await api('GET', `/mensajes?proyecto=${S.proyecto}&estado=error`);
    const n = r.cuenta.error || 0;
    const c = $('#cuentaErr');
    if (c) {
      c.textContent = n;
      c.classList.toggle('oculto', !n);
    }
  } catch { /* sin importancia */ }
}
// Refresco periódico mientras la pestaña está visible y hay actividad (ahorra peticiones del plan gratuito).
function cadaPoco(fn, ms = 5000) {
  detener();
  S.temporizador = setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - S.inactivoDesde > 15 * 60000) return;
    fn();
  }, ms);
}

// ---------------------------------------------------------------- Inicio
async function inicio(main) {
  const r = await api('GET', '/resumen?proyecto=' + S.proyecto);
  const c = S.cfg;
  const zk = S.proyecto === 'ziklo';
  const pend = r.mensajes.pendiente || 0;
  const err = r.mensajes.error || 0;
  const tarjetaCifra = (etq, cifra, det, ir) => h('section', { class: 'tarjeta', style: { cursor: ir ? 'pointer' : 'default' }, onclick: ir ? () => (location.hash = ir) : null },
    h('div', { class: 'etiqueta' }, etq), h('div', { class: 'cifra' }, cifra), h('div', { class: 'detalle' }, det));
  const auth = { api_key: `Clave de API en la cabecera ${c.auth.cabecera}`, basica: 'Usuario y contraseña (Basic)', oauth: 'OAuth 2.0 client credentials', ninguna: 'Sin autenticación' }[c.auth.modo];
  poner(main, 
    cabecera(zk ? 'ERP de Ziklo' : 'Sistemas de Txartela',
      zk ? 'El ERP (stock, pedidos y facturación) y la telemetría de las baterías. Salesforce lo consulta por su API, y desde aquí lanzas los cambios que deben llegar a Salesforce.'
        : 'La tienda web, las pulseras cashless, la pasarela de pago y los tornos de acceso. Salesforce los consulta por su API, y desde aquí lanzas lo que debe llegar a Salesforce.'),
    r.escenario && r.escenario.modo !== 'normal' ? h('div', { class: 'aviso-global' }, icono('rayo'), `Hay un fallo simulado activo (${r.escenario.modo}): la API no responderá con normalidad.`, h('a', { href: '#/escenarios' }, 'Cambiar')) : null,
    h('div', { class: 'rejilla' },
      tarjetaCifra('Llamadas recibidas hoy', h('span', {}, num(r.hoy.entrada.ok + r.hoy.entrada.error), ' ', h('small', {}, 'en total')), `${r.hoy.entrada.ok} correctas · ${r.hoy.entrada.error} con error`, '#/registro'),
      tarjetaCifra('Llamadas a Salesforce hoy', h('span', {}, num(r.hoy.salida.ok + r.hoy.salida.error), ' ', h('small', {}, 'en total')), `${r.hoy.salida.ok} correctas · ${r.hoy.salida.error} con error`, '#/registro?salida'),
      tarjetaCifra('Bandeja de envíos', h('span', {}, num(pend), ' ', h('small', {}, 'pendientes')), err ? `${err} con error: revísalos` : 'Sin errores', '#/envios'),
      tarjetaCifra('Salesforce', r.salesforce.conexion ? h('span', { class: 'insignia ok' }, 'Conectado') : h('span', { class: 'insignia ' + (r.salesforce.configurado ? 'aviso' : 'error') }, r.salesforce.configurado ? 'Configurado, sin probar' : 'Sin configurar'),
        r.salesforce.conexion && r.salesforce.conexion.usuario ? r.salesforce.conexion.usuario.usuario : r.salesforce.url || 'Configuración › Conexión con Salesforce', '#/config')),
    h('div', { class: 'dos' },
      tarjeta('De Salesforce a este sistema', 'Salesforce llama a esta API con una Named Credential. Usa esta dirección como URL de la Named Credential:',
        copiable(r.base.api),
        h('dl', { class: 'kv', style: { marginTop: '12px' } },
          h('dt', {}, 'Autenticación'), h('dd', {}, auth, ' · ', h('a', { href: '#/api' }, 'ver credenciales')),
          h('dt', {}, 'Documentación'), h('dd', {}, h('a', { href: '/docs.html?p=' + S.proyecto, target: '_blank', rel: 'noopener' }, 'Probar la API (Swagger)'), ' · ', h('a', { href: r.base.openapi, target: '_blank', rel: 'noopener' }, 'OpenAPI para External Services')),
          h('dt', {}, 'Ejemplo'), h('dd', {}, h('code', {}, zk ? 'GET /stock/MENDI-TR' : 'GET /entradas/MF27-B6AQJW')))),
      tarjeta('De este sistema a Salesforce', 'Los cambios que hagas aquí generan mensajes. Según el flujo, salen solos o esperan en la bandeja a que pulses «Enviar».',
        h('ul', { class: 'lista-simple' }, (zk ? [['#/bicis', 'Simula lecturas de telemetría: las baterías bajo el umbral publican Battery_Critical__e.'], ['#/pedidos', 'Cambia el estado de un pedido que llegó desde Salesforce.'], ['#/stock', 'Cambia el stock de un modelo o recambio.']]
          : [['#/ventas', 'Simula ventas de la web.'], ['#/pulseras', 'Simula recargas de pulseras.'], ['#/tornos', 'Reproduce los accesos del simulacro del día D (Acceso__e).']]).map(([href, t]) => h('li', {}, h('a', { href }, t)))),
        h('div', { class: 'acciones', style: { marginTop: '10px' } }, h('a', { class: 'btn', href: '#/envios' }, 'Ver envíos'), h('a', { class: 'btn', href: '#/envios?flujos' }, 'Configurar flujos')))),
    tarjeta('Últimas llamadas', null, tabla([
      { t: 'Hora', v: (f) => fmtHora(f.fecha) },
      { t: 'Sentido', v: (f) => h('span', { class: 'insignia ' + (f.sentido === 'entrada' ? 'info' : 'acento') }, f.sentido === 'entrada' ? 'Recibida' : 'A Salesforce') },
      { t: 'Petición', cls: 'corta', v: (f) => h('span', { title: f.url }, h('span', { class: 'metodo' }, f.metodo), ' ', String(f.url || '').replace(/^https:\/\/[^/]+/, '')) },
      { t: 'Estado', v: (f) => insigniaHttp(f.estado, f.ok) },
      { t: 'Detalle', cls: 'corta', v: (f) => f.error || f.flujo || '' },
    ], r.ultimos, (f) => detalleRegistro(f.id))));
  cadaPoco(async () => {
    if (S.vista === 'inicio' && !document.querySelector('.velo')) inicio(main).catch(() => {});
  }, 10000);
}

// ---------------------------------------------------------------- Ziklo: stock
async function stock(main) {
  const r = await api('GET', '/ziklo/stock');
  let tipo = 'modelo';
  const cont = h('div');
  const pintar = () => poner(cont, tabla([
    { t: 'Código', v: (f) => h('b', {}, f.codigo) }, { t: 'Nombre', v: (f) => f.nombre },
    { t: 'Disponible', num: true, v: (f) => h('b', { style: { color: f.disponible ? '' : 'var(--error)' } }, num(f.disponible)) },
    { t: 'Reservado', num: true, v: (f) => num(f.reservado) },
    { t: 'Plazo', num: true, v: (f) => (f.plazo_dias === null ? h('span', { class: 'insignia' }, 'Descatalogado') : f.plazo_dias + ' días') },
    { t: 'Precio', num: true, v: (f) => euros(f.precio) },
    ...(tipo === 'recambio' ? [{ t: 'Compatible con', cls: 'corta', v: (f) => String(f.compatibles || '').split(';').join(', ') }] : []),
    { t: 'Actualizado', v: (f) => fmtFecha(f.actualizado) },
  ], r.filas.filter((f) => f.tipo === tipo), editar));
  const editar = (f) => {
    const disp = h('input', { type: 'number', min: 0, value: f.disponible });
    const plazo = h('input', { type: 'number', min: 0, value: f.plazo_dias ?? '' });
    modal(`Stock de ${f.codigo} · ${f.nombre}`, [
      h('p', {}, 'El ERP es quien manda en el stock. Al guardar, el flujo «Stock del modelo (INT-01)» genera un mensaje para Salesforce.'),
      h('div', { class: 'fila-campos' }, campo('Unidades disponibles', disp), campo('Plazo de entrega (días laborables)', plazo, 'Se usa para calcular la fecha de entrega de los pedidos.'))],
    [(cerrar) => h('button', { class: 'btn', onclick: cerrar }, 'Cancelar'),
      (cerrar) => h('button', { class: 'btn primario', onclick: async (e) => {
        const res = await accion(e.target, () => api('PUT', '/ziklo/stock/' + f.codigo, { disponible: Number(disp.value), plazoDias: plazo.value === '' ? null : Number(plazo.value) }));
        if (res) {
          cerrar();
          resultadoEnvio(res);
          navegar();
        }
      } }, 'Guardar')]);
  };
  poner(main, cabecera('Stock', 'Unidades disponibles en el almacén central por modelo y por recambio. Es lo que devuelve GET /stock/{code} y lo que reserva POST /orders. Pulsa una fila para cambiarla.'),
    pestanas([['modelo', 'Modelos'], ['recambio', 'Recambios']], tipo, (k) => { tipo = k; main.querySelectorAll('.pestanas button').forEach((b, i) => b.classList.toggle('activo', ['modelo', 'recambio'][i] === k)); pintar(); }),
    cont);
  pintar();
}

// ---------------------------------------------------------------- Ziklo: pedidos
async function pedidos(main) {
  let filtro = { estado: '', q: '' };
  const cont = h('div');
  const cargar = async () => {
    const r = await api('GET', `/ziklo/pedidos?estado=${encodeURIComponent(filtro.estado)}&q=${encodeURIComponent(filtro.q)}`);
    S.estadosPedido = r.estados;
    poner(cont, tabla([
      { t: 'Pedido', v: (f) => h('b', {}, f.orderNumber) }, { t: 'Fecha', v: (f) => fmtFecha(f.orderDate) }, { t: 'Cliente', cls: 'corta', v: (f) => f.customer },
      { t: 'Estado', v: (f) => h('span', { class: 'insignia ' + ({ Delivered: 'ok', Cancelled: '', Shipped: 'acento', InPreparation: 'aviso', Received: 'info' }[f.status] || '') }, f.statusLabel) },
      { t: 'Entrega', v: (f) => fmtFecha(f.deliveryDate) }, { t: 'Importe', num: true, v: (f) => euros(f.listTotal) },
      { t: 'Origen', v: (f) => (f.origen === 'Salesforce' ? h('span', { class: 'insignia info' }, 'Salesforce') : h('span', { class: 'sec' }, f.origen)) },
    ], r.filas, detalle));
  };
  const detalle = (f) => {
    const est = seleccion(Object.entries(S.estadosPedido), f.status);
    const fecha = h('input', { type: 'date', value: f.deliveryDate });
    modal(`Pedido ${f.orderNumber}`, [
      h('dl', { class: 'kv' }, h('dt', {}, 'Cliente'), h('dd', {}, f.customer + (f.dealerCode ? ` (${f.dealerCode})` : '')),
        h('dt', {}, 'Salesforce Id'), h('dd', {}, f.salesforceId ? h('code', {}, f.salesforceId) : h('span', { class: 'sec' }, f.origen === 'Salesforce' ? 'Salesforce no lo envió' : 'No llegó desde Salesforce')),
        h('dt', {}, 'Referencia'), h('dd', {}, f.reference || '—'), h('dt', {}, 'Fecha'), h('dd', {}, fmtFecha(f.orderDate))),
      tabla([{ t: 'Código', v: (l) => l.code }, { t: 'Producto', v: (l) => l.name }, { t: 'Unidades', num: true, v: (l) => l.units }, { t: 'Precio', num: true, v: (l) => euros(l.unitPrice) }], f.lines),
      h('h3', { style: { margin: '16px 0 8px' } }, 'Cambiar en el ERP'),
      h('div', { class: 'fila-campos' }, campo('Estado', est), campo('Fecha de entrega', fecha)),
      f.origen === 'Salesforce' ? h('div', { class: 'nota' }, 'Al guardar, el flujo «Seguimiento del pedido (INT-05)» llama al servicio Apex REST de vuestra org con el número de pedido ', h('code', {}, f.orderNumber), ', el estado y la fecha de entrega.')
        : h('div', { class: 'nota aviso' }, 'Pedido histórico: el cambio se guarda en el ERP pero no viaja a Salesforce. Para probar el seguimiento, crea un pedido desde Salesforce (POST /orders).')],
    [(cerrar) => h('button', { class: 'btn', onclick: cerrar }, 'Cerrar'),
      (cerrar) => h('button', { class: 'btn primario', onclick: async (e) => {
        const res = await accion(e.target, () => api('POST', `/ziklo/pedidos/${f.orderNumber}/estado`, { estado: est.value, fechaEntrega: fecha.value || undefined }));
        if (res) {
          cerrar();
          resultadoEnvio(res);
          cargar();
        }
      } }, 'Guardar en el ERP')], true);
  };
  const buscar = h('input', { type: 'search', placeholder: 'Número, cliente o Salesforce Id', oninput: debounce((e) => { filtro.q = e.target.value; cargar(); }) });
  const est = h('select', { onchange: (e) => { filtro.estado = e.target.value; cargar(); } }, h('option', { value: '' }, 'Todos los estados'),
    Object.entries({ Received: 'Recibido', InPreparation: 'En preparación', Shipped: 'Enviado', Delivered: 'Entregado', Cancelled: 'Cancelado' }).map(([k, t]) => h('option', { value: k }, t)));
  poner(main, cabecera('Pedidos', 'Los pedidos que llegan con POST /orders reservan stock y devuelven número y fecha de entrega. Cambia su estado para que el ERP avise a Salesforce.'),
    h('div', { class: 'filtros' }, buscar, est), cont);
  await cargar();
}
function debounce(fn, ms = 350) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

// ---------------------------------------------------------------- Ziklo: bicicletas y telemetría
async function bicis(main) {
  let filtro = { q: '', estado: '', bateria: '', pagina: 0 };
  const cont = h('div');
  let umbral = S.cfg.ziklo.umbralBateria;
  const cargar = async () => {
    const r = await api('GET', `/ziklo/bicicletas?q=${encodeURIComponent(filtro.q)}&estado=${encodeURIComponent(filtro.estado)}&bateria=${filtro.bateria}&pagina=${filtro.pagina}`);
    umbral = r.umbral;
    poner(cont, tabla([
      { t: 'Cuadro', v: (f) => h('b', {}, f.cuadro) }, { t: 'Modelo', v: (f) => f.modelo }, { t: 'Tienda', v: (f) => f.distribuidor }, { t: 'Estado', v: (f) => f.estado },
      { t: 'Venta', v: (f) => fmtFecha(f.fecha_venta) },
      { t: 'Batería', v: (f) => (f.salud_bateria === null ? h('span', { class: 'sec' }, 'Sin telemetría') : h('div', { class: 'bateria' }, progreso(f.salud_bateria, 100, f.salud_bateria < umbral ? 'rojo' : f.salud_bateria < umbral + 10 ? 'ambar' : ''), h('span', {}, f.salud_bateria + ' %'))) },
      { t: 'Última lectura', v: (f) => fmtFecha(f.ultima_lectura) },
    ], r.filas, editar), h('div', { class: 'mas' },
      filtro.pagina > 0 ? h('button', { class: 'btn', onclick: () => { filtro.pagina--; cargar(); } }, '← Anteriores') : null, ' ',
      r.mas ? h('button', { class: 'btn', onclick: () => { filtro.pagina++; cargar(); } }, 'Siguientes →') : null));
  };
  const editar = (f) => {
    const est = seleccion(['En stock en tienda', 'Vendida', 'En reparación', 'De baja'].map((x) => [x, x]), f.estado);
    const salud = h('input', { type: 'number', min: 0, max: 100, value: f.salud_bateria ?? '' });
    modal(`Bicicleta ${f.cuadro}`, [
      h('dl', { class: 'kv' }, h('dt', {}, 'Modelo'), h('dd', {}, f.modelo), h('dt', {}, 'Tienda'), h('dd', {}, f.distribuidor), h('dt', {}, 'Vendida'), h('dd', {}, fmtFecha(f.fecha_venta) + ' · ' + (f.propietario || ''))),
      h('h3', { style: { margin: '6px 0 8px' } }, 'Lectura de telemetría'),
      h('div', { class: 'linea' }, h('div', { style: { width: '140px' } }, salud), h('button', { class: 'btn primario', onclick: async (e) => {
        const res = await accion(e.target, () => api('POST', '/ziklo/telemetria/lectura', { cuadro: f.cuadro, salud: Number(salud.value) }));
        if (res) {
          aviso(res.criticas ? `Batería por debajo del ${umbral} %: Battery_Critical__e generado.` : `Lectura guardada. Está por encima del ${umbral} %: no se avisa a Salesforce.`, res.criticas ? 'ok' : '');
          if (res.criticas) resultadoEnvio(res);
          cargar();
        }
      } }, 'Enviar lectura')),
      h('p', { class: 'sec', style: { marginTop: '6px' } }, `Por debajo del ${umbral} % se publica Battery_Critical__e (flujo «Batería en riesgo»).`),
      h('h3', { style: { margin: '16px 0 8px' } }, 'Estado en el ERP'),
      h('div', { class: 'linea' }, h('div', { style: { width: '220px' } }, est), h('button', { class: 'btn', onclick: async (e) => {
        const res = await accion(e.target, () => api('PUT', '/ziklo/bicicletas/' + f.cuadro, { estado: est.value }));
        if (res) {
          resultadoEnvio(res);
          cargar();
        }
      } }, 'Guardar estado'))], [(c) => h('button', { class: 'btn', onclick: c }, 'Cerrar')]);
  };
  const n = h('input', { type: 'number', min: 1, max: 200, value: 50, style: { width: '90px' } });
  const caida = h('input', { type: 'number', min: 1, max: 50, value: 8, style: { width: '90px' } });
  const salida = h('div');
  const lote = h('button', { class: 'btn primario', onclick: async (e) => {
    const r = await accion(e.target, () => api('POST', '/ziklo/telemetria/lote', { n: Number(n.value), caida: Number(caida.value) }));
    if (!r) return;
    poner(salida, h('div', { class: 'nota ' + (r.criticas ? 'ok' : '') }, `${r.lecturas} lecturas. ${r.criticas} bajo el ${umbral} %${r.criticas ? ': ' + r.detalle.filter((x) => x.salud < umbral).map((x) => `${x.cuadro} (${x.anterior} → ${x.salud} %)`).slice(0, 12).join(', ') + (r.criticas > 12 ? '…' : '') : '.'}`));
    resultadoEnvio(r);
    cargar();
  } }, 'Simular lecturas');
  poner(main, cabecera('Bicicletas y telemetría', 'Las bicis desde 2025 llevan un módulo que informa de la salud de la batería. Cuando baja del umbral, la telemetría publica Battery_Critical__e en Salesforce (INT-03).'),
    tarjeta('Simular telemetría', 'Toma bicis al azar con telemetría y baja la salud de su batería entre 0 y la caída máxima.',
      h('div', { class: 'linea' }, h('span', {}, 'Bicis'), n, h('span', {}, 'Caída máxima (puntos)'), caida, lote), salida),
    h('div', { class: 'filtros' },
      h('input', { type: 'search', placeholder: 'Cuadro, modelo o tienda', oninput: debounce((e) => { filtro.q = e.target.value; filtro.pagina = 0; cargar(); }) }),
      h('select', { onchange: (e) => { filtro.estado = e.target.value; filtro.pagina = 0; cargar(); } }, h('option', { value: '' }, 'Todos los estados'), ['En stock en tienda', 'Vendida', 'En reparación', 'De baja'].map((x) => h('option', { value: x }, x))),
      h('label', { class: 'casilla' }, h('input', { type: 'checkbox', onchange: (e) => { filtro.bateria = e.target.checked ? 'baja' : ''; filtro.pagina = 0; cargar(); } }), 'Solo batería bajo el umbral')),
    cont);
  await cargar();
}

// ---------------------------------------------------------------- Txartela: venta web
async function ventas(main) {
  const r = await api('GET', '/txartela/resumen');
  const hoy = new Date().toISOString().slice(0, 10);
  const vigentes = r.tipos.filter((t) => t.venta_desde <= hoy && hoy <= t.venta_hasta);
  const n = h('input', { type: 'number', min: 1, max: 20, value: 5, style: { width: '80px' } });
  const tipos = [...new Set(r.tipos.filter((t) => t.canal === 'Público').map((t) => t.codigo))];
  const tipo = h('select', { style: { width: 'auto' } }, h('option', { value: '' }, 'Tipo al azar'), tipos.map((t) => h('option', { value: t }, t)));
  const camp = h('input', { type: 'text', placeholder: 'Campaña (opcional)', style: { width: '180px' } });
  const salida = h('div');
  let filtro = { q: '', estado: '', pagina: 0 };
  const cont = h('div');
  const cargar = async () => {
    const e = await api('GET', `/txartela/entradas?q=${encodeURIComponent(filtro.q)}&estado=${encodeURIComponent(filtro.estado)}&pagina=${filtro.pagina}`);
    poner(cont, tabla([
      { t: 'Entrada', v: (f) => h('b', {}, f.codigo) }, { t: 'Tipo', v: (f) => `${f.tipo} · fase ${f.fase}` }, { t: 'Precio', num: true, v: (f) => euros(f.precio) },
      { t: 'Compra', v: (f) => fmtFecha(f.fecha_compra) },
      { t: 'Estado', v: (f) => h('span', { class: 'insignia ' + ({ 'Válida': 'ok', Anulada: 'error', Reembolsada: 'aviso', 'Cambio de titular': 'info' }[f.estado] || '') }, f.estado) },
      { t: 'Titular', cls: 'corta', v: (f) => f.titular }, { t: 'Pulsera', v: (f) => f.pulsera || '' }, { t: 'Canal', v: (f) => f.canal || '' },
      { t: 'Datos', v: (f) => (f.comparte ? h('span', { class: 'insignia ok', title: 'Comparte sus datos con la promotora' }, 'Comparte') : f.comprador ? h('span', { class: 'insignia', title: 'No comparte sus datos con la promotora' }, 'No comparte') : '') },
    ], e.filas, (f) => detalleEntrada(f.codigo, cargar)), h('div', { class: 'mas' },
      filtro.pagina > 0 ? h('button', { class: 'btn', onclick: () => { filtro.pagina--; cargar(); } }, '← Anteriores') : null, ' ',
      e.mas ? h('button', { class: 'btn', onclick: () => { filtro.pagina++; cargar(); } }, 'Siguientes →') : null));
  };
  poner(main, cabecera('Venta web', 'La tienda online de Txartela. Cada venta simulada crea la entrada y su pulsera y genera un mensaje del flujo «Ventas de la web» para la org de Txartela.'),
    tarjeta('Simular ventas', 'Compradores existentes o nuevos (inventados). Algunos no comparten sus datos con la promotora (CMP-03): el comprador viaja como null.',
      h('div', { class: 'linea' }, h('span', {}, 'Ventas'), n, tipo, camp, h('button', { class: 'btn primario', onclick: async (ev) => {
        const res = await accion(ev.target, () => api('POST', '/txartela/ventas/simular', { n: Number(n.value), codigoTipo: tipo.value || undefined, codigoCampana: camp.value.trim() || undefined }));
        if (res) {
          poner(salida, h('div', { class: 'nota ok' }, res.ventas.join(' · ')));
          resultadoEnvio(res);
          cargar();
        }
      } }, 'Simular')), salida),
    tarjeta('Fase de venta vigente', `Vendidas sobre el cupo de cada tipo de entrada (${new Date().toLocaleDateString('es-ES')}).`, tabla([
      { t: 'Tipo', v: (t) => h('span', {}, h('b', {}, t.codigo), h('div', { class: 'sec' }, t.nombre)) }, { t: 'Fase', num: true, v: (t) => t.fase }, { t: 'Precio', num: true, v: (t) => euros(t.precio) },
      { t: 'Vendidas', v: (t) => h('div', { class: 'linea' }, progreso(t.vendidas, t.cupo), `${num(t.vendidas)} / ${num(t.cupo)}`) }, { t: 'Canal', v: (t) => t.canal },
    ], vigentes.length ? vigentes : r.tipos)),
    h('h2', { style: { margin: '20px 0 10px' } }, 'Entradas'),
    h('div', { class: 'filtros' }, h('input', { type: 'search', placeholder: 'Código, titular, pulsera o email', oninput: debounce((e) => { filtro.q = e.target.value; filtro.pagina = 0; cargar(); }) }),
      h('select', { onchange: (e) => { filtro.estado = e.target.value; filtro.pagina = 0; cargar(); } }, h('option', { value: '' }, 'Todos los estados'), ['Válida', 'Cambio de titular', 'Anulada', 'Reembolsada'].map((x) => h('option', { value: x }, x)))),
    cont);
  await cargar();
}
async function detalleEntrada(codigo, despues) {
  const r = await accion(null, () => api('GET', '/txartela/entradas/' + codigo));
  if (!r) return;
  const e = r.entrada;
  const p = r.pulsera;
  modal(`Entrada ${e.codigoEntrada}`, [
    h('dl', { class: 'kv' }, h('dt', {}, 'Tipo'), h('dd', {}, `${e.codigoTipo} · fase ${e.fase} · ${euros(e.precio)}`), h('dt', {}, 'Estado'), h('dd', {}, e.estado),
      h('dt', {}, 'Titular'), h('dd', {}, e.nombreTitular || ''), h('dt', {}, 'Campaña'), h('dd', {}, e.codigoCampana || '—'),
      h('dt', {}, 'Comprador'), h('dd', {}, e.comprador ? (e.comprador.email ? `${e.comprador.email} (${e.comprador.idComprador})` : `${e.comprador.idComprador} · no comparte sus datos`) : '—'),
      h('dt', {}, 'Pulsera'), h('dd', {}, p ? `${p.idPulsera} · ${p.estado} · saldo ${euros(p.saldo)}` : e.idPulsera || '—')),
    h('div', { class: 'etiqueta' }, 'Respuesta de GET /entradas/' + e.codigoEntrada), pre(e)],
  [(c) => h('button', { class: 'btn', onclick: c }, 'Cerrar'),
    (c) => e.estado === 'Anulada' || e.estado === 'Reembolsada' ? null : h('button', { class: 'btn peligro', onclick: async (ev) => {
      const ok = await accion(ev.target, () => fetchAnular(e.codigoEntrada), 'Entrada anulada y pulsera bloqueada.');
      if (ok) {
        c();
        if (despues) despues();
      }
    } }, 'Anular entrada')], true);
}
const fetchAnular = (codigo) => api('POST', `/txartela/entradas/${codigo}/anular`, {});

// ---------------------------------------------------------------- Txartela: pulseras y recargas
async function pulseras(main) {
  const buscar = h('input', { type: 'search', placeholder: 'PUL-011787', style: { width: '200px' } });
  const ficha = h('div');
  const mostrar = async (id) => {
    const p = await accion(null, () => api('GET', '/txartela/pulseras/' + encodeURIComponent(id.trim())));
    if (!p) return;
    const importe = h('input', { type: 'number', min: 1, value: 20, style: { width: '90px' } });
    const tarjetaPrueba = seleccion([['4242424242424242', 'Tarjeta de prueba: autorizada'], ['4000000000000002', 'Tarjeta de prueba: denegada (…0002)'], ['4000000000009995', 'Tarjeta de prueba: sin fondos (…9995)']], '4242424242424242');
    poner(ficha, tarjeta(`Pulsera ${p.idPulsera}`, null,
      h('div', { class: 'rejilla' },
        h('div', {}, h('div', { class: 'etiqueta' }, 'Estado'), h('span', { class: 'insignia ' + (p.estado === 'Activa' ? 'ok' : 'error') }, p.estado)),
        h('div', {}, h('div', { class: 'etiqueta' }, 'Saldo'), h('div', { class: 'cifra' }, euros(p.saldo))),
        h('div', {}, h('div', { class: 'etiqueta' }, 'Entrada'), p.codigoEntrada ? h('a', { href: '#', onclick: (e) => { e.preventDefault(); detalleEntrada(p.codigoEntrada); } }, p.codigoEntrada) : '—')),
      h('div', { class: 'linea', style: { marginBottom: '12px' } }, h('span', {}, 'Recargar'), importe, h('span', {}, '€'), h('div', { style: { width: '300px' } }, tarjetaPrueba),
        h('button', { class: 'btn primario', onclick: async (e) => {
          const r = await accion(e.target, () => api('POST', '/txartela/recargas/simular', { idPulsera: p.idPulsera, importe: Number(importe.value), tarjeta: tarjetaPrueba.value }));
          if (r) {
            aviso(r.recargas[0], r.recargas[0].includes('Confirmado') ? 'ok' : 'error');
            resultadoEnvio(r);
            mostrar(p.idPulsera);
          }
        } }, 'Recargar'),
        h('button', { class: 'btn', onclick: async (e) => {
          const r = await accion(e.target, () => api('POST', `/txartela/pulseras/${p.idPulsera}/estado`, { estado: p.estado === 'Activa' ? 'Bloqueada' : 'Activa' }));
          if (r) mostrar(p.idPulsera);
        } }, p.estado === 'Activa' ? 'Bloquear' : 'Desbloquear')),
      tabla([{ t: 'Recarga', v: (x) => x.idRecarga }, { t: 'Fecha', v: (x) => fmtFecha(x.fechaHora) }, { t: 'Importe', num: true, v: (x) => euros(x.importe) },
        { t: 'Pago', v: (x) => h('span', { class: 'insignia ' + (x.estadoPago === 'Confirmado' ? 'ok' : 'error') }, x.estadoPago) }, { t: 'Referencia', v: (x) => x.referenciaPasarela }], p.recargas)));
  };
  buscar.addEventListener('keydown', (e) => { if (e.key === 'Enter') mostrar(buscar.value); });
  const n = h('input', { type: 'number', min: 1, max: 20, value: 5, style: { width: '80px' } });
  const lista = h('div');
  let pagina = 0;
  const cargar = async () => {
    const r = await api('GET', '/txartela/recargas?pagina=' + pagina);
    poner(lista, tabla([{ t: 'Recarga', v: (x) => h('b', {}, x.id) }, { t: 'Pulsera', v: (x) => h('a', { href: '#', onclick: (e) => { e.preventDefault(); mostrar(x.pulsera); } }, x.pulsera) },
      { t: 'Fecha', v: (x) => fmtFecha(x.fecha_hora) }, { t: 'Importe', num: true, v: (x) => euros(x.importe) }, { t: 'Canal', v: (x) => x.canal },
      { t: 'Pago', v: (x) => h('span', { class: 'insignia ' + (x.estado_pago === 'Confirmado' ? 'ok' : 'error') }, x.estado_pago) }, { t: 'Referencia', v: (x) => x.referencia }], r.filas),
    h('div', { class: 'mas' }, pagina > 0 ? h('button', { class: 'btn', onclick: () => { pagina--; cargar(); } }, '← Anteriores') : null, ' ', r.mas ? h('button', { class: 'btn', onclick: () => { pagina++; cargar(); } }, 'Siguientes →') : null));
  };
  poner(main, cabecera('Pulseras y recargas', 'Cada entrada válida tiene una pulsera para entrar y pagar. Las recargas pasan por la pasarela de pago y generan un mensaje del flujo «Recargas de pulsera».'),
    h('div', { class: 'dos' },
      tarjeta('Buscar una pulsera', 'Escribe el código y pulsa Intro.', h('div', { class: 'linea' }, buscar, h('button', { class: 'btn', onclick: () => mostrar(buscar.value) }, 'Buscar'))),
      tarjeta('Simular recargas', 'Recargas online en pulseras activas al azar.', h('div', { class: 'linea' }, h('span', {}, 'Recargas'), n, h('button', { class: 'btn primario', onclick: async (e) => {
        const r = await accion(e.target, () => api('POST', '/txartela/recargas/simular', { n: Number(n.value) }));
        if (r) {
          resultadoEnvio(r);
          cargar();
        }
      } }, 'Simular')))),
    ficha, h('h2', { style: { margin: '8px 0 10px' } }, 'Últimas recargas'), lista);
  await cargar();
}

// ---------------------------------------------------------------- Txartela: tornos (simulacro del día D)
async function tornos(main) {
  let r = await api('GET', '/txartela/resumen');
  const total = r.accesos.total;
  const estado = h('div');
  const pintarEstado = (puntero) => poner(estado, h('div', { class: 'linea' }, h('div', { style: { flex: 1 } }, progreso(puntero, total)), h('b', {}, `${num(puntero)} de ${num(total)} accesos enviados`)));
  pintarEstado(r.accesos.puntero);
  const n = seleccion([[200, '200'], [500, '500'], [1000, '1.000'], [2000, '2.000']], 200);
  n.style.width = '110px';
  const ahora = h('input', { type: 'checkbox' });
  let continuo = null;
  const enviar = async (btn) => {
    const res = await accion(btn, () => api('POST', '/txartela/accesos/reproducir', { n: Number(n.value), horaActual: ahora.checked }));
    if (!res) return false;
    if (res.fin && !res.encolados) {
      aviso('Ya se han enviado todos los accesos del simulacro. Pulsa «Volver al principio» para repetir.');
      return false;
    }
    pintarEstado(res.puntero);
    resultadoEnvio(res);
    return !res.fin;
  };
  const btnCont = h('button', { class: 'btn', onclick: () => {
    if (continuo) {
      clearInterval(continuo);
      continuo = null;
      btnCont.textContent = 'Reproducción continua';
      return;
    }
    btnCont.textContent = 'Detener';
    const paso = async () => { if (!(await enviar(null))) { clearInterval(continuo); continuo = null; btnCont.textContent = 'Reproducción continua'; } };
    paso();
    continuo = setInterval(() => { if (S.vista !== 'tornos') { clearInterval(continuo); continuo = null; return; } paso(); }, 10000);
  } }, 'Reproducción continua');

  // Importar un CSV (por ejemplo, el pico de la puerta norte) en lotes de 200.
  const fichero = h('input', { type: 'file', accept: '.csv,text/csv' });
  const ahoraCsv = h('input', { type: 'checkbox' });
  const progresoCsv = h('div');
  const importar = h('button', { class: 'btn primario', onclick: async () => {
    const f = fichero.files[0];
    if (!f) return aviso('Elige un fichero CSV.', 'error');
    const filas = leerCsv(await f.text());
    if (!filas.length) return aviso('El CSV no tiene filas.', 'error');
    importar.disabled = true;
    let hechas = 0;
    try {
      for (let i = 0; i < filas.length; i += 200) {
        await api('POST', '/txartela/accesos/importar', { filas: filas.slice(i, i + 200), horaActual: ahoraCsv.checked, nombre: f.name.replace(/\.csv$/i, '') });
        hechas = Math.min(i + 200, filas.length);
        poner(progresoCsv, h('div', { class: 'linea' }, h('div', { style: { flex: 1 } }, progreso(hechas, filas.length)), `${num(hechas)} de ${num(filas.length)}`));
      }
      aviso(`${num(filas.length)} accesos importados en ${Math.ceil(filas.length / 200)} mensajes de lote.`, 'ok');
    } catch (e) {
      aviso(`Importación detenida en la fila ${hechas + 1}: ${e.message}`, 'error');
    } finally {
      importar.disabled = false;
    }
  } }, 'Importar y enviar');

  poner(main, cabecera('Tornos: simulacro del día D', 'Los 10.000 pasos por las puertas del viernes del festival (INT-03). Se publican como Platform Event Acceso__e en lotes de 200: una llamada a Salesforce por lote.'),
    tarjeta('Reproducir el simulacro', 'Los accesos salen en orden. Con «hora actual» llevan la fecha y hora de ahora en lugar de la del festival.',
      estado,
      h('div', { class: 'linea', style: { marginTop: '12px' } }, h('span', {}, 'Siguientes'), n, h('label', { class: 'casilla' }, ahora, 'Con la hora actual'),
        h('button', { class: 'btn primario', onclick: (e) => enviar(e.target) }, 'Enviar'), btnCont,
        h('button', { class: 'btn', onclick: async (e) => { if (await accion(e.target, () => api('POST', '/txartela/accesos/reiniciar', {}), 'El simulacro vuelve a empezar.')) pintarEstado(0); } }, 'Volver al principio')),
      h('div', { class: 'nota' }, 'Ojo con los límites de la org: los eventos publicados cuentan para la asignación diaria de Platform Events, y un trigger que crea un registro por acceso llena rápido una Developer Edition. Agregad por puerta y franja.')),
    tarjeta('Importar accesos desde un CSV', 'Columnas Id_Acceso, Id_Pulsera, Puerta, Sentido y Fecha_hora (como accesos_simulacro.csv). Se envía en lotes de 200 desde tu navegador.',
      h('div', { class: 'linea' }, fichero, h('label', { class: 'casilla' }, ahoraCsv, 'Con la hora actual'), importar), progresoCsv),
    h('p', {}, h('a', { href: '#/envios' }, 'Ver los lotes en Envíos a Salesforce →')));
}
function leerCsv(texto) {
  const lineas = texto.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lineas.length < 2) return [];
  const partir = (l) => {
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) {
        if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',' || ch === ';') { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const cab = partir(lineas[0]);
  return lineas.slice(1).map((l) => Object.fromEntries(partir(l).map((v, i) => [cab[i], v])));
}

// ---------------------------------------------------------------- Txartela: pasarela de pago
async function pagos(main) {
  let pagina = 0;
  const cont = h('div');
  const cargar = async () => {
    const r = await api('GET', '/txartela/pagos?pagina=' + pagina);
    poner(cont, tabla([{ t: 'Referencia', v: (x) => h('b', {}, x.referencia) }, { t: 'Fecha', v: (x) => fmtFecha(x.fecha) }, { t: 'Concepto', v: (x) => x.concepto },
      { t: 'Origen', v: (x) => x.referencia_origen }, { t: 'Importe', num: true, v: (x) => euros(x.importe) },
      { t: 'Estado', v: (x) => h('span', { class: 'insignia ' + ({ Autorizado: 'ok', Denegado: 'error', Devuelto: 'aviso', 'Devuelto parcialmente': 'aviso' }[x.estado] || '') }, x.estado) },
      { t: 'Motivo', v: (x) => x.motivo || '' }, { t: 'Devuelto', num: true, v: (x) => (x.devuelto ? euros(x.devuelto) : '') }], r.filas),
    h('div', { class: 'mas' }, pagina > 0 ? h('button', { class: 'btn', onclick: () => { pagina--; cargar(); } }, '← Anteriores') : null, ' ', r.mas ? h('button', { class: 'btn', onclick: () => { pagina++; cargar(); } }, 'Siguientes →') : null));
  };
  poner(main, cabecera('Pasarela de pago', 'La pasarela simulada (PAG-01). Salesforce la llama con POST /pagos; las recargas de pulsera también pasan por aquí.'),
    tarjeta('Tarjetas de prueba', null, h('ul', { class: 'lista-simple' },
      h('li', {}, h('code', {}, '4242 4242 4242 4242'), ' o sin tarjeta: pago autorizado.'),
      h('li', {}, h('code', {}, '…0002'), ': denegada por el banco (HTTP 402, PAGO_DENEGADO).'),
      h('li', {}, h('code', {}, '…9995'), ': fondos insuficientes (HTTP 402).'),
      h('li', {}, 'En Escenarios de fallo puedes hacer que se denieguen al azar un porcentaje de pagos.'))),
    cont);
  await cargar();
}

// ---------------------------------------------------------------- Txartela: festivales
async function festivales(main) {
  const [f, r] = await Promise.all([api('GET', '/txartela/festivales'), api('GET', '/txartela/resumen')]);
  poner(main, cabecera('Festivales', 'Los festivales que gestiona Txartela. Salesforce puede leerlos (GET /festivales) y actualizar el evento, sus tipos de entrada y cupos (PUT /festivales/{codigo}).'),
    tabla([{ t: 'Código', v: (x) => h('b', {}, x.codigo) }, { t: 'Nombre', v: (x) => x.nombre }, { t: 'Ciudad', v: (x) => x.ciudad },
      { t: 'Fechas', v: (x) => `${fmtFecha(x.fecha_inicio)} – ${fmtFecha(x.fecha_fin)}` }, { t: 'Aforo diario', num: true, v: (x) => num(x.aforo_diario) },
      { t: 'Estado', v: (x) => h('span', { class: 'insignia ' + ({ Cliente: 'ok', Oportunidad: 'info', Perdido: '' }[x.estado] || '') }, x.estado) }, { t: 'Comisión', num: true, v: (x) => euros(x.comision) }],
    f.filas, (x) => {
      const aforo = h('input', { type: 'number', min: 1, value: x.aforo_diario });
      const est = seleccion([['Cliente', 'Cliente'], ['Oportunidad', 'Oportunidad'], ['Perdido', 'Perdido']], x.estado);
      modal(`${x.codigo} · ${x.nombre}`, h('div', { class: 'fila-campos' }, campo('Aforo diario', aforo), campo('Estado', est)), [
        (c) => h('button', { class: 'btn', onclick: c }, 'Cancelar'),
        (c) => h('button', { class: 'btn primario', onclick: async (e) => { if (await accion(e.target, () => api('PUT', '/txartela/festivales/' + x.codigo, { aforoDiario: Number(aforo.value), estado: est.value }), 'Guardado.')) { c(); navegar(); } } }, 'Guardar')]);
    }),
    h('h2', { style: { margin: '20px 0 10px' } }, 'Tipos de entrada de Marea Fest (FES-001)'),
    tabla([{ t: 'Tipo', v: (t) => h('b', {}, t.codigo) }, { t: 'Nombre', v: (t) => t.nombre }, { t: 'Fase', num: true, v: (t) => t.fase }, { t: 'Precio', num: true, v: (t) => euros(t.precio) },
      { t: 'Vendidas / cupo', v: (t) => h('div', { class: 'linea' }, progreso(t.vendidas, t.cupo), `${num(t.vendidas)} / ${num(t.cupo)}`) },
      { t: 'Venta', v: (t) => `${fmtFecha(t.venta_desde)} – ${fmtFecha(t.venta_hasta)}` }, { t: 'Canal', v: (t) => t.canal }], r.tipos));
}

// ---------------------------------------------------------------- Envíos a Salesforce
async function envios(main) {
  let pest = location.hash.includes('flujos') ? 'flujos' : 'bandeja';
  const cont = h('div');
  const cambiar = (k) => {
    pest = k;
    main.querySelectorAll('.pestanas button').forEach((b, i) => b.classList.toggle('activo', ['bandeja', 'flujos'][i] === k));
    (k === 'bandeja' ? bandeja : flujos)(cont);
  };
  poner(main, cabecera('Envíos a Salesforce', 'Cada cambio en este sistema genera un mensaje según su flujo. Los flujos automáticos salen al momento; los manuales esperan aquí a que pulses «Enviar». Cada mensaje conserva su idMensaje aunque se reintente.'),
    pestanas([['bandeja', 'Bandeja de mensajes'], ['flujos', 'Flujos y mapeo']], pest, cambiar), cont);
  cambiar(pest);
}
async function bandeja(cont) {
  let filtro = { estado: '', flujo: '' };
  const cargar = async () => {
    const [r, fl] = await Promise.all([api('GET', `/mensajes?proyecto=${S.proyecto}&estado=${filtro.estado}&flujo=${filtro.flujo}`), S.flujos ? { filas: S.flujos } : api('GET', '/flujos?proyecto=' + S.proyecto)]);
    S.flujos = fl.filas;
    const nombres = Object.fromEntries(fl.filas.map((f) => [f.codigo, f.nombre]));
    const c = r.cuenta;
    const total = Object.values(c).reduce((a, b) => a + b, 0);
    poner(cont, 
      r.salesforce ? null : h('div', { class: 'nota aviso' }, 'Salesforce no está configurado: los mensajes se quedan pendientes. ', h('a', { href: '#/config' }, 'Configura la conexión.')),
      h('div', { class: 'filtros' },
        h('div', { class: 'chips' }, [['', `Todos (${total})`], ['pendiente', `Pendientes (${c.pendiente || 0})`], ['error', `Con error (${c.error || 0})`], ['enviado', `Enviados (${c.enviado || 0})`], ['descartado', `Descartados (${c.descartado || 0})`]]
          .map(([k, t]) => h('button', { class: 'chip' + (filtro.estado === k ? ' activo' : ''), onclick: () => { filtro.estado = k; cargar(); } }, t))),
        h('select', { onchange: (e) => { filtro.flujo = e.target.value; cargar(); } }, h('option', { value: '' }, 'Todos los flujos'), fl.filas.map((f) => h('option', { value: f.codigo, selected: filtro.flujo === f.codigo }, f.nombre))),
      ),
      h('div', { class: 'filtros' },
        h('button', { class: 'btn primario', disabled: !c.pendiente, onclick: async (e) => { const x = await accion(e.target, () => api('POST', '/mensajes/enviar', { proyecto: S.proyecto }), (x) => resumenEnvio(x)); if (x) cargar(); } }, `Enviar pendientes (${c.pendiente || 0})`),
        h('button', { class: 'btn', disabled: !c.error, onclick: async (e) => { const x = await accion(e.target, () => api('POST', '/mensajes/reintentar', { proyecto: S.proyecto }), (x) => resumenEnvio(x)); if (x) cargar(); } }, `Reintentar errores (${c.error || 0})`),
        h('button', { class: 'btn peligro', onclick: async (e) => { if (confirmar('¿Vaciar los mensajes enviados y descartados de la bandeja?')) { await accion(e.target, () => api('DELETE', `/mensajes?proyecto=${S.proyecto}&estado=enviado`)); await accion(null, () => api('DELETE', `/mensajes?proyecto=${S.proyecto}&estado=descartado`)); cargar(); } } }, 'Limpiar enviados')),
      tabla([
        { t: '#', v: (m) => m.id }, { t: 'Flujo', v: (m) => nombres[m.flujo] || m.flujo }, { t: 'Mensaje', cls: 'corta', v: (m) => m.resumen || m.clave },
        { t: 'Estado', v: (m) => insigniaMsg(m.estado) }, { t: 'Intentos', num: true, v: (m) => m.intentos }, { t: 'Creado', v: (m) => fmtFecha(m.creado) },
        { t: 'Resultado', cls: 'corta', v: (m) => (m.ultimo_error ? h('span', { style: { color: 'var(--error)' } }, m.ultimo_error) : m.sf_id ? h('span', { class: 'sec' }, m.sf_id) : '') },
      ], r.filas, (m) => detalleMensaje(m.id, cargar)));
    actualizarCuentaErrores();
  };
  await cargar();
  cadaPoco(() => { if (!document.querySelector('.velo')) cargar().catch(() => {}); }, 8000);
}
const confirmar = (t) => window.confirm(t);
const resumenEnvio = (x) => (x.error ? x.error : `Enviados: ${x.enviados} · con error: ${x.errores}${x.pendientes ? ` · quedan ${x.pendientes} (pulsa otra vez)` : ''}`);
async function detalleMensaje(id, despues) {
  const m = await accion(null, () => api('GET', '/mensajes/' + id));
  if (!m) return;
  const previa = m.previa || {};
  modal(`Mensaje #${m.id} · ${m.flujoNombre}`, [
    h('dl', { class: 'kv' }, h('dt', {}, 'Estado'), h('dd', {}, insigniaMsg(m.estado), m.intentos ? ` · ${m.intentos} intento(s)` : ''),
      h('dt', {}, 'idMensaje'), h('dd', {}, h('code', {}, m.datos.idMensaje)), h('dt', {}, 'Creado'), h('dd', {}, fmtFecha(m.creado)),
      m.enviado ? [h('dt', {}, 'Enviado'), h('dd', {}, fmtFecha(m.enviado))] : null,
      m.sf_id ? [h('dt', {}, 'Respuesta'), h('dd', {}, h('code', {}, m.sf_id))] : null,
      m.ultimo_error ? [h('dt', {}, 'Último error'), h('dd', { style: { color: 'var(--error)' } }, m.ultimo_error)] : null),
    previa.error ? h('div', { class: 'nota error' }, previa.error) : [
      h('div', { class: 'etiqueta' }, 'Petición a Salesforce'), previa.nota ? h('div', { class: 'nota' }, previa.nota) : null,
      h('p', {}, h('span', { class: 'metodo' }, previa.metodo), ' ', h('code', {}, '{instance_url}' + previa.ruta)), pre(previa.cuerpo)],
    h('div', { class: 'etiqueta' }, 'Datos del mensaje (variables para la plantilla)'), pre(Array.isArray(m.datos.items) ? { idMensaje: m.datos.idMensaje, items: `${m.datos.items.length} elementos`, primero: m.datos.items[0] } : m.datos),
    m.llamadas.length ? [h('div', { class: 'etiqueta' }, 'Llamadas en el registro'), tabla([{ t: 'Fecha', v: (l) => fmtFecha(l.fecha) }, { t: 'Estado', v: (l) => insigniaHttp(l.estado, l.ok) }, { t: 'Error', cls: 'corta', v: (l) => l.error || '' }], m.llamadas, (l) => detalleRegistro(l.id))] : null],
  [(c) => h('button', { class: 'btn', onclick: c }, 'Cerrar'),
    (c) => (m.estado === 'pendiente' || m.estado === 'error' ? h('button', { class: 'btn peligro', onclick: async (e) => { if (await accion(e.target, () => api('POST', '/mensajes/descartar', { ids: [m.id] }), 'Mensaje descartado.')) { c(); despues && despues(); } } }, 'Descartar') : null),
    (c) => (m.estado !== 'descartado' ? h('button', { class: 'btn primario', onclick: async (e) => { const x = await accion(e.target, () => api('POST', '/mensajes/enviar', { ids: [m.id] }), resumenEnvio); if (x) { c(); despues && despues(); } } }, m.estado === 'enviado' ? 'Reenviar' : m.estado === 'error' ? 'Reintentar' : 'Enviar ahora') : null)], true);
}
async function flujos(cont) {
  const r = await api('GET', '/flujos?proyecto=' + S.proyecto);
  S.flujos = r.filas;
  poner(cont, h('div', { class: 'nota' }, 'Adapta cada flujo a tu org: nombre API del objeto o evento, campos y mecanismo. En la plantilla, ', h('code', {}, '{{variable}}'), ' se sustituye por los datos del mensaje; si el valor es solo la variable, conserva su tipo (número, objeto o null).'),
    r.filas.map((f) => tarjetaFlujo(f, r.mecanismos)));
}
function tarjetaFlujo(f, mecanismos) {
  const activo = h('input', { type: 'checkbox', checked: !!f.activo });
  const envio = seleccion([['auto', 'Automático: sale al momento'], ['manual', 'Manual: espera en la bandeja']], f.envio);
  const mec = seleccion(Object.entries(mecanismos), f.mecanismo);
  const objeto = h('input', { type: 'text', value: f.objeto || '', placeholder: 'Battery_Critical__e' });
  const campoExt = h('input', { type: 'text', value: f.campo_ext || '', placeholder: 'Frame_Number__c' });
  const clave = h('input', { type: 'text', value: f.clave || '' });
  const metodo = seleccion([['POST', 'POST'], ['PUT', 'PUT'], ['PATCH', 'PATCH']], f.metodo || 'POST');
  const lote = h('input', { type: 'checkbox', checked: !!f.lote });
  const plantilla = h('textarea', { spellcheck: 'false', rows: 10 }, f.plantilla);
  const previa = h('div');
  const pintarPrevia = (p) => poner(previa, p.error ? h('div', { class: 'nota error' }, p.error) : [h('p', {}, h('span', { class: 'metodo' }, p.metodo), ' ', h('code', {}, p.ruta)), pre(p.cuerpo), p.lote ? h('p', { class: 'sec' }, p.lote) : null]);
  pintarPrevia(f.previa);
  const wObjeto = campo('Objeto o evento (nombre API)', objeto);
  const wExt = campo('Campo de ID externo', campoExt);
  const wClave = campo('', clave);
  const wMetodo = campo('Método', metodo);
  const wLote = h('label', { class: 'casilla' }, lote, 'Agrupar varios mensajes en una llamada (composite, hasta 200)');
  const ajustar = () => {
    const m = mec.value;
    wObjeto.classList.toggle('oculto', m === 'apex');
    wExt.classList.toggle('oculto', m !== 'upsert');
    wClave.classList.toggle('oculto', !['upsert', 'actualizar', 'apex'].includes(m));
    wClave.querySelector('span').textContent = m === 'apex' ? 'Ruta del servicio Apex REST' : m === 'upsert' ? 'Valor del ID externo' : 'Id de Salesforce del registro';
    wMetodo.classList.toggle('oculto', m !== 'apex');
    wLote.classList.toggle('oculto', m === 'apex');
  };
  mec.addEventListener('change', ajustar);
  ajustar();
  const vars = Object.keys(f.ejemplo || {});
  const insertar = (v) => {
    const t = plantilla;
    const s = t.selectionStart;
    t.value = t.value.slice(0, s) + `"{{${v}}}"` + t.value.slice(t.selectionEnd);
    t.focus();
  };
  const guardar = async (btn) => {
    const r = await accion(btn, () => api('PUT', '/flujos/' + f.codigo, { activo: activo.checked, envio: envio.value, mecanismo: mec.value, objeto: objeto.value, campo_ext: campoExt.value,
      clave: clave.value, metodo: metodo.value, plantilla: plantilla.value, lote: lote.checked }), 'Flujo guardado.');
    if (r) {
      const x = await api('GET', '/flujos?proyecto=' + S.proyecto);
      const nf = x.filas.find((y) => y.codigo === f.codigo);
      pintarPrevia(nf.previa);
      el.classList.toggle('inactivo', !nf.activo);
    }
    return r;
  };
  const el = h('section', { class: 'tarjeta flujo' + (f.activo ? '' : ' inactivo') },
    h('div', { class: 'linea', style: { marginBottom: '6px' } }, h('h2', { style: { flex: 1 } }, f.nombre), h('label', { class: 'casilla' }, activo, 'Activo')),
    h('p', { class: 'sub' }, f.descripcion),
    h('div', { class: 'seccion-flujo' },
      h('div', {}, h('div', { class: 'fila-campos' }, campo('Envío', envio), campo('Mecanismo', mec)),
        h('div', { class: 'fila-campos' }, wObjeto, wExt, wMetodo), wClave, wLote,
        campo('Plantilla del cuerpo (JSON)', plantilla), h('div', {}, h('span', { class: 'sec' }, 'Variables: '), vars.map((v) => h('span', { class: 'var', title: 'Insertar', onclick: () => insertar(v) }, v)),
          h('span', { class: 'var', onclick: () => insertar('idMensaje') }, 'idMensaje'), h('span', { class: 'var', onclick: () => insertar('version') }, 'version'), h('span', { class: 'var', onclick: () => insertar('ahora') }, 'ahora'))),
      h('div', {}, h('div', { class: 'etiqueta' }, 'Vista previa con datos de ejemplo'), previa)),
    h('div', { class: 'acciones', style: { marginTop: '12px' } },
      h('button', { class: 'btn primario', onclick: (e) => guardar(e.target) }, 'Guardar'),
      h('button', { class: 'btn', onclick: async (e) => { if (!(await guardar(e.target))) return; const r = await accion(e.target, () => api('POST', `/flujos/${f.codigo}/probar`, {})); if (r) { resultadoEnvio(r); if (r.envio && r.envio.enviados !== undefined) aviso(resumenEnvio(r.envio), r.envio.errores ? 'error' : 'ok'); } } }, 'Guardar y enviar una prueba'),
      h('button', { class: 'btn', onclick: async (e) => { if (confirmar('¿Volver a la configuración original de este flujo?') && (await accion(e.target, () => api('POST', `/flujos/${f.codigo}/restaurar`, {}), 'Flujo restaurado.'))) navegar(); } }, 'Restaurar original')));
  return el;
}

// ---------------------------------------------------------------- Registro de llamadas
async function registro(main) {
  let filtro = { sentido: location.hash.includes('salida') ? 'salida' : 'entrada', ok: '', q: '' };
  let ultimoId = 0;
  let filas = [];
  const cont = h('div');
  const auto = h('input', { type: 'checkbox', checked: true });
  const columnas = () => [
    { t: 'Fecha', v: (f) => fmtFecha(f.fecha) },
    { t: 'Petición', cls: 'corta', v: (f) => h('span', { title: f.url }, h('span', { class: 'metodo' }, f.metodo), ' ', f.sentido === 'salida' ? f.url.replace(/^https:\/\/[^/]+/, '') : f.url) },
    { t: 'Estado', v: (f) => [insigniaHttp(f.estado, f.ok), f.simulado ? h('span', { class: 'insignia aviso', style: { marginLeft: '4px' } }, 'simulado') : null] },
    { t: 'Duración', num: true, v: (f) => (f.duracion !== null ? f.duracion + ' ms' : '') },
    { t: filtro.sentido === 'salida' ? 'Flujo' : 'Origen', cls: 'corta', v: (f) => (filtro.sentido === 'salida' ? f.flujo || '' : (f.origen || '').replace(/^SFDC-Callout\/(\S+).*/, 'Salesforce (callout $1)')) },
    { t: 'Error', cls: 'corta', v: (f) => (f.error ? h('span', { style: { color: 'var(--error)' } }, f.error) : '') },
  ];
  const pintar = () => poner(cont, tabla(columnas(), filas, (f) => detalleRegistro(f.id)),
    filas.length >= 50 ? h('div', { class: 'mas' }, h('button', { class: 'btn', onclick: async () => { const r = await api('GET', consulta() + '&antes=' + filas[filas.length - 1].id); filas = filas.concat(r.filas); pintar(); } }, 'Más antiguas')) : null);
  const consulta = () => `/registro?sentido=${filtro.sentido}&proyecto=${S.proyecto}&ok=${filtro.ok}&q=${encodeURIComponent(filtro.q)}`;
  const cargar = async () => {
    const r = await api('GET', consulta());
    filas = r.filas;
    ultimoId = filas.length ? filas[0].id : 0;
    pintar();
  };
  const nuevas = async () => {
    if (!auto.checked || document.querySelector('.velo')) return;
    const r = await api('GET', consulta() + '&despues=' + ultimoId);
    if (r.filas.length) {
      filas = r.filas.concat(filas).slice(0, 200);
      ultimoId = filas[0].id;
      pintar();
    }
  };
  const cambiar = (k) => {
    filtro.sentido = k;
    main.querySelectorAll('.pestanas button').forEach((b, i) => b.classList.toggle('activo', ['entrada', 'salida'][i] === k));
    cargar();
  };
  poner(main, cabecera('Registro de llamadas', 'Todas las llamadas que recibe la API de este sistema y todas las que hace a Salesforce: cuándo, con qué datos, qué respondió y cuánto tardó. Las claves y tokens aparecen ocultos.',
    h('a', { class: 'btn', href: '#', onclick: (e) => { e.preventDefault(); window.open('/admin/api/registro.csv?' + consulta().split('?')[1], '_blank'); } }, 'Exportar CSV'),
    h('button', { class: 'btn peligro', onclick: async (e) => { if (confirmar('¿Vaciar el registro de ' + (filtro.sentido === 'entrada' ? 'llamadas recibidas' : 'llamadas a Salesforce') + '?') && (await accion(e.target, () => api('DELETE', '/registro?sentido=' + filtro.sentido), 'Registro vaciado.'))) cargar(); } }, 'Vaciar')),
  pestanas([['entrada', 'Recibidas (Salesforce → aquí)'], ['salida', 'A Salesforce (aquí → Salesforce)']], filtro.sentido, cambiar),
  h('div', { class: 'filtros' }, h('div', { class: 'chips' }, [['', 'Todas'], ['1', 'Correctas'], ['0', 'Con error']].map(([k, t]) => h('button', { class: 'chip' + (filtro.ok === k ? ' activo' : ''), onclick: (e) => { filtro.ok = k; e.target.parentNode.querySelectorAll('.chip').forEach((c) => c.classList.toggle('activo', c === e.target)); cargar(); } }, t))),
    h('input', { type: 'search', placeholder: 'Ruta, error, flujo o x-request-id', oninput: debounce((e) => { filtro.q = e.target.value.trim(); cargar(); }) }),
    h('label', { class: 'casilla' }, auto, 'Actualizar solo')),
  cont);
  await cargar();
  cadaPoco(() => nuevas().catch(() => {}), 5000);
}
async function detalleRegistro(id) {
  const r = await accion(null, () => api('GET', '/registro/' + id));
  if (!r) return;
  let cab = {};
  try {
    cab = JSON.parse(r.cab_peticion || '{}');
  } catch { /* sin cabeceras */ }
  modal(`${r.sentido === 'entrada' ? 'Llamada recibida' : 'Llamada a Salesforce'} #${r.id}`, [
    h('dl', { class: 'kv' },
      h('dt', {}, 'Petición'), h('dd', {}, h('span', { class: 'metodo' }, r.metodo), ' ', h('code', {}, r.url)),
      h('dt', {}, 'Respuesta'), h('dd', {}, insigniaHttp(r.estado, r.ok), r.duracion !== null ? ` en ${r.duracion} ms` : ''),
      h('dt', {}, 'Fecha'), h('dd', {}, fmtFecha(r.fecha)),
      r.flujo ? [h('dt', {}, 'Flujo'), h('dd', {}, r.flujo)] : null,
      r.mensajes ? [h('dt', {}, 'Mensajes'), h('dd', {}, JSON.parse(r.mensajes).map((m) => h('a', { href: '#', style: { marginRight: '8px' }, onclick: (e) => { e.preventDefault(); detalleMensaje(m); } }, '#' + m)))] : null,
      r.peticion ? [h('dt', {}, 'x-request-id'), h('dd', {}, h('code', {}, r.peticion))] : null,
      r.simulado ? [h('dt', {}, 'Fallo simulado'), h('dd', {}, h('span', { class: 'insignia aviso' }, r.simulado))] : null,
      r.error ? [h('dt', {}, 'Error'), h('dd', { style: { color: 'var(--error)' } }, r.error)] : null),
    h('div', { class: 'etiqueta' }, 'Cabeceras de la petición'), pre(cab),
    h('div', { class: 'etiqueta' }, 'Cuerpo de la petición'), pre(r.cuerpo_peticion),
    h('div', { class: 'etiqueta' }, 'Cuerpo de la respuesta'), pre(r.cuerpo_respuesta)],
  [(c) => h('button', { class: 'btn', onclick: c }, 'Cerrar')], true);
}

// ---------------------------------------------------------------- API y seguridad
async function apiVista(main) {
  await cargarConfig();
  const c = S.cfg;
  const o = c.origen;
  const modo = seleccion([['api_key', 'Clave de API en una cabecera'], ['basica', 'Usuario y contraseña (Basic)'], ['oauth', 'OAuth 2.0 client credentials'], ['ninguna', 'Sin autenticación (solo para pruebas)']], c.auth.modo);
  const cabeceraNombre = h('input', { type: 'text', value: c.auth.cabecera });
  const usuario = h('input', { type: 'text', value: c.auth.usuario });
  const caducidad = h('input', { type: 'number', min: 60, max: 86400, value: c.auth.caducidad });
  const detalle = h('div');
  const regenerar = (que) => h('button', { class: 'btn mini peligro', onclick: async (e) => {
    if (!confirmar('Al regenerarla, Salesforce dejará de poder entrar hasta que actualices su credencial. ¿Seguir?')) return;
    if (await accion(e.target, () => api('POST', '/config/auth/regenerar', { que }), 'Regenerada. Actualízala en Salesforce.')) navegar();
  } }, 'Regenerar');
  const pintarDetalle = () => {
    const m = modo.value;
    poner(detalle, 
      m === 'api_key' ? [campo('Nombre de la cabecera', cabeceraNombre), h('span', { class: 'etiqueta' }, 'Clave de API'), h('div', { class: 'linea' }, h('div', { style: { flex: 1 } }, copiable(c.auth.apiKey, true)), regenerar('apiKey')),
        h('div', { class: 'nota' }, 'En Salesforce: External Credential con protocolo personalizado, un parámetro de autenticación (por ejemplo ApiKey) y una cabecera ', h('code', {}, `${c.auth.cabecera}: {!$Credential.${S.proyecto === 'ziklo' ? 'Ziklo_ERP_Auth' : 'Txartela_Sistemas_Auth'}.ApiKey}`), '.')] : null,
      m === 'basica' ? [campo('Usuario', usuario), h('span', { class: 'etiqueta' }, 'Contraseña'), h('div', { class: 'linea' }, h('div', { style: { flex: 1 } }, copiable(c.auth.clave, true)), regenerar('clave')),
        h('div', { class: 'nota' }, 'En Salesforce: External Credential con protocolo «Autenticación básica» y un principal con este usuario y contraseña.')] : null,
      m === 'oauth' ? [h('span', { class: 'etiqueta' }, 'URL del token'), copiable(o + '/oauth/token'), h('span', { class: 'etiqueta', style: { marginTop: '10px', display: 'block' } }, 'Client ID'), copiable(c.auth.clientId),
        h('span', { class: 'etiqueta', style: { marginTop: '10px', display: 'block' } }, 'Client Secret'), h('div', { class: 'linea' }, h('div', { style: { flex: 1 } }, copiable(c.auth.clientSecret, true)), regenerar('clientSecret')),
        campo('Duración del token (segundos)', caducidad),
        h('div', { class: 'nota' }, 'En Salesforce: External Credential con protocolo OAuth 2.0, flujo «Client Credentials with Client Secret Flow», esta URL como Identity Provider URL y un principal con el Client ID y el Client Secret.')] : null,
      m === 'ninguna' ? h('div', { class: 'nota aviso' }, 'Cualquiera que conozca la URL podrá llamar a la API. Úsalo solo un momento para probar.') : null);
  };
  modo.addEventListener('change', pintarDetalle);
  pintarDetalle();
  const idem = (p) => seleccion([['repetir', 'Devolver la respuesta original (sin repetir la operación)'], ['duplicado', 'Responder 409 DUPLICADO (como el contrato de Marea Fest)']], c.idempotencia[p]);
  const iz = idem('ziklo');
  const it = idem('txartela');
  const rutas = h('div');
  poner(main, cabecera('API y seguridad', 'Las direcciones de la API, cómo se autentica Salesforce al llamarla y las rutas simuladas para probar un contrato sin el otro sistema.'),
    h('div', { class: 'dos' },
      tarjeta('Direcciones', 'Usa la base de cada proyecto como URL de la Named Credential.',
        h('span', { class: 'etiqueta' }, 'ERP de Ziklo'), copiable(o + '/api/ziklo'),
        h('span', { class: 'etiqueta', style: { marginTop: '10px', display: 'block' } }, 'Sistemas de Txartela'), copiable(o + '/api/txartela'),
        h('span', { class: 'etiqueta', style: { marginTop: '10px', display: 'block' } }, 'Rutas simuladas (otra org, contrato)'), copiable(o + '/simulado'),
        h('p', { style: { marginTop: '12px' } }, h('a', { href: '/docs.html?p=' + S.proyecto, target: '_blank', rel: 'noopener' }, 'Documentación y pruebas (Swagger)'), ' · ',
          h('a', { href: `/openapi/${S.proyecto}.json`, target: '_blank', rel: 'noopener' }, `OpenAPI ${S.proyecto}.json`), h('span', { class: 'sec' }, ' (para External Services)'))),
      tarjeta('Autenticación', 'Cómo debe identificarse Salesforce al llamar a esta API. Vale para los dos proyectos.',
        campo('Modo', modo), detalle,
        h('button', { class: 'btn primario', onclick: (e) => accion(e.target, () => api('PUT', '/config/auth', { modo: modo.value, cabecera: cabeceraNombre.value, usuario: usuario.value, caducidad: Number(caducidad.value) }), 'Autenticación guardada.').then((r) => r && cargarConfig()) }, 'Guardar'))),
    tarjeta('Mensajes repetidos (idempotencia)', 'Qué hace la API si recibe dos veces la misma operación: con la cabecera Idempotency-Key o, en Txartela, con el mismo idMensaje.',
      h('div', { class: 'fila-campos' }, campo('ERP de Ziklo', iz), campo('Sistemas de Txartela', it)),
      h('button', { class: 'btn primario', onclick: (e) => accion(e.target, () => api('PUT', '/config/idempotencia', { ziklo: iz.value, txartela: it.value }), 'Guardado.') }, 'Guardar')),
    tarjeta('Rutas simuladas', null, h('p', { class: 'sub' }, 'Respuestas configurables bajo ', h('code', {}, o + '/simulado'), '. Sirven para probar vuestra parte del contrato sin la otra org: la Named Credential apunta aquí y, cuando la otra org esté lista, cambiáis solo su URL.'), rutas));
  await pintarRutas(rutas);
}
async function pintarRutas(cont) {
  const r = await api('GET', '/rutas');
  poner(cont, 
    h('div', { class: 'acciones', style: { marginBottom: '10px' } }, h('button', { class: 'btn', onclick: () => editarRuta(null, () => pintarRutas(cont)) }, 'Añadir ruta')),
    tabla([{ t: 'Activa', v: (x) => (x.activo ? h('span', { class: 'insignia ok' }, 'Sí') : h('span', { class: 'insignia' }, 'No')) },
      { t: 'Ruta', cls: 'corta', v: (x) => h('span', {}, h('span', { class: 'metodo' }, x.metodo), ' ', h('code', {}, x.patron)) },
      { t: 'Responde', v: (x) => x.estado }, { t: 'Duplicados', v: (x) => (x.duplicados ? '409 si se repite idMensaje' : '—') },
      { t: 'Descripción', cls: 'corta', v: (x) => x.descripcion || '' }], r.filas, (x) => editarRuta(x, () => pintarRutas(cont))));
}
function editarRuta(x, despues) {
  const v = x || { proyecto: S.proyecto, activo: 1, metodo: 'POST', patron: '/services/apexrest/', estado: 200, respuesta: '{\n  "resultado": "OK"\n}', obligatorios: 'version,idMensaje', duplicados: 1, descripcion: '' };
  const metodo = seleccion(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => [m, m]), v.metodo);
  const patron = h('input', { type: 'text', value: v.patron });
  const estado = h('input', { type: 'number', min: 200, max: 599, value: v.estado });
  const respuesta = h('textarea', { spellcheck: 'false', rows: 8 }, v.respuesta || '');
  const oblig = h('input', { type: 'text', value: v.obligatorios || '' });
  const dup = h('input', { type: 'checkbox', checked: !!v.duplicados });
  const act = h('input', { type: 'checkbox', checked: !!v.activo });
  const desc = h('input', { type: 'text', value: v.descripcion || '' });
  modal(x ? 'Editar ruta simulada' : 'Nueva ruta simulada', [
    h('div', { class: 'fila-campos' }, campo('Método', metodo), campo('Código HTTP de respuesta', estado)),
    campo('Ruta', patron, 'Partes variables entre llaves: /services/apexrest/txartela/v0/festivales/{codigoFestival}'),
    campo('Respuesta (JSON)', respuesta, 'Puedes usar {{codigoFestival}} (parámetros de la ruta), {{cuerpo.campo}}, {{uuid}}, {{ahora}} y {{aleatorio}}.'),
    campo('Campos obligatorios del cuerpo', oblig, 'Separados por comas. Si falta uno: 400 { "error": "CAMPO_OBLIGATORIO", "campo": … }'),
    h('label', { class: 'casilla' }, dup, 'Responder 409 DUPLICADO si se repite el idMensaje'), h('label', { class: 'casilla' }, act, 'Activa'),
    campo('Descripción', desc)],
  [(c) => (x ? h('button', { class: 'btn peligro', onclick: async (e) => { if (confirmar('¿Borrar esta ruta?') && (await accion(e.target, () => api('DELETE', '/rutas/' + x.id), 'Ruta borrada.'))) { c(); despues(); } } }, 'Borrar') : null),
    (c) => h('button', { class: 'btn', onclick: c }, 'Cancelar'),
    (c) => h('button', { class: 'btn primario', onclick: async (e) => {
      const cuerpo = { proyecto: v.proyecto, metodo: metodo.value, patron: patron.value.trim(), estado: Number(estado.value), respuesta: respuesta.value, obligatorios: oblig.value.trim(), duplicados: dup.checked, activo: act.checked, descripcion: desc.value };
      if (await accion(e.target, () => api(x ? 'PUT' : 'POST', x ? '/rutas/' + x.id : '/rutas', cuerpo), 'Ruta guardada.')) { c(); despues(); }
    } }, 'Guardar')], true);
}

// ---------------------------------------------------------------- Escenarios de fallo
const MODOS = [
  ['normal', 'Normal', 'La API responde con normalidad.'],
  ['error500', 'Error interno (500)', 'Como si el sistema fallara por dentro.'],
  ['mantenimiento', 'En mantenimiento (503)', 'Con cabecera Retry-After: 60.'],
  ['limite', 'Demasiadas peticiones (429)', 'Límite de llamadas superado, con Retry-After: 30.'],
  ['lento', 'Respuesta lenta (12 s)', 'Supera el timeout de 10 s que Salesforce usa por defecto.'],
  ['sin_respuesta', 'Sin respuesta (100 s)', 'El sistema no contesta: Salesforce corta por timeout.'],
  ['json_malformado', 'JSON mal formado (200)', 'Responde 200 con un JSON cortado: ¿lo detecta vuestro código?'],
  ['html', 'Página de error HTML (502)', 'Un proxy intermedio responde con HTML en lugar de JSON.'],
];
async function escenarios(main) {
  await cargarConfig();
  const bloque = (p) => {
    const e = S.cfg['escenario_' + p];
    const radios = MODOS.map(([k, t, d]) => h('label', { class: 'casilla', style: { display: 'flex', alignItems: 'flex-start', margin: '0 0 8px' } },
      h('input', { type: 'radio', name: 'modo_' + p, value: k, checked: e.modo === k, style: { marginTop: '3px' } }), h('span', {}, h('b', {}, t), h('br'), h('span', { class: 'sec' }, d))));
    const prob = h('input', { type: 'number', min: 1, max: 100, value: e.probabilidad });
    const lat = h('input', { type: 'number', min: 0, max: 15000, step: 100, value: e.latencia });
    const filtro = h('input', { type: 'text', value: e.filtro || '', placeholder: p === 'ziklo' ? '/orders' : '/pagos' });
    const fecha = p === 'ziklo' ? seleccion([['iso', 'ISO 8601: 2027-02-15 (v1)'], ['ddmmaaaa', 'Texto dd/mm/aaaa: 15/02/2027 (v2)']], e.formatoFecha) : null;
    const deneg = p === 'txartela' ? h('input', { type: 'number', min: 0, max: 100, value: e.denegacionPagos || 0 }) : null;
    return tarjeta(p === 'ziklo' ? 'ERP de Ziklo' : 'Sistemas de Txartela', 'Afecta solo a las llamadas que recibe la API de este proyecto.',
      h('div', { class: 'dos' }, h('div', {}, radios),
        h('div', {}, campo('Probabilidad de fallo (%)', prob, 'Con 30, solo fallan 3 de cada 10 llamadas: ideal para probar reintentos.'),
          campo('Latencia añadida a todas las llamadas (ms)', lat), campo('Solo en las rutas que contengan', filtro, 'Vacío: todas las rutas.'),
          fecha ? campo('Formato de las fechas del ERP', fecha, 'deliveryDate, nextDeliveryDate y saleDate. Para la sorpresa «el ERP cambia el formato».') : null,
          deneg ? campo('Pagos denegados al azar (%)', deneg, 'Además de las tarjetas de prueba.') : null)),
      h('button', { class: 'btn primario', onclick: async (ev) => {
        const modo = main.querySelector(`input[name=modo_${p}]:checked`).value;
        const r = await accion(ev.target, () => api('PUT', '/config/escenario/' + p, { modo, probabilidad: Number(prob.value), latencia: Number(lat.value), filtro: filtro.value, formatoFecha: fecha && fecha.value, denegacionPagos: deneg && Number(deneg.value) }), 'Escenario guardado.');
        if (r) { await cargarConfig(); pintarEstado(); }
      } }, 'Guardar'));
  };
  const bandejaTambien = h('input', { type: 'checkbox' });
  poner(main, cabecera('Escenarios de fallo', 'Haz que la API falle a propósito para comprobar que vuestra integración reintenta, avisa y no pierde datos. Lo que pasa queda en el registro marcado como «simulado».'),
    bloque(S.proyecto), bloque(S.proyecto === 'ziklo' ? 'txartela' : 'ziklo'),
    tarjeta('Restaurar los datos iniciales', 'Vuelve a cargar los datos ficticios originales del proyecto (stock, pedidos y bicis; o festivales, entradas, pulseras, recargas y pagos). No toca la configuración ni el registro.',
      h('label', { class: 'casilla', style: { marginBottom: '10px' } }, bandejaTambien, 'Vaciar también la bandeja de envíos del proyecto'),
      h('div', { class: 'acciones' }, ['ziklo', 'txartela'].map((p) => h('button', { class: 'btn peligro', onclick: async (e) => {
        if (confirmar(`¿Restaurar los datos de ${p === 'ziklo' ? 'Ziklo' : 'Txartela'}? Se pierden los cambios hechos en los datos.`)) await accion(e.target, () => api('POST', '/datos/restaurar', { proyecto: p, bandeja: bandejaTambien.checked }), 'Datos restaurados.');
      } }, `Restaurar ${p === 'ziklo' ? 'Ziklo' : 'Txartela'}`)))));
}

// ---------------------------------------------------------------- Configuración
async function configuracion(main) {
  await cargarConfig();
  const c = S.cfg;
  const sf = c.salesforce;
  const modo = seleccion([['client_credentials', 'OAuth 2.0 client credentials (External Client App)'], ['token', 'Token de acceso manual (solo para pruebas rápidas)']], sf.modo);
  const url = h('input', { type: 'url', value: sf.url, placeholder: 'https://ziklo-dev-ed.develop.my.salesforce.com' });
  const id = h('input', { type: 'text', value: sf.clientId, autocomplete: 'off' });
  const secreto = h('input', { type: 'password', value: '', autocomplete: 'new-password', placeholder: sf.secretoGuardado ? 'Guardada. Déjala vacía para conservarla.' : '' });
  const ver = h('input', { type: 'text', value: sf.version, style: { width: '110px' } });
  const token = h('input', { type: 'password', value: '', autocomplete: 'off', placeholder: sf.tokenGuardado ? 'Guardado. Déjalo vacío para conservarlo.' : '' });
  const instancia = h('input', { type: 'url', value: sf.instancia || '', placeholder: 'https://…my.salesforce.com' });
  const res = h('div');
  const bloqueCc = h('div', {}, campo('Consumer Key', id), campo('Consumer Secret', secreto, 'Nunca se vuelve a mostrar ni aparece en el registro.'));
  const bloqueTk = h('div', {}, campo('Access token', token, 'Por ejemplo, el de «sf org display». Caduca: es solo para salir del paso.'), campo('Instance URL', instancia));
  const ajustar = () => {
    bloqueCc.classList.toggle('oculto', modo.value !== 'client_credentials');
    bloqueTk.classList.toggle('oculto', modo.value !== 'token');
  };
  modo.addEventListener('change', ajustar);
  ajustar();
  const guardarSf = () => api('PUT', '/config/salesforce', { modo: modo.value, url: url.value.trim(), clientId: id.value.trim(), clientSecret: secreto.value.trim() || undefined, version: ver.value.trim(), token: token.value.trim() || undefined, instancia: instancia.value.trim() });
  const umbral = h('input', { type: 'number', min: 1, max: 99, value: c.ziklo.umbralBateria });
  const version = h('input', { type: 'text', value: c.txartela.versionContrato });
  const actual = h('input', { type: 'password', autocomplete: 'current-password' });
  const nueva = h('input', { type: 'password', autocomplete: 'new-password' });
  const conexion = c.conexion ? h('div', { class: 'nota ok' }, `Conectado a ${c.conexion.instancia}`, c.conexion.usuario ? ` como ${c.conexion.usuario.usuario}` : '', ` (token obtenido ${fmtFecha(c.conexion.obtenido)}).`) : null;
  poner(main, cabecera('Configuración', 'La conexión con vuestra org de Salesforce y los ajustes del simulador.'),
    tarjeta('Conexión con Salesforce', 'Para que este sistema pueda enviar datos a Salesforce (Platform Events, upserts y Apex REST). Crea en tu org una External Client App con el flujo client credentials y un usuario de integración.',
      conexion, campo('Modo', modo),
      h('div', { class: 'fila-campos' }, campo('URL de My Domain', url, 'Configuración › My Domain. Sin barra final.'), campo('Versión de la API', ver)),
      bloqueCc, bloqueTk,
      h('div', { class: 'acciones' },
        h('button', { class: 'btn primario', onclick: (e) => accion(e.target, guardarSf, 'Conexión guardada.').then((r) => r && configuracion(main)) }, 'Guardar'),
        h('button', { class: 'btn', onclick: async (e) => {
          if (!(await accion(e.target, guardarSf))) return;
          const r = await accion(e.target, () => api('POST', '/salesforce/probar', {}));
          if (!r) return;
          poner(res, r.ok ? h('div', { class: 'nota ok' }, `Conexión correcta con ${r.instancia}`, r.usuario ? ` como ${r.usuario.usuario} (${r.usuario.nombre})` : '', r.llamadasApi ? `. Llamadas a la API disponibles hoy: ${num(r.llamadasApi.restantes)} de ${num(r.llamadasApi.maximo)}.` : '.')
            : h('div', { class: 'nota error' }, r.error));
          await cargarConfig();
          pintarEstado();
        } }, 'Guardar y probar la conexión')), res),
    h('div', { class: 'dos' },
      tarjeta('Ajustes de los proyectos', null,
        campo('Ziklo: umbral de batería en riesgo (%)', umbral, 'Por debajo, la telemetría publica Battery_Critical__e.'),
        campo('Txartela: versión del contrato', version, 'Valor de {{version}} en los mensajes (el contrato empieza en "0").'),
        h('button', { class: 'btn primario', onclick: (e) => accion(e.target, () => api('PUT', '/config/proyectos', { umbralBateria: Number(umbral.value), versionContrato: version.value }), 'Guardado.').then(cargarConfig) }, 'Guardar')),
      tarjeta('Contraseña del panel', null, campo('Contraseña actual', actual), campo('Contraseña nueva', nueva, 'Mínimo 8 caracteres.'),
        h('button', { class: 'btn', onclick: (e) => accion(e.target, () => api('PUT', '/config/clave', { actual: actual.value, nueva: nueva.value }), 'Contraseña cambiada.') }, 'Cambiar'))),
    h('p', { class: 'sec' }, `Simulador de sistemas externos ${c.version} · Todos los datos son ficticios: no uses datos reales de clientes ni credenciales de orgs reales.`));
}

iniciar();
