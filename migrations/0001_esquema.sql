-- Generado a partir de los CSV ficticios del curso. Todos los datos son inventados.

-- Configuración, registro de llamadas, envíos a Salesforce y rutas simuladas
CREATE TABLE IF NOT EXISTS config (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS registro (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha TEXT NOT NULL,
  sentido TEXT NOT NULL,
  proyecto TEXT NOT NULL,
  metodo TEXT, url TEXT, estado INTEGER, ok INTEGER NOT NULL DEFAULT 0, duracion INTEGER,
  cab_peticion TEXT, cuerpo_peticion TEXT, cuerpo_respuesta TEXT,
  error TEXT, flujo TEXT, mensajes TEXT, origen TEXT, simulado TEXT, peticion TEXT);
CREATE INDEX IF NOT EXISTS registro_fecha ON registro(fecha);

CREATE TABLE IF NOT EXISTS mensajes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  proyecto TEXT NOT NULL, flujo TEXT NOT NULL, clave TEXT, resumen TEXT, datos TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente',
  intentos INTEGER NOT NULL DEFAULT 0,
  creado TEXT NOT NULL, actualizado TEXT, enviado TEXT,
  ultimo_error TEXT, sf_id TEXT, registro_id INTEGER);
CREATE INDEX IF NOT EXISTS mensajes_estado ON mensajes(proyecto, estado, id);

CREATE TABLE IF NOT EXISTS flujos (
  codigo TEXT PRIMARY KEY, proyecto TEXT NOT NULL, orden INTEGER, nombre TEXT, descripcion TEXT,
  activo INTEGER NOT NULL DEFAULT 1, envio TEXT NOT NULL DEFAULT 'manual', mecanismo TEXT NOT NULL,
  objeto TEXT, campo_ext TEXT, clave TEXT, metodo TEXT, plantilla TEXT, lote INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS idempotencia (clave TEXT PRIMARY KEY, fecha TEXT, estado INTEGER, respuesta TEXT);

CREATE TABLE IF NOT EXISTS rutas (
  id INTEGER PRIMARY KEY AUTOINCREMENT, proyecto TEXT NOT NULL, activo INTEGER NOT NULL DEFAULT 1,
  metodo TEXT NOT NULL, patron TEXT NOT NULL, estado INTEGER NOT NULL DEFAULT 200, respuesta TEXT,
  obligatorios TEXT, duplicados INTEGER NOT NULL DEFAULT 0, descripcion TEXT, creado TEXT);

-- Ziklo: ERP y telemetría
CREATE TABLE IF NOT EXISTS z_modelos (codigo TEXT PRIMARY KEY, gama TEXT, nombre TEXT, anio INTEGER, pvp REAL,
  autonomia_km INTEGER, bateria_wh INTEGER, peso_kg REAL, a_la_venta INTEGER);
CREATE TABLE IF NOT EXISTS z_stock (codigo TEXT PRIMARY KEY, tipo TEXT NOT NULL, nombre TEXT, disponible INTEGER NOT NULL DEFAULT 0,
  reservado INTEGER NOT NULL DEFAULT 0, almacen TEXT, plazo_dias INTEGER, precio REAL, compatibles TEXT, actualizado TEXT);
CREATE TABLE IF NOT EXISTS z_distribuidores (codigo TEXT PRIMARY KEY, nombre TEXT, cif TEXT, direccion TEXT, cp TEXT, ciudad TEXT,
  pais TEXT, zona TEXT, comercial TEXT, email TEXT, bicis_12m INTEGER);
CREATE TABLE IF NOT EXISTS z_bicicletas (cuadro TEXT PRIMARY KEY, modelo TEXT, distribuidor TEXT, estado TEXT, fecha_venta TEXT,
  propietario TEXT, salud_bateria INTEGER, ultima_lectura TEXT);
CREATE TABLE IF NOT EXISTS z_pedidos (id INTEGER PRIMARY KEY AUTOINCREMENT, numero TEXT UNIQUE, fecha TEXT, cliente TEXT,
  distribuidor TEXT, salesforce_id TEXT, referencia TEXT, estado TEXT, fecha_entrega TEXT, importe REAL, lineas TEXT,
  origen TEXT, actualizado TEXT);

-- Txartela: venta web, pulseras, pasarela de pago y tornos
CREATE TABLE IF NOT EXISTS t_festivales (codigo TEXT PRIMARY KEY, nombre TEXT, ciudad TEXT, fecha_inicio TEXT, fecha_fin TEXT,
  aforo_diario INTEGER, estado TEXT, comision REAL, fase_oportunidad TEXT, responsable TEXT, actualizado TEXT);
CREATE TABLE IF NOT EXISTS t_tipos (codigo TEXT NOT NULL, fase INTEGER NOT NULL, festival TEXT, nombre TEXT, dias TEXT,
  precio REAL, cupo INTEGER, venta_desde TEXT, venta_hasta TEXT, canal TEXT, PRIMARY KEY (codigo, fase));
CREATE TABLE IF NOT EXISTS t_compradores (id TEXT PRIMARY KEY, nombre TEXT, apellidos TEXT, email TEXT, cp TEXT, provincia TEXT,
  pais TEXT, idioma TEXT, comparte INTEGER, fecha_alta TEXT, compras INTEGER);
CREATE TABLE IF NOT EXISTS t_entradas (codigo TEXT PRIMARY KEY, comprador TEXT, tipo TEXT, fase INTEGER, precio REAL,
  fecha_compra TEXT, estado TEXT, titular TEXT, pulsera TEXT, campana TEXT, canal TEXT, actualizado TEXT);
CREATE INDEX IF NOT EXISTS t_entradas_pulsera ON t_entradas(pulsera);
CREATE INDEX IF NOT EXISTS t_entradas_tipo ON t_entradas(tipo, fase);
CREATE INDEX IF NOT EXISTS t_entradas_comprador ON t_entradas(comprador);
CREATE TABLE IF NOT EXISTS t_pulseras (id TEXT PRIMARY KEY, entrada TEXT, estado TEXT, saldo REAL NOT NULL DEFAULT 0, actualizado TEXT);
CREATE TABLE IF NOT EXISTS t_recargas (id TEXT PRIMARY KEY, pulsera TEXT, importe REAL, fecha_hora TEXT, canal TEXT,
  estado_pago TEXT, referencia TEXT);
CREATE INDEX IF NOT EXISTS t_recargas_pulsera ON t_recargas(pulsera);
CREATE TABLE IF NOT EXISTS t_pagos (referencia TEXT PRIMARY KEY, fecha TEXT, importe REAL, concepto TEXT, referencia_origen TEXT,
  estado TEXT, motivo TEXT, devuelto REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS t_accesos_pool (n INTEGER PRIMARY KEY, id TEXT, pulsera TEXT, puerta TEXT, sentido TEXT, fecha_hora TEXT);
