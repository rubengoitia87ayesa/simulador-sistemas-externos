// Registro de llamadas: las que recibe la API del simulador (entrada) y las que hace a Salesforce (salida).
import { ahora, recortar } from './util.js';

const OCULTAS = ['authorization', 'x-api-key', 'cookie', 'set-cookie', 'proxy-authorization'];

export function cabecerasLimpias(headers, extra = []) {
  const ocultas = new Set([...OCULTAS, ...extra.map((x) => String(x).toLowerCase())]);
  const o = {};
  const iter = headers instanceof Headers ? headers.entries() : Object.entries(headers || {});
  for (const [k, v] of iter) {
    const kl = k.toLowerCase();
    if (kl.startsWith('cf-') || kl === 'x-forwarded-proto' || kl === 'x-real-ip') continue;
    if (ocultas.has(kl)) {
      const s = String(v);
      const pref = s.startsWith('Bearer ') ? 'Bearer ' : s.startsWith('Basic ') ? 'Basic ' : '';
      const resto = s.slice(pref.length);
      o[k] = pref + (resto.length > 8 ? resto.slice(0, 4) + '…' + resto.slice(-2) : '••••');
    } else o[k] = v;
  }
  return o;
}

// Oculta campos secretos en cuerpos (por ejemplo, client_secret en la petición de token).
export function cuerpoLimpio(texto) {
  if (!texto) return texto;
  return String(texto)
    .replace(/(client_secret=)[^&\s]+/g, '$1••••')
    .replace(/("(?:client_secret|clientSecret|password|clave)"\s*:\s*")[^"]*"/g, '$1••••"')
    .replace(/("access_token"\s*:\s*")([^"]{6})[^"]*"/g, '$1$2…"');
}

function sentenciaRegistro(env, e) {
  return env.DB.prepare(`INSERT INTO registro (fecha, sentido, proyecto, metodo, url, estado, ok, duracion, cab_peticion, cuerpo_peticion,
      cuerpo_respuesta, error, flujo, mensajes, origen, simulado, peticion) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(e.fecha || ahora(), e.sentido, e.proyecto || 'general', e.metodo || null, e.url || null, e.estado ?? null,
      e.ok ? 1 : 0, e.duracion ?? null, e.cabeceras ? JSON.stringify(e.cabeceras) : null,
      recortar(cuerpoLimpio(e.cuerpoPeticion)), recortar(cuerpoLimpio(e.cuerpoRespuesta)), e.error || null, e.flujo || null,
      e.mensajes ? JSON.stringify(e.mensajes) : null, e.origen || null, e.simulado || null, e.peticion || null);
}

// Limpieza ocasional para no llenar la base de datos (se conservan las últimas 3.000 llamadas).
function limpieza(env) {
  return Math.random() < 0.03 ? [
    env.DB.prepare('DELETE FROM registro WHERE id <= (SELECT id FROM registro ORDER BY id DESC LIMIT 1 OFFSET 3000)'),
    env.DB.prepare('DELETE FROM idempotencia WHERE fecha < ?').bind(new Date(Date.now() - 7 * 86400000).toISOString()),
  ] : [];
}

// Una entrada del registro. Si se pasa «buffer», se acumula para escribirla después en lote
// (el plan gratuito de D1 admite 50 consultas por petición y un batch cuenta como una).
export async function registrar(env, e, buffer) {
  if (buffer) {
    buffer.push(e);
    return;
  }
  const extra = limpieza(env);
  if (extra.length) await env.DB.batch([sentenciaRegistro(env, e), ...extra]);
  else await sentenciaRegistro(env, e).run();
}

export function sentenciasRegistro(env, lista) {
  return [...lista.map((e) => sentenciaRegistro(env, e)), ...limpieza(env)];
}
