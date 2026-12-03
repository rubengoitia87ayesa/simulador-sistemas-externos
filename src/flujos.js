// Flujos de salida hacia Salesforce: definición por defecto, bandeja de mensajes y envío (uno a uno o en lotes de 200).
import { ahora, uuid, renderizar } from './util.js';
import { llamar, salesforceConfigurado } from './salesforce.js';
import { sentenciasRegistro } from './registro.js';

export const MECANISMOS = {
  evento: 'Platform Event',
  crear: 'Crear registro',
  upsert: 'Upsert por ID externo',
  actualizar: 'Actualizar por Id de Salesforce',
  apex: 'Servicio Apex REST',
};

export const FLUJOS_POR_DEFECTO = [
  {
    codigo: 'bateria_critica', proyecto: 'ziklo', nombre: 'Batería en riesgo (INT-03)',
    descripcion: 'La telemetría publica un Platform Event cuando la salud de la batería baja del umbral (70 % por defecto).',
    envio: 'auto', mecanismo: 'evento', objeto: 'Battery_Critical__e', lote: true,
    plantilla: { Frame_Number__c: '{{numeroCuadro}}', Battery_Health__c: '{{saludBateria}}' },
  },
  {
    codigo: 'estado_pedido', proyecto: 'ziklo', nombre: 'Seguimiento del pedido (INT-05)',
    descripcion: 'Cuando el ERP prepara, envía o entrega un pedido, o cambia su fecha de entrega, llama al servicio Apex REST que Ziklo le publica. El ERP solo conoce su número de pedido.',
    envio: 'auto', mecanismo: 'apex', metodo: 'PATCH', clave: '/services/apexrest/erp/orders/{{numeroPedido}}', lote: false,
    plantilla: { messageId: '{{idMensaje}}', orderNumber: '{{numeroPedido}}', salesforceId: '{{salesforceId}}', status: '{{estado}}', deliveryDate: '{{fechaEntrega}}' },
  },
  {
    codigo: 'stock_modelo', proyecto: 'ziklo', nombre: 'Stock del modelo (INT-01)',
    descripcion: 'Envía el stock disponible de un modelo o recambio cuando cambia en el ERP.',
    envio: 'manual', mecanismo: 'upsert', objeto: 'Bike_Model__c', campo_ext: 'Model_Code__c', clave: '{{codigo}}', lote: true,
    plantilla: { ERP_Available_Stock__c: '{{disponible}}' },
  },
  {
    codigo: 'estado_bicicleta', proyecto: 'ziklo', nombre: 'Estado de la bicicleta',
    descripcion: 'Actualiza la bici por su número de cuadro cuando el ERP cambia su estado o la salud de su batería.',
    envio: 'manual', mecanismo: 'upsert', objeto: 'Bike__c', campo_ext: 'Frame_Number__c', clave: '{{numeroCuadro}}', lote: true,
    plantilla: { Status__c: '{{estado}}', Battery_Health__c: '{{saludBateria}}' },
  },
  {
    codigo: 'acceso', proyecto: 'txartela', nombre: 'Accesos al recinto (INT-03)',
    descripcion: 'Cada paso por una puerta se publica como Platform Event Acceso__e, en lotes de hasta 200.',
    envio: 'auto', mecanismo: 'evento', objeto: 'Acceso__e', lote: true,
    plantilla: { IdPulsera__c: '{{idPulsera}}', Puerta__c: '{{puerta}}', Sentido__c: '{{sentido}}', FechaHora__c: '{{fechaHora}}' },
  },
  {
    codigo: 'venta', proyecto: 'txartela', nombre: 'Ventas de la web',
    descripcion: 'Cada venta de la tienda web llega a la org de Txartela por un servicio Apex REST propio.',
    envio: 'auto', mecanismo: 'apex', metodo: 'POST', clave: '/services/apexrest/ventas', lote: false,
    plantilla: {
      version: '{{version}}', idMensaje: '{{idMensaje}}', codigoEntrada: '{{codigoEntrada}}', codigoTipo: '{{codigoTipo}}', fase: '{{fase}}',
      precio: '{{precio}}', fechaCompra: '{{fechaCompra}}', estado: '{{estado}}', nombreTitular: '{{nombreTitular}}', idPulsera: '{{idPulsera}}',
      codigoCampana: '{{codigoCampana}}', comprador: '{{comprador}}',
    },
  },
  {
    codigo: 'recarga', proyecto: 'txartela', nombre: 'Recargas de pulsera',
    descripcion: 'Cada recarga confirmada (o rechazada) por la pasarela de pago llega a la org por Apex REST.',
    envio: 'auto', mecanismo: 'apex', metodo: 'POST', clave: '/services/apexrest/recargas', lote: false,
    plantilla: {
      version: '{{version}}', idMensaje: '{{idMensaje}}', idRecarga: '{{idRecarga}}', idPulsera: '{{idPulsera}}', importe: '{{importe}}',
      fechaHora: '{{fechaHora}}', canal: '{{canal}}', estadoPago: '{{estadoPago}}', referenciaPasarela: '{{referenciaPasarela}}', saldo: '{{saldo}}',
    },
  },
];

export async function leerFlujos(env, proyecto) {
  const q = proyecto ? env.DB.prepare('SELECT * FROM flujos WHERE proyecto = ? ORDER BY orden').bind(proyecto) : env.DB.prepare('SELECT * FROM flujos ORDER BY orden');
  const { results } = await q.all();
  return results;
}

// Guarda mensajes en la bandeja. Cada mensaje recibe su idMensaje, que no cambia aunque se reintente.
export async function encolar(env, cfg, ctx, proyecto, flujoCodigo, items) {
  if (!items.length) return { encolados: 0, ids: [] };
  const flujo = await env.DB.prepare('SELECT * FROM flujos WHERE codigo = ?').bind(flujoCodigo).first();
  if (!flujo || !flujo.activo) return { encolados: 0, ids: [], aviso: `El flujo ${flujoCodigo} está desactivado: no se ha enviado nada a Salesforce.` };
  const filas = items.map((it) => ({ clave: it.clave ?? null, resumen: it.resumen ?? null, datos: { idMensaje: uuid(), ...it.datos } }));
  const ids = [];
  for (let i = 0; i < filas.length; i += 500) {
    const { results } = await env.DB.prepare(`INSERT INTO mensajes (proyecto, flujo, clave, resumen, datos, estado, creado)
        SELECT ?1, ?2, json_extract(value, '$.clave'), json_extract(value, '$.resumen'), json_extract(value, '$.datos'), 'pendiente', ?3
        FROM json_each(?4) RETURNING id`).bind(proyecto, flujoCodigo, ahora(), JSON.stringify(filas.slice(i, i + 500))).all();
    ids.push(...results.map((r) => r.id));
  }
  let envio = null;
  if (flujo.envio === 'auto' && salesforceConfigurado(cfg)) {
    const tarea = enviarMensajes(env, cfg, { ids }).catch((e) => console.log('envío automático', e.message));
    if (ctx && ctx.waitUntil) ctx.waitUntil(tarea);
    else await tarea;
    envio = 'automatico';
  }
  return { encolados: ids.length, ids, envio, aviso: flujo.envio === 'auto' && !salesforceConfigurado(cfg) ? 'Salesforce no está configurado: los mensajes esperan en la bandeja.' : undefined };
}

function construirPeticion(flujo, cfg, msg) {
  const datos = JSON.parse(msg.datos);
  const comunes = { version: cfg.txartela.versionContrato, ahora: ahora() };
  let plantilla;
  try {
    plantilla = JSON.parse(flujo.plantilla || '{}');
  } catch {
    throw new Error('La plantilla del flujo no es un JSON válido.');
  }
  // Mensaje de lote: varios elementos (por ejemplo, 200 accesos) que viajan en una sola llamada.
  if (Array.isArray(datos.items)) {
    const items = datos.items.map((it, i) => {
      const vars = { ...comunes, ...it, idMensaje: `${datos.idMensaje}-${i + 1}` };
      const clave = flujo.clave ? renderizar(flujo.clave, vars) : null;
      return { cuerpo: renderizar(plantilla, vars), clave: clave === null || clave === undefined ? '' : String(clave) };
    });
    return { items, clave: flujo.mecanismo === 'apex' ? String(renderizar(flujo.clave || '', { ...comunes, ...datos })) : '' };
  }
  const vars = { ...datos, ...comunes };
  const cuerpo = renderizar(plantilla, vars);
  const clave = flujo.clave ? renderizar(flujo.clave, vars) : null;
  return { cuerpo, clave: clave === null || clave === undefined ? '' : String(clave), vars };
}

const v = (cfg) => cfg.salesforce.version || 'v62.0';

// Envía mensajes de la bandeja. Reserva los mensajes (estado «enviando») para no enviarlos dos veces.
export async function enviarMensajes(env, cfg, { ids, proyecto, limite = 2000 }) {
  if (!salesforceConfigurado(cfg)) return { enviados: 0, errores: 0, pendientes: 0, error: 'Salesforce no está configurado (Configuración › Conexión con Salesforce).' };
  const t = ahora();
  const caducado = new Date(Date.now() - 120000).toISOString();
  let reservados;
  if (ids && ids.length) {
    ({ results: reservados } = await env.DB.prepare(`UPDATE mensajes SET estado = 'enviando', actualizado = ?1
        WHERE id IN (SELECT value FROM json_each(?2)) AND (estado IN ('pendiente', 'error', 'enviado') OR (estado = 'enviando' AND actualizado < ?3))
        RETURNING *`).bind(t, JSON.stringify(ids), caducado).all());
  } else {
    ({ results: reservados } = await env.DB.prepare(`UPDATE mensajes SET estado = 'enviando', actualizado = ?1
        WHERE id IN (SELECT id FROM mensajes WHERE proyecto = ?2 AND estado = 'pendiente' ORDER BY id LIMIT ?3) RETURNING *`)
      .bind(t, proyecto, limite).all());
  }
  reservados.sort((a, b) => a.id - b.id);
  const flujos = Object.fromEntries((await leerFlujos(env)).map((f) => [f.codigo, f]));
  const resultado = new Map();
  let presupuesto = 40; // el plan gratuito permite 50 subpeticiones por invocación
  const buffer = []; // el registro de las llamadas se escribe al final, en el mismo batch
  const grupos = new Map();
  for (const m of reservados) {
    if (!grupos.has(m.flujo)) grupos.set(m.flujo, []);
    grupos.get(m.flujo).push(m);
  }

  for (const [codigo, msgs] of grupos) {
    const flujo = flujos[codigo];
    if (!flujo || !flujo.activo) {
      msgs.forEach((m) => resultado.set(m.id, { estado: 'error', error: 'El flujo está desactivado.' }));
      continue;
    }
    const porLotes = flujo.lote && flujo.mecanismo !== 'apex';
    // Los mensajes de lote van solos; los sueltos se agrupan de 200 en 200 si el flujo lo permite.
    const trozos = [];
    let actual = [];
    for (const m of msgs) {
      if (m.datos.includes('"items":[')) {
        trozos.push([m]);
        continue;
      }
      actual.push(m);
      if (!porLotes || actual.length === 200) {
        trozos.push(actual);
        actual = [];
      }
    }
    if (actual.length) trozos.push(actual);
    for (const trozo of trozos) {
      if (presupuesto <= 0) {
        trozo.forEach((m) => resultado.set(m.id, { estado: 'pendiente', error: m.ultimo_error, sinIntento: true }));
        continue;
      }
      presupuesto--;
      const peticiones = [];
      for (const m of trozo) {
        try {
          peticiones.push({ m, ...construirPeticion(flujo, cfg, m) });
        } catch (e) {
          resultado.set(m.id, { estado: 'error', error: e.message });
        }
      }
      if (!peticiones.length) continue;
      try {
        if (peticiones.length === 1 && peticiones[0].items) await enviarMensajeLote(env, cfg, flujo, peticiones[0], resultado, buffer);
        else if (porLotes && peticiones.length > 1) await enviarLote(env, cfg, flujo, peticiones, resultado, buffer);
        else for (const p of peticiones) await enviarUno(env, cfg, flujo, p, resultado, buffer);
      } catch (e) {
        peticiones.forEach((p) => resultado.set(p.m.id, { estado: 'error', error: e.message }));
      }
    }
  }

  const filas = reservados.map((m) => {
    const r = resultado.get(m.id) || { estado: 'error', error: 'Sin resultado' };
    return { id: m.id, estado: r.estado, error: r.estado === 'enviado' ? null : r.error || null, sfId: r.sfId || null, suma: r.sinIntento ? 0 : 1, enviado: r.estado === 'enviado' ? ahora() : null };
  });
  if (filas.length || buffer.length) {
    await env.DB.batch([
      ...sentenciasRegistro(env, buffer),
      env.DB.prepare(`UPDATE mensajes SET estado = j.estado, ultimo_error = j.error, sf_id = COALESCE(j.sf, mensajes.sf_id),
        intentos = mensajes.intentos + j.suma, actualizado = ?1, enviado = COALESCE(j.enviado, mensajes.enviado)
        FROM (SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.estado') AS estado, json_extract(value, '$.error') AS error,
                     json_extract(value, '$.sfId') AS sf, json_extract(value, '$.suma') AS suma, json_extract(value, '$.enviado') AS enviado
              FROM json_each(?2)) AS j
        WHERE mensajes.id = j.id`).bind(ahora(), JSON.stringify(filas)),
    ]);
  }
  const cuenta = (e) => filas.filter((f) => f.estado === e).length;
  return { enviados: cuenta('enviado'), errores: cuenta('error'), pendientes: cuenta('pendiente') };
}

async function enviarUno(env, cfg, flujo, p, resultado, buffer) {
  const ver = v(cfg);
  const o = encodeURIComponent(flujo.objeto || '');
  let metodo = 'POST';
  let ruta;
  if (flujo.mecanismo === 'evento' || flujo.mecanismo === 'crear') ruta = `/services/data/${ver}/sobjects/${o}`;
  else if (flujo.mecanismo === 'upsert') {
    if (!p.clave) throw new Error('Falta el valor del ID externo.');
    metodo = 'PATCH';
    ruta = `/services/data/${ver}/sobjects/${o}/${encodeURIComponent(flujo.campo_ext)}/${encodeURIComponent(p.clave)}`;
  } else if (flujo.mecanismo === 'actualizar') {
    if (!p.clave) throw new Error('Falta el Id de Salesforce: este registro no llegó desde Salesforce con su salesforceId.');
    metodo = 'PATCH';
    ruta = `/services/data/${ver}/sobjects/${o}/${encodeURIComponent(p.clave)}`;
  } else if (flujo.mecanismo === 'apex') {
    metodo = flujo.metodo || 'POST';
    ruta = p.clave.startsWith('/') ? p.clave : '/' + p.clave;
  } else throw new Error('Mecanismo desconocido: ' + flujo.mecanismo);
  const r = await llamar(env, cfg, { metodo, ruta, cuerpo: p.cuerpo, proyecto: flujo.proyecto, flujo: flujo.codigo, mensajes: [p.m.id], buffer });
  const id = r.datos && typeof r.datos === 'object' && !Array.isArray(r.datos) ? r.datos.id || null : null;
  resultado.set(p.m.id, r.ok ? { estado: 'enviado', sfId: id } : { estado: 'error', error: r.error });
}

async function enviarLote(env, cfg, flujo, peticiones, resultado, buffer) {
  const ver = v(cfg);
  const tipo = flujo.objeto;
  let metodo = 'POST';
  let ruta = `/services/data/${ver}/composite/sobjects`;
  const records = peticiones.map((p) => {
    const r = { attributes: { type: tipo }, ...p.cuerpo };
    if (flujo.mecanismo === 'upsert') r[flujo.campo_ext] = p.clave;
    if (flujo.mecanismo === 'actualizar') r.id = p.clave;
    return r;
  });
  if (flujo.mecanismo === 'upsert') {
    metodo = 'PATCH';
    ruta = `/services/data/${ver}/composite/sobjects/${encodeURIComponent(tipo)}/${encodeURIComponent(flujo.campo_ext)}`;
  } else if (flujo.mecanismo === 'actualizar') metodo = 'PATCH';
  // Los que no tienen clave no se pueden enviar en el lote.
  const validos = [];
  const recs = [];
  peticiones.forEach((p, i) => {
    if ((flujo.mecanismo === 'upsert' || flujo.mecanismo === 'actualizar') && !p.clave) resultado.set(p.m.id, { estado: 'error', error: 'Falta el valor de la clave (ID externo o Id de Salesforce).' });
    else {
      validos.push(p);
      recs.push(records[i]);
    }
  });
  if (!validos.length) return;
  const r = await llamar(env, cfg, { metodo, ruta, cuerpo: { allOrNone: false, records: recs }, proyecto: flujo.proyecto, flujo: flujo.codigo, mensajes: validos.map((p) => p.m.id), buffer });
  if (!r.ok || !Array.isArray(r.datos)) {
    validos.forEach((p) => resultado.set(p.m.id, { estado: 'error', error: r.error || 'Respuesta inesperada de Salesforce' }));
    return;
  }
  validos.forEach((p, i) => {
    const x = r.datos[i] || {};
    if (x.success) resultado.set(p.m.id, { estado: 'enviado', sfId: x.id || null });
    else resultado.set(p.m.id, { estado: 'error', error: (x.errors || []).map((e) => `${e.statusCode}: ${e.message}${e.fields && e.fields.length ? ' (' + e.fields.join(', ') + ')' : ''}`).join(' · ') || 'Error sin detalle' });
  });
}

// Un mensaje de lote (por ejemplo, 200 accesos): una llamada a composite/sobjects o, si es Apex REST, una lista en el cuerpo.
async function enviarMensajeLote(env, cfg, flujo, p, resultado, buffer) {
  const ver = v(cfg);
  let r;
  if (flujo.mecanismo === 'apex') {
    const ruta = p.clave.startsWith('/') ? p.clave : '/' + p.clave;
    r = await llamar(env, cfg, { metodo: flujo.metodo || 'POST', ruta, cuerpo: p.items.map((x) => x.cuerpo), proyecto: flujo.proyecto, flujo: flujo.codigo, mensajes: [p.m.id], buffer });
    resultado.set(p.m.id, r.ok ? { estado: 'enviado', sfId: `${p.items.length} elementos` } : { estado: 'error', error: r.error });
    return;
  }
  const records = p.items.map((x) => {
    const rec = { attributes: { type: flujo.objeto }, ...x.cuerpo };
    if (flujo.mecanismo === 'upsert') rec[flujo.campo_ext] = x.clave;
    if (flujo.mecanismo === 'actualizar') rec.id = x.clave;
    return rec;
  });
  const metodo = flujo.mecanismo === 'upsert' || flujo.mecanismo === 'actualizar' ? 'PATCH' : 'POST';
  const ruta = flujo.mecanismo === 'upsert' ? `/services/data/${ver}/composite/sobjects/${encodeURIComponent(flujo.objeto)}/${encodeURIComponent(flujo.campo_ext)}`
    : `/services/data/${ver}/composite/sobjects`;
  r = await llamar(env, cfg, { metodo, ruta, cuerpo: { allOrNone: false, records }, proyecto: flujo.proyecto, flujo: flujo.codigo, mensajes: [p.m.id], buffer });
  if (!r.ok || !Array.isArray(r.datos)) {
    resultado.set(p.m.id, { estado: 'error', error: r.error || 'Respuesta inesperada de Salesforce' });
    return;
  }
  const ok = r.datos.filter((x) => x.success).length;
  if (ok === records.length) {
    resultado.set(p.m.id, { estado: 'enviado', sfId: `${ok}/${records.length} correctos` });
    return;
  }
  const errores = r.datos.map((x, i) => (x.success ? null : `#${i + 1} ${(x.errors || []).map((e) => `${e.statusCode}: ${e.message}`).join(', ')}`)).filter(Boolean);
  resultado.set(p.m.id, { estado: 'error', sfId: `${ok}/${records.length} correctos`, error: `${errores.length} de ${records.length} rechazados. ${errores.slice(0, 3).join(' · ')}${errores.length > 3 ? ' …' : ''}` });
}

// Vista previa de la petición que se enviaría para un mensaje (o con datos de ejemplo).
export function vistaPrevia(flujo, cfg, datos) {
  const p = construirPeticion(flujo, cfg, { datos: JSON.stringify({ idMensaje: '00000000-0000-4000-8000-000000000000', ...datos }) });
  const ver = v(cfg);
  const o = flujo.objeto;
  const rutas = {
    evento: ['POST', `/services/data/${ver}/sobjects/${o}`],
    crear: ['POST', `/services/data/${ver}/sobjects/${o}`],
    upsert: ['PATCH', `/services/data/${ver}/sobjects/${o}/${flujo.campo_ext}/${p.clave}`],
    actualizar: ['PATCH', `/services/data/${ver}/sobjects/${o}/${p.clave}`],
    apex: [flujo.metodo || 'POST', p.clave],
  };
  const [metodo, ruta] = rutas[flujo.mecanismo] || ['?', '?'];
  return { metodo, ruta, cuerpo: p.cuerpo, lote: flujo.lote && flujo.mecanismo !== 'apex' ? `Con varios mensajes se envían juntos (hasta 200) a /services/data/${ver}/composite/sobjects` : null };
}

export const EJEMPLOS = {
  bateria_critica: { numeroCuadro: 'ZK2024001873', saludBateria: 68, modelo: 'MENDI-TR', fechaLectura: '2027-01-20T08:15:00+01:00' },
  estado_pedido: { numeroPedido: 'ERP-2027-0042', salesforceId: '801000000000001AAA', estado: 'Shipped', estadoEtiqueta: 'Enviado', fechaEntrega: '2027-02-15', cliente: 'Ciclos Bilbao' },
  stock_modelo: { codigo: 'MENDI-TR', nombre: 'Mendi Trail', tipo: 'modelo', disponible: 42, reservado: 0, plazoDias: 5 },
  estado_bicicleta: { numeroCuadro: 'ZK2024001873', estado: 'En reparación', saludBateria: 68, modelo: 'MENDI-TR' },
  acceso: { idAcceso: 'ACC-000001', idPulsera: 'PUL-011787', puerta: 'Norte', sentido: 'Entrada', fechaHora: '2027-07-09T19:30:12+02:00' },
  venta: { codigoEntrada: 'MF27-B6AQJW', codigoTipo: 'MF27-VIP', fase: 1, precio: 320, fechaCompra: '2026-10-10T11:02:00+02:00', estado: 'Válida',
    nombreTitular: 'Gorka Goikoetxea Gil', idPulsera: 'PUL-011787', codigoCampana: 'PREVENTA-FANS', comprador: { email: 'nombre.apellido@correo.example', nombre: 'Gorka', codigoPostal: '48001' } },
  recarga: { idRecarga: 'REC-00251', idPulsera: 'PUL-011787', importe: 20, fechaHora: '2027-03-02T10:15:00+01:00', canal: 'Online', estadoPago: 'Confirmado', referenciaPasarela: 'PSR-1234567890', saldo: 70 },
};
