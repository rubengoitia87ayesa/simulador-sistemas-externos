// API del panel web (/admin/api/...). Protegida con contraseña y cookie de sesión firmada.
import { json, HttpError, ahora, ahoraMadrid, hashClave, igualSeguro, firmar, verificar, tokenAleatorio, localAIso, entero, hoyMadrid, aleatorio } from './util.js';
import { leerConfig, guardarConfig, configPublica, invalidarConfig } from './config.js';
import { encolar, enviarMensajes, leerFlujos, vistaPrevia, EJEMPLOS, FLUJOS_POR_DEFECTO, MECANISMOS } from './flujos.js';
import { probarConexion, salesforceConfigurado } from './salesforce.js';
import { ESTADOS_PEDIDO, pedidoJson, cambiarEstadoPedido } from './api_ziklo.js';
import { recargar, entradaJson, pulseraJson, decidirPago, insertarPago, SELECT_ENTRADA } from './api_txartela.js';

const COOKIE = 'sim_sesion';
const PROYECTOS = ['ziklo', 'txartela'];

// La contraseña puede venir del secreto CLAVE_PANEL (botón de despliegue) o crearse en el panel la primera vez.
// El valor de ejemplo de .dev.vars.example no vale: así nadie entra con una contraseña conocida.
const claveEnv = (env) => (env.CLAVE_PANEL && String(env.CLAVE_PANEL).length >= 8 && env.CLAVE_PANEL !== 'cambia-esta-clave' ? String(env.CLAVE_PANEL) : null);
const claveSesion = (cfg, env) => `${cfg.secreto}:panel:${cfg.panel_hash ? cfg.panel_hash.hash : claveEnv(env) ? 'env' : 'sin'}`;
const configurado = (cfg, env) => !!(cfg.panel_hash || claveEnv(env));

function leerCookie(req) {
  const c = req.headers.get('cookie') || '';
  const m = c.match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)'));
  return m ? m[1] : null;
}
async function nuevaSesion(cfg, env) {
  const tok = await firmar(claveSesion(cfg, env), { exp: Math.floor(Date.now() / 1000) + 12 * 3600, n: tokenAleatorio(6) });
  return `${COOKIE}=${tok}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`;
}
async function comprobarClave(cfg, env, clave) {
  if (cfg.panel_hash) {
    const h = await hashClave(String(clave || ''), cfg.panel_hash.sal, cfg.panel_hash.iter);
    return igualSeguro(h.hash, cfg.panel_hash.hash);
  }
  return !!claveEnv(env) && igualSeguro(clave, claveEnv(env));
}

const rutas = [];
const ruta = (metodo, patron, h, publica = false) => rutas.push({ metodo, re: new RegExp('^' + patron + '$'), h, publica });

export async function admin(req, env, ctx, path) {
  const cfg = await leerConfig(env);
  if (req.method !== 'GET' && req.headers.get('x-simulador') !== 'panel') return json({ error: 'Petición no permitida' }, 403);
  let metodoDistinto = false;
  for (const r of rutas) {
    const m = path.match(r.re);
    if (!m) continue;
    if (r.metodo !== req.method) {
      metodoDistinto = true;
      continue;
    }
    if (!r.publica && !(await verificar(claveSesion(cfg, env), leerCookie(req)))) return json({ error: 'Sesión caducada', sesion: false }, 401);
    let cuerpo = {};
    if (req.method !== 'GET' && req.method !== 'DELETE') {
      const t = await req.text();
      try {
        cuerpo = t ? JSON.parse(t) : {};
      } catch {
        return json({ error: 'JSON no válido' }, 400);
      }
    }
    const url = new URL(req.url);
    try {
      const res = await r.h({ env, ctx, cfg, cuerpo, q: url.searchParams, p: m.slice(1).map(decodeURIComponent), req, url });
      return res instanceof Response ? res : json(res);
    } catch (e) {
      if (e instanceof HttpError) return json(e.body, e.status);
      console.log('admin', e.stack || e.message);
      return json({ error: e.message }, 500);
    }
  }
  return json({ error: metodoDistinto ? 'Método no permitido' : 'No existe' }, metodoDistinto ? 405 : 404);
}

const fallo = (msg, estado = 400) => new HttpError(estado, { error: msg });
function proyectoValido(p) {
  if (!PROYECTOS.includes(p)) throw fallo('Proyecto desconocido');
  return p;
}

// ---------------------------------------------------------------- sesión
ruta('GET', '/estado', async ({ cfg, env, req }) => ({
  configurado: configurado(cfg, env),
  sesion: !!(await verificar(claveSesion(cfg, env), leerCookie(req))),
  proyecto: cfg.proyecto,
}), true);

ruta('POST', '/configurar', async ({ cfg, env, cuerpo }) => {
  if (configurado(cfg, env)) throw fallo('El panel ya tiene contraseña.', 409);
  if (!cuerpo.clave || String(cuerpo.clave).length < 8) throw fallo('La contraseña debe tener al menos 8 caracteres.');
  const h = await hashClave(String(cuerpo.clave));
  await guardarConfig(env, { panel_hash: h });
  const c2 = await leerConfig(env);
  return json({ ok: true }, 200, { 'set-cookie': await nuevaSesion(c2, env) });
}, true);

ruta('POST', '/entrar', async ({ cfg, env, cuerpo }) => {
  if (!configurado(cfg, env)) throw fallo('Primero crea la contraseña del panel.', 409);
  if (!(await comprobarClave(cfg, env, cuerpo.clave))) throw fallo('Contraseña incorrecta.', 401);
  return json({ ok: true }, 200, { 'set-cookie': await nuevaSesion(cfg, env) });
}, true);

ruta('POST', '/salir', async () => json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0` }), true);

ruta('PUT', '/config/clave', async ({ cfg, env, cuerpo }) => {
  if (!(await comprobarClave(cfg, env, cuerpo.actual))) throw fallo('La contraseña actual no es correcta.', 401);
  if (!cuerpo.nueva || String(cuerpo.nueva).length < 8) throw fallo('La contraseña nueva debe tener al menos 8 caracteres.');
  await guardarConfig(env, { panel_hash: await hashClave(String(cuerpo.nueva)) });
  const c2 = await leerConfig(env);
  return json({ ok: true }, 200, { 'set-cookie': await nuevaSesion(c2, env) });
});

// ---------------------------------------------------------------- inicio y configuración
ruta('GET', '/resumen', async ({ env, cfg, q, url }) => {
  const p = proyectoValido(q.get('proyecto') || cfg.proyecto);
  const desde = new Date();
  desde.setUTCHours(0, 0, 0, 0);
  const { results: hoy } = await env.DB.prepare("SELECT sentido, ok, COUNT(*) AS n FROM registro WHERE fecha >= ? AND proyecto IN (?, 'general') GROUP BY sentido, ok")
    .bind(desde.toISOString(), p).all();
  const { results: msg } = await env.DB.prepare('SELECT estado, COUNT(*) AS n FROM mensajes WHERE proyecto = ? GROUP BY estado').bind(p).all();
  const { results: ultimos } = await env.DB.prepare("SELECT id, fecha, sentido, metodo, url, estado, ok, duracion, error, flujo, simulado FROM registro WHERE proyecto IN (?, 'general') ORDER BY id DESC LIMIT 8").bind(p).all();
  const c = (s, ok) => (hoy.find((x) => x.sentido === s && x.ok === ok) || { n: 0 }).n;
  return {
    proyecto: p,
    base: { api: `${url.origin}/api/${p}`, simulado: `${url.origin}/simulado`, oauth: `${url.origin}/oauth/token`, openapi: `${url.origin}/openapi/${p}.json` },
    hoy: { entrada: { ok: c('entrada', 1), error: c('entrada', 0) }, salida: { ok: c('salida', 1), error: c('salida', 0) } },
    mensajes: Object.fromEntries(msg.map((m) => [m.estado, m.n])),
    salesforce: { configurado: salesforceConfigurado(cfg), conexion: configPublica(cfg).conexion, url: cfg.salesforce.url },
    escenario: cfg['escenario_' + p],
    auth: cfg.auth.modo,
    ultimos,
  };
});

ruta('GET', '/config', async ({ cfg, url }) => ({ ...configPublica(cfg), origen: url.origin, mecanismos: MECANISMOS }));

ruta('PUT', '/config/proyecto', async ({ env, cuerpo }) => {
  await guardarConfig(env, { proyecto: proyectoValido(cuerpo.proyecto) });
  return { ok: true };
});

ruta('PUT', '/config/auth', async ({ env, cfg, cuerpo }) => {
  const modos = ['api_key', 'basica', 'oauth', 'ninguna'];
  if (!modos.includes(cuerpo.modo)) throw fallo('Modo de autenticación no válido.');
  const cab = String(cuerpo.cabecera || 'x-api-key').trim().toLowerCase();
  if (!/^[a-z0-9-]{2,40}$/.test(cab)) throw fallo('Nombre de cabecera no válido (letras, números y guiones).');
  const usuario = String(cuerpo.usuario || cfg.auth.usuario).trim();
  const caducidad = Math.min(Math.max(entero(cuerpo.caducidad, 3600), 60), 86400);
  await guardarConfig(env, { auth: { ...cfg.auth, modo: cuerpo.modo, cabecera: cab, usuario, caducidad } });
  return { ok: true };
});

ruta('POST', '/config/auth/regenerar', async ({ env, cfg, cuerpo }) => {
  const nuevo = { apiKey: 'sim_' + tokenAleatorio(24), clave: tokenAleatorio(12), clientSecret: tokenAleatorio(24) };
  if (!(cuerpo.que in nuevo)) throw fallo('¿Qué hay que regenerar?');
  await guardarConfig(env, { auth: { ...cfg.auth, [cuerpo.que]: nuevo[cuerpo.que] } });
  return { ok: true, valor: nuevo[cuerpo.que] };
});

ruta('PUT', '/config/idempotencia', async ({ env, cfg, cuerpo }) => {
  const v = (x, d) => (x === 'repetir' || x === 'duplicado' ? x : d);
  await guardarConfig(env, { idempotencia: { ziklo: v(cuerpo.ziklo, cfg.idempotencia.ziklo), txartela: v(cuerpo.txartela, cfg.idempotencia.txartela) } });
  return { ok: true };
});

ruta('PUT', '/config/escenario/(ziklo|txartela)', async ({ env, cfg, cuerpo, p }) => {
  const modos = ['normal', 'error500', 'mantenimiento', 'limite', 'lento', 'sin_respuesta', 'json_malformado', 'html'];
  if (!modos.includes(cuerpo.modo)) throw fallo('Escenario no válido.');
  const e = { ...cfg['escenario_' + p[0]], modo: cuerpo.modo,
    probabilidad: Math.min(Math.max(entero(cuerpo.probabilidad, 100), 1), 100),
    latencia: Math.min(Math.max(entero(cuerpo.latencia, 0), 0), 15000), filtro: String(cuerpo.filtro || '').trim() };
  if (p[0] === 'ziklo') e.formatoFecha = cuerpo.formatoFecha === 'ddmmaaaa' ? 'ddmmaaaa' : 'iso';
  else e.denegacionPagos = Math.min(Math.max(entero(cuerpo.denegacionPagos, 0), 0), 100);
  await guardarConfig(env, { ['escenario_' + p[0]]: e });
  return { ok: true };
});

ruta('PUT', '/config/proyectos', async ({ env, cfg, cuerpo }) => {
  const umbral = Math.min(Math.max(entero(cuerpo.umbralBateria, cfg.ziklo.umbralBateria), 1), 99);
  const ver = String(cuerpo.versionContrato ?? cfg.txartela.versionContrato).trim().slice(0, 10) || '0';
  await guardarConfig(env, { ziklo: { ...cfg.ziklo, umbralBateria: umbral }, txartela: { ...cfg.txartela, versionContrato: ver } });
  return { ok: true };
});

ruta('PUT', '/config/salesforce', async ({ env, cfg, cuerpo }) => {
  const s = { ...cfg.salesforce };
  s.modo = cuerpo.modo === 'token' ? 'token' : 'client_credentials';
  let u = String(cuerpo.url || '').trim().replace(/\/+$/, '');
  if (u && !/^https:\/\/[^/]+$/.test(u)) throw fallo('La URL de My Domain debe ser https://<dominio> sin ruta, por ejemplo https://ziklo-dev-ed.develop.my.salesforce.com');
  if (/login\.salesforce\.com|test\.salesforce\.com/.test(u)) throw fallo('El flujo client credentials necesita la URL de My Domain, no login.salesforce.com.');
  s.url = u;
  s.clientId = String(cuerpo.clientId || '').trim();
  if (cuerpo.clientSecret) s.clientSecret = String(cuerpo.clientSecret).trim();
  if (cuerpo.borrarSecreto) s.clientSecret = '';
  s.version = /^v\d{2}\.0$/.test(cuerpo.version || '') ? cuerpo.version : 'v62.0';
  if (cuerpo.token) s.token = String(cuerpo.token).trim();
  s.instancia = String(cuerpo.instancia || '').trim().replace(/\/+$/, '');
  await guardarConfig(env, { salesforce: s, sf_token: null });
  return { ok: true };
});

ruta('POST', '/salesforce/probar', async ({ env }) => {
  invalidarConfig();
  const cfg = await leerConfig(env);
  try {
    return { ok: true, ...(await probarConexion(env, cfg)) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ---------------------------------------------------------------- registro de llamadas
const COLS_REG = 'id, fecha, sentido, proyecto, metodo, url, estado, ok, duracion, error, flujo, simulado, peticion, origen';
function filtroRegistro(q) {
  const w = [];
  const a = [];
  if (q.get('sentido')) {
    w.push('sentido = ?');
    a.push(q.get('sentido'));
  }
  if (q.get('proyecto')) {
    w.push("proyecto IN (?, 'general')");
    a.push(q.get('proyecto'));
  }
  if (q.get('ok') === '1' || q.get('ok') === '0') {
    w.push('ok = ?');
    a.push(Number(q.get('ok')));
  }
  if (q.get('q')) {
    w.push('(url LIKE ? OR error LIKE ? OR peticion = ? OR flujo = ?)');
    a.push(`%${q.get('q')}%`, `%${q.get('q')}%`, q.get('q'), q.get('q'));
  }
  return { w, a };
}
ruta('GET', '/registro', async ({ env, q }) => {
  const { w, a } = filtroRegistro(q);
  if (q.get('despues')) {
    w.push('id > ?');
    a.push(entero(q.get('despues'), 0));
  }
  if (q.get('antes')) {
    w.push('id < ?');
    a.push(entero(q.get('antes'), 0));
  }
  const lim = Math.min(entero(q.get('limite'), 50), 200);
  const { results } = await env.DB.prepare(`SELECT ${COLS_REG} FROM registro ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT ${lim}`).bind(...a).all();
  return { filas: results };
});
ruta('GET', '/registro/(\\d+)', async ({ env, p }) => {
  const r = await env.DB.prepare('SELECT * FROM registro WHERE id = ?').bind(Number(p[0])).first();
  if (!r) throw fallo('No existe', 404);
  return r;
});
ruta('DELETE', '/registro', async ({ env, q }) => {
  const s = q.get('sentido');
  const r = s ? await env.DB.prepare('DELETE FROM registro WHERE sentido = ?').bind(s).run() : await env.DB.prepare('DELETE FROM registro').run();
  return { ok: true, borrados: r.meta ? r.meta.changes : null };
});
ruta('GET', '/registro\\.csv', async ({ env, q }) => {
  const { w, a } = filtroRegistro(q);
  const { results } = await env.DB.prepare(`SELECT ${COLS_REG}, substr(cuerpo_peticion, 1, 2000) AS cuerpo_peticion, substr(cuerpo_respuesta, 1, 2000) AS cuerpo_respuesta
      FROM registro ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT 3000`).bind(...a).all();
  const cols = ['id', 'fecha', 'sentido', 'proyecto', 'metodo', 'url', 'estado', 'ok', 'duracion', 'flujo', 'simulado', 'error', 'peticion', 'origen', 'cuerpo_peticion', 'cuerpo_respuesta'];
  const esc = (v) => (v === null || v === undefined ? '' : /[",\n;]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
  const csv = '﻿' + cols.join(',') + '\n' + results.map((r) => cols.map((c) => esc(r[c])).join(',')).join('\n');
  return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="registro_${hoyMadrid()}.csv"` } });
});

// ---------------------------------------------------------------- envíos a Salesforce (bandeja)
ruta('GET', '/mensajes', async ({ env, q, cfg }) => {
  const p = proyectoValido(q.get('proyecto') || cfg.proyecto);
  const w = ['proyecto = ?'];
  const a = [p];
  if (q.get('estado')) {
    w.push('estado = ?');
    a.push(q.get('estado'));
  }
  if (q.get('flujo')) {
    w.push('flujo = ?');
    a.push(q.get('flujo'));
  }
  if (q.get('antes')) {
    w.push('id < ?');
    a.push(entero(q.get('antes'), 0));
  }
  const { results } = await env.DB.prepare(`SELECT id, flujo, clave, resumen, estado, intentos, creado, actualizado, enviado, ultimo_error, sf_id FROM mensajes
      WHERE ${w.join(' AND ')} ORDER BY id DESC LIMIT 50`).bind(...a).all();
  const { results: cuenta } = await env.DB.prepare('SELECT estado, COUNT(*) AS n FROM mensajes WHERE proyecto = ? GROUP BY estado').bind(p).all();
  return { filas: results, cuenta: Object.fromEntries(cuenta.map((c) => [c.estado, c.n])), salesforce: salesforceConfigurado(cfg) };
});
ruta('GET', '/mensajes/(\\d+)', async ({ env, p, cfg }) => {
  const m = await env.DB.prepare('SELECT * FROM mensajes WHERE id = ?').bind(Number(p[0])).first();
  if (!m) throw fallo('No existe', 404);
  const flujo = await env.DB.prepare('SELECT * FROM flujos WHERE codigo = ?').bind(m.flujo).first();
  const datos = JSON.parse(m.datos);
  let previa = null;
  try {
    if (flujo) previa = Array.isArray(datos.items)
      ? { ...vistaPrevia(flujo, cfg, datos.items[0] || {}), nota: `Mensaje de lote: ${datos.items.length} elementos en una sola llamada. Se muestra el primero.` }
      : vistaPrevia(flujo, cfg, datos);
  } catch (e) {
    previa = { error: e.message };
  }
  const { results: llamadas } = await env.DB.prepare(`SELECT r.id, r.fecha, r.metodo, r.url, r.estado, r.ok, r.error FROM registro r, json_each(r.mensajes) j
      WHERE r.flujo = ? AND j.value = ? ORDER BY r.id DESC LIMIT 10`).bind(m.flujo, m.id).all();
  return { ...m, datos, flujoNombre: flujo ? flujo.nombre : m.flujo, previa, llamadas };
});
ruta('POST', '/mensajes/enviar', async ({ env, cfg, cuerpo }) => {
  const ids = Array.isArray(cuerpo.ids) ? cuerpo.ids.map(Number).filter(Number.isInteger).slice(0, 2000) : null;
  return enviarMensajes(env, cfg, ids && ids.length ? { ids } : { proyecto: proyectoValido(cuerpo.proyecto || cfg.proyecto), limite: 2000 });
});
ruta('POST', '/mensajes/reintentar', async ({ env, cfg, cuerpo }) => {
  const p = proyectoValido(cuerpo.proyecto || cfg.proyecto);
  const { results } = await env.DB.prepare("SELECT id FROM mensajes WHERE proyecto = ? AND estado = 'error' ORDER BY id LIMIT 2000").bind(p).all();
  if (!results.length) return { enviados: 0, errores: 0, pendientes: 0 };
  return enviarMensajes(env, cfg, { ids: results.map((r) => r.id) });
});
ruta('POST', '/mensajes/descartar', async ({ env, cuerpo }) => {
  const ids = (cuerpo.ids || []).map(Number).filter(Number.isInteger);
  await env.DB.prepare("UPDATE mensajes SET estado = 'descartado', actualizado = ? WHERE id IN (SELECT value FROM json_each(?)) AND estado IN ('pendiente', 'error')")
    .bind(ahora(), JSON.stringify(ids)).run();
  return { ok: true };
});
ruta('DELETE', '/mensajes', async ({ env, q, cfg }) => {
  const p = proyectoValido(q.get('proyecto') || cfg.proyecto);
  const est = q.get('estado');
  const r = est ? await env.DB.prepare('DELETE FROM mensajes WHERE proyecto = ? AND estado = ?').bind(p, est).run()
    : await env.DB.prepare("DELETE FROM mensajes WHERE proyecto = ? AND estado != 'enviando'").bind(p).run();
  return { ok: true, borrados: r.meta ? r.meta.changes : null };
});

// ---------------------------------------------------------------- flujos
ruta('GET', '/flujos', async ({ env, q, cfg }) => {
  const filas = await leerFlujos(env, q.get('proyecto') || cfg.proyecto);
  return { filas: filas.map((f) => ({ ...f, ejemplo: EJEMPLOS[f.codigo] || {}, previa: (() => {
    try {
      return vistaPrevia(f, cfg, EJEMPLOS[f.codigo] || {});
    } catch (e) {
      return { error: e.message };
    }
  })() })), mecanismos: MECANISMOS };
});
ruta('PUT', '/flujos/(\\w+)', async ({ env, cuerpo, p }) => {
  const f = await env.DB.prepare('SELECT * FROM flujos WHERE codigo = ?').bind(p[0]).first();
  if (!f) throw fallo('No existe', 404);
  if (!(cuerpo.mecanismo in MECANISMOS)) throw fallo('Mecanismo no válido.');
  try {
    JSON.parse(cuerpo.plantilla);
  } catch (e) {
    throw fallo('La plantilla no es un JSON válido: ' + e.message);
  }
  const txt = (x) => (x === undefined || x === null || String(x).trim() === '' ? null : String(x).trim());
  if (['evento', 'crear', 'upsert', 'actualizar'].includes(cuerpo.mecanismo) && !txt(cuerpo.objeto)) throw fallo('Indica el objeto o evento de Salesforce (nombre API).');
  if (cuerpo.mecanismo === 'upsert' && !txt(cuerpo.campo_ext)) throw fallo('Indica el campo de ID externo.');
  if (['upsert', 'actualizar', 'apex'].includes(cuerpo.mecanismo) && !txt(cuerpo.clave)) throw fallo(cuerpo.mecanismo === 'apex' ? 'Indica la ruta del servicio Apex REST.' : 'Indica de dónde sale la clave, por ejemplo {{numeroCuadro}}.');
  await env.DB.prepare('UPDATE flujos SET activo = ?, envio = ?, mecanismo = ?, objeto = ?, campo_ext = ?, clave = ?, metodo = ?, plantilla = ?, lote = ? WHERE codigo = ?')
    .bind(cuerpo.activo ? 1 : 0, cuerpo.envio === 'auto' ? 'auto' : 'manual', cuerpo.mecanismo, txt(cuerpo.objeto), txt(cuerpo.campo_ext), txt(cuerpo.clave),
      ['POST', 'PUT', 'PATCH'].includes(cuerpo.metodo) ? cuerpo.metodo : 'POST', cuerpo.plantilla, cuerpo.lote ? 1 : 0, p[0]).run();
  return { ok: true };
});
ruta('POST', '/flujos/(\\w+)/restaurar', async ({ env, p }) => {
  const d = FLUJOS_POR_DEFECTO.find((f) => f.codigo === p[0]);
  if (!d) throw fallo('No existe', 404);
  await env.DB.prepare('UPDATE flujos SET activo = 1, envio = ?, mecanismo = ?, objeto = ?, campo_ext = ?, clave = ?, metodo = ?, plantilla = ?, lote = ? WHERE codigo = ?')
    .bind(d.envio, d.mecanismo, d.objeto ?? null, d.campo_ext ?? null, d.clave ?? null, d.metodo ?? null, JSON.stringify(d.plantilla, null, 2), d.lote ? 1 : 0, d.codigo).run();
  return { ok: true };
});
ruta('POST', '/flujos/(\\w+)/probar', async ({ env, cfg, ctx, p }) => {
  const f = await env.DB.prepare('SELECT * FROM flujos WHERE codigo = ?').bind(p[0]).first();
  if (!f) throw fallo('No existe', 404);
  const r = await encolar(env, cfg, null, f.proyecto, f.codigo, [{ clave: 'PRUEBA', resumen: 'Mensaje de prueba con datos de ejemplo', datos: EJEMPLOS[f.codigo] || {} }]);
  if (r.ids.length && f.envio !== 'auto' && salesforceConfigurado(cfg)) return { ...r, envio: await enviarMensajes(env, cfg, { ids: r.ids }) };
  return r;
});

// ---------------------------------------------------------------- rutas simuladas
ruta('GET', '/rutas', async ({ env }) => ({ filas: (await env.DB.prepare('SELECT * FROM rutas ORDER BY id').all()).results }));
function validarRuta(c) {
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(c.metodo)) throw fallo('Método no válido.');
  if (!/^\/[\w\-./{}]*$/.test(c.patron || '')) throw fallo('La ruta debe empezar por / y usar {parametros} para las partes variables.');
  const e = entero(c.estado, 200);
  if (e < 200 || e > 599) throw fallo('Código HTTP no válido.');
  return e;
}
ruta('POST', '/rutas', async ({ env, cuerpo }) => {
  const e = validarRuta(cuerpo);
  await env.DB.prepare('INSERT INTO rutas (proyecto, activo, metodo, patron, estado, respuesta, obligatorios, duplicados, descripcion, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(cuerpo.proyecto === 'ziklo' ? 'ziklo' : 'txartela', cuerpo.activo === false ? 0 : 1, cuerpo.metodo, cuerpo.patron, e, cuerpo.respuesta || null,
      cuerpo.obligatorios || null, cuerpo.duplicados ? 1 : 0, cuerpo.descripcion || null, ahora()).run();
  return { ok: true };
});
ruta('PUT', '/rutas/(\\d+)', async ({ env, cuerpo, p }) => {
  const e = validarRuta(cuerpo);
  await env.DB.prepare('UPDATE rutas SET proyecto = ?, activo = ?, metodo = ?, patron = ?, estado = ?, respuesta = ?, obligatorios = ?, duplicados = ?, descripcion = ? WHERE id = ?')
    .bind(cuerpo.proyecto === 'ziklo' ? 'ziklo' : 'txartela', cuerpo.activo ? 1 : 0, cuerpo.metodo, cuerpo.patron, e, cuerpo.respuesta || null, cuerpo.obligatorios || null,
      cuerpo.duplicados ? 1 : 0, cuerpo.descripcion || null, Number(p[0])).run();
  return { ok: true };
});
ruta('DELETE', '/rutas/(\\d+)', async ({ env, p }) => {
  await env.DB.prepare('DELETE FROM rutas WHERE id = ?').bind(Number(p[0])).run();
  return { ok: true };
});

// ---------------------------------------------------------------- restaurar datos iniciales
ruta('POST', '/datos/restaurar', async ({ env, cfg, cuerpo }) => {
  const p = proyectoValido(cuerpo.proyecto);
  const tablas = p === 'ziklo' ? ['z_stock', 'z_bicicletas', 'z_pedidos'] : ['t_festivales', 't_tipos', 't_compradores', 't_entradas', 't_pulseras', 't_recargas', 't_pagos'];
  const st = [];
  for (const t of tablas) st.push(env.DB.prepare(`DELETE FROM ${t}`), env.DB.prepare(`INSERT INTO ${t} SELECT * FROM seed_${t}`));
  st.push(env.DB.prepare('DELETE FROM idempotencia WHERE clave LIKE ?').bind(p + ':%'));
  if (cuerpo.bandeja) st.push(env.DB.prepare('DELETE FROM mensajes WHERE proyecto = ?').bind(p));
  await env.DB.batch(st);
  if (p === 'txartela') await guardarConfig(env, { txartela: { ...cfg.txartela, puntero: 0 } });
  return { ok: true };
});

// ---------------------------------------------------------------- Ziklo
ruta('GET', '/ziklo/stock', async ({ env }) => ({ filas: (await env.DB.prepare('SELECT * FROM z_stock ORDER BY tipo DESC, codigo').all()).results }));
ruta('PUT', '/ziklo/stock/([\\w-]+)', async ({ env, cfg, ctx, cuerpo, p }) => {
  const d = entero(cuerpo.disponible, -1);
  if (d < 0 || d > 100000) throw fallo('Unidades no válidas.');
  const s = await env.DB.prepare('SELECT * FROM z_stock WHERE codigo = ?').bind(p[0]).first();
  if (!s) throw fallo('No existe', 404);
  const plazo = cuerpo.plazoDias === null || cuerpo.plazoDias === undefined ? s.plazo_dias : Math.min(Math.max(entero(cuerpo.plazoDias, s.plazo_dias), 0), 365);
  await env.DB.prepare('UPDATE z_stock SET disponible = ?, plazo_dias = ?, actualizado = ? WHERE codigo = ?').bind(d, plazo, ahora(), s.codigo).run();
  const r = await encolar(env, cfg, ctx, 'ziklo', 'stock_modelo', [{ clave: s.codigo, resumen: `${s.codigo} · ${d} disponibles`,
    datos: { codigo: s.codigo, nombre: s.nombre, tipo: s.tipo, disponible: d, reservado: s.reservado, plazoDias: plazo } }]);
  return { ok: true, ...r };
});
ruta('GET', '/ziklo/pedidos', async ({ env, q }) => {
  const w = [];
  const a = [];
  if (q.get('estado')) {
    w.push('estado = ?');
    a.push(q.get('estado'));
  }
  if (q.get('q')) {
    w.push('(numero LIKE ? OR cliente LIKE ? OR salesforce_id = ?)');
    a.push(`%${q.get('q')}%`, `%${q.get('q')}%`, q.get('q'));
  }
  const { results } = await env.DB.prepare(`SELECT * FROM z_pedidos ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT 100`).bind(...a).all();
  return { filas: results.map((x) => ({ ...pedidoJson(x, 'iso'), origen: x.origen })), estados: ESTADOS_PEDIDO };
});
ruta('POST', '/ziklo/pedidos/([\\w-]+)/estado', async ({ env, cfg, ctx, cuerpo, p }) => {
  const ped = await env.DB.prepare('SELECT * FROM z_pedidos WHERE numero = ?').bind(p[0]).first();
  if (!ped) throw fallo('No existe', 404);
  const nuevo = cuerpo.estado || ped.estado;
  if (!(nuevo in ESTADOS_PEDIDO)) throw fallo('Estado no válido.');
  if (ped.estado === 'Cancelled' && nuevo !== 'Cancelled') throw fallo('Un pedido cancelado no puede cambiar de estado.');
  if (nuevo !== ped.estado) await cambiarEstadoPedido(env, ped, nuevo);
  if (cuerpo.fechaEntrega) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cuerpo.fechaEntrega)) throw fallo('Fecha no válida (AAAA-MM-DD).');
    await env.DB.prepare('UPDATE z_pedidos SET fecha_entrega = ?, actualizado = ? WHERE id = ?').bind(cuerpo.fechaEntrega, ahora(), ped.id).run();
  }
  const n = await env.DB.prepare('SELECT * FROM z_pedidos WHERE id = ?').bind(ped.id).first();
  if (n.origen !== 'Salesforce') return { ok: true, aviso: 'Pedido histórico: no llegó desde Salesforce, así que el ERP no avisa a nadie.' };
  const r = await encolar(env, cfg, ctx, 'ziklo', 'estado_pedido', [{ clave: n.numero, resumen: `${n.numero} · ${ESTADOS_PEDIDO[n.estado]} · entrega ${n.fecha_entrega}`,
    datos: { numeroPedido: n.numero, salesforceId: n.salesforce_id, estado: n.estado, estadoEtiqueta: ESTADOS_PEDIDO[n.estado], fechaEntrega: n.fecha_entrega,
      cliente: n.cliente, importe: n.importe, referencia: n.referencia } }]);
  return { ok: true, ...r };
});
ruta('GET', '/ziklo/bicicletas', async ({ env, q, cfg }) => {
  const w = [];
  const a = [];
  if (q.get('q')) {
    w.push('(cuadro LIKE ? OR modelo LIKE ? OR distribuidor = ?)');
    a.push(`%${q.get('q').toUpperCase()}%`, `%${q.get('q').toUpperCase()}%`, q.get('q').toUpperCase());
  }
  if (q.get('estado')) {
    w.push('estado = ?');
    a.push(q.get('estado'));
  }
  if (q.get('bateria') === 'baja') {
    w.push('salud_bateria < ?');
    a.push(cfg.ziklo.umbralBateria);
  }
  const pag = Math.max(entero(q.get('pagina'), 0), 0);
  const { results } = await env.DB.prepare(`SELECT * FROM z_bicicletas ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY cuadro DESC LIMIT 51 OFFSET ?`).bind(...a, pag * 50).all();
  return { filas: results.slice(0, 50), mas: results.length > 50, umbral: cfg.ziklo.umbralBateria };
});
ruta('PUT', '/ziklo/bicicletas/(\\w+)', async ({ env, cfg, ctx, cuerpo, p }) => {
  const b = await env.DB.prepare('SELECT * FROM z_bicicletas WHERE cuadro = ?').bind(p[0]).first();
  if (!b) throw fallo('No existe', 404);
  const estados = ['En stock en tienda', 'Vendida', 'En reparación', 'De baja'];
  if (!estados.includes(cuerpo.estado)) throw fallo('Estado no válido.');
  await env.DB.prepare('UPDATE z_bicicletas SET estado = ? WHERE cuadro = ?').bind(cuerpo.estado, b.cuadro).run();
  const r = await encolar(env, cfg, ctx, 'ziklo', 'estado_bicicleta', [{ clave: b.cuadro, resumen: `${b.cuadro} · ${cuerpo.estado}`,
    datos: { numeroCuadro: b.cuadro, estado: cuerpo.estado, saludBateria: b.salud_bateria, modelo: b.modelo, distribuidor: b.distribuidor } }]);
  return { ok: true, ...r };
});
async function lecturas(env, cfg, ctx, lista) {
  const fecha = ahoraMadrid();
  await env.DB.prepare(`UPDATE z_bicicletas SET salud_bateria = j.s, ultima_lectura = ?1
      FROM (SELECT json_extract(value, '$.c') AS c, json_extract(value, '$.s') AS s FROM json_each(?2)) AS j WHERE z_bicicletas.cuadro = j.c`)
    .bind(fecha, JSON.stringify(lista.map((x) => ({ c: x.cuadro, s: x.salud })))).run();
  const criticas = lista.filter((x) => x.salud < cfg.ziklo.umbralBateria);
  const r = await encolar(env, cfg, ctx, 'ziklo', 'bateria_critica', criticas.map((x) => ({ clave: x.cuadro, resumen: `${x.cuadro} · batería ${x.salud} %`,
    datos: { numeroCuadro: x.cuadro, saludBateria: x.salud, modelo: x.modelo, distribuidor: x.distribuidor, fechaVenta: x.fechaVenta, fechaLectura: fecha } })));
  return { lecturas: lista.length, criticas: criticas.length, detalle: lista, ...r };
}
ruta('POST', '/ziklo/telemetria/lectura', async ({ env, cfg, ctx, cuerpo }) => {
  const b = await env.DB.prepare('SELECT * FROM z_bicicletas WHERE cuadro = ?').bind(String(cuerpo.cuadro || '').toUpperCase()).first();
  if (!b) throw fallo('No existe ninguna bici con ese número de cuadro.', 404);
  const s = entero(cuerpo.salud, -1);
  if (s < 0 || s > 100) throw fallo('La salud de la batería va de 0 a 100.');
  return lecturas(env, cfg, ctx, [{ cuadro: b.cuadro, salud: s, anterior: b.salud_bateria, modelo: b.modelo, distribuidor: b.distribuidor, fechaVenta: b.fecha_venta }]);
});
ruta('POST', '/ziklo/telemetria/lote', async ({ env, cfg, ctx, cuerpo }) => {
  const n = Math.min(Math.max(entero(cuerpo.n, 20), 1), 200);
  const caida = Math.min(Math.max(entero(cuerpo.caida, 6), 1), 50);
  const { results } = await env.DB.prepare("SELECT * FROM z_bicicletas WHERE salud_bateria IS NOT NULL AND estado != 'De baja' ORDER BY RANDOM() LIMIT ?").bind(n).all();
  const lista = results.map((b) => ({ cuadro: b.cuadro, anterior: b.salud_bateria, salud: Math.max(0, b.salud_bateria - Math.floor(Math.random() * (caida + 1))),
    modelo: b.modelo, distribuidor: b.distribuidor, fechaVenta: b.fecha_venta }));
  return lecturas(env, cfg, ctx, lista);
});

// ---------------------------------------------------------------- Txartela
const NOMBRES = ['Ane', 'Mikel', 'Leire', 'Unai', 'Irati', 'Jon', 'Nerea', 'Iker', 'Maialen', 'Asier', 'Lucía', 'Pablo', 'Uxue', 'Hugo', 'Naroa', 'Martín', 'Elena', 'Oier', 'Alba', 'Gaizka'];
const APELLIDOS = ['Etxeberria', 'Garmendia', 'Ruiz', 'Agirre', 'López', 'Zubizarreta', 'Martín', 'Arrieta', 'Fernández', 'Olabarria', 'Gómez', 'Urrutia', 'Sanz', 'Larrañaga', 'Ibarra', 'Castro'];
const CAMPANAS = [null, null, 'NAVIDAD26', 'CARTEL2-FEB27', 'PREVENTA-FANS'];
const azar = (l) => l[Math.floor(Math.random() * l.length)];
const quitarTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

ruta('GET', '/txartela/resumen', async ({ env, cfg }) => {
  const r = await env.DB.batch([
    env.DB.prepare("SELECT t.codigo, t.nombre, t.fase, t.precio, t.cupo, t.venta_desde, t.venta_hasta, t.canal, (SELECT COUNT(*) FROM t_entradas e WHERE e.tipo = t.codigo AND e.fase = t.fase) AS vendidas FROM t_tipos t ORDER BY t.codigo, t.fase"),
    env.DB.prepare('SELECT estado, COUNT(*) AS n FROM t_entradas GROUP BY estado'),
    env.DB.prepare('SELECT estado, COUNT(*) AS n, ROUND(SUM(saldo), 2) AS saldo FROM t_pulseras GROUP BY estado'),
    env.DB.prepare('SELECT MAX(n) AS total FROM t_accesos_pool'),
  ]);
  return { tipos: r[0].results, entradas: r[1].results, pulseras: r[2].results, accesos: { puntero: cfg.txartela.puntero, total: r[3].results[0].total } };
});
ruta('GET', '/txartela/festivales', async ({ env }) => ({ filas: (await env.DB.prepare('SELECT * FROM t_festivales ORDER BY codigo').all()).results }));
ruta('PUT', '/txartela/festivales/([\\w-]+)', async ({ env, cuerpo, p }) => {
  const a = entero(cuerpo.aforoDiario, -1);
  if (a <= 0) throw fallo('Aforo no válido.');
  await env.DB.prepare('UPDATE t_festivales SET aforo_diario = ?, estado = COALESCE(?, estado), actualizado = ? WHERE codigo = ?').bind(a, cuerpo.estado || null, ahora(), p[0]).run();
  return { ok: true };
});
ruta('GET', '/txartela/entradas', async ({ env, q }) => {
  const w = [];
  const a = [];
  if (q.get('q')) {
    const t = q.get('q');
    w.push('(e.codigo LIKE ? OR e.titular LIKE ? OR e.pulsera LIKE ? OR c.email LIKE ?)');
    a.push(`%${t.toUpperCase()}%`, `%${t}%`, `%${t.toUpperCase()}%`, `%${t}%`);
  }
  if (q.get('estado')) {
    w.push('e.estado = ?');
    a.push(q.get('estado'));
  }
  const pag = Math.max(entero(q.get('pagina'), 0), 0);
  const { results } = await env.DB.prepare(`SELECT e.*, c.email, c.comparte FROM t_entradas e LEFT JOIN t_compradores c ON c.id = e.comprador
      ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY e.fecha_compra DESC, e.codigo LIMIT 51 OFFSET ?`).bind(...a, pag * 50).all();
  return { filas: results.slice(0, 50), mas: results.length > 50 };
});
ruta('GET', '/txartela/entradas/([\\w-]+)', async ({ env, p }) => {
  const e = await env.DB.prepare(`${SELECT_ENTRADA} WHERE e.codigo = ?`).bind(p[0]).first();
  if (!e) throw fallo('No existe', 404);
  const pul = e.pulsera ? await env.DB.prepare('SELECT * FROM t_pulseras WHERE id = ?').bind(e.pulsera).first() : null;
  return { entrada: await entradaJson(env, e), pulsera: pul ? await pulseraJson(env, pul) : null };
});
ruta('POST', '/txartela/entradas/([\\w-]+)/anular', async ({ env, p }) => {
  const e = await env.DB.prepare('SELECT * FROM t_entradas WHERE codigo = ?').bind(p[0]).first();
  if (!e) throw fallo('No existe', 404);
  if (e.estado === 'Anulada' || e.estado === 'Reembolsada') throw fallo('La entrada ya está ' + e.estado.toLowerCase() + '.', 409);
  const t = ahora();
  await env.DB.batch([
    env.DB.prepare("UPDATE t_entradas SET estado = 'Anulada', actualizado = ? WHERE codigo = ?").bind(t, e.codigo),
    env.DB.prepare("UPDATE t_pulseras SET estado = 'Bloqueada', actualizado = ? WHERE id = ?").bind(t, e.pulsera),
  ]);
  return { ok: true };
});
// Ventas simuladas: todo en dos batch (lecturas y escrituras) para respetar las 50 consultas por petición del plan gratuito.
ruta('POST', '/txartela/ventas/simular', async ({ env, cfg, ctx, cuerpo }) => {
  const n = Math.min(Math.max(entero(cuerpo.n, 1), 1), 20);
  const [rTipos, rVend, rComp, rMaxC, rMaxP] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM t_tipos WHERE canal = 'Público' ORDER BY codigo, fase"),
    env.DB.prepare('SELECT tipo, fase, COUNT(*) AS n FROM t_entradas GROUP BY tipo, fase'),
    env.DB.prepare('SELECT * FROM t_compradores ORDER BY RANDOM() LIMIT ?').bind(n),
    env.DB.prepare('SELECT MAX(id) AS m FROM t_compradores'),
    env.DB.prepare('SELECT MAX(id) AS m FROM t_pulseras'),
  ]);
  const porCodigo = {};
  for (const t of rTipos.results) (porCodigo[t.codigo] = porCodigo[t.codigo] || []).push(t);
  if (cuerpo.codigoTipo && !porCodigo[cuerpo.codigoTipo]) throw fallo('Tipo de entrada desconocido o no se vende en la web.', 404);
  const hoy = hoyMadrid();
  const vigente = (cod) => {
    const l = porCodigo[cod];
    return l.find((t) => t.venta_desde <= hoy && hoy <= t.venta_hasta) || l.filter((t) => t.venta_desde <= hoy).pop() || l[0];
  };
  const vendidas = Object.fromEntries(rVend.results.map((v) => [`${v.tipo}|${v.fase}`, v.n]));
  let sigComp = Number(String(rMaxC.results[0].m || 'CMP-00000').slice(4)) + 1;
  let sigPul = Math.max(Number(String(rMaxP.results[0].m || 'PUL-000000').slice(4)), 20800) + 1;
  const t = ahora();
  const fecha = ahoraMadrid();
  const st = [];
  const hechas = [];
  const codigos = cuerpo.codigoTipo ? [cuerpo.codigoTipo] : Object.keys(porCodigo);
  for (let i = 0; i < n; i++) {
    const tipo = vigente(azar(codigos));
    const k = `${tipo.codigo}|${tipo.fase}`;
    if ((vendidas[k] || 0) >= tipo.cupo) continue;
    vendidas[k] = (vendidas[k] || 0) + 1;
    let comp;
    const existente = rComp.results[i];
    if (existente && Math.random() < 0.5) {
      comp = existente;
      st.push(env.DB.prepare('UPDATE t_compradores SET compras = COALESCE(compras, 0) + 1 WHERE id = ?').bind(comp.id));
    } else {
      const nombre = azar(NOMBRES);
      const apellidos = `${azar(APELLIDOS)} ${azar(APELLIDOS)}`;
      comp = { id: 'CMP-' + String(sigComp++).padStart(5, '0'), nombre, apellidos, cp: azar(['48001', '48930', '20001', '01001', '31001', '39001']),
        email: `${quitarTildes(nombre)}.${quitarTildes(apellidos.split(' ')[0])}${Math.floor(Math.random() * 900 + 100)}@correo.example`, comparte: Math.random() < 0.7 ? 1 : 0 };
      st.push(env.DB.prepare("INSERT INTO t_compradores (id, nombre, apellidos, email, cp, provincia, pais, idioma, comparte, fecha_alta, compras) VALUES (?, ?, ?, ?, ?, NULL, 'España', 'es', ?, ?, 1)")
        .bind(comp.id, nombre, apellidos, comp.email, comp.cp, comp.comparte, hoy));
    }
    const codigo = 'MF27-' + aleatorio(6);
    const pulsera = 'PUL-' + String(sigPul++).padStart(6, '0');
    const campana = cuerpo.codigoCampana !== undefined ? cuerpo.codigoCampana || null : azar(CAMPANAS);
    const titular = `${comp.nombre || ''} ${comp.apellidos || ''}`.trim();
    st.push(env.DB.prepare("INSERT INTO t_entradas (codigo, comprador, tipo, fase, precio, fecha_compra, estado, titular, pulsera, campana, canal, actualizado) VALUES (?, ?, ?, ?, ?, ?, 'Válida', ?, ?, ?, 'Web', ?)")
      .bind(codigo, comp.id, tipo.codigo, tipo.fase, tipo.precio, fecha, titular, pulsera, campana, t));
    st.push(env.DB.prepare("INSERT INTO t_pulseras (id, entrada, estado, saldo, actualizado) VALUES (?, ?, 'Activa', 0, ?)").bind(pulsera, codigo, t));
    hechas.push({ clave: codigo, resumen: `${codigo} · ${tipo.codigo} · ${tipo.precio} €`,
      datos: { codigoEntrada: codigo, codigoTipo: tipo.codigo, fase: tipo.fase, precio: tipo.precio, fechaCompra: fecha, estado: 'Válida', nombreTitular: titular,
        idPulsera: pulsera, codigoCampana: campana, canal: 'Web', comprador: comp.comparte ? { email: comp.email, nombre: comp.nombre, codigoPostal: comp.cp } : null } });
  }
  if (!hechas.length) throw fallo('No queda cupo en la fase vigente de ese tipo de entrada.', 409);
  await env.DB.batch(st);
  const r = await encolar(env, cfg, ctx, 'txartela', 'venta', hechas);
  return { ventas: hechas.map((h) => h.resumen), ...r };
});
ruta('GET', '/txartela/pulseras/([\\w-]+)', async ({ env, p }) => {
  const pul = await env.DB.prepare('SELECT * FROM t_pulseras WHERE id = ?').bind(p[0].toUpperCase()).first();
  if (!pul) throw fallo('No existe ninguna pulsera con ese código en los datos de Txartela.', 404);
  return pulseraJson(env, pul);
});
ruta('POST', '/txartela/pulseras/([\\w-]+)/estado', async ({ env, cuerpo, p }) => {
  if (!['Activa', 'Bloqueada'].includes(cuerpo.estado)) throw fallo('Estado no válido.');
  await env.DB.prepare('UPDATE t_pulseras SET estado = ?, actualizado = ? WHERE id = ?').bind(cuerpo.estado, ahora(), p[0].toUpperCase()).run();
  return { ok: true };
});
ruta('GET', '/txartela/recargas', async ({ env, q }) => {
  const pag = Math.max(entero(q.get('pagina'), 0), 0);
  const { results } = await env.DB.prepare('SELECT * FROM t_recargas ORDER BY fecha_hora DESC, id DESC LIMIT 51 OFFSET ?').bind(pag * 50).all();
  return { filas: results.slice(0, 50), mas: results.length > 50 };
});
ruta('POST', '/txartela/recargas/simular', async ({ env, cfg, ctx, cuerpo }) => {
  const esc = cfg.escenario_txartela;
  const hechas = [];
  if (cuerpo.idPulsera) {
    const importe = Number(cuerpo.importe) || 20;
    if (!(importe > 0 && importe <= 1000)) throw fallo('Importe no válido.');
    const r = await recargar(env, esc, String(cuerpo.idPulsera).toUpperCase(), importe, 'Online', cuerpo.tarjeta);
    hechas.push({ clave: r.idPulsera, resumen: `${r.idRecarga} · ${r.idPulsera} · ${r.importe} € · ${r.estadoPago}`, datos: r });
  } else {
    // Varias recargas al azar: una lectura y una escritura en batch.
    const n = Math.min(Math.max(entero(cuerpo.n, 5), 1), 20);
    const [rp, rm] = await env.DB.batch([
      env.DB.prepare("SELECT id, saldo FROM t_pulseras WHERE estado = 'Activa' ORDER BY RANDOM() LIMIT ?").bind(n),
      env.DB.prepare('SELECT MAX(id) AS m FROM t_recargas'),
    ]);
    let sig = Number(String(rm.results[0].m || 'REC-00000').slice(4)) + 1;
    const fecha = ahoraMadrid();
    const t = ahora();
    const st = [];
    for (const p of rp.results) {
      const importe = azar([10, 20, 20, 30, 50, 50, 100]);
      const id = 'REC-' + String(sig++).padStart(5, '0');
      const pago = decidirPago(esc, null);
      const ok = pago.estado === 'Autorizado';
      st.push(insertarPago(env, pago, importe, 'Recarga de pulsera', id));
      st.push(env.DB.prepare('INSERT INTO t_recargas (id, pulsera, importe, fecha_hora, canal, estado_pago, referencia) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(id, p.id, importe, fecha.slice(0, 16).replace('T', ' '), 'Online', ok ? 'Confirmado' : 'Rechazado', pago.referencia));
      if (ok) st.push(env.DB.prepare('UPDATE t_pulseras SET saldo = ROUND(saldo + ?, 2), actualizado = ? WHERE id = ?').bind(importe, t, p.id));
      const r = { idRecarga: id, idPulsera: p.id, importe, fechaHora: fecha, canal: 'Online', estadoPago: ok ? 'Confirmado' : 'Rechazado',
        referenciaPasarela: pago.referencia, motivo: pago.motivo, saldo: Math.round(((p.saldo || 0) + (ok ? importe : 0)) * 100) / 100 };
      hechas.push({ clave: p.id, resumen: `${id} · ${p.id} · ${importe} € · ${r.estadoPago}`, datos: r });
    }
    if (st.length) await env.DB.batch(st);
  }
  const r = await encolar(env, cfg, ctx, 'txartela', 'recarga', hechas);
  return { recargas: hechas.map((h) => h.resumen), ...r };
});
ruta('GET', '/txartela/pagos', async ({ env, q }) => {
  const pag = Math.max(entero(q.get('pagina'), 0), 0);
  const { results } = await env.DB.prepare('SELECT * FROM t_pagos ORDER BY fecha DESC LIMIT 51 OFFSET ?').bind(pag * 50).all();
  return { filas: results.slice(0, 50), mas: results.length > 50 };
});

// Accesos: se agrupan en mensajes de hasta 200 (una llamada a Salesforce por mensaje).
async function encolarAccesos(env, cfg, ctx, filas, origen) {
  const lotes = [];
  for (let i = 0; i < filas.length; i += 200) {
    const items = filas.slice(i, i + 200);
    lotes.push({ clave: `${items[0].idAcceso}…${items[items.length - 1].idAcceso}`, resumen: `${items.length} accesos (${origen}) · ${items[0].idAcceso} a ${items[items.length - 1].idAcceso}`, datos: { items } });
  }
  return encolar(env, cfg, ctx, 'txartela', 'acceso', lotes);
}
ruta('POST', '/txartela/accesos/reproducir', async ({ env, cfg, ctx, cuerpo }) => {
  const n = Math.min(Math.max(entero(cuerpo.n, 200), 1), 2000);
  const desde = cfg.txartela.puntero || 0;
  const { results } = await env.DB.prepare('SELECT * FROM t_accesos_pool WHERE n > ? ORDER BY n LIMIT ?').bind(desde, n).all();
  if (!results.length) return { fin: true, encolados: 0, puntero: desde };
  const t = ahoraMadrid();
  const filas = results.map((a) => ({ idAcceso: a.id, idPulsera: a.pulsera, puerta: a.puerta, sentido: a.sentido, fechaHora: cuerpo.horaActual ? t : localAIso(a.fecha_hora) }));
  const puntero = results[results.length - 1].n;
  await guardarConfig(env, { txartela: { ...cfg.txartela, puntero } });
  const r = await encolarAccesos(env, cfg, ctx, filas, 'simulacro');
  return { ...r, accesos: filas.length, puntero, fin: results.length < n };
});
ruta('POST', '/txartela/accesos/reiniciar', async ({ env, cfg }) => {
  await guardarConfig(env, { txartela: { ...cfg.txartela, puntero: 0 } });
  return { ok: true };
});
ruta('POST', '/txartela/accesos/importar', async ({ env, cfg, ctx, cuerpo }) => {
  const filas = Array.isArray(cuerpo.filas) ? cuerpo.filas.slice(0, 200) : [];
  if (!filas.length) throw fallo('No hay filas.');
  const t = ahoraMadrid();
  const limpias = filas.map((f, i) => {
    const idAcceso = String(f.idAcceso || f.Id_Acceso || `IMP-${i + 1}`).trim();
    const idPulsera = String(f.idPulsera || f.Id_Pulsera || '').trim().toUpperCase();
    const puerta = String(f.puerta || f.Puerta || '').trim();
    const sentido = String(f.sentido || f.Sentido || 'Entrada').trim();
    if (!idPulsera || !puerta) throw fallo(`Fila ${i + 1}: faltan la pulsera o la puerta.`);
    const fh = f.fechaHora || f.Fecha_hora;
    return { idAcceso, idPulsera, puerta, sentido, fechaHora: cuerpo.horaActual || !fh ? t : String(fh).includes('T') ? fh : localAIso(fh) };
  });
  return encolarAccesos(env, cfg, ctx, limpias, cuerpo.nombre ? String(cuerpo.nombre).slice(0, 40) : 'CSV importado');
});
