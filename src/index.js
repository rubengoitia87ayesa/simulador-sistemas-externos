// Simulador de sistemas externos: ERP de Ziklo y sistemas de Txartela, con panel web, registro y envíos a Salesforce.
import { json, HttpError, ahora, uuid, delay, firmar, verificar, igualSeguro } from './util.js';
import { leerConfig } from './config.js';
import { registrar, cabecerasLimpias } from './registro.js';
import { rutasZiklo } from './api_ziklo.js';
import { rutasTxartela } from './api_txartela.js';
import { buscarRuta, responderRuta } from './rutas.js';
import { especificacion } from './openapi.js';
import { admin } from './admin.js';

const MAX_CUERPO = 1024 * 1024;

function compilar(lista) {
  return lista.map((r) => {
    const nombres = [];
    const re = new RegExp('^' + r.ruta.replace(/\{(\w+)\}/g, (_, n) => (nombres.push(n), '([^/]+)')) + '/?$');
    return { ...r, re, nombres };
  });
}
const RUTAS = { ziklo: compilar(rutasZiklo), txartela: compilar(rutasTxartela) };

const ERRORES = {
  ziklo: { auth: { error: 'UNAUTHORIZED', message: 'Missing or invalid credentials' }, json: { error: 'INVALID_JSON', message: 'The body is not valid JSON' },
    ruta: { error: 'NOT_FOUND', message: 'Unknown endpoint' }, metodo: { error: 'METHOD_NOT_ALLOWED' }, interno: { error: 'INTERNAL_ERROR' },
    grande: { error: 'PAYLOAD_TOO_LARGE' }, duplicado: { error: 'DUPLICATE_REQUEST', message: 'This idempotency key was already used' } },
  txartela: { auth: { error: 'NO_AUTORIZADO' }, json: { error: 'JSON_NO_VALIDO' }, ruta: { error: 'NO_ENCONTRADO', detalle: 'Ruta desconocida' },
    metodo: { error: 'METODO_NO_PERMITIDO' }, interno: { error: 'ERROR_INTERNO' }, grande: { error: 'MENSAJE_DEMASIADO_GRANDE' }, duplicado: { error: 'DUPLICADO' } },
};
const errores = (p) => ERRORES[p] || ERRORES.txartela;

// ---------------------------------------------------------------- autenticación de la API del simulador
async function autenticar(req, cfg) {
  const a = cfg.auth;
  if (a.modo === 'ninguna') return { ok: true };
  const authz = req.headers.get('authorization') || '';
  if (a.modo === 'api_key') {
    const v = req.headers.get(a.cabecera || 'x-api-key');
    return v && igualSeguro(v, a.apiKey) ? { ok: true } : { ok: false, motivo: v ? 'Clave de API incorrecta' : `Falta la cabecera ${a.cabecera || 'x-api-key'}` };
  }
  if (a.modo === 'basica') {
    if (!authz.startsWith('Basic ')) return { ok: false, motivo: 'Falta la cabecera Authorization: Basic', reto: 'Basic realm="simulador"' };
    let u = '';
    try {
      u = atob(authz.slice(6));
    } catch { /* inválida */ }
    const i = u.indexOf(':');
    return i > 0 && igualSeguro(u.slice(0, i), a.usuario) && igualSeguro(u.slice(i + 1), a.clave) ? { ok: true } : { ok: false, motivo: 'Usuario o contraseña incorrectos', reto: 'Basic realm="simulador"' };
  }
  if (a.modo === 'oauth') {
    if (!authz.startsWith('Bearer ')) return { ok: false, motivo: 'Falta la cabecera Authorization: Bearer', reto: 'Bearer' };
    const carga = await verificar(cfg.secreto + ':oauth:' + a.clientId, authz.slice(7).replace(/^sim\./, ''));
    return carga ? { ok: true } : { ok: false, motivo: 'Token caducado o no válido', reto: 'Bearer error="invalid_token"' };
  }
  return { ok: false, motivo: 'Modo de autenticación desconocido' };
}

// Escenarios de fallo configurables desde el panel.
async function escenario(esc, ruta, proyecto) {
  if (esc.latencia > 0) await delay(Math.min(Number(esc.latencia), 15000));
  if (!esc.modo || esc.modo === 'normal') return null;
  if (esc.filtro && !ruta.includes(esc.filtro)) return null;
  if (Math.random() * 100 >= Number(esc.probabilidad ?? 100)) return null;
  const zk = proyecto === 'ziklo';
  switch (esc.modo) {
    case 'error500': return json(zk ? { error: 'INTERNAL_ERROR', message: 'Unexpected error in the ERP' } : { error: 'ERROR_INTERNO' }, 500);
    case 'mantenimiento': return json(zk ? { error: 'SERVICE_UNAVAILABLE', message: 'ERP under maintenance' } : { error: 'SERVICIO_NO_DISPONIBLE', detalle: 'Sistema en mantenimiento' }, 503, { 'retry-after': '60' });
    case 'limite': return json(zk ? { error: 'TOO_MANY_REQUESTS', message: 'Rate limit exceeded' } : { error: 'DEMASIADAS_PETICIONES' }, 429, { 'retry-after': '30' });
    case 'json_malformado': return new Response(zk ? '{"code": "MENDI-TR", "available": 42,' : '{"resultado": "OK",', { status: 200, headers: { 'content-type': 'application/json' } });
    case 'html': return new Response('<html><head><title>502 Bad Gateway</title></head><body><h1>502 Bad Gateway</h1><p>proxy-erp-01</p></body></html>', { status: 502, headers: { 'content-type': 'text/html' } });
    case 'lento': await delay(12000); return null;
    case 'sin_respuesta': await delay(100000); return json(zk ? { error: 'GATEWAY_TIMEOUT' } : { error: 'TIEMPO_AGOTADO' }, 504);
    default: return null;
  }
}

async function leerCuerpo(req) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'DELETE') return '';
  const largo = Number(req.headers.get('content-length') || 0);
  if (largo > MAX_CUERPO) throw new HttpError(413, null);
  const t = await req.text();
  if (t.length > MAX_CUERPO) throw new HttpError(413, null);
  return t;
}

// ---------------------------------------------------------------- API de los sistemas simulados
async function api(req, env, ctx, proyecto, ruta, simulada = false) {
  const ini = Date.now();
  const idPeticion = uuid();
  const url = new URL(req.url);
  let texto = '';
  let respuesta;
  let error = null;
  let simulado = null;
  let cfg;
  const E = errores(proyecto);
  try {
    cfg = await leerConfig(env);
    texto = await leerCuerpo(req);
    const a = await autenticar(req, cfg);
    if (!a.ok) {
      error = a.motivo;
      respuesta = json(E.auth, 401, a.reto ? { 'www-authenticate': a.reto } : {});
    } else {
      const esc = cfg['escenario_' + proyecto] || { modo: 'normal' };
      const fallo = await escenario(esc, ruta, proyecto);
      if (fallo) {
        simulado = esc.modo;
        error = 'Fallo simulado: ' + esc.modo;
        respuesta = fallo;
      } else {
        let cuerpo = null;
        if (texto.trim()) {
          try {
            cuerpo = JSON.parse(texto);
          } catch {
            throw new HttpError(400, E.json);
          }
        }
        respuesta = simulada ? await rutaSimulada(env, req.method, ruta, cuerpo, url.searchParams)
          : await despachar(env, cfg, ctx, proyecto, req, ruta, cuerpo, url, esc);
        if (respuesta.status >= 400) {
          try {
            const b = await respuesta.clone().json();
            error = b.message || b.detalle || b.error || null;
          } catch { /* sin cuerpo JSON */ }
        }
      }
    }
  } catch (e) {
    if (e instanceof HttpError) {
      respuesta = json(e.status === 413 ? E.grande : e.body, e.status, e.headers);
      error = (e.body && (e.body.message || e.body.error)) || 'HTTP ' + e.status;
    } else {
      console.log('Error en la API', e.stack || e.message);
      respuesta = json({ ...E.interno, detalle: e.message }, 500);
      error = e.message;
    }
  }
  respuesta = new Response(respuesta.body, respuesta);
  respuesta.headers.set('x-request-id', idPeticion);
  const cuerpoRespuesta = await respuesta.clone().text();
  const reg = registrar(env, {
    sentido: 'entrada', proyecto, metodo: req.method, url: url.pathname + url.search, estado: respuesta.status, ok: respuesta.status < 400,
    duracion: Date.now() - ini, cabeceras: cabecerasLimpias(req.headers, cfg ? [cfg.auth.cabecera] : []), cuerpoPeticion: texto,
    cuerpoRespuesta, error, origen: req.headers.get('user-agent') || null, simulado, peticion: idPeticion,
  }).catch((e) => console.log('registro', e.message));
  ctx.waitUntil(reg);
  return respuesta;
}

async function despachar(env, cfg, ctx, proyecto, req, ruta, cuerpo, url, esc) {
  const E = errores(proyecto);
  let metodoDistinto = false;
  for (const r of RUTAS[proyecto]) {
    const m = ruta.match(r.re);
    if (!m) continue;
    if (r.metodo !== req.method) {
      metodoDistinto = true;
      continue;
    }
    const params = {};
    r.nombres.forEach((n, i) => (params[n] = decodeURIComponent(m[i + 1])));
    // Idempotencia: cabecera Idempotency-Key o, en Txartela, el idMensaje del cuerpo.
    const claveIdem = req.method !== 'GET' ? req.headers.get('idempotency-key') || (proyecto === 'txartela' && cuerpo && cuerpo.idMensaje) || null : null;
    const k = claveIdem ? `${proyecto}:${claveIdem}` : null;
    if (k) {
      const previo = await env.DB.prepare('SELECT * FROM idempotencia WHERE clave = ?').bind(k).first();
      if (previo) {
        if ((cfg.idempotencia[proyecto] || 'repetir') === 'duplicado') return json(E.duplicado, 409);
        return new Response(previo.respuesta, { status: previo.estado, headers: { 'content-type': 'application/json; charset=utf-8', 'idempotent-replayed': 'true' } });
      }
    }
    const base = url.origin + '/api/' + proyecto;
    const res = await r.h({ env, cfg, ctx, params, query: url.searchParams, cuerpo, esc, base, req });
    const texto = JSON.stringify(res.cuerpo, null, 2);
    if (k && res.estado < 500) await env.DB.prepare('INSERT OR REPLACE INTO idempotencia (clave, fecha, estado, respuesta) VALUES (?, ?, ?, ?)').bind(k, ahora(), res.estado, texto).run();
    return new Response(texto, { status: res.estado, headers: { 'content-type': 'application/json; charset=utf-8', ...(res.cabeceras || {}) } });
  }
  return json(metodoDistinto ? E.metodo : E.ruta, metodoDistinto ? 405 : 404);
}

async function rutaSimulada(env, metodo, ruta, cuerpo, query) {
  const r = await buscarRuta(env, metodo, ruta);
  if (!r.ruta) return json(r.metodoDistinto ? { error: 'METODO_NO_PERMITIDO' } : { error: 'NO_ENCONTRADO', detalle: 'No hay ninguna ruta simulada para ' + ruta }, r.metodoDistinto ? 405 : 404);
  const out = await responderRuta(env, r, cuerpo, Object.fromEntries(query));
  if (out.texto) return new Response(out.cuerpo, { status: out.estado, headers: { 'content-type': 'application/json; charset=utf-8' } });
  return json(out.cuerpo, out.estado);
}

// ---------------------------------------------------------------- OAuth 2.0 (client credentials) del simulador
async function token(req, env, ctx) {
  const ini = Date.now();
  const cfg = await leerConfig(env);
  const texto = await req.text();
  let p = {};
  const tipo = req.headers.get('content-type') || '';
  if (tipo.includes('application/json')) {
    try {
      p = JSON.parse(texto);
    } catch { /* vacío */ }
  } else p = Object.fromEntries(new URLSearchParams(texto));
  let id = p.client_id;
  let secreto = p.client_secret;
  const authz = req.headers.get('authorization') || '';
  if (authz.startsWith('Basic ')) {
    try {
      const u = atob(authz.slice(6));
      const i = u.indexOf(':');
      id = decodeURIComponent(u.slice(0, i));
      secreto = decodeURIComponent(u.slice(i + 1));
    } catch { /* inválida */ }
  }
  let res;
  let error = null;
  if (req.method !== 'POST') res = json({ error: 'invalid_request', error_description: 'Usa POST' }, 405);
  else if (p.grant_type !== 'client_credentials') {
    error = 'grant_type no soportado';
    res = json({ error: 'unsupported_grant_type', error_description: 'Solo se admite grant_type=client_credentials' }, 400);
  } else if (!igualSeguro(id, cfg.auth.clientId) || !igualSeguro(secreto, cfg.auth.clientSecret)) {
    error = 'Client ID o Client Secret incorrectos';
    res = json({ error: 'invalid_client', error_description: 'Client ID o Client Secret incorrectos' }, 401);
  } else {
    const exp = Math.floor(Date.now() / 1000) + Number(cfg.auth.caducidad || 3600);
    const tok = 'sim.' + (await firmar(cfg.secreto + ':oauth:' + cfg.auth.clientId, { sub: id, exp }));
    res = json({ access_token: tok, token_type: 'Bearer', expires_in: Number(cfg.auth.caducidad || 3600), scope: 'api', issued_at: String(Date.now()) });
  }
  ctx.waitUntil(registrar(env, { sentido: 'entrada', proyecto: 'general', metodo: req.method, url: '/oauth/token', estado: res.status, ok: res.status < 400,
    duracion: Date.now() - ini, cabeceras: cabecerasLimpias(req.headers), cuerpoPeticion: texto, cuerpoRespuesta: await res.clone().text(), error,
    origen: req.headers.get('user-agent') }).catch(() => {}));
  return res;
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      const m = p.match(/^\/api\/(ziklo|txartela)(\/.*)?$/);
      if (m) return await api(req, env, ctx, m[1], m[2] || '/');
      if (p.startsWith('/simulado/')) {
        const ruta = p.slice('/simulado'.length);
        const r = await buscarRuta(env, req.method, ruta).catch(() => ({}));
        return await api(req, env, ctx, (r.ruta && r.ruta.proyecto) || 'txartela', ruta, true);
      }
      if (p === '/oauth/token') return await token(req, env, ctx);
      if (p === '/openapi/ziklo.json' || p === '/openapi/txartela.json') {
        const cfg = await leerConfig(env);
        return json(especificacion(p.includes('ziklo') ? 'ziklo' : 'txartela', url.origin, cfg), 200, { 'access-control-allow-origin': '*' });
      }
      if (p === '/api' || p === '/api/') {
        return json({ simulador: 'Simulador de sistemas externos', ziklo: url.origin + '/api/ziklo', txartela: url.origin + '/api/txartela',
          rutasSimuladas: url.origin + '/simulado', documentacion: url.origin + '/docs.html', oauth: url.origin + '/oauth/token' });
      }
      if (p.startsWith('/admin/api/')) return await admin(req, env, ctx, p.slice('/admin/api'.length));
      if (p === '/salud') return json({ ok: true, fecha: ahora() });
      const a = await env.ASSETS.fetch(req);
      const r = new Response(a.body, a);
      r.headers.set('x-frame-options', 'DENY');
      r.headers.set('x-content-type-options', 'nosniff');
      r.headers.set('referrer-policy', 'no-referrer');
      return r;
    } catch (e) {
      console.log('Error', e.stack || e.message);
      if (e instanceof HttpError) return json(e.body, e.status);
      return json({ error: 'ERROR_INTERNO', detalle: e.message }, 500);
    }
  },
};

