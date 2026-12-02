// Crea las tablas y carga los datos ficticios la primera vez, y aplica las migraciones nuevas al actualizar.
// Así basta con «wrangler deploy»: no hace falta ejecutar «wrangler d1 migrations apply».
import { MIGRACIONES } from './migraciones.js';

export const ULTIMA_MIGRACION = MIGRACIONES[MIGRACIONES.length - 1].nombre;

export async function migrar(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS _migraciones (nombre TEXT PRIMARY KEY, fecha TEXT)').run();
  const hechas = new Set((await env.DB.prepare('SELECT nombre FROM _migraciones').all()).results.map((r) => r.nombre));
  // Si alguien aplicó las migraciones con wrangler, también cuentan.
  try {
    const { results } = await env.DB.prepare('SELECT name FROM d1_migrations').all();
    results.forEach((r) => hechas.add(String(r.name).replace(/\.sql$/, '')));
  } catch { /* la tabla de wrangler no existe: normal */ }
  const aplicadas = [];
  for (const m of MIGRACIONES) {
    if (hechas.has(m.nombre)) continue;
    // Cada migración, en una sola transacción (un batch cuenta como una consulta en el plan gratuito).
    await env.DB.batch([
      ...m.sentencias.map((s) => env.DB.prepare(s)),
      env.DB.prepare('INSERT OR IGNORE INTO _migraciones (nombre, fecha) VALUES (?, ?)').bind(m.nombre, new Date().toISOString()),
    ]);
    aplicadas.push(m.nombre);
  }
  return aplicadas;
}
