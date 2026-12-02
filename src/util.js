// Utilidades comunes: respuestas, fechas, plantillas y criptografía.

export const ahora = () => new Date().toISOString();

export function json(data, status = 200, headers = {}) {
  return new Response(status === 204 ? null : JSON.stringify(data, null, 2), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

// Error HTTP con cuerpo JSON. Lo lanzan los manejadores y lo convierte el enrutador.
export class HttpError extends Error {
  constructor(status, body, headers = {}) {
    super(body && body.error ? body.error : 'ERROR');
    this.status = status;
    this.body = body;
    this.headers = headers;
  }
}

export const delay = (ms) => new Promise((r) => setTimeout(r, ms));
export const uuid = () => crypto.randomUUID();

export function aleatorio(longitud, alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789') {
  const bytes = crypto.getRandomValues(new Uint8Array(longitud));
  let s = '';
  for (const b of bytes) s += alfabeto[b % alfabeto.length];
  return s;
}
export const digitos = (n) => aleatorio(n, '0123456789');

// ---------------------------------------------------------------- base64url y criptografía
export function b64url(bytes) {
  let s = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (const b of arr) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlTexto(texto) {
  return b64url(new TextEncoder().encode(texto));
}
export function deB64urlTexto(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0)));
}
export const tokenAleatorio = (bytes = 24) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

export async function hmac(clave, datos) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(datos)));
}

export function igualSeguro(a, b) {
  a = String(a ?? '');
  b = String(b ?? '');
  let r = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) r |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return r === 0;
}

// Contraseña del panel: PBKDF2 con pocas iteraciones para respetar el límite de CPU del plan gratuito.
export async function hashClave(clave, sal = tokenAleatorio(16), iter = 2000) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(sal), iterations: iter }, k, 256);
  return { sal, iter, hash: b64url(bits) };
}

// Token firmado (sesiones del panel y tokens OAuth del simulador). No necesita base de datos.
export async function firmar(secreto, carga) {
  const c = b64urlTexto(JSON.stringify(carga));
  return c + '.' + (await hmac(secreto, c));
}
export async function verificar(secreto, token) {
  if (!token || typeof token !== 'string' || token.indexOf('.') < 0) return null;
  const [c, f] = token.split('.');
  if (!igualSeguro(f, await hmac(secreto, c))) return null;
  try {
    const carga = JSON.parse(deB64urlTexto(c));
    if (carga.exp && carga.exp < Date.now() / 1000) return null;
    return carga;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- fechas (zona Europe/Madrid)
// Último domingo de un mes (para el horario de verano europeo).
function ultimoDomingo(anio, mes) {
  const d = new Date(Date.UTC(anio, mes + 1, 0));
  return d.getUTCDate() - d.getUTCDay();
}
function desfaseMadrid(fechaUtc) {
  const a = fechaUtc.getUTCFullYear();
  const ini = Date.UTC(a, 2, ultimoDomingo(a, 2), 1);
  const fin = Date.UTC(a, 9, ultimoDomingo(a, 9), 1);
  return fechaUtc.getTime() >= ini && fechaUtc.getTime() < fin ? 2 : 1;
}
// Fecha y hora actual en Madrid con su desfase: 2026-12-02T10:15:00+01:00
export function ahoraMadrid(d = new Date()) {
  const h = desfaseMadrid(d);
  const local = new Date(d.getTime() + h * 3600000).toISOString().slice(0, 19);
  return `${local}+0${h}:00`;
}
export const hoyMadrid = () => ahoraMadrid().slice(0, 10);
// "2027-07-09 17:00:00" (hora local de Madrid) -> "2027-07-09T17:00:00+02:00"
export function localAIso(texto) {
  if (!texto) return null;
  const t = String(texto).trim().replace(' ', 'T');
  const base = t.length === 16 ? t + ':00' : t.slice(0, 19);
  const aprox = new Date(base + 'Z');
  if (isNaN(aprox)) return texto;
  const h = desfaseMadrid(new Date(aprox.getTime() - 3600000));
  return `${base}+0${h}:00`;
}
export function sumarDiasLaborables(isoFecha, n) {
  const d = new Date(isoFecha + 'T12:00:00Z');
  let k = 0;
  while (k < n) {
    d.setUTCDate(d.getUTCDate() + 1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) k++;
  }
  return d.toISOString().slice(0, 10);
}
// Formato de fecha del ERP: 'iso' (2027-02-15) o 'ddmmaaaa' (15/02/2027)
export function formatoFecha(iso, formato) {
  if (!iso) return iso;
  if (formato === 'ddmmaaaa') {
    const [a, m, d] = String(iso).slice(0, 10).split('-');
    return `${d}/${m}/${a}`;
  }
  return String(iso).slice(0, 10);
}

// ---------------------------------------------------------------- plantillas {{variable}}
export function leerRuta(obj, ruta) {
  let v = obj;
  for (const p of String(ruta).split('.')) {
    if (v === null || v === undefined) return undefined;
    v = v[p];
  }
  return v;
}
const SOLO = /^\{\{\s*([\w.]+)\s*\}\}$/;
const VARIAS = /\{\{\s*([\w.]+)\s*\}\}/g;
// Sustituye {{variable}} en cualquier valor. Si una cadena es solo "{{x}}", conserva el tipo (número, objeto, null).
export function renderizar(plantilla, vars) {
  if (typeof plantilla === 'string') {
    const m = plantilla.match(SOLO);
    if (m) {
      const v = leerRuta(vars, m[1]);
      return v === undefined ? null : v;
    }
    return plantilla.replace(VARIAS, (_, k) => {
      const v = leerRuta(vars, k);
      return v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    });
  }
  if (Array.isArray(plantilla)) return plantilla.map((x) => renderizar(x, vars));
  if (plantilla && typeof plantilla === 'object') {
    const o = {};
    for (const [k, v] of Object.entries(plantilla)) o[k] = renderizar(v, vars);
    return o;
  }
  return plantilla;
}

export function recortar(texto, max = 16000) {
  if (texto === null || texto === undefined) return null;
  const s = typeof texto === 'string' ? texto : JSON.stringify(texto);
  return s.length > max ? s.slice(0, max) + `\n… (recortado: ${s.length} caracteres)` : s;
}

export function entero(v, def = null) {
  if (v === null || v === undefined || v === '') return def;
  const n = Number(v);
  return Number.isInteger(n) ? n : def;
}
