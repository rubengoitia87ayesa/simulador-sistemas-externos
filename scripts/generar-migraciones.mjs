// Genera src/migraciones.js a partir de migrations/*.sql.
// El Worker aplica esas migraciones solo, la primera vez que arranca (no hace falta «wrangler d1 migrations apply»).
// Uso: node scripts/generar-migraciones.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(raiz, 'migrations');
const lista = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => {
  const texto = fs.readFileSync(path.join(dir, f), 'utf8');
  const sentencias = texto.split(/;\s*\n/)
    .map((s) => s.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').trim())
    .filter(Boolean);
  return { nombre: f.replace(/\.sql$/, ''), sentencias };
});
const salida = '// Generado por scripts/generar-migraciones.mjs a partir de migrations/*.sql. No lo edites a mano.\n'
  + 'export const MIGRACIONES = ' + JSON.stringify(lista) + ';\n';
fs.writeFileSync(path.join(raiz, 'src', 'migraciones.js'), salida);
console.log(lista.map((m) => `${m.nombre}: ${m.sentencias.length} sentencias`).join('\n'));
