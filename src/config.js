// Configuración guardada en D1 (tabla config) con valores por defecto e inicialización la primera vez.
import { tokenAleatorio, ahora } from './util.js';
import { FLUJOS_POR_DEFECTO } from './flujos.js';
import { RUTAS_POR_DEFECTO } from './rutas.js';
import { migrar, ULTIMA_MIGRACION } from './esquema.js';

export const VERSION = '1.0.0';

export const POR_DEFECTO = {
  proyecto: 'ziklo',
  auth: { modo: 'api_key', cabecera: 'x-api-key', apiKey: '', usuario: 'integracion', clave: '', clientId: '', clientSecret: '', caducidad: 3600 },
  idempotencia: { ziklo: 'repetir', txartela: 'duplicado' },
  escenario_ziklo: { modo: 'normal', probabilidad: 100, latencia: 0, filtro: '', formatoFecha: 'iso' },
  escenario_txartela: { modo: 'normal', probabilidad: 100, latencia: 0, filtro: '', denegacionPagos: 0 },
  salesforce: { modo: 'client_credentials', url: '', clientId: '', clientSecret: '', version: 'v62.0', token: '', instancia: '' },
  sf_token: null,
  ziklo: { umbralBateria: 70 },
  txartela: { versionContrato: '0', puntero: 0, lote: 200 },
};

let cache = null;
let cacheEn = 0;

export function invalidarConfig() {
  cache = null;
}

export async function leerConfig(env) {
  if (cache && Date.now() - cacheEn < 2000) return cache;
  let results;
  try {
    ({ results } = await env.DB.prepare('SELECT clave, valor FROM config').all());
  } catch (e) {
    // Base de datos recién creada: se preparan las tablas y los datos de partida.
    if (!/no such table/i.test(String(e.message))) throw e;
    await migrar(env);
    ({ results } = await env.DB.prepare('SELECT clave, valor FROM config').all());
  }
  const cfg = structuredClone(POR_DEFECTO);
  let iniciado = false;
  for (const r of results) {
    let v;
    try {
      v = JSON.parse(r.valor);
    } catch {
      v = r.valor;
    }
    if (r.clave === 'iniciado') iniciado = true;
    if (v && typeof v === 'object' && !Array.isArray(v) && cfg[r.clave] && typeof cfg[r.clave] === 'object') cfg[r.clave] = { ...cfg[r.clave], ...v };
    else cfg[r.clave] = v;
  }
  if (cfg.esquema !== ULTIMA_MIGRACION) {
    // Versión nueva del simulador con migraciones pendientes (o primera ejecución).
    await migrar(env);
    await guardarConfig(env, { esquema: ULTIMA_MIGRACION });
    return leerConfig(env);
  }
  if (!iniciado) {
    await iniciar(env, cfg);
    return leerConfig(env);
  }
  cache = cfg;
  cacheEn = Date.now();
  return cfg;
}

export async function guardarConfig(env, cambios) {
  const st = env.DB.prepare('INSERT INTO config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor');
  await env.DB.batch(Object.entries(cambios).map(([k, v]) => st.bind(k, JSON.stringify(v))));
  invalidarConfig();
}

// Primera ejecución: claves aleatorias propias de esta instancia, flujos y rutas de ejemplo.
async function iniciar(env, cfg) {
  const t = ahora();
  const auth = { ...cfg.auth, apiKey: cfg.auth.apiKey || 'sim_' + tokenAleatorio(24), clave: cfg.auth.clave || tokenAleatorio(12),
    clientId: cfg.auth.clientId || 'sim-' + tokenAleatorio(9), clientSecret: cfg.auth.clientSecret || tokenAleatorio(24) };
  const stmts = [];
  const cf = env.DB.prepare('INSERT OR IGNORE INTO config (clave, valor) VALUES (?, ?)');
  stmts.push(cf.bind('secreto', JSON.stringify(tokenAleatorio(32))));
  stmts.push(cf.bind('auth', JSON.stringify(auth)));
  const fl = env.DB.prepare(`INSERT OR IGNORE INTO flujos (codigo, proyecto, orden, nombre, descripcion, activo, envio, mecanismo, objeto, campo_ext, clave, metodo, plantilla, lote)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  FLUJOS_POR_DEFECTO.forEach((f, i) => stmts.push(fl.bind(f.codigo, f.proyecto, i, f.nombre, f.descripcion, 1, f.envio, f.mecanismo,
    f.objeto ?? null, f.campo_ext ?? null, f.clave ?? null, f.metodo ?? null, JSON.stringify(f.plantilla, null, 2), f.lote ? 1 : 0)));
  const ru = env.DB.prepare(`INSERT INTO rutas (proyecto, activo, metodo, patron, estado, respuesta, obligatorios, duplicados, descripcion, creado)
    VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const { results } = await env.DB.prepare('SELECT COUNT(*) AS n FROM rutas').all();
  if (!results[0].n) RUTAS_POR_DEFECTO.forEach((r) => stmts.push(ru.bind(r.proyecto, r.metodo, r.patron, r.estado,
    JSON.stringify(r.respuesta, null, 2), r.obligatorios, r.duplicados ? 1 : 0, r.descripcion, t)));
  stmts.push(cf.bind('iniciado', JSON.stringify({ version: VERSION, fecha: t })));
  await env.DB.batch(stmts);
  invalidarConfig();
}

// Vista de la configuración para el panel: nunca devuelve el secreto de Salesforce ni el hash del panel.
export function configPublica(cfg) {
  const sf = { ...cfg.salesforce, clientSecret: undefined, token: undefined,
    secretoGuardado: !!cfg.salesforce.clientSecret, tokenGuardado: !!cfg.salesforce.token };
  return {
    proyecto: cfg.proyecto,
    auth: cfg.auth,
    idempotencia: cfg.idempotencia,
    escenario_ziklo: cfg.escenario_ziklo,
    escenario_txartela: cfg.escenario_txartela,
    salesforce: sf,
    conexion: cfg.sf_token ? { instancia: cfg.sf_token.instanceUrl, obtenido: cfg.sf_token.obtenido, usuario: cfg.sf_token.usuario || null } : null,
    ziklo: cfg.ziklo,
    txartela: cfg.txartela,
    version: VERSION,
  };
}
