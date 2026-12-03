// Especificaciones OpenAPI 3.0 de las dos APIs. Sirven para Swagger (docs.html) y para importarlas en External Services.

const err = (desc, ej) => ({ description: desc, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' }, example: ej } } });
const ok = (desc, schema, ej) => ({ description: desc, content: { 'application/json': { schema, ...(ej ? { example: ej } : {}) } } });
const ref = (n) => ({ $ref: '#/components/schemas/' + n });
const param = (name, ejemplo, desc) => ({ name, in: 'path', required: true, description: desc, schema: { type: 'string' }, example: ejemplo });
const query = (name, ejemplo, desc) => ({ name, in: 'query', required: false, description: desc, schema: { type: 'string' }, example: ejemplo });
const cuerpo = (schema, ej) => ({ required: true, content: { 'application/json': { schema, example: ej } } });

function seguridad(cfg, origen) {
  const a = cfg.auth;
  if (a.modo === 'api_key') return { esquemas: { claveApi: { type: 'apiKey', in: 'header', name: a.cabecera || 'x-api-key' } }, uso: [{ claveApi: [] }] };
  if (a.modo === 'basica') return { esquemas: { basica: { type: 'http', scheme: 'basic' } }, uso: [{ basica: [] }] };
  if (a.modo === 'oauth') return { esquemas: { oauth: { type: 'oauth2', flows: { clientCredentials: { tokenUrl: origen + '/oauth/token', scopes: {} } } } }, uso: [{ oauth: [] }] };
  return { esquemas: {}, uso: [] };
}

function ziklo() {
  const E404 = err('No existe', { error: 'NOT_FOUND', message: 'Code HIRI-X9 does not exist in the ERP' });
  return {
    info: { title: 'Ziklo ERP API', version: '1.0.0', description: 'ERP simulado de Ziklo: stock de modelos y recambios, pedidos y bicicletas. Todos los datos son ficticios.' },
    paths: {
      '/stock/{code}': { get: { operationId: 'getStock', tags: ['Stock'], summary: 'Stock de un modelo o recambio', parameters: [param('code', 'MENDI-TR', 'Código de modelo (MENDI-TR) o de recambio (BT-720)')],
        responses: { 200: ok('Stock disponible', ref('Stock'), { code: 'MENDI-TR', type: 'model', name: 'Mendi Trail', available: 42, reserved: 0, warehouse: 'Almacén central · Zamudio', leadTimeDays: 5, nextDeliveryDate: '2027-01-27', unitPrice: 4290, currency: 'EUR', updatedAt: '2026-12-01T08:00:00Z' }), 404: E404 } } },
      '/stock': { get: { operationId: 'listStock', tags: ['Stock'], summary: 'Stock de varios códigos', parameters: [query('codes', 'MENDI-TR,BT-720', 'Códigos separados por comas'), query('type', 'model', 'model o part')],
        responses: { 200: ok('Lista', { type: 'object', properties: { count: { type: 'integer' }, items: { type: 'array', items: ref('Stock') } } }) } } },
      '/parts': { get: { operationId: 'listParts', tags: ['Stock'], summary: 'Recambios compatibles con un modelo', parameters: [query('model', 'MENDI-TR', 'Código del modelo')],
        responses: { 200: ok('Lista', { type: 'object', properties: { model: { type: 'string' }, count: { type: 'integer' }, items: { type: 'array', items: ref('Stock') } } }), 404: E404 } } },
      '/orders': { post: { operationId: 'createOrder', tags: ['Pedidos'], summary: 'Crear un pedido (INT-02)',
        description: 'Reserva el stock y devuelve el número de pedido y la fecha de entrega. Admite la cabecera Idempotency-Key para no duplicar pedidos al reintentar.',
        parameters: [{ name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string' }, description: 'Identificador único de la petición' }],
        requestBody: cuerpo(ref('OrderRequest'), { salesforceId: '801000000000001AAA', dealerCode: 'DIS-001', reference: 'Pedido tienda diciembre', lines: [{ code: 'HIRI-CITY', units: 4 }, { code: 'BT-418', units: 2 }] }),
        responses: { 201: ok('Pedido creado', ref('OrderCreated'), { orderNumber: 'ERP-2026-0041', status: 'Received', deliveryDate: '2026-12-09', listTotal: 8800, currency: 'EUR', lines: [{ code: 'HIRI-CITY', name: 'Hiri City', units: 4, unitPrice: 1990 }] }),
          400: err('Datos no válidos', { error: 'VALIDATION_ERROR', field: 'lines[0].units', message: 'Units must be an integer between 1 and 1000' }),
          409: err('Sin stock suficiente', { error: 'INSUFFICIENT_STOCK', code: 'ZAMA-PRO', requested: 5, available: 3, message: 'Only 3 units of ZAMA-PRO available' }),
          422: err('Código desconocido o descatalogado', { error: 'UNKNOWN_CODE', field: 'lines.code', message: 'Code HIRI-X9 does not exist in the ERP' }) } } },
      '/orders/{orderNumber}': { get: { operationId: 'getOrder', tags: ['Pedidos'], summary: 'Consultar un pedido', parameters: [param('orderNumber', 'ERP-2026-0038', 'Número de pedido del ERP')],
        responses: { 200: ok('Pedido', ref('Order')), 404: E404 } } },
      '/orders/{orderNumber}/cancel': { post: { operationId: 'cancelOrder', tags: ['Pedidos'], summary: 'Cancelar un pedido no enviado', parameters: [param('orderNumber', 'ERP-2026-0040', 'Número de pedido del ERP')],
        responses: { 200: ok('Pedido cancelado', ref('Order')), 404: E404, 409: err('Ya enviado o cancelado', { error: 'ORDER_NOT_CANCELLABLE', status: 'Shipped', message: 'Order ERP-2026-0036 has already been shipped' }) } } },
      '/bikes/{frameNumber}': { get: { operationId: 'getBike', tags: ['Bicicletas'], summary: 'Bicicleta por número de cuadro', parameters: [param('frameNumber', 'ZK2026000001', 'Número de cuadro')],
        responses: { 200: ok('Bicicleta', ref('Bike')), 404: E404 } } },
      '/bikes/{frameNumber}/sale': { post: { operationId: 'registerSale', tags: ['Bicicletas'], summary: 'Comunicar la venta de una bici (INT-06)', parameters: [param('frameNumber', 'ZK2026000437', 'Número de cuadro')],
        requestBody: cuerpo({ type: 'object', required: ['saleDate', 'ownerType'], properties: { saleDate: { type: 'string', description: 'AAAA-MM-DD' }, ownerType: { type: 'string', enum: ['Ciclista', 'Empresa'] }, salesforceId: { type: 'string' } } },
          { saleDate: '2027-01-20', ownerType: 'Ciclista', salesforceId: 'a01000000000001AAA' }),
        responses: { 200: ok('Venta registrada', { type: 'object', properties: { frameNumber: { type: 'string' }, status: { type: 'string' }, saleDate: { type: 'string' }, ownerType: { type: 'string' }, previousStatus: { type: 'string' } } }),
          400: err('Datos no válidos', { error: 'VALIDATION_ERROR', field: 'saleDate', message: 'saleDate is required (YYYY-MM-DD)' }), 404: E404,
          409: err('Bici dada de baja', { error: 'BIKE_DECOMMISSIONED', message: 'Bike ZK2024000123 is decommissioned' }) } } },
    },
    schemas: {
      Error: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, field: { type: 'string' } } },
      Stock: { type: 'object', properties: { code: { type: 'string' }, type: { type: 'string' }, name: { type: 'string' }, available: { type: 'integer' }, reserved: { type: 'integer' },
        warehouse: { type: 'string' }, leadTimeDays: { type: 'integer' }, nextDeliveryDate: { type: 'string' }, unitPrice: { type: 'number' }, currency: { type: 'string' },
        compatibleModels: { type: 'array', items: { type: 'string' } }, updatedAt: { type: 'string' } } },
      OrderLine: { type: 'object', properties: { code: { type: 'string' }, name: { type: 'string' }, units: { type: 'integer' }, unitPrice: { type: 'number' } } },
      OrderRequest: { type: 'object', properties: { salesforceId: { type: 'string', description: 'Id del registro de Salesforce (para devolver los cambios de estado)' },
        dealerCode: { type: 'string' }, customerName: { type: 'string' }, fleetId: { type: 'string' }, reference: { type: 'string' },
        lines: { type: 'array', items: { type: 'object', required: ['code', 'units'], properties: { code: { type: 'string' }, units: { type: 'integer' } } } },
        model: { type: 'string', description: 'Alternativa a lines: un solo modelo' }, units: { type: 'integer' } } },
      OrderCreated: { type: 'object', properties: { orderNumber: { type: 'string' }, status: { type: 'string' }, deliveryDate: { type: 'string' }, listTotal: { type: 'number' },
        currency: { type: 'string' }, lines: { type: 'array', items: ref('OrderLine') } } },
      Order: { type: 'object', properties: { orderNumber: { type: 'string' }, status: { type: 'string' }, statusLabel: { type: 'string' }, orderDate: { type: 'string' },
        deliveryDate: { type: 'string' }, customer: { type: 'string' }, dealerCode: { type: 'string' }, salesforceId: { type: 'string' }, reference: { type: 'string' },
        listTotal: { type: 'number' }, currency: { type: 'string' }, lines: { type: 'array', items: ref('OrderLine') }, updatedAt: { type: 'string' } } },
      Bike: { type: 'object', properties: { frameNumber: { type: 'string' }, model: { type: 'string' }, dealerCode: { type: 'string' }, status: { type: 'string' },
        saleDate: { type: 'string' }, ownerType: { type: 'string' }, batteryHealth: { type: 'integer' }, lastReading: { type: 'string' } } },
    },
  };
}

function txartela() {
  const E404 = err('No existe', { error: 'NO_ENCONTRADO' });
  const E400 = err('Falta un campo o el formato no es correcto', { error: 'CAMPO_OBLIGATORIO', campo: 'codigoTipo' });
  const E409 = err('Mensaje repetido (idMensaje) o estado no válido', { error: 'DUPLICADO' });
  const ent = { codigoEntrada: 'MF27-B6AQJW', codigoTipo: 'MF27-VIP', fase: 1, precio: 320, fechaCompra: '2026-10-10T12:00:00+02:00', estado: 'Válida', nombreTitular: 'Gorka Goikoetxea Gil',
    idPulsera: 'PUL-011787', codigoCampana: 'PREVENTA-FANS', canal: 'Web', comprador: { idComprador: 'CMP-00390', email: 'nombre.apellido@correo.example', nombre: 'Gorka', apellidos: 'Goikoetxea Gil', codigoPostal: '48001', idioma: 'es' } };
  return {
    info: { title: 'Txartela · sistemas externos', version: '1.0.0', description: 'Venta web, pulseras cashless, pasarela de pago y festivales de Txartela (simulados). Errores y convenciones del contrato de integración v0. Todos los datos son ficticios.' },
    paths: {
      '/festivales': { get: { operationId: 'listarFestivales', tags: ['Festivales'], summary: 'Festivales', responses: { 200: ok('Lista', { type: 'array', items: ref('Festival') }) } } },
      '/festivales/{codigoFestival}': {
        get: { operationId: 'leerFestival', tags: ['Festivales'], summary: 'Festival con sus tipos de entrada y cupos', parameters: [param('codigoFestival', 'FES-001', 'Código del festival')], responses: { 200: ok('Festival', ref('Festival')), 404: E404 } },
        put: { operationId: 'actualizarFestival', tags: ['Festivales'], summary: 'Actualizar evento, tipos de entrada y cupos', parameters: [param('codigoFestival', 'FES-001', 'Código del festival')],
          requestBody: cuerpo(ref('FestivalCambio'), { version: '0', idMensaje: '8f1c0d0e-5c1b-4a7e-9a51-3d2f4c7e1a10', nombre: 'Marea Fest 2027', dias: ['2027-07-09', '2027-07-10', '2027-07-11'], aforoDiario: 20000,
            tiposEntrada: [{ codigoTipo: 'MF27-ABONO', nombre: 'Abono 3 días', fase: 1, precio: 135, cupo: 4000 }] }),
          responses: { 200: ok('Aplicado', ref('Resultado'), { resultado: 'OK' }), 400: E400, 404: E404, 409: E409 } },
      },
      '/entradas': {
        get: { operationId: 'buscarEntradas', tags: ['Entradas'], summary: 'Entradas de un comprador (por email) o de una pulsera', parameters: [query('email', 'julen.dominguez@correo.example', 'Email del comprador'), query('idPulsera', 'PUL-011787', 'Pulsera')],
          responses: { 200: ok('Lista', { type: 'object', properties: { total: { type: 'integer' }, entradas: { type: 'array', items: ref('Entrada') } } }), 400: E400 } },
        post: { operationId: 'emitirEntrada', tags: ['Entradas'], summary: 'Emitir una entrada (por ejemplo, del cupo de la promotora)',
          requestBody: cuerpo(ref('EntradaNueva'), { version: '0', idMensaje: '5b0a2c7e-1f7d-4f0e-8a77-2b7c9d1e0a11', codigoTipo: 'MF27-RESERVA', nombreTitular: 'Invitado Prensa', comprador: { email: 'prensa@mareafest.example', nombre: 'Prensa' }, codigoCampana: 'PRENSA' }),
          responses: { 201: ok('Emitida', ref('Entrada'), ent), 400: E400, 404: E404, 409: err('Cupo agotado o idMensaje repetido', { error: 'CUPO_AGOTADO', codigoTipo: 'MF27-VIP', fase: 1 }) } },
      },
      '/entradas/{codigoEntrada}': { get: { operationId: 'leerEntrada', tags: ['Entradas'], summary: 'Una entrada', parameters: [param('codigoEntrada', 'MF27-B6AQJW', 'Código de la entrada')], responses: { 200: ok('Entrada', ref('Entrada'), ent), 404: E404 } } },
      '/entradas/{codigoEntrada}/titular': { put: { operationId: 'cambiarTitular', tags: ['Entradas'], summary: 'Cambio de titular', parameters: [param('codigoEntrada', 'MF27-B6AQJW', 'Código de la entrada')],
        requestBody: cuerpo({ type: 'object', required: ['nombreTitular'], properties: { version: { type: 'string' }, idMensaje: { type: 'string' }, nombreTitular: { type: 'string' } } }, { version: '0', idMensaje: 'c3d9e0aa-0b8e-4c55-9f0e-6a1d2e3f4a5b', nombreTitular: 'Ane Etxeberria Ruiz' }),
        responses: { 200: ok('Entrada actualizada', ref('Entrada')), 400: E400, 404: E404, 409: E409 } } },
      '/entradas/{codigoEntrada}/anular': { post: { operationId: 'anularEntrada', tags: ['Entradas'], summary: 'Anular una entrada (bloquea su pulsera)', parameters: [param('codigoEntrada', 'MF27-B6AQJW', 'Código de la entrada')],
        requestBody: { required: false, content: { 'application/json': { schema: { type: 'object', properties: { idMensaje: { type: 'string' }, motivo: { type: 'string' } } } } } },
        responses: { 200: ok('Anulada', ref('Resultado')), 404: E404, 409: E409 } } },
      '/entradas/{codigoEntrada}/reembolso': { post: { operationId: 'reembolsarEntrada', tags: ['Entradas'], summary: 'Reembolsar una entrada (INT-04)', parameters: [param('codigoEntrada', 'MF27-B6AQJW', 'Código de la entrada')],
        requestBody: { required: false, content: { 'application/json': { schema: { type: 'object', properties: { idMensaje: { type: 'string' }, porcentajeReembolso: { type: 'number' }, motivo: { type: 'string' } } }, example: { porcentajeReembolso: 30, motivo: 'Tormenta' } } } },
        responses: { 200: ok('Reembolsada', ref('Resultado'), { resultado: 'OK', codigoEntrada: 'MF27-B6AQJW', estado: 'Reembolsada', importeReembolsado: 96, referenciaPasarela: 'PSR-1234567890' }), 404: E404, 409: E409 } } },
      '/pulseras/{idPulsera}': { get: { operationId: 'leerPulsera', tags: ['Pulseras'], summary: 'Pulsera: estado, saldo y últimas recargas', parameters: [param('idPulsera', 'PUL-011787', 'Pulsera')], responses: { 200: ok('Pulsera', ref('Pulsera')), 404: E404 } } },
      '/pulseras/{idPulsera}/bloquear': { post: { operationId: 'bloquearPulsera', tags: ['Pulseras'], summary: 'Bloquear (pérdida o robo)', parameters: [param('idPulsera', 'PUL-011787', 'Pulsera')], responses: { 200: ok('Bloqueada', ref('Resultado')), 404: E404 } } },
      '/pulseras/{idPulsera}/desbloquear': { post: { operationId: 'desbloquearPulsera', tags: ['Pulseras'], summary: 'Desbloquear', parameters: [param('idPulsera', 'PUL-011787', 'Pulsera')], responses: { 200: ok('Activa', ref('Resultado')), 404: E404, 409: E409 } } },
      '/pulseras/{idPulsera}/recargas': { post: { operationId: 'recargarPulsera', tags: ['Pulseras'], summary: 'Recargar saldo (pasa por la pasarela)', parameters: [param('idPulsera', 'PUL-011787', 'Pulsera')],
        requestBody: cuerpo({ type: 'object', required: ['importe'], properties: { idMensaje: { type: 'string' }, importe: { type: 'number' }, canal: { type: 'string' }, tarjeta: { type: 'string', description: 'Terminada en 0002: denegada; en 9995: sin fondos' } } }, { importe: 20, canal: 'Portal', tarjeta: '4242424242424242' }),
        responses: { 201: ok('Recarga confirmada', ref('Recarga')), 402: err('Pago denegado', { error: 'PAGO_DENEGADO', motivo: 'Fondos insuficientes' }), 404: E404, 409: err('Pulsera bloqueada', { error: 'PULSERA_BLOQUEADA' }) } } },
      '/pulseras/{idPulsera}/devolucion': { post: { operationId: 'devolverSaldo', tags: ['Pulseras'], summary: 'Devolver el saldo (después del festival)', parameters: [param('idPulsera', 'PUL-011787', 'Pulsera')],
        responses: { 200: ok('Devuelto', ref('Resultado'), { resultado: 'OK', idPulsera: 'PUL-011787', importeDevuelto: 50, referenciaPasarela: 'PSR-1234567890', saldo: 0 }), 404: E404, 409: err('Sin saldo', { error: 'SIN_SALDO' }) } } },
      '/pagos': { post: { operationId: 'cobrar', tags: ['Pasarela de pago'], summary: 'Autorizar un pago (PAG-01)',
        requestBody: cuerpo({ type: 'object', required: ['importe', 'concepto', 'referenciaOrigen'], properties: { idMensaje: { type: 'string' }, importe: { type: 'number' }, concepto: { type: 'string' }, referenciaOrigen: { type: 'string' }, tarjeta: { type: 'string' } } },
          { importe: 155, concepto: 'Abono 3 días · fase 2', referenciaOrigen: 'PED-000123', tarjeta: '4242424242424242' }),
        responses: { 201: ok('Autorizado', ref('Pago')), 400: E400, 402: err('Pago denegado', { error: 'PAGO_DENEGADO', referencia: 'PSR-1234567890', motivo: 'Tarjeta rechazada por el banco' }) } } },
      '/pagos/{referencia}': { get: { operationId: 'leerPago', tags: ['Pasarela de pago'], summary: 'Consultar un pago', parameters: [param('referencia', 'PSR-6324216636', 'Referencia de la pasarela')], responses: { 200: ok('Pago', ref('Pago')), 404: E404 } } },
      '/pagos/{referencia}/devolucion': { post: { operationId: 'devolverPago', tags: ['Pasarela de pago'], summary: 'Devolver un pago (total o parcial)', parameters: [param('referencia', 'PSR-6324216636', 'Referencia de la pasarela')],
        requestBody: { required: false, content: { 'application/json': { schema: { type: 'object', properties: { idMensaje: { type: 'string' }, importe: { type: 'number' } } }, example: { importe: 10 } } } },
        responses: { 200: ok('Devuelto', ref('Pago')), 404: E404, 409: E409 } } },
    },
    schemas: {
      Error: { type: 'object', properties: { error: { type: 'string' }, campo: { type: 'string' }, detalle: { type: 'string' } } },
      Resultado: { type: 'object', properties: { resultado: { type: 'string' } }, additionalProperties: true },
      Festival: { type: 'object', properties: { codigoFestival: { type: 'string' }, nombre: { type: 'string' }, ciudad: { type: 'string' }, fechaInicio: { type: 'string' }, fechaFin: { type: 'string' },
        aforoDiario: { type: 'integer' }, estado: { type: 'string' }, tiposEntrada: { type: 'array', items: ref('TipoEntrada') } } },
      TipoEntrada: { type: 'object', properties: { codigoTipo: { type: 'string' }, nombre: { type: 'string' }, fase: { type: 'integer' }, precio: { type: 'number' }, cupo: { type: 'integer' }, vendidas: { type: 'integer' } } },
      FestivalCambio: { type: 'object', properties: { version: { type: 'string' }, idMensaje: { type: 'string' }, nombre: { type: 'string' }, dias: { type: 'array', items: { type: 'string' } },
        aforoDiario: { type: 'integer' }, tiposEntrada: { type: 'array', items: ref('TipoEntrada') } } },
      Comprador: { type: 'object', properties: { idComprador: { type: 'string' }, email: { type: 'string' }, nombre: { type: 'string' }, apellidos: { type: 'string' }, codigoPostal: { type: 'string' }, idioma: { type: 'string' }, comparteDatos: { type: 'boolean' } } },
      Entrada: { type: 'object', properties: { codigoEntrada: { type: 'string' }, codigoTipo: { type: 'string' }, fase: { type: 'integer' }, precio: { type: 'number' }, fechaCompra: { type: 'string' },
        estado: { type: 'string' }, nombreTitular: { type: 'string' }, idPulsera: { type: 'string' }, codigoCampana: { type: 'string' }, canal: { type: 'string' }, comprador: ref('Comprador') } },
      EntradaNueva: { type: 'object', required: ['codigoTipo', 'comprador'], properties: { version: { type: 'string' }, idMensaje: { type: 'string' }, codigoTipo: { type: 'string' }, fase: { type: 'integer' },
        precio: { type: 'number' }, nombreTitular: { type: 'string' }, codigoCampana: { type: 'string' }, canal: { type: 'string' }, comprador: ref('Comprador') } },
      Recarga: { type: 'object', properties: { idRecarga: { type: 'string' }, idPulsera: { type: 'string' }, importe: { type: 'number' }, fechaHora: { type: 'string' }, canal: { type: 'string' },
        estadoPago: { type: 'string' }, referenciaPasarela: { type: 'string' }, saldo: { type: 'number' } } },
      Pulsera: { type: 'object', properties: { idPulsera: { type: 'string' }, codigoEntrada: { type: 'string' }, estado: { type: 'string' }, saldo: { type: 'number' }, recargas: { type: 'array', items: ref('Recarga') } } },
      Pago: { type: 'object', properties: { referencia: { type: 'string' }, estado: { type: 'string' }, importe: { type: 'number' }, concepto: { type: 'string' }, referenciaOrigen: { type: 'string' }, fecha: { type: 'string' }, devuelto: { type: 'number' } } },
    },
  };
}

export function especificacion(proyecto, origen, cfg) {
  const d = proyecto === 'ziklo' ? ziklo() : txartela();
  const s = seguridad(cfg, origen);
  return {
    openapi: '3.0.3',
    info: d.info,
    servers: [{ url: `${origen}/api/${proyecto}` }],
    security: s.uso,
    paths: d.paths,
    components: { schemas: d.schemas, securitySchemes: s.esquemas },
  };
}
