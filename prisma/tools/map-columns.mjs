// Generates prisma/schema.prisma from prisma/schema.src.prisma, adding
// @map("snake_case") to every camelCase scalar field so PostgreSQL columns
// follow snake_case naming while TypeScript keeps camelCase.
// Usage: node prisma/tools/map-columns.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'schema.src.prisma'), 'utf8');

const scalars = new Set(['String', 'Int', 'BigInt', 'Float', 'Decimal', 'Boolean', 'DateTime', 'Json', 'Bytes']);
const enums = new Set([...src.matchAll(/^enum\s+(\w+)/gm)].map((m) => m[1]));
const snake = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

let inModel = false;
const out = src.split('\n').map((line) => {
  if (/^model\s+\w+\s*\{/.test(line)) { inModel = true; return line; }
  if (inModel && /^\}/.test(line)) { inModel = false; return line; }
  if (!inModel) return line;
  const m = line.match(/^(\s+)(\w+)(\s+)(\w+)(\[\])?(\?)?(.*)$/);
  if (!m) return line;
  const [, , name, , type, , , rest] = m;
  if (name.startsWith('@@')) return line;
  if (!(scalars.has(type) || enums.has(type))) return line;
  if (!/[A-Z]/.test(name) || rest.includes('@map(')) return line;
  // insert @map before a trailing comment if present
  const idx = line.indexOf('//');
  const body = idx >= 0 ? line.slice(0, idx).trimEnd() : line.trimEnd();
  const comment = idx >= 0 ? ' ' + line.slice(idx) : '';
  return `${body} @map("${snake(name)}")${comment}`;
});

const header = '// AUTO-GENERATED from schema.src.prisma by prisma/tools/map-columns.mjs - do not edit directly.\n';
writeFileSync(join(here, '..', 'schema.prisma'), header + out.join('\n'));
console.log('schema.prisma written');
