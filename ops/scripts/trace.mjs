import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const file = (path) => new URL('../../' + path, import.meta.url);
const master = readFileSync(file('docs/master.md'));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sourceHash = sha256(master);
assert.equal(sourceHash, '820f659f0be9f1b3b61f9344482c6996add0e0bf64994c14443a6f76d6f9062b');
const stage5 = master.subarray(master.indexOf(Buffer.from('# Insignia ERP — Etapa 5')));
const stage5Hash = sha256(stage5);
assert.equal(stage5Hash, 'cfe95b13dc27df08fd0e656e41b257223c7b444b1ede5ae1d3dd168843f7f4d2');

const source = master.toString('utf8');
const section = (start, end) => {
  const from = source.indexOf('\n' + start);
  const to = source.indexOf('\n' + end, from + start.length + 1);
  assert.ok(from >= 0 && to > from, start);
  return source.slice(from + 1, to);
};
const rows = (contents, pattern) => contents.split('\n').filter((line) => pattern.test(line))
  .map((line) => line.slice(1, -1).split('|').map((cell) => cell.trim()));

const matrix = rows(section('## 10. Matriz de ejecución', '## 11. Registro de decisiones'), /^\| (?:RF|RNF)-\d{3} \|/);
const ids = (prefix, count) => Array.from({ length: count }, (_, i) => prefix + '-' + String(i + 1).padStart(3, '0'));
assert.deepEqual(matrix.map(([id]) => id), [...ids('RF', 340), ...ids('RNF', 50)]);
const requirements = new Map(matrix.map((row) => [row[0], row]));
const candidate = new Set(matrix.filter((row) => row[3] === 'A propuesta').map(([id]) => id));
assert.equal(candidate.size, 256);
for (const [id, , , , , criterion] of matrix) {
  assert.match(criterion, /^CA-[A-Z]+-\d{3} \/ CP-/);
  assert.equal(criterion.split(' / ')[1], 'CP-' + id);
}

const inherited = rows(section('### 11.1 Las 116 relaciones', '### 11.2 Nuevas fronteras'), /^\| DEP-/);
assert.equal(inherited.length, 116);
const revised = rows(section('### 3.1 Registro de las 104', '### 3.2 Control de cierre'), /^\| (?:DEP-|N[56] )/);
assert.equal(revised.length, 105);
const edges = new Map();
for (const [reference, origin, destination, classification, detail] of inherited) {
  edges.set(origin + '→' + destination, { reference, origin, destination, classification, detail });
}
for (const [reference, origin, destination, classification, status, detail, criteria] of revised) {
  assert.equal(status === 'Frontera', candidate.has(origin) && !candidate.has(destination));
  assert.equal(criteria, [origin, destination].map((id) => requirements.get(id)[5].split(' / ')[0]).join(' / '));
  edges.set(origin + '→' + destination, { reference, origin, destination, classification, detail, criteria });
}
const boundaries = [...edges.values()].filter(({ origin, destination }) => candidate.has(origin) && !candidate.has(destination));
const totals = { C: 0, R: 0, O: 0, F: 0 };
const checks = {
  C: 'Ejecutar CA del origen con destino OFF y verificar contrato mínimo.',
  R: 'Conservar el hecho del origen y probar el consumidor cuando se habilite.',
  O: 'Ejecutar CA del origen con destino OFF y verificar independencia.',
  F: 'Comprobar ausencia de llamada externa con destino OFF.',
};
for (const edge of boundaries) {
  assert.ok(Object.hasOwn(totals, edge.classification));
  totals[edge.classification]++;
}
assert.deepEqual(totals, { C: 40, R: 31, O: 20, F: 5 });

const hard = [...edges.values()].filter(({ classification }) => classification === 'D');
const dependencyGraph = new Map();
for (const { origin, destination } of hard) {
  assert.ok(requirements.has(origin) && requirements.has(destination));
  assert.ok(!candidate.has(origin) || candidate.has(destination));
  const dependencies = dependencyGraph.get(origin) ?? [];
  dependencies.push(destination);
  dependencyGraph.set(origin, dependencies);
}
const visiting = new Set();
const visited = new Set();
function visit(id) {
  assert.ok(!visiting.has(id), 'Ciclo de dependencias duras en ' + id);
  if (visited.has(id)) return;
  visiting.add(id);
  for (const dependency of dependencyGraph.get(id) ?? []) visit(dependency);
  visiting.delete(id);
  visited.add(id);
}
for (const id of dependencyGraph.keys()) visit(id);

const render = (path, content) => {
  if (process.argv.includes('--generate')) writeFileSync(file(path), content);
  else assert.equal(readFileSync(file(path), 'utf8'), content, path);
};
const lines = source.split('\n');
const annexLine = lines.findIndex((line) => line.startsWith('## Anexo íntegro — Documento maestro etapa 5'));
assert.ok(annexLine > 0);
const headingIndex = lines.flatMap((line, index) => {
  if (line.startsWith('## Anexo íntegro — Documento maestro etapa 5')) {
    return [`- Línea ${index + 1} · Anexo íntegro E5`];
  }
  if (index >= annexLine || !line.startsWith('## ')) return [];
  return [`- Línea ${index + 1} · ${line.slice(3)}`];
});
render('docs/index.md', [
  '# Índice del maestro aprobado', '', '[Abrir maestro](master.md)', '', 'SHA-256 del maestro E6: `' + sourceHash + '`.',
  'SHA-256 del anexo E5: `' + stage5Hash + '`.', '', ...headingIndex, '',
  '- [Matriz de estados](trace/estados.tsv)', '- [Fronteras del MVP candidato](trace/fronteras.tsv)',
  '- [Grafo de dependencias duras](trace/dependencias-duras.tsv)', '',
].join('\n'));

const tsv = (path, header, records) => render(path, [header, ...records].map((row) => row.join('\t')).join('\n') + '\n');
tsv('docs/trace/estados.tsv', ['ID', 'Prioridad', 'Fase original', 'Fase candidata', 'Paquete', 'CA / CP', 'UI', 'RN', 'Entidad/contrato', 'Viabilidad E3', 'Implementación', 'Evidencia'],
  matrix.map((row) => [...row, 'PENDIENTE', 'SIN EJECUTAR']));
tsv('docs/trace/fronteras.tsv', ['Ref', 'Origen', 'Destino', 'Clase', 'CA', 'Tratamiento', 'Verificación', 'Estado'],
  boundaries.map((edge) => [edge.reference, edge.origin, edge.destination, edge.classification, edge.criteria, edge.detail, checks[edge.classification], 'PENDIENTE']));
tsv('docs/trace/dependencias-duras.tsv', ['Ref', 'Origen', 'Destino', 'Ambos en A', 'Contrato o decisión'],
  hard.map((edge) => [edge.reference, edge.origin, edge.destination, candidate.has(edge.origin) && candidate.has(edge.destination) ? 'Sí' : 'No', edge.detail]));

console.log(`390 requisitos, ${candidate.size} RF de A, ${boundaries.length} fronteras (40 C, 31 R, 20 O y 5 F), ${hard.length} aristas D sin ciclos ni salidas de A. Maestro y anexo E5 verificados.`);
