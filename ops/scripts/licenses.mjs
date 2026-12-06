import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readJson = (path) => JSON.parse(readFileSync(new URL('../../' + path, import.meta.url), 'utf8'));
const manifest = readJson('package.json');
const lockfile = readJson('package-lock.json');
const sbom = readJson('docs/evidence/sbom-local.cdx.json');
const root = lockfile.packages[''];
const licenses = new Set(['Apache-2.0', 'BSD-3-Clause', 'ISC', 'MIT']);

for (const field of ['name', 'version', 'engines', 'dependencies', 'devDependencies']) {
  assert.deepEqual(root[field], manifest[field]);
}
assert.equal(sbom.metadata.component.name, manifest.name);
assert.equal(sbom.metadata.component.version, manifest.version);
const dependencies = Object.entries(lockfile.packages).filter(([path]) => path);
const expected = dependencies.map(([path, pkg]) => {
  assert.ok(licenses.has(pkg.license), 'Revisar licencia de ' + path);
  assert.ok(pkg.integrity && pkg.resolved?.startsWith('https://registry.npmjs.org/'), 'Revisar origen de ' + path);
  return [path.split('node_modules/').at(-1), pkg.version, pkg.license].join('|');
}).sort();
const actual = sbom.components.map((pkg) => [pkg.name, pkg.version, pkg.licenses?.[0]?.license?.id].join('|')).sort();
assert.deepEqual(actual, expected);
console.log(`SBOM y lockfile coinciden. ${dependencies.length} entradas con licencia identificada.`);
