// API de los sistemas de Txartela: venta web, pulseras, recargas, pasarela de pago y festivales. En español, como el contrato.
import { HttpError, ahora, ahoraMadrid, hoyMadrid, aleatorio, digitos, localAIso } from './util.js';
import { vacio } from './rutas.js';

const noEncontrado = () => new HttpError(404, { error: 'NO_ENCONTRADO' });
const obligatorio = (campo) => new HttpError(400, { error: 'CAMPO_OBLIGATORIO', campo });
const formato = (campo, detalle) => new HttpError(400, { error: 'FORMATO_INCORRECTO', campo, detalle });
const euros = (n) => Math.round(Number(n) * 100) / 100;

function exigir(cuerpo, campos) {
  for (const c of campos) if (vacio(c.split('.').reduce((o, k) => (o == null ? undefined : o[k]), cuerpo || {}))) throw obligatorio(c);
}

function compradorJson(comp) {
  if (!comp) return null;
  return comp.comparte ? { idComprador: comp.id, email: comp.email, nombre: comp.nombre, apellidos: comp.apellidos, codigoPostal: comp.cp, idioma: comp.idioma }
    : { idComprador: comp.id, comparteDatos: false };
}
function fechaCompra(f) {
  return f && f.length === 10 ? localAIso(f + ' 12:00:00') : f;
}
// Convierte una fila de t_entradas en el JSON del contrato. Si la fila trae el comprador unido (columnas c_*), no hace más consultas.
export async function entradaJson(env, e) {
  let comp;
  if ('c_id' in e) comp = e.c_id ? { id: e.c_id, email: e.c_email, nombre: e.c_nombre, apellidos: e.c_apellidos, cp: e.c_cp, idioma: e.c_idioma, comparte: e.c_comparte } : null;
  else comp = e.comprador ? await env.DB.prepare('SELECT * FROM t_compradores WHERE id = ?').bind(e.comprador).first() : null;
  return {
    codigoEntrada: e.codigo, codigoTipo: e.tipo, fase: e.fase, precio: e.precio, fechaCompra: fechaCompra(e.fecha_compra),
    estado: e.estado, nombreTitular: e.titular, idPulsera: e.pulsera || null, codigoCampana: e.campana || null, canal: e.canal || null,
    comprador: compradorJson(comp),
  };
}
export const SELECT_ENTRADA = `SELECT e.*, c.id AS c_id, c.email AS c_email, c.nombre AS c_nombre, c.apellidos AS c_apellidos, c.cp AS c_cp,
  c.idioma AS c_idioma, c.comparte AS c_comparte FROM t_entradas e LEFT JOIN t_compradores c ON c.id = e.comprador`;

export async function pulseraJson(env, p) {
  const { results: rec } = await env.DB.prepare('SELECT * FROM t_recargas WHERE pulsera = ? ORDER BY fecha_hora DESC LIMIT 10').bind(p.id).all();
  return {
    idPulsera: p.id, codigoEntrada: p.entrada, estado: p.estado, saldo: p.saldo, actualizado: p.actualizado,
    recargas: rec.map((r) => ({ idRecarga: r.id, importe: r.importe, fechaHora: localAIso(r.fecha_hora), canal: r.canal, estadoPago: r.estado_pago, referenciaPasarela: r.referencia })),
  };
}

// Pasarela de pago simulada. Tarjetas de prueba: acabada en 0002 (denegada) o 9995 (sin fondos); el resto, autorizada.
export function decidirPago(esc, tarjeta) {
  const t = String(tarjeta || '').replace(/\D/g, '');
  let motivo = null;
  if (t.endsWith('0002')) motivo = 'Tarjeta rechazada por el banco';
  else if (t.endsWith('9995')) motivo = 'Fondos insuficientes';
  else if (esc.denegacionPagos && Math.random() * 100 < esc.denegacionPagos) motivo = 'Operación denegada por la pasarela';
  return { referencia: 'PSR-' + digitos(10), estado: motivo ? 'Denegado' : 'Autorizado', motivo };
}
export const insertarPago = (env, p, importe, concepto, referenciaOrigen) => env.DB.prepare('INSERT INTO t_pagos (referencia, fecha, importe, concepto, referencia_origen, estado, motivo, devuelto) VALUES (?, ?, ?, ?, ?, ?, ?, 0)')
  .bind(p.referencia, ahoraMadrid(), euros(importe), concepto || null, referenciaOrigen || null, p.estado, p.motivo);

export async function cobrar(env, esc, { importe, concepto, referenciaOrigen, tarjeta }) {
  const p = decidirPago(esc, tarjeta);
  await insertarPago(env, p, importe, concepto, referenciaOrigen).run();
  return p;
}

export async function nuevaPulsera(env) {
  // Las pulseras nuevas empiezan por encima de las del simulacro (la mayor es PUL-020797).
  const r = await env.DB.prepare('SELECT MAX(id) AS m FROM t_pulseras').first();
  const n = Math.max(Number(String(r.m || 'PUL-000000').slice(4)), 20800) + 1 + Math.floor(Math.random() * 3);
  return 'PUL-' + String(n).padStart(6, '0');
}

export async function nuevoCodigoEntrada(env) {
  for (let i = 0; i < 5; i++) {
    const c = 'MF27-' + aleatorio(6);
    if (!(await env.DB.prepare('SELECT 1 FROM t_entradas WHERE codigo = ?').bind(c).first())) return c;
  }
  throw new Error('No se pudo generar un código de entrada');
}

export async function nuevoIdRecarga(env) {
  const r = await env.DB.prepare('SELECT MAX(id) AS m FROM t_recargas').first();
  return 'REC-' + String(Number(String(r.m || 'REC-00000').slice(4)) + 1).padStart(5, '0');
}

// Fase vigente de un tipo de entrada para la fecha de hoy (o la última si ya pasaron todas).
export async function faseVigente(env, codigoTipo) {
  const { results } = await env.DB.prepare('SELECT * FROM t_tipos WHERE codigo = ? ORDER BY fase').bind(codigoTipo).all();
  if (!results.length) return null;
  const hoy = hoyMadrid();
  return results.find((t) => t.venta_desde <= hoy && hoy <= t.venta_hasta) || results.filter((t) => t.venta_desde <= hoy).pop() || results[0];
}

export async function emitirEntrada(env, datos) {
  const tipo = datos.fase ? await env.DB.prepare('SELECT * FROM t_tipos WHERE codigo = ? AND fase = ?').bind(datos.codigoTipo, datos.fase).first()
    : await faseVigente(env, datos.codigoTipo);
  if (!tipo) throw new HttpError(404, { error: 'NO_ENCONTRADO', campo: 'codigoTipo' });
  const vendidas = await env.DB.prepare('SELECT COUNT(*) AS n FROM t_entradas WHERE tipo = ? AND fase = ?').bind(tipo.codigo, tipo.fase).first();
  if (vendidas.n >= tipo.cupo) throw new HttpError(409, { error: 'CUPO_AGOTADO', codigoTipo: tipo.codigo, fase: tipo.fase });
  const t = ahora();
  let comprador = null;
  const c = datos.comprador || {};
  if (c.idComprador) comprador = await env.DB.prepare('SELECT * FROM t_compradores WHERE id = ?').bind(c.idComprador).first();
  if (!comprador && c.email) comprador = await env.DB.prepare('SELECT * FROM t_compradores WHERE lower(email) = lower(?)').bind(c.email).first();
  if (!comprador && c.email) {
    const m = await env.DB.prepare('SELECT MAX(id) AS m FROM t_compradores').first();
    const id = 'CMP-' + String(Number(String(m.m || 'CMP-00000').slice(4)) + 1).padStart(5, '0');
    await env.DB.prepare('INSERT INTO t_compradores (id, nombre, apellidos, email, cp, provincia, pais, idioma, comparte, fecha_alta, compras) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)')
      .bind(id, c.nombre || null, c.apellidos || null, c.email, c.codigoPostal || null, c.provincia || null, c.pais || 'España', c.idioma || 'es',
        c.comparteDatos === false ? 0 : 1, hoyMadrid()).run();
    comprador = { id };
  }
  const codigo = await nuevoCodigoEntrada(env);
  const pulsera = await nuevaPulsera(env);
  const precio = datos.precio !== undefined && datos.precio !== null ? euros(datos.precio) : tipo.precio;
  const titular = datos.nombreTitular || [c.nombre, c.apellidos].filter(Boolean).join(' ') || null;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO t_entradas (codigo, comprador, tipo, fase, precio, fecha_compra, estado, titular, pulsera, campana, canal, actualizado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(codigo, comprador ? comprador.id : null, tipo.codigo, tipo.fase, precio, ahoraMadrid(), 'Válida', titular, pulsera, datos.codigoCampana || null, datos.canal || 'Web', t),
    env.DB.prepare('INSERT INTO t_pulseras (id, entrada, estado, saldo, actualizado) VALUES (?, ?, ?, 0, ?)').bind(pulsera, codigo, 'Activa', t),
    ...(comprador ? [env.DB.prepare('UPDATE t_compradores SET compras = COALESCE(compras, 0) + 1 WHERE id = ?').bind(comprador.id)] : []),
  ]);
  return env.DB.prepare('SELECT * FROM t_entradas WHERE codigo = ?').bind(codigo).first();
}

export async function recargar(env, esc, idPulsera, importe, canal, tarjeta) {
  const p = await env.DB.prepare('SELECT * FROM t_pulseras WHERE id = ?').bind(idPulsera).first();
  if (!p) throw noEncontrado();
  if (p.estado !== 'Activa') throw new HttpError(409, { error: 'PULSERA_BLOQUEADA', idPulsera });
  const id = await nuevoIdRecarga(env);
  const pago = await cobrar(env, esc, { importe, concepto: 'Recarga de pulsera', referenciaOrigen: id, tarjeta });
  const ok = pago.estado === 'Autorizado';
  const fecha = ahoraMadrid();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO t_recargas (id, pulsera, importe, fecha_hora, canal, estado_pago, referencia) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(id, idPulsera, euros(importe), fecha.slice(0, 16).replace('T', ' '), canal || 'Online', ok ? 'Confirmado' : 'Rechazado', pago.referencia),
    ...(ok ? [env.DB.prepare('UPDATE t_pulseras SET saldo = ROUND(saldo + ?, 2), actualizado = ? WHERE id = ?').bind(euros(importe), ahora(), idPulsera)] : []),
  ]);
  const saldo = (await env.DB.prepare('SELECT saldo FROM t_pulseras WHERE id = ?').bind(idPulsera).first()).saldo;
  return { idRecarga: id, idPulsera, importe: euros(importe), fechaHora: fecha, canal: canal || 'Online', estadoPago: ok ? 'Confirmado' : 'Rechazado',
    referenciaPasarela: pago.referencia, motivo: pago.motivo, saldo };
}

async function leerEntrada(env, codigo) {
  const e = await env.DB.prepare('SELECT * FROM t_entradas WHERE codigo = ?').bind(String(codigo).toUpperCase()).first();
  if (!e) throw noEncontrado();
  return e;
}
async function leerPulsera(env, id) {
  const p = await env.DB.prepare('SELECT * FROM t_pulseras WHERE id = ?').bind(String(id).toUpperCase()).first();
  if (!p) throw noEncontrado();
  return p;
}
function importeValido(v, campo = 'importe') {
  const n = Number(v);
  if (vacio(v)) throw obligatorio(campo);
  if (!isFinite(n) || n <= 0 || n > 10000) throw formato(campo, 'Importe en euros mayor que 0, con dos decimales como máximo');
  return euros(n);
}

export const rutasTxartela = [
  {
    metodo: 'GET', ruta: '/festivales',
    async h(c) {
      const { results } = await c.env.DB.prepare('SELECT * FROM t_festivales ORDER BY codigo').all();
      return { estado: 200, cuerpo: results.map((f) => ({ codigoFestival: f.codigo, nombre: f.nombre, ciudad: f.ciudad, fechaInicio: f.fecha_inicio, fechaFin: f.fecha_fin, aforoDiario: f.aforo_diario, estado: f.estado })) };
    },
  },
  {
    metodo: 'GET', ruta: '/festivales/{codigoFestival}',
    async h(c) {
      const f = await c.env.DB.prepare('SELECT * FROM t_festivales WHERE codigo = ?').bind(c.params.codigoFestival.toUpperCase()).first();
      if (!f) throw noEncontrado();
      const { results } = await c.env.DB.prepare(`SELECT t.*, (SELECT COUNT(*) FROM t_entradas e WHERE e.tipo = t.codigo AND e.fase = t.fase) AS vendidas
          FROM t_tipos t WHERE festival = ? ORDER BY codigo, fase`).bind(f.codigo).all();
      return { estado: 200, cuerpo: { codigoFestival: f.codigo, nombre: f.nombre, ciudad: f.ciudad, fechaInicio: f.fecha_inicio, fechaFin: f.fecha_fin,
        aforoDiario: f.aforo_diario, estado: f.estado, comisionPorEntrada: f.comision,
        tiposEntrada: results.map((t) => ({ codigoTipo: t.codigo, nombre: t.nombre, fase: t.fase, precio: t.precio, cupo: t.cupo, vendidas: t.vendidas, ventaDesde: t.venta_desde, ventaHasta: t.venta_hasta, canal: t.canal })) } };
    },
  },
  {
    metodo: 'PUT', ruta: '/festivales/{codigoFestival}',
    async h(c) {
      const b = c.cuerpo || {};
      const codigo = c.params.codigoFestival.toUpperCase();
      const f = await c.env.DB.prepare('SELECT * FROM t_festivales WHERE codigo = ?').bind(codigo).first();
      if (!f) throw noEncontrado();
      if (b.aforoDiario !== undefined && (!Number.isInteger(b.aforoDiario) || b.aforoDiario <= 0)) throw formato('aforoDiario', 'Número entero mayor que 0');
      if (b.dias !== undefined && (!Array.isArray(b.dias) || !b.dias.length)) throw formato('dias', 'Lista de fechas AAAA-MM-DD');
      const t = ahora();
      const st = [c.env.DB.prepare('UPDATE t_festivales SET nombre = COALESCE(?, nombre), aforo_diario = COALESCE(?, aforo_diario), fecha_inicio = COALESCE(?, fecha_inicio), fecha_fin = COALESCE(?, fecha_fin), actualizado = ? WHERE codigo = ?')
        .bind(b.nombre ?? null, b.aforoDiario ?? null, b.dias ? [...b.dias].sort()[0] : null, b.dias ? [...b.dias].sort().pop() : null, t, codigo)];
      if (b.tiposEntrada !== undefined) {
        if (!Array.isArray(b.tiposEntrada)) throw formato('tiposEntrada', 'Lista de tipos de entrada');
        b.tiposEntrada.forEach((x, i) => {
          for (const k of ['codigoTipo', 'nombre', 'fase', 'precio', 'cupo']) if (vacio(x && x[k])) throw obligatorio(`tiposEntrada[${i}].${k}`);
          st.push(c.env.DB.prepare(`INSERT INTO t_tipos (codigo, fase, festival, nombre, dias, precio, cupo, venta_desde, venta_hasta, canal) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(codigo, fase) DO UPDATE SET nombre = excluded.nombre, precio = excluded.precio, cupo = excluded.cupo,
              venta_desde = COALESCE(excluded.venta_desde, venta_desde), venta_hasta = COALESCE(excluded.venta_hasta, venta_hasta)`)
            .bind(x.codigoTipo, x.fase, codigo, x.nombre, x.dias ? [].concat(x.dias).join(';') : null, euros(x.precio), x.cupo, x.ventaDesde || null, x.ventaHasta || null, x.canal || 'Público'));
        });
      }
      await c.env.DB.batch(st);
      return { estado: 200, cuerpo: { resultado: 'OK' } };
    },
  },
  {
    metodo: 'GET', ruta: '/entradas',
    async h(c) {
      const email = c.query.get('email');
      const pulsera = c.query.get('idPulsera');
      if (!email && !pulsera) throw obligatorio('email');
      const { results } = email
        ? await c.env.DB.prepare(`${SELECT_ENTRADA} WHERE lower(c.email) = lower(?) ORDER BY e.fecha_compra LIMIT 50`).bind(email).all()
        : await c.env.DB.prepare(`${SELECT_ENTRADA} WHERE e.pulsera = ? LIMIT 50`).bind(pulsera.toUpperCase()).all();
      const items = [];
      for (const e of results) items.push(await entradaJson(c.env, e));
      return { estado: 200, cuerpo: { total: items.length, entradas: items } };
    },
  },
  {
    metodo: 'GET', ruta: '/entradas/{codigoEntrada}',
    async h(c) {
      return { estado: 200, cuerpo: await entradaJson(c.env, await leerEntrada(c.env, c.params.codigoEntrada)) };
    },
  },
  {
    metodo: 'POST', ruta: '/entradas',
    async h(c) {
      const b = c.cuerpo || {};
      exigir(b, ['codigoTipo', 'comprador.email']);
      if (b.fase !== undefined && !Number.isInteger(b.fase)) throw formato('fase', 'Número entero');
      const e = await emitirEntrada(c.env, { ...b, canal: b.canal || 'Salesforce' });
      return { estado: 201, cuerpo: await entradaJson(c.env, e) };
    },
  },
  {
    metodo: 'POST', ruta: '/entradas/{codigoEntrada}/anular',
    async h(c) {
      const e = await leerEntrada(c.env, c.params.codigoEntrada);
      if (e.estado === 'Anulada' || e.estado === 'Reembolsada') throw new HttpError(409, { error: 'ESTADO_NO_VALIDO', estado: e.estado });
      const t = ahora();
      await c.env.DB.batch([
        c.env.DB.prepare("UPDATE t_entradas SET estado = 'Anulada', actualizado = ? WHERE codigo = ?").bind(t, e.codigo),
        c.env.DB.prepare("UPDATE t_pulseras SET estado = 'Bloqueada', actualizado = ? WHERE id = ?").bind(t, e.pulsera),
      ]);
      return { estado: 200, cuerpo: { resultado: 'OK', codigoEntrada: e.codigo, estado: 'Anulada', idPulsera: e.pulsera, estadoPulsera: 'Bloqueada' } };
    },
  },
  {
    metodo: 'POST', ruta: '/entradas/{codigoEntrada}/reembolso',
    async h(c) {
      const e = await leerEntrada(c.env, c.params.codigoEntrada);
      if (e.estado === 'Reembolsada') throw new HttpError(409, { error: 'ESTADO_NO_VALIDO', estado: e.estado });
      const pct = c.cuerpo && c.cuerpo.porcentajeReembolso !== undefined ? Number(c.cuerpo.porcentajeReembolso) : 100;
      if (!isFinite(pct) || pct <= 0 || pct > 100) throw formato('porcentajeReembolso', 'Entre 1 y 100');
      const importe = euros((e.precio * pct) / 100);
      const ref = 'PSR-' + digitos(10);
      const t = ahora();
      await c.env.DB.batch([
        c.env.DB.prepare("UPDATE t_entradas SET estado = 'Reembolsada', actualizado = ? WHERE codigo = ?").bind(t, e.codigo),
        c.env.DB.prepare("UPDATE t_pulseras SET estado = 'Bloqueada', actualizado = ? WHERE id = ?").bind(t, e.pulsera),
        c.env.DB.prepare("INSERT INTO t_pagos (referencia, fecha, importe, concepto, referencia_origen, estado, motivo, devuelto) VALUES (?, ?, ?, 'Reembolso de entrada', ?, 'Devuelto', ?, ?)")
          .bind(ref, ahoraMadrid(), -importe, e.codigo, (c.cuerpo && c.cuerpo.motivo) || null, importe),
      ]);
      return { estado: 200, cuerpo: { resultado: 'OK', codigoEntrada: e.codigo, estado: 'Reembolsada', importeReembolsado: importe, referenciaPasarela: ref } };
    },
  },
  {
    metodo: 'PUT', ruta: '/entradas/{codigoEntrada}/titular',
    async h(c) {
      exigir(c.cuerpo, ['nombreTitular']);
      const e = await leerEntrada(c.env, c.params.codigoEntrada);
      if (e.estado === 'Anulada' || e.estado === 'Reembolsada') throw new HttpError(409, { error: 'ESTADO_NO_VALIDO', estado: e.estado });
      await c.env.DB.prepare("UPDATE t_entradas SET titular = ?, estado = 'Cambio de titular', actualizado = ? WHERE codigo = ?").bind(String(c.cuerpo.nombreTitular).trim(), ahora(), e.codigo).run();
      return { estado: 200, cuerpo: await entradaJson(c.env, await leerEntrada(c.env, e.codigo)) };
    },
  },
  {
    metodo: 'GET', ruta: '/pulseras/{idPulsera}',
    async h(c) {
      return { estado: 200, cuerpo: await pulseraJson(c.env, await leerPulsera(c.env, c.params.idPulsera)) };
    },
  },
  {
    metodo: 'POST', ruta: '/pulseras/{idPulsera}/bloquear',
    async h(c) {
      const p = await leerPulsera(c.env, c.params.idPulsera);
      await c.env.DB.prepare("UPDATE t_pulseras SET estado = 'Bloqueada', actualizado = ? WHERE id = ?").bind(ahora(), p.id).run();
      return { estado: 200, cuerpo: { resultado: 'OK', idPulsera: p.id, estado: 'Bloqueada' } };
    },
  },
  {
    metodo: 'POST', ruta: '/pulseras/{idPulsera}/desbloquear',
    async h(c) {
      const p = await leerPulsera(c.env, c.params.idPulsera);
      const e = p.entrada ? await c.env.DB.prepare('SELECT estado FROM t_entradas WHERE codigo = ?').bind(p.entrada).first() : null;
      if (e && (e.estado === 'Anulada' || e.estado === 'Reembolsada')) throw new HttpError(409, { error: 'ESTADO_NO_VALIDO', detalle: `La entrada ${p.entrada} está ${e.estado.toLowerCase()}` });
      await c.env.DB.prepare("UPDATE t_pulseras SET estado = 'Activa', actualizado = ? WHERE id = ?").bind(ahora(), p.id).run();
      return { estado: 200, cuerpo: { resultado: 'OK', idPulsera: p.id, estado: 'Activa' } };
    },
  },
  {
    metodo: 'POST', ruta: '/pulseras/{idPulsera}/recargas',
    async h(c) {
      const b = c.cuerpo || {};
      const importe = importeValido(b.importe);
      const r = await recargar(c.env, c.esc, c.params.idPulsera.toUpperCase(), importe, b.canal || 'Portal', b.tarjeta);
      if (r.estadoPago !== 'Confirmado') throw new HttpError(402, { error: 'PAGO_DENEGADO', motivo: r.motivo, idRecarga: r.idRecarga, referenciaPasarela: r.referenciaPasarela });
      return { estado: 201, cuerpo: r };
    },
  },
  {
    metodo: 'POST', ruta: '/pulseras/{idPulsera}/devolucion',
    async h(c) {
      const p = await leerPulsera(c.env, c.params.idPulsera);
      if (!(p.saldo > 0)) throw new HttpError(409, { error: 'SIN_SALDO', idPulsera: p.id });
      const ref = 'PSR-' + digitos(10);
      await c.env.DB.batch([
        c.env.DB.prepare('UPDATE t_pulseras SET saldo = 0, actualizado = ? WHERE id = ?').bind(ahora(), p.id),
        c.env.DB.prepare("INSERT INTO t_pagos (referencia, fecha, importe, concepto, referencia_origen, estado, motivo, devuelto) VALUES (?, ?, ?, 'Devolución de saldo', ?, 'Devuelto', NULL, ?)")
          .bind(ref, ahoraMadrid(), -p.saldo, p.id, p.saldo),
      ]);
      return { estado: 200, cuerpo: { resultado: 'OK', idPulsera: p.id, importeDevuelto: p.saldo, referenciaPasarela: ref, saldo: 0 } };
    },
  },
  {
    metodo: 'POST', ruta: '/pagos',
    async h(c) {
      const b = c.cuerpo || {};
      exigir(b, ['importe', 'concepto', 'referenciaOrigen']);
      const importe = importeValido(b.importe);
      const p = await cobrar(c.env, c.esc, { importe, concepto: b.concepto, referenciaOrigen: b.referenciaOrigen, tarjeta: b.tarjeta });
      if (p.estado !== 'Autorizado') throw new HttpError(402, { error: 'PAGO_DENEGADO', referencia: p.referencia, motivo: p.motivo });
      return { estado: 201, cuerpo: { referencia: p.referencia, estado: p.estado, importe, referenciaOrigen: b.referenciaOrigen, fecha: ahoraMadrid() } };
    },
  },
  {
    metodo: 'GET', ruta: '/pagos/{referencia}',
    async h(c) {
      const p = await c.env.DB.prepare('SELECT * FROM t_pagos WHERE referencia = ?').bind(c.params.referencia.toUpperCase()).first();
      if (!p) throw noEncontrado();
      return { estado: 200, cuerpo: { referencia: p.referencia, fecha: p.fecha, importe: p.importe, concepto: p.concepto, referenciaOrigen: p.referencia_origen, estado: p.estado, motivo: p.motivo, devuelto: p.devuelto } };
    },
  },
  {
    metodo: 'POST', ruta: '/pagos/{referencia}/devolucion',
    async h(c) {
      const p = await c.env.DB.prepare('SELECT * FROM t_pagos WHERE referencia = ?').bind(c.params.referencia.toUpperCase()).first();
      if (!p) throw noEncontrado();
      if (p.estado !== 'Autorizado' && p.estado !== 'Devuelto parcialmente') throw new HttpError(409, { error: 'ESTADO_NO_VALIDO', estado: p.estado });
      const pendiente = euros(p.importe - p.devuelto);
      const importe = c.cuerpo && c.cuerpo.importe !== undefined ? importeValido(c.cuerpo.importe) : pendiente;
      if (importe > pendiente) throw formato('importe', `Como máximo ${pendiente} €`);
      const devuelto = euros(p.devuelto + importe);
      const estado = devuelto >= p.importe ? 'Devuelto' : 'Devuelto parcialmente';
      await c.env.DB.prepare('UPDATE t_pagos SET devuelto = ?, estado = ? WHERE referencia = ?').bind(devuelto, estado, p.referencia).run();
      return { estado: 200, cuerpo: { referencia: p.referencia, estado, devuelto, importeDevuelto: importe } };
    },
  },
];
