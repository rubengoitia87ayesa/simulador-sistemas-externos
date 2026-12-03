// API del ERP de Ziklo (stock, pedidos y bicicletas). Nombres en inglés, como el resto del código de Ziklo.
import { HttpError, ahora, hoyMadrid, sumarDiasLaborables, formatoFecha } from './util.js';

export const ESTADOS_PEDIDO = {
  Received: 'Recibido', InPreparation: 'En preparación', Shipped: 'Enviado', Delivered: 'Entregado', Cancelled: 'Cancelado',
};

const noEncontrado = (que, codigo) => new HttpError(404, { error: 'NOT_FOUND', message: `${que} ${codigo} does not exist in the ERP` });
const invalido = (campo, mensaje) => new HttpError(400, { error: 'VALIDATION_ERROR', field: campo, message: mensaje });

function stockJson(r, fmt) {
  const o = {
    code: r.codigo, type: r.tipo === 'modelo' ? 'model' : 'part', name: r.nombre,
    available: r.disponible, reserved: r.reservado, warehouse: r.almacen,
    leadTimeDays: r.plazo_dias,
    nextDeliveryDate: r.plazo_dias == null ? null : formatoFecha(sumarDiasLaborables(hoyMadrid(), r.plazo_dias), fmt),
    unitPrice: r.precio, currency: 'EUR', updatedAt: r.actualizado,
  };
  if (r.tipo === 'recambio') o.compatibleModels = String(r.compatibles || '').split(';').filter(Boolean);
  if (r.plazo_dias == null) o.discontinued = true;
  return o;
}

export function pedidoJson(p, fmt) {
  return {
    orderNumber: p.numero, status: p.estado, statusLabel: ESTADOS_PEDIDO[p.estado] || p.estado,
    orderDate: p.fecha, deliveryDate: formatoFecha(p.fecha_entrega, fmt), customer: p.cliente, dealerCode: p.distribuidor,
    salesforceId: p.salesforce_id, reference: p.referencia, listTotal: p.importe, currency: 'EUR',
    lines: JSON.parse(p.lineas || '[]'), updatedAt: p.actualizado,
  };
}

export const rutasZiklo = [
  {
    metodo: 'GET', ruta: '/stock/{code}',
    async h(c) {
      const r = await c.env.DB.prepare('SELECT * FROM z_stock WHERE codigo = ?').bind(c.params.code.toUpperCase()).first();
      if (!r) throw noEncontrado('Code', c.params.code);
      return { estado: 200, cuerpo: stockJson(r, c.esc.formatoFecha) };
    },
  },
  {
    metodo: 'GET', ruta: '/stock',
    async h(c) {
      const codes = (c.query.get('codes') || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
      const type = c.query.get('type');
      let q = 'SELECT * FROM z_stock';
      const args = [];
      const w = [];
      if (codes.length) {
        w.push('codigo IN (SELECT value FROM json_each(?))');
        args.push(JSON.stringify(codes));
      }
      if (type === 'model' || type === 'part') {
        w.push('tipo = ?');
        args.push(type === 'model' ? 'modelo' : 'recambio');
      }
      if (w.length) q += ' WHERE ' + w.join(' AND ');
      const { results } = await c.env.DB.prepare(q + ' ORDER BY tipo, codigo').bind(...args).all();
      return { estado: 200, cuerpo: { count: results.length, items: results.map((r) => stockJson(r, c.esc.formatoFecha)) } };
    },
  },
  {
    metodo: 'GET', ruta: '/parts',
    async h(c) {
      const model = (c.query.get('model') || '').toUpperCase();
      const { results } = await c.env.DB.prepare("SELECT * FROM z_stock WHERE tipo = 'recambio' ORDER BY codigo").all();
      const items = results.filter((r) => !model || String(r.compatibles || '').split(';').includes(model));
      if (model && !(await c.env.DB.prepare('SELECT 1 FROM z_modelos WHERE codigo = ?').bind(model).first())) throw noEncontrado('Model', model);
      return { estado: 200, cuerpo: { model: model || null, count: items.length, items: items.map((r) => stockJson(r, c.esc.formatoFecha)) } };
    },
  },
  {
    metodo: 'POST', ruta: '/orders',
    async h(c) {
      const b = c.cuerpo;
      if (!b || typeof b !== 'object' || Array.isArray(b)) throw invalido('body', 'The body must be a JSON object');
      let lineas = b.lines;
      if (!lineas && b.model) lineas = [{ code: b.model, units: b.units }];
      if (!Array.isArray(lineas) || !lineas.length) throw invalido('lines', 'Send "lines": [{ "code": "HIRI-CITY", "units": 4 }] or "model" and "units"');
      const pedidas = new Map();
      lineas.forEach((l, i) => {
        if (!l || typeof l.code !== 'string' || !l.code.trim()) throw invalido(`lines[${i}].code`, 'Missing product code');
        const u = Number(l.units);
        if (!Number.isInteger(u) || u < 1 || u > 1000) throw invalido(`lines[${i}].units`, 'Units must be an integer between 1 and 1000');
        const k = l.code.trim().toUpperCase();
        pedidas.set(k, (pedidas.get(k) || 0) + u);
      });
      const { results: stock } = await c.env.DB.prepare('SELECT * FROM z_stock WHERE codigo IN (SELECT value FROM json_each(?))')
        .bind(JSON.stringify([...pedidas.keys()])).all();
      const porCodigo = Object.fromEntries(stock.map((s) => [s.codigo, s]));
      for (const [k, u] of pedidas) {
        const s = porCodigo[k];
        if (!s) throw new HttpError(422, { error: 'UNKNOWN_CODE', field: 'lines.code', message: `Code ${k} does not exist in the ERP` });
        if (s.plazo_dias == null) throw new HttpError(422, { error: 'DISCONTINUED', code: k, message: `${k} is discontinued` });
        if (s.disponible < u) throw new HttpError(409, { error: 'INSUFFICIENT_STOCK', code: k, requested: u, available: s.disponible, message: `Only ${s.disponible} units of ${k} available` });
      }
      let cliente = b.customerName || b.accountName || null;
      let distribuidor = b.dealerCode ? String(b.dealerCode).toUpperCase() : null;
      if (distribuidor) {
        const d = await c.env.DB.prepare('SELECT nombre FROM z_distribuidores WHERE codigo = ?').bind(distribuidor).first();
        if (!d) throw new HttpError(422, { error: 'UNKNOWN_DEALER', field: 'dealerCode', message: `Dealer ${distribuidor} does not exist in the ERP` });
        cliente = cliente || d.nombre;
      }
      if (!cliente) cliente = b.fleetId ? `Flota ${b.fleetId}` : 'Cliente de Salesforce';
      const det = [...pedidas].map(([k, u]) => ({ code: k, name: porCodigo[k].nombre, units: u, unitPrice: porCodigo[k].precio }));
      const total = Math.round(det.reduce((a, l) => a + l.units * l.unitPrice, 0) * 100) / 100;
      const unidades = det.reduce((a, l) => a + l.units, 0);
      const plazo = Math.max(...det.map((l) => porCodigo[l.code].plazo_dias)) + (unidades >= 20 ? 5 : 0);
      const entrega = sumarDiasLaborables(hoyMadrid(), plazo);
      const t = ahora();
      const sfId = b.salesforceId || b.orderId || b.opportunityId || null;
      // Reserva de stock con control de concurrencia: solo descuenta si sigue habiendo unidades.
      const res = await c.env.DB.batch([
        ...det.map((l) => c.env.DB.prepare('UPDATE z_stock SET disponible = disponible - ?1, reservado = reservado + ?1, actualizado = ?2 WHERE codigo = ?3 AND disponible >= ?1').bind(l.units, t, l.code)),
      ]);
      const fallidas = det.filter((_, i) => !res[i].meta || res[i].meta.changes !== 1);
      if (fallidas.length) {
        const ok = det.filter((_, i) => res[i].meta && res[i].meta.changes === 1);
        if (ok.length) await c.env.DB.batch(ok.map((l) => c.env.DB.prepare('UPDATE z_stock SET disponible = disponible + ?1, reservado = reservado - ?1 WHERE codigo = ?2').bind(l.units, l.code)));
        throw new HttpError(409, { error: 'INSUFFICIENT_STOCK', code: fallidas[0].code, message: 'Stock changed while placing the order. Try again.' });
      }
      const { results } = await c.env.DB.prepare(`INSERT INTO z_pedidos (fecha, cliente, distribuidor, salesforce_id, referencia, estado, fecha_entrega, importe, lineas, origen, actualizado)
          VALUES (?, ?, ?, ?, ?, 'Received', ?, ?, ?, 'Salesforce', ?) RETURNING id`)
        .bind(t, cliente, distribuidor, sfId, b.reference || null, entrega, total, JSON.stringify(det), t).all();
      const id = results[0].id;
      const numero = `ERP-${hoyMadrid().slice(0, 4)}-${String(id).padStart(4, '0')}`;
      await c.env.DB.prepare('UPDATE z_pedidos SET numero = ? WHERE id = ?').bind(numero, id).run();
      return {
        estado: 201,
        cabeceras: { location: `${c.base}/orders/${numero}` },
        cuerpo: { orderNumber: numero, status: 'Received', deliveryDate: formatoFecha(entrega, c.esc.formatoFecha), listTotal: total, currency: 'EUR', lines: det },
      };
    },
  },
  {
    metodo: 'GET', ruta: '/orders/{orderNumber}',
    async h(c) {
      const p = await c.env.DB.prepare('SELECT * FROM z_pedidos WHERE numero = ?').bind(c.params.orderNumber.toUpperCase()).first();
      if (!p) throw noEncontrado('Order', c.params.orderNumber);
      return { estado: 200, cuerpo: pedidoJson(p, c.esc.formatoFecha) };
    },
  },
  {
    metodo: 'POST', ruta: '/orders/{orderNumber}/cancel',
    async h(c) {
      const p = await c.env.DB.prepare('SELECT * FROM z_pedidos WHERE numero = ?').bind(c.params.orderNumber.toUpperCase()).first();
      if (!p) throw noEncontrado('Order', c.params.orderNumber);
      if (p.estado === 'Cancelled') throw new HttpError(409, { error: 'ALREADY_CANCELLED', message: `Order ${p.numero} is already cancelled` });
      if (p.estado === 'Shipped' || p.estado === 'Delivered') throw new HttpError(409, { error: 'ORDER_NOT_CANCELLABLE', status: p.estado, message: `Order ${p.numero} has already been shipped` });
      await cambiarEstadoPedido(c.env, p, 'Cancelled');
      const n = await c.env.DB.prepare('SELECT * FROM z_pedidos WHERE id = ?').bind(p.id).first();
      return { estado: 200, cuerpo: pedidoJson(n, c.esc.formatoFecha) };
    },
  },
  {
    metodo: 'GET', ruta: '/bikes/{frameNumber}',
    async h(c) {
      const b = await c.env.DB.prepare('SELECT * FROM z_bicicletas WHERE cuadro = ?').bind(c.params.frameNumber.toUpperCase()).first();
      if (!b) throw noEncontrado('Frame number', c.params.frameNumber);
      return {
        estado: 200,
        cuerpo: { frameNumber: b.cuadro, model: b.modelo, dealerCode: b.distribuidor, status: b.estado, saleDate: formatoFecha(b.fecha_venta, c.esc.formatoFecha),
          ownerType: b.propietario, batteryHealth: b.salud_bateria, lastReading: b.ultima_lectura },
      };
    },
  },
  {
    // INT-06: Salesforce comunica al ERP que una bici se ha vendido (fecha y tipo de propietario).
    metodo: 'POST', ruta: '/bikes/{frameNumber}/sale',
    async h(c) {
      const b = await c.env.DB.prepare('SELECT * FROM z_bicicletas WHERE cuadro = ?').bind(c.params.frameNumber.toUpperCase()).first();
      if (!b) throw noEncontrado('Frame number', c.params.frameNumber);
      const d = c.cuerpo || {};
      if (!d.saleDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(d.saleDate))) throw invalido('saleDate', 'saleDate is required (YYYY-MM-DD)');
      if (d.saleDate > hoyMadrid()) throw invalido('saleDate', 'saleDate cannot be in the future');
      if (!['Ciclista', 'Empresa'].includes(d.ownerType)) throw invalido('ownerType', 'ownerType must be "Ciclista" or "Empresa"');
      if (b.estado === 'De baja') throw new HttpError(409, { error: 'BIKE_DECOMMISSIONED', message: `Bike ${b.cuadro} is decommissioned` });
      await c.env.DB.prepare("UPDATE z_bicicletas SET estado = 'Vendida', fecha_venta = ?, propietario = ? WHERE cuadro = ?").bind(d.saleDate, d.ownerType, b.cuadro).run();
      return { estado: 200, cuerpo: { frameNumber: b.cuadro, status: 'Vendida', saleDate: formatoFecha(d.saleDate, c.esc.formatoFecha), ownerType: d.ownerType, previousStatus: b.estado } };
    },
  },
];

// Cambio de estado de un pedido, con su efecto en el stock.
export async function cambiarEstadoPedido(env, p, nuevo) {
  const t = ahora();
  const lineas = JSON.parse(p.lineas || '[]');
  const st = [env.DB.prepare('UPDATE z_pedidos SET estado = ?, actualizado = ? WHERE id = ?').bind(nuevo, t, p.id)];
  const activo = (e) => e === 'Received' || e === 'InPreparation';
  if (activo(p.estado) && nuevo === 'Cancelled') {
    lineas.forEach((l) => st.push(env.DB.prepare('UPDATE z_stock SET disponible = disponible + ?1, reservado = MAX(reservado - ?1, 0), actualizado = ?2 WHERE codigo = ?3').bind(l.units, t, l.code)));
  } else if (activo(p.estado) && (nuevo === 'Shipped' || nuevo === 'Delivered')) {
    lineas.forEach((l) => st.push(env.DB.prepare('UPDATE z_stock SET reservado = MAX(reservado - ?1, 0), actualizado = ?2 WHERE codigo = ?3').bind(l.units, t, l.code)));
  }
  await env.DB.batch(st);
}
