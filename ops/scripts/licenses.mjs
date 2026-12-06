import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readJson = (path) => JSON.parse(readFileSync(new URL('../../' + path, import.meta.url), 'utf8'));
const manifest = readJson('package.json');
const lockfile = readJson('package-lock.json');
const sbom = readJson('docs/evidence/sbom-local.cdx.json');
const name = '@electric-sql/pglite';
const version = '0.4.3';
const license = 'Apache-2.0';
for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
  assert.deepEqual(manifest[field] ?? {}, {}, 'Actualizar revisión de licencias para ' + field);
}
assert.deepEqual(manifest.devDependencies, { [name]: version });
const path = 'node_modules/' + name;
assert.deepEqual(Object.keys(lockfile.packages), ['', path]);
const root = lockfile.packages[''];
assert.equal(root.name, manifest.name);
assert.equal(root.version, manifest.version);
assert.deepEqual(root.engines, manifest.engines);
assert.deepEqual(root.devDependencies, manifest.devDependencies);
assert.equal(lockfile.packages[path].license, license);
assert.equal(lockfile.packages[path].version, version);
assert.equal(lockfile.packages[path].dev, true);
assert.equal(sbom.metadata.component.name, manifest.name);
assert.equal(sbom.metadata.component.version, manifest.version);
assert.equal(sbom.components.length, 1);
const [component] = sbom.components;
assert.equal(component.name, name);
assert.equal(component.version, version);
assert.equal(component.licenses[0].license.id, license);
console.log('SBOM y lockfile coinciden. PGlite 0.4.3 es la única dependencia de desarrollo.');
