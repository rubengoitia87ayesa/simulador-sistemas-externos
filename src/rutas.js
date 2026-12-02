// Rutas simuladas: respuestas configurables para probar un contrato sin el otro sistema (por ejemplo, la otra org).
import { renderizar, uuid, ahoraMadrid, aleatorio } from './util.js';

export const RUTAS_POR_DEFECTO = [
  {
    proyecto: 'txartela', metodo: 'PUT', patron: '/services/apexrest/txartela/v0/festivales/{codigoFestival}', estado: 200,
    obligatorios: 'version,idMensaje,codigoFestival,nombre,dias,aforoDiario,tiposEntrada', duplicados: true,
    descripcion: 'INT-01 (contrato v0): la org de Txartela recibe el evento, sus tipos de entrada y cupos.',
    respuesta: { resultado: 'OK' },
  },
  {
    proyecto: 'txartela', metodo: 'POST', patron: '/services/apexrest/txartela/v0/cancelaciones', estado: 202,
    obligatorios: 'version,idMensaje,codigoFestival,alcance,motivo,porcentajeReembolso', duplicados: true,
    descripcion: 'INT-04 (contrato v0): Txartela acepta la cancelación y devuelve un identificador de proceso.',
    respuesta: { resultado: 'OK', idProceso: '{{uuid}}' },
  },
  {
    proyecto: 'txartela', metodo: 'POST', patron: '/services/apexrest/{org}/v0/casos', estado: 201,
    obligatorios: 'version,idMensaje,referenciaOrigen,tema,descripcion', duplicados: true,
    descripcion: 'INT-05 (contrato v0): la otra org recibe un caso derivado.',
    respuesta: { resultado: 'OK', referenciaDestino: 'SIM-{{aleatorio}}', recibido: '{{ahora}}' },
  },
  {
    proyecto: 'txartela', metodo: 'POST', patron: '/services/apexrest/promotora/v0/ventas', estado: 201,
    obligatorios: 'version,idMensaje,codigoEntrada,codigoTipo,precio', duplicados: true,
    descripcion: 'INT-02 (contrato v0): la Promotora recibe una venta. Útil para que Txartela pruebe su envío.',
    respuesta: { resultado: 'OK' },
  },
];

function compilar(patron) {
  const nombres = [];
  const re = String(patron).trim().replace(/\/+$/, '').replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, (_, n) => {
    nombres.push(n);
    return '([^/]+)';
  });
  return { re: new RegExp('^' + re + '/?$'), nombres };
}

export async function buscarRuta(env, metodo, ruta) {
  const { results } = await env.DB.prepare('SELECT * FROM rutas WHERE activo = 1 ORDER BY id').all();
  let metodoDistinto = false;
  for (const r of results) {
    const { re, nombres } = compilar(r.patron);
    const m = ruta.match(re);
    if (!m) continue;
    if (r.metodo.toUpperCase() !== metodo) {
      metodoDistinto = true;
      continue;
    }
    const params = {};
    nombres.forEach((n, i) => (params[n] = decodeURIComponent(m[i + 1])));
    return { ruta: r, params };
  }
  return { ruta: null, metodoDistinto };
}

export function vacio(v) {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
}

// Devuelve { estado, cuerpo } para una ruta simulada ya encontrada.
export async function responderRuta(env, { ruta, params }, cuerpo, query) {
  const faltan = String(ruta.obligatorios || '').split(',').map((s) => s.trim()).filter(Boolean)
    .filter((c) => vacio(c.split('.').reduce((o, k) => (o == null ? undefined : o[k]), cuerpo || {})));
  if (faltan.length) return { estado: 400, cuerpo: { error: 'CAMPO_OBLIGATORIO', campo: faltan[0] } };
  if (ruta.duplicados && cuerpo && cuerpo.idMensaje) {
    const clave = `ruta:${ruta.id}:${cuerpo.idMensaje}`;
    const previo = await env.DB.prepare('SELECT clave FROM idempotencia WHERE clave = ?').bind(clave).first();
    if (previo) return { estado: 409, cuerpo: { error: 'DUPLICADO' } };
    await env.DB.prepare('INSERT INTO idempotencia (clave, fecha, estado, respuesta) VALUES (?, ?, ?, NULL)').bind(clave, new Date().toISOString(), ruta.estado).run();
  }
  let plantilla = null;
  try {
    plantilla = ruta.respuesta ? JSON.parse(ruta.respuesta) : null;
  } catch {
    return { estado: ruta.estado, cuerpo: ruta.respuesta, texto: true };
  }
  const vars = { ...params, params, cuerpo: cuerpo || {}, query, uuid: uuid(), ahora: ahoraMadrid(), aleatorio: aleatorio(8) };
  return { estado: ruta.estado, cuerpo: renderizar(plantilla, vars) };
}
