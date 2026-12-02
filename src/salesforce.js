// Cliente de Salesforce: token OAuth 2.0 (client credentials) y llamadas a la REST API, todas registradas.
import { guardarConfig } from './config.js';
import { registrar, cabecerasLimpias } from './registro.js';
import { ahora } from './util.js';

export class ErrorSalesforce extends Error {}

export function salesforceConfigurado(cfg) {
  const s = cfg.salesforce;
  if (s.modo === 'token') return !!(s.token && (s.instancia || s.url));
  return !!(s.url && s.clientId && s.clientSecret);
}

const base = (u) => String(u || '').trim().replace(/\/+$/, '');

export async function obtenerToken(env, cfg, forzar = false, buffer = null) {
  const s = cfg.salesforce;
  if (s.modo === 'token') {
    if (!s.token) throw new ErrorSalesforce('Falta el token de acceso manual.');
    return { accessToken: s.token, instanceUrl: base(s.instancia || s.url) };
  }
  if (!s.url || !s.clientId || !s.clientSecret) throw new ErrorSalesforce('Configura la URL de My Domain, la Consumer Key y la Consumer Secret.');
  const t = cfg.sf_token;
  if (!forzar && t && t.accessToken && t.url === base(s.url) && Date.now() - new Date(t.obtenido).getTime() < 90 * 60000) return t;

  const url = base(s.url) + '/services/oauth2/token';
  const cuerpo = new URLSearchParams({ grant_type: 'client_credentials', client_id: s.clientId, client_secret: s.clientSecret }).toString();
  const ini = Date.now();
  let res, texto, error;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: cuerpo });
    texto = await res.text();
  } catch (e) {
    error = 'No se pudo conectar con ' + url + ': ' + e.message;
  }
  let datos = null;
  try {
    datos = texto ? JSON.parse(texto) : null;
  } catch { /* respuesta no JSON */ }
  if (!error && (!res.ok || !datos || !datos.access_token)) {
    error = datos && (datos.error_description || datos.error)
      ? `Salesforce rechazó el token: ${datos.error}${datos.error_description ? ' · ' + datos.error_description : ''}`
      : `Respuesta inesperada al pedir el token (HTTP ${res.status}). ¿Es correcta la URL de My Domain?`;
  }
  await registrar(env, { sentido: 'salida', proyecto: 'general', metodo: 'POST', url, estado: res ? res.status : null, ok: !error,
    duracion: Date.now() - ini, cabeceras: { 'content-type': 'application/x-www-form-urlencoded' }, cuerpoPeticion: cuerpo,
    cuerpoRespuesta: texto, error, flujo: 'token' }, buffer);
  if (error) {
    await guardarConfig(env, { sf_token: null });
    throw new ErrorSalesforce(error);
  }
  const tok = { accessToken: datos.access_token, instanceUrl: base(datos.instance_url || s.url), obtenido: ahora(), url: base(s.url) };
  await guardarConfig(env, { sf_token: tok });
  cfg.sf_token = tok;
  return tok;
}

export function errorDeSalesforce(datos, estado) {
  if (Array.isArray(datos) && datos.length && datos[0].message) {
    return datos.map((e) => `${e.errorCode || e.statusCode || 'ERROR'}: ${e.message}${e.fields && e.fields.length ? ' (' + e.fields.join(', ') + ')' : ''}`).join(' · ');
  }
  if (datos && datos.message) return datos.message;
  if (datos && datos.error) return datos.error + (datos.error_description ? ': ' + datos.error_description : '');
  return `HTTP ${estado}`;
}

// Llamada genérica a Salesforce. Reintenta una vez con un token nuevo si la sesión ha caducado.
export async function llamar(env, cfg, { metodo, ruta, cuerpo, proyecto, flujo, mensajes, buffer = null }) {
  let tok = await obtenerToken(env, cfg, false, buffer);
  for (let intento = 0; intento < 2; intento++) {
    const url = tok.instanceUrl + ruta;
    const cuerpoTexto = cuerpo === undefined ? undefined : JSON.stringify(cuerpo);
    const cab = { authorization: 'Bearer ' + tok.accessToken, 'content-type': 'application/json', accept: 'application/json' };
    const ini = Date.now();
    let res, texto, error;
    try {
      res = await fetch(url, { method: metodo, headers: cab, body: cuerpoTexto });
      texto = await res.text();
    } catch (e) {
      error = 'No se pudo conectar con Salesforce: ' + e.message;
    }
    let datos = null;
    try {
      datos = texto ? JSON.parse(texto) : null;
    } catch { datos = texto; }
    const caducado = res && res.status === 401 && intento === 0 && cfg.salesforce.modo !== 'token';
    if (!error && res && !res.ok) error = errorDeSalesforce(datos, res.status);
    await registrar(env, { sentido: 'salida', proyecto, metodo, url, estado: res ? res.status : null, ok: !error, duracion: Date.now() - ini,
      cabeceras: cabecerasLimpias(cab), cuerpoPeticion: cuerpoTexto, cuerpoRespuesta: texto,
      error: caducado ? 'Sesión caducada: se pide un token nuevo y se reintenta' : error, flujo, mensajes }, buffer);
    if (caducado) {
      tok = await obtenerToken(env, cfg, true, buffer);
      continue;
    }
    return { estado: res ? res.status : 0, ok: !error, datos, error };
  }
}

// Prueba de conexión: token y datos del usuario de integración.
export async function probarConexion(env, cfg) {
  const tok = await obtenerToken(env, cfg, true);
  const v = cfg.salesforce.version || 'v62.0';
  const r = await llamar(env, cfg, { metodo: 'GET', ruta: `/services/data/${v}/limits`, proyecto: 'general', flujo: 'prueba' });
  if (!r.ok) throw new ErrorSalesforce(r.error);
  let usuario = null;
  try {
    const u = await fetch(tok.instanceUrl + '/services/oauth2/userinfo', { headers: { authorization: 'Bearer ' + tok.accessToken } });
    if (u.ok) {
      const d = await u.json();
      usuario = { nombre: d.name, usuario: d.preferred_username, org: d.organization_id };
    }
  } catch { /* opcional */ }
  if (usuario && cfg.salesforce.modo !== 'token') await guardarConfig(env, { sf_token: { ...tok, usuario } });
  const api = r.datos && r.datos.DailyApiRequests;
  return { instancia: tok.instanceUrl, usuario, llamadasApi: api ? { maximo: api.Max, restantes: api.Remaining } : null };
}
