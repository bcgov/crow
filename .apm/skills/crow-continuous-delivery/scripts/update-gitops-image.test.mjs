import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { existsSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  ENVIRONMENT_FILES, LIMITS, validateRequest, validateRun, selectArtifact,
  crc32, extractManifestZip, parseManifest, promotionBranch, planPromotion,
  githubClient, downloadManifest, publishBranch, validateEnvironment,
} from './update-gitops-image.mjs';

const packagedSchema = new URL('../resources/openshift/chart/values.schema.json', import.meta.url);
const schema = JSON.parse(readFileSync(existsSync(packagedSchema)
  ? packagedSchema : new URL('../chart/values.schema.json', import.meta.url), 'utf8'));
const source = 'a'.repeat(40), base = 'b'.repeat(40);
const digest = `sha256:${'c'.repeat(64)}`, previous = `sha256:${'d'.repeat(64)}`;
function request() {
  return {
    repository: 'synthetic/example', repositoryId: '10', workflowId: '20',
    ciBranch: 'main', imageRepository: 'registry.example.invalid/synthetic/web',
    environment: 'development', buildRunId: '30', sourceRevision: source, imageDigest: digest,
    promotionRunId: '40', promotionAttempt: '1', defaultBranch: 'main', event: 'workflow_dispatch',
    ref: 'refs/heads/main', workflowRef: 'synthetic/example/.github/workflows/promote-cd.yml@refs/heads/main',
    sourceCommit: base, dispatchSha: base,
  };
}
function run() {
  return {
    id: 30, status: 'completed', conclusion: 'success', workflow_id: 20,
    repository: { full_name: 'synthetic/example', id: 10 },
    head_repository: { full_name: 'synthetic/example', id: 10 },
    head_branch: 'main', event: 'push', head_sha: source,
  };
}
function manifest() {
  return { schemaVersion: 1, buildRunId: '30', sourceRevision: source,
    image: { repository: request().imageRepository, digest } };
}
function current() {
  return JSON.stringify({ image: { repository: request().imageRepository, digest: previous } });
}
function artifact() {
  return { id: 50, name: 'release-manifest', expired: false, expires_at: '2100-01-01T00:00:00Z',
    size_in_bytes: 512, workflow_run: { id: 30, repository_id: 10, head_repository_id: 10,
      head_branch: 'main', head_sha: source } };
}
const listing = a => ({ total_count: a.length, artifacts: a });

// Original tiny ZIP fixture builder. Only creates in-memory synthetic data.
function zip(content, { filename = 'release-manifest.json', method = 8, descriptor = false, mode = 0x8000 } = {}) {
  const raw = Buffer.from(content), name = Buffer.from(filename);
  const compressed = method === 8 ? deflateRawSync(raw) : raw;
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(descriptor ? 8 : 0, 6);
  local.writeUInt16LE(method, 8);
  if (!descriptor) {
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
  }
  local.writeUInt16LE(name.length, 26);
  const tail = Buffer.alloc(descriptor ? 16 : 0);
  if (descriptor) {
    tail.writeUInt32LE(0x08074b50);
    tail.writeUInt32LE(crc32(raw), 4);
    tail.writeUInt32LE(compressed.length, 8);
    tail.writeUInt32LE(raw.length, 12);
  }
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(0x314, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(descriptor ? 8 : 0, 8);
  central.writeUInt16LE(method, 10);
  central.writeUInt32LE(crc32(raw), 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(raw.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE((mode * 65536) >>> 0, 38);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + compressed.length + tail.length, 16);
  return Buffer.concat([local, name, compressed, tail, central, name, end]);
}

test('only fixed adopted environment mappings and unique request branches', () => {
  for (const environment of ['development', 'test', 'production']) {
    const r = { ...request(), environment };
    const plan = planPromotion(current(), manifest(), r, schema);
    assert.equal(plan.path, `delivery/environments/${environment}.json`);
    assert.deepEqual(JSON.parse(plan.content), { image: manifest().image });
    assert.equal(plan.content, current().replace(previous, digest));
    assert.equal(ENVIRONMENT_FILES[environment], plan.path);
    assert.match(plan.branch, /^cd-promote\//);
    assert.notEqual(plan.branch, promotionBranch({ ...r, promotionAttempt: '2' }));
  }
  for (const environment of ['../production', '__proto__', 'development.json', '', 'Production']) {
    assert.throws(() => validateRequest({ ...request(), environment }), /environment/);
  }
});
test('request rejects source, config, placeholder and injection failures', () => {
  const invalid = {
    workflowId: 'REPLACE_WITH_REVIEWED_WORKFLOW_ID', buildRunId: '30; echo bad',
    sourceRevision: 'a'.repeat(39), imageDigest: `sha256:${'A'.repeat(64)}`,
    imageRepository: 'registry.example.invalid/synthetic/web:latest', ciBranch: '../main',
    repository: 'other/repo/extra', repositoryId: '9007199254740992',
    ref: 'refs/heads/pr-branch', dispatchSha: source, sourceCommit: 'main',
    event: 'pull_request', workflowRef: 'synthetic/example/.github/workflows/unreviewed.yml@refs/heads/main',
  };
  for (const [field, value] of Object.entries(invalid)) {
    assert.throws(() => validateRequest({ ...request(), [field]: value }), undefined, field);
  }
  assert.throws(() => validateRequest({ ...request(), imageDigest: `${digest}\n` }), /digest/);
  assert.throws(() => validateRequest({ ...request(), imageRepository: `${request().imageRepository}\n` }), /repository/);
});
test('image repository grammar preserves ports, nested paths and separator boundaries', () => {
  for (const repository of [
    'registry.example.invalid/synthetic/web',
    'registry.example.invalid:5000/synthetic/web',
    'registry.example.invalid:1/web',
    'registry.example.invalid:65535/team/a_b.c-d/nested2',
    'image-registry.example.invalid:5000/team/web',
    '192.0.2.1:5000/team/web',
    'registry.example.invalid/team/part_a/part.b/part-c',
  ]) assert.equal(validateRequest({ ...request(), imageRepository: repository }).imageRepository, repository);
  for (const repository of [
    'localhost/web', 'registry.example.invalid//team/web', 'registry.example.invalid/team//web',
    'registry.example.invalid/team/', 'registry.example.invalid/_team/web', 'registry.example.invalid/team/.web',
    'registry.example.invalid/team/a..b', 'registry.example.invalid/team/a--b',
    'registry.example.invalid:123456/team/web', 'registry.example.invalid:/team/web',
    'registry.example.invalid/web:latest', 'https://registry.example.invalid/team/web',
    `registry.example.invalid/web@${digest}`, 'registry.example.invalid/team/Web',
  ]) assert.throws(() => validateRequest({ ...request(), imageRepository: repository }), /repository/);
});
test('successful run must bind workflow, repository, branch, event, SHA and run ID', () => {
  assert.equal(validateRun(run(), request()).id, 30);
  assert.equal(validateRun({ ...run(), event: 'workflow_dispatch' }, request()).id, 30);
  for (const [field, value] of Object.entries({
    id: 31, workflow_id: 21, status: 'in_progress', conclusion: 'failure',
    event: 'pull_request', head_branch: 'untrusted', head_sha: base,
    repository: { full_name: 'other/example', id: 10 },
    head_repository: { full_name: 'synthetic/example', id: 11 },
  })) assert.throws(() => validateRun({ ...run(), [field]: value }, request()), undefined, field);
});
test('artifact must be exact, unique, small, unexpired and bound to the run', () => {
  assert.equal(selectArtifact(listing([artifact()]), run(), request()).id, 50);
  const bad = [
    listing([]), listing([artifact(), artifact()]), { total_count: 101, artifacts: [] },
    { total_count: 2, artifacts: [artifact()] }, listing([{ ...artifact(), name: 'almost-release-manifest' }]),
  ];
  for (const list of bad) assert.throws(() => selectArtifact(list, run(), request()));
  for (const change of [
    { expired: true }, { expires_at: null }, { expires_at: '2000-01-01T00:00:00Z' },
    { size_in_bytes: 0 }, { size_in_bytes: LIMITS.archive + 1 },
    { workflow_run: { ...artifact().workflow_run, head_sha: base } },
    { workflow_run: { ...artifact().workflow_run, repository_id: 11 } },
    { workflow_run: { ...artifact().workflow_run, head_branch: 'wrong' } },
    { workflow_run: { ...artifact().workflow_run, id: 31 } },
  ]) assert.throws(() => selectArtifact(listing([{ ...artifact(), ...change }]), run(), request()));
});
test('exact producer schema binds actual image identity, never a tag or operator guess', () => {
  assert.deepEqual(parseManifest(JSON.stringify(manifest()), request()), manifest());
  const reordered = { image: { digest, repository: request().imageRepository },
    sourceRevision: source, buildRunId: '30', schemaVersion: 1 };
  assert.deepEqual(parseManifest(JSON.stringify(reordered), request()), reordered);
  for (const m of [
    { ...manifest(), schemaVersion: 2 }, { ...manifest(), buildRunId: 30 },
    { ...manifest(), sourceRevision: base }, { ...manifest(), extra: true },
    { ...manifest(), image: { ...manifest().image, digest: previous } },
    { ...manifest(), image: { ...manifest().image, repository: 'other.example.invalid/team/app' } },
    { ...manifest(), image: { repository: request().imageRepository, tag: 'latest' } },
    { ...manifest(), image: { ...manifest().image, tag: 'latest' } },
  ]) assert.throws(() => parseManifest(JSON.stringify(m), request()));
  for (const value of ['not-json', ' '.repeat(LIMITS.manifest + 1), 'null']) {
    assert.throws(() => parseManifest(value, request()));
  }
});
test('adoption is explicit: no placeholders, extra fields, same digest or repository change', () => {
  for (const env of [
    { image: { repository: 'REPLACE_WITH_REVIEWED_IMAGE_REPOSITORY', digest: previous } },
    { image: manifest().image },
    { image: { repository: 'other.example.invalid/team/app', digest: previous } },
    { image: { repository: request().imageRepository, digest: previous, tag: 'v1' } },
    { image: JSON.parse(current()).image, secrets: 'never accepted' },
  ]) assert.throws(() => planPromotion(JSON.stringify(env), manifest(), request(), schema));
  assert.throws(() => planPromotion('invalid', manifest(), request(), schema), /not valid JSON/);
});
test('promotion preserves every non-image byte in noncanonical LF/CRLF and escaped-key JSON', () => {
  const oldToken = `"\\u0073ha256:${'d'.repeat(64)}"`;
  const before = '{\n\t"route" : {"enabled":false,"host":"' + previous + '"},\n'
    + '"targetTier":"emerald", "podLabels":{"DataClass":"High","example.invalid/team" : "\\u006fwner","token":"true"},\n'
    + '"replicaCount":2e0, "existingSecret":"synthetic-\\u0074est-reference",\n'
    + '"imagePullSecrets":[{"name":"synthetic-pull-reference"}],\n'
    + '"resources":{"requests":{"cpu":"200m","memory":"256Mi","ephemeral-storage":"96Mi"}},\n'
    + '"ima\\u0067e" : {"repository":"' + request().imageRepository + '","di\\u0067est" : ';
  const after = '}, "probes":{"readinessPath":"/health/reviewed"} }\n';
  for (const ending of ['\n', '\r\n']) {
    const input = (before + oldToken + after).replaceAll('\n', ending);
    const expected = (before + JSON.stringify(digest) + after).replaceAll('\n', ending);
    const plan = planPromotion(input, manifest(), request(), schema);
    assert.deepEqual(Buffer.from(plan.content), Buffer.from(expected));
    const values = JSON.parse(plan.content);
    assert.equal(values.route.host, previous); // Same old digest elsewhere must NOT change.
    assert.equal(values.image.digest, digest);
    assert.equal(values.replicaCount, 2);
    assert.equal(values.existingSecret, 'synthetic-test-reference');
  }
});
test('environment lexical checks reject decoded duplicate keys at every object depth', () => {
  const image = `"repository":"${request().imageRepository}","digest":"${previous}"`;
  for (const input of [
    `{"image":{${image}},"image":{${image}}}`,
    `{"image":{${image}},"ima\\u0067e":{${image}}}`,
    `{"image":{${image},"digest":"${previous}"}}`,
    `{"image":{${image},"di\\u0067est":"${previous}"}}`,
    `{"image":{${image}},"route":{"enabled":false,"enabled":true}}`,
    `{"image":{${image}},"imagePullSecrets":[{"name":"a","na\\u006de":"b"}]}`,
    `{"image":{${image}},"podLabels":{"DataClass":"High","Data\\u0043lass":"Low"}}`,
  ]) assert.throws(() => planPromotion(input, manifest(), request(), schema), /duplicate JSON key/);
  const strings = `{"route":{"enabled":false,"host":"escaped \\"digest\\": { } [ ], \\\\ slash"}, "image":{${image}}}`;
  assert.equal(planPromotion(strings, manifest(), request(), schema).content, strings.replace(previous, digest));
});
test('provided environment settings reuse chart constraints while omissions inherit Helm defaults', () => {
  const baseValues = JSON.parse(current());
  for (const overrides of [
    { replicaCount: 2, route: { enabled: true, host: 'synthetic-test.example.invalid' } },
    { resources: { requests: { cpu: '200m' } }, probes: { startupPath: '/health/startup' } },
    { existingSecret: '', imagePullSecrets: [] },
    { existingSecret: 'synthetic-secret-reference', imagePullSecrets: [{ name: 'synthetic-pull-reference' }] },
    // Completeness (including required inside array items) belongs to Helm.
    { imagePullSecrets: [{}] },
    { route: { host: 'synthetic-test.example.invalid' }, containerPort: 8090, servicePort: 90 },
  ]) assert.deepEqual(validateEnvironment(JSON.stringify({ ...baseValues, ...overrides }), schema),
    { ...baseValues, ...overrides });
  for (const overrides of [
    { unknown: true }, { replicaCount: 0 }, { replicaCount: 101 }, { replicaCount: 1.5 },
    { replicaCount: '2' }, { containerPort: 80 }, { route: { enabled: 'true' } },
    { route: { enabled: true, host: 'not/a/host' } }, { route: { enabled: true, host: `${'a'.repeat(250)}.invalid` } },
    { existingSecret: 1 }, { existingSecret: 'INVALID' }, { existingSecret: 'x'.repeat(254) },
    { imagePullSecrets: 'bad' },
    { imagePullSecrets: [{ name: 'same' }, { name: 'same' }] },
    { resources: { requests: { cpu: '0m' } } }, { resources: { limits: { 'ephemeral-storage': '-1Mi' } } },
    { probes: { readinessPath: 'not-a-path' } }, { probes: { livenessPath: '/health\n' } },
    { resources: { limits: { gpu: '1' } } }, { resources: null }, { resources: [] },
    { route: { host: 'REPLACE_WITH_REVIEWED_HOST' } },
  ]) assert.throws(() => validateEnvironment(JSON.stringify({ ...baseValues, ...overrides }), schema),
    undefined, JSON.stringify(overrides));
  for (const input of ['null', '[]', '{}', 'false', '1', '"literal"', ' '.repeat(LIMITS.manifest + 1)]) {
    assert.throws(() => validateEnvironment(input, schema));
  }
  assert.throws(() => validateEnvironment(current(), undefined), /schema is required/);
  const unsupported = structuredClone(schema);
  unsupported.properties.replicaCount = { $ref: '#/unsupported/example' };
  assert.throws(() => validateEnvironment(JSON.stringify({ ...baseValues, replicaCount: 2 }), unsupported), /unsupported/);
});
test('Secret references validate each DNS subdomain label and retain string-valued names', () => {
  const validate = overrides => validateEnvironment(JSON.stringify({ ...JSON.parse(current()), ...overrides }), schema);
  for (const name of ['a', '123', 'true', 'a.b', 'a-b.c-d']) {
    const overrides = { existingSecret: name, imagePullSecrets: [{ name }] };
    assert.deepEqual(validate(overrides), { ...JSON.parse(current()), ...overrides });
  }
  for (const name of ['foo..bar', 'foo.-bar', 'foo-.bar', '.foo', 'foo.', 'foo._bar']) {
    for (const overrides of [{ existingSecret: name }, { imagePullSecrets: [{ name }] }]) {
      assert.throws(() => validate(overrides), /malformed/, JSON.stringify(overrides));
    }
  }
});
test('tier and dynamic pod label overrides check supplied data without guessing classification', () => {
  const validate = overrides => validateEnvironment(JSON.stringify({ ...JSON.parse(current()), ...overrides }), schema);
  const prefix253 = ['a'.repeat(63), 'b'.repeat(63), 'c'.repeat(63), 'd'.repeat(61)].join('.');
  for (const targetTier of ['silver', 'gold', 'emerald']) {
    for (const podLabels of [{}, { DataClass: 'Low' }, { DataClass: 'Medium' }, { DataClass: 'High' }]) {
      assert.deepEqual(validate({ targetTier, podLabels }).podLabels, podLabels);
    }
    for (const DataClass of ['', 'low', 'HIGH', 'Restricted', 1, null, true]) {
      assert.throws(() => validate({ targetTier, podLabels: { DataClass } }), /malformed/);
    }
  }
  for (const podLabels of [
    { 'example.invalid/team': 'data-owner', 'feature': 'true', 'empty': '', 'Number': '123' },
    { ['a'.repeat(63)]: 'b'.repeat(63), [`${prefix253}/N`]: 'x' },
    { [`${prefix253}/${'N'.repeat(63)}`]: 'x' },
  ]) assert.deepEqual(validate({ podLabels }).podLabels, podLabels);
  for (const targetTier of ['', 'Silver', 'EMERALD', 'unknown', false, null]) {
    assert.throws(() => validate({ targetTier }), /malformed/);
  }
  for (const podLabels of [null, [], 'DataClass=High', { note: 1 }, { note: true }, { note: {} },
    { note: '-bad' }, { note: 'bad/' }, { note: 'bad\n' }, { note: 'x'.repeat(64) }]) {
    assert.throws(() => validate({ podLabels }), /malformed/);
  }
  for (const key of [
    '', '-bad', 'bad-', 'bad key', 'example.invalid/', '/key', 'UPPER.invalid/key', 'a//b',
    'a'.repeat(64), `${'x'.repeat(64)}.invalid/key`, `${prefix253}a/key`,
    `${prefix253}/${'N'.repeat(64)}`, 'kubernetes.io/owner', 'k8s.io/owner',
    'app.kubernetes.io/name', 'app.kubernetes.io/instance', 'app.kubernetes.io/managed-by', 'helm.sh/chart',
  ]) assert.throws(() => validate({ podLabels: { [key]: 'valid' } }), /malformed/, key);
  assert.throws(() => validateEnvironment(current().replace(/}$/, ',"podLabels":{"app.kubernetes.io/na\\u006de":"owner"}}'),
    schema), /malformed/);
});
test('override checking ignores required everywhere, never the independent image contract', () => {
  const partial = structuredClone(schema);
  partial.required.push('inheritedAtRoot');
  partial.properties.resources.required.push('inheritedNested');
  partial.properties.resources.properties.requests = { required: ['inheritedQuantity'] };
  partial.properties.route.then = { required: ['inheritedThen'], properties: { host: { type: 'string' } } };
  partial.properties.podLabels.then = { required: ['bareThen'] }; // No if: ignored by JSON Schema.
  const overrides = {
    image: JSON.parse(current()).image, targetTier: 'emerald', podLabels: {},
    resources: { requests: {} }, route: { enabled: true }, imagePullSecrets: [{}],
  };
  assert.deepEqual(validateEnvironment(JSON.stringify(overrides), partial), overrides);
  assert.deepEqual(validateEnvironment(current(), partial), JSON.parse(current()));
  for (const image of [{}, { repository: request().imageRepository }, { digest: previous }]) {
    assert.throws(() => validateEnvironment(JSON.stringify({ image }), partial), /image/);
  }
  assert.throws(() => validateEnvironment(JSON.stringify({
    image: { repository: request().imageRepository, digest: 1 },
  }), partial), /malformed/);
});
test('missing conditional discriminator defers inherited settings, supplied discriminator checks constraints', () => {
  const validate = (overrides, s = schema) =>
    validateEnvironment(JSON.stringify({ ...JSON.parse(current()), ...overrides }), s);
  assert.equal(validate({ route: { host: 'not/a/host' } }).route.host, 'not/a/host');
  assert.equal(validate({ targetTier: 'emerald' }).targetTier, 'emerald');
  assert.deepEqual(validate({ podLabels: { DataClass: 'High' } }).podLabels, { DataClass: 'High' });
  assert.throws(() => validate({ route: { enabled: true, host: 'not/a/host' } }), /malformed/);
  const nested = structuredClone(schema);
  nested.if = { properties: { route: { properties: { enabled: { const: true } } } } };
  nested.then = { properties: { replicaCount: { const: 2 } } };
  assert.equal(validate({ route: {}, replicaCount: 1 }, nested).replicaCount, 1);
  assert.throws(() => validate({ route: { enabled: true }, replicaCount: 1 }, nested), /malformed/);
  nested.definitions.condition = nested.if;
  nested.if = { $ref: '#/definitions/condition' };
  assert.equal(validate({ replicaCount: 1 }, nested).replicaCount, 1);
  nested.if = { anyOf: [{ properties: { targetTier: { const: 'emerald' } } }] };
  assert.equal(validate({ replicaCount: 1 }, nested).replicaCount, 1);
  assert.throws(() => validate({ targetTier: 'emerald', replicaCount: 1 }, nested), /malformed/);
  nested.if = { required: ['targetTier'] };
  assert.equal(validate({ replicaCount: 1 }, nested).replicaCount, 1);
  assert.throws(() => validate({ targetTier: 'silver', replicaCount: 1 }, nested), /malformed/);
});
test('schema keyword allowlist audits unused branches, maps and references fail closed', () => {
  const mutate = action => {
    const changed = structuredClone(schema);
    action(changed);
    return () => validateEnvironment(current(), changed);
  };
  for (const location of [
    s => s, s => s.properties.podLabels.propertyNames.not.anyOf[0],
    s => s.properties.podLabels.additionalProperties, s => s.properties.imagePullSecrets.items,
    s => s.properties.existingSecret.anyOf[0], s => s.if, s => s.then,
    s => s.definitions.secretName,
  ]) assert.throws(mutate(s => { location(s).unsupportedKeyword = true; }), /unsupported chart schema keyword/);
  for (const [key, value] of [
    ['type', 'number'], ['$schema', 'https://example.invalid/schema'], ['required', 'image'],
    ['required', ['image', 'image']], ['properties', []], ['definitions', null],
    ['anyOf', []], ['enum', []], ['enum', [{}]], ['const', {}], ['minimum', '1'], ['maximum', null],
    ['maxLength', -1], ['uniqueItems', 'true'], ['items', true], ['additionalProperties', null],
  ]) assert.throws(mutate(s => { s.definitions.unused = { [key]: value }; }), /unsupported/);
  for (const pattern of ['(?=x)x', '(x)\\1', '\\u0041', '[']) {
    assert.throws(mutate(s => { s.definitions.unused = { pattern }; }), /unsupported chart schema pattern/);
  }
  assert.throws(mutate(s => { s.definitions.unused = { $ref: '#/definitions/missing' }; }), /missing chart schema reference/);
  assert.throws(mutate(s => { s.definitions.unused = { $ref: '#/definitions/unusued', type: 'string' }; }), /siblings/);
  assert.throws(mutate(s => { s.definitions.unused = { $ref: '#/definitions/unused' }; }), /cycle/);
});
test('not checks full scalar constraints and rejects object inversion, including through references', () => {
  const validate = (value, rule) => {
    const changed = structuredClone(schema);
    changed.properties.existingSecret = rule;
    return validateEnvironment(JSON.stringify({ ...JSON.parse(current()), existingSecret: value }), changed);
  };
  assert.equal(validate('ab', { type: 'string', not: { maxLength: 1 } }).existingSecret, 'ab');
  assert.throws(() => validate('a', { type: 'string', not: { maxLength: 1 } }), /malformed/);
  assert.equal(validate(2, { type: 'integer', not: { minimum: 3 } }).existingSecret, 2);
  assert.throws(() => validate(3, { type: 'integer', not: { minimum: 3 } }), /malformed/);
  assert.equal(validate(false, { type: 'boolean', not: { const: true } }).existingSecret, false);
  assert.throws(() => validate(true, { type: 'boolean', not: { const: true } }), /malformed/);
  assert.throws(() => validate('a', { type: 'string', anyOf: [{ const: 'a' }], maxLength: 0 }), /malformed/);
  for (const rule of [
    { not: { const: 'x' } }, { type: 'object', not: { properties: { field: { const: 'x' } } } },
    { type: 'string', not: { required: ['x'] } },
    { type: 'string', not: { anyOf: [{ type: 'object' }] } },
    { type: 'string', not: { $ref: '#/definitions/quantities' } },
  ]) assert.throws(() => validate('a', rule), /scalar\/key-name/);
});
test('ZIP handles stored, deflated and descriptor forms without filesystem extraction', () => {
  const input = JSON.stringify(manifest());
  for (const method of [0, 8]) {
    for (const descriptor of [false, true]) assert.equal(extractManifestZip(zip(input, { method, descriptor })), input);
  }
});
test('ZIP rejects traversal, symlinks, ambiguity, oversized content and bad checksums', () => {
  const input = JSON.stringify(manifest());
  for (const filename of ['../release-manifest.json', '/release-manifest.json', 'folder/release-manifest.json', 'other.json']) {
    assert.throws(() => extractManifestZip(zip(input, { filename })), /root/);
  }
  assert.throws(() => extractManifestZip(zip(input, { mode: 0xa000 })), /regular file/);
  assert.throws(() => extractManifestZip(zip('x'.repeat(LIMITS.manifest + 1))), /oversized/);
  assert.throws(() => extractManifestZip(Buffer.alloc(LIMITS.archive + 1)), /oversized/);
  const extra = zip(input);
  extra.writeUInt16LE(2, extra.length - 12);
  assert.throws(() => extractManifestZip(extra), /exactly one/);
  const corrupt = zip(input, { method: 0 });
  corrupt[30 + Buffer.byteLength('release-manifest.json')] ^= 1;
  assert.throws(() => extractManifestZip(corrupt), /checksum/);
  const bomb = zip('x'.repeat(LIMITS.manifest + 1));
  const central = bomb.readUInt32LE(bomb.length - 6);
  bomb.writeUInt32LE(LIMITS.manifest, 22);
  bomb.writeUInt32LE(LIMITS.manifest, central + 24);
  assert.throws(() => extractManifestZip(bomb)); // Inflater enforces its own bound, not just ZIP metadata.
});
test('download uses only bound run and artifact API paths, fails before archive on bad CI', async () => {
  const paths = [];
  const api = async (method, path) => {
    paths.push([method, path]);
    if (path.endsWith('/30')) return run();
    if (path.includes('/artifacts?')) return listing([artifact()]);
    return zip(JSON.stringify(manifest()));
  };
  assert.deepEqual(await downloadManifest(request(), api), manifest());
  assert.deepEqual(paths.map(x => x[1]), [
    '/repos/synthetic/example/actions/runs/30',
    '/repos/synthetic/example/actions/runs/30/artifacts?per_page=100',
    '/repos/synthetic/example/actions/artifacts/50/zip',
  ]);
  let calls = 0;
  await assert.rejects(downloadManifest(request(), async () => { calls++; return { ...run(), head_sha: base }; }), /SHA mismatch/);
  assert.equal(calls, 1);
});
test('GitHub API does not forward credentials to signed archive URLs', async () => {
  const calls = [];
  const api = githubClient('synthetic/example', 'synthetic-not-a-credential', async (url, options) => {
    calls.push({ url: String(url), options });
    return calls.length === 1
      ? new Response(null, { status: 302, headers: { location: 'https://synthetic.blob.core.windows.net/archive?synthetic=1' } })
      : new Response(zip(JSON.stringify(manifest())));
  });
  await api('GET', '/repos/synthetic/example/actions/artifacts/50/zip');
  assert.match(calls[0].options.headers.Authorization, /^Bearer /);
  assert.equal(calls[0].options.headers['X-GitHub-Api-Version'], '2026-03-10');
  assert.equal(calls[0].options.redirect, 'manual');
  assert.equal(calls[1].options.headers, undefined);
  assert.equal(calls[1].options.redirect, 'error');
  await assert.rejects(api('GET', '/repos/other/example/actions/runs/30'), /outside/);
  await assert.rejects(api('PATCH', '/repos/synthetic/example/git/refs'), /outside/);
  await assert.rejects(api('GET', '/repos/synthetic/example/../other/actions/runs/30'), /outside/);
});
test('API fails closed on missing archives, bad redirects and oversized responses', async () => {
  for (const status of [403, 404, 410]) {
    const api = githubClient('synthetic/example', 'synthetic', async () => new Response(null, { status }));
    await assert.rejects(api('GET', '/repos/synthetic/example/actions/artifacts/50/zip'), /failed/);
  }
  const redirect = githubClient('synthetic/example', 'synthetic', async () =>
    new Response(null, { status: 302, headers: { location: 'https://untrusted.example.invalid/archive' } }));
  await assert.rejects(redirect('GET', '/repos/synthetic/example/actions/artifacts/50/zip'), /redirect host/);
  const large = githubClient('synthetic/example', 'synthetic', async () =>
    new Response('x', { headers: { 'content-length': String(LIMITS.api + 1) } }));
  await assert.rejects(large('GET', '/repos/synthetic/example/actions/runs/30'), /too large/);
  const streamed = githubClient('synthetic/example', 'synthetic', async () =>
    new Response('x'.repeat(LIMITS.api + 1)));
  await assert.rejects(streamed('GET', '/repos/synthetic/example/actions/runs/30'), /size limit/);
});
test('publication creates exactly one fixed-path tree and a new ref, never updates a ref or creates a PR', async () => {
  const calls = [], identities = ['1', '2', '3'].map(x => x.repeat(40));
  const api = async (method, path, body) => {
    calls.push({ method, path, body });
    if (method === 'GET') return { sha: base, tree: { sha: '0'.repeat(40) } };
    if (path.endsWith('/refs')) return { ref: body.ref, object: { sha: body.sha } };
    return { sha: identities[calls.length - 2] };
  };
  const input = '{ "replicaCount":2, "route":{"enabled":true,"host":"synthetic-test.example.invalid"},\r\n'
    + `"image":${JSON.stringify(JSON.parse(current()).image)}}`;
  const plan = planPromotion(input, manifest(), request(), schema);
  assert.equal(await publishBranch(plan, request(), api, schema), plan.branch);
  assert.equal(Buffer.from(calls[1].body.content, 'base64').toString('utf8'), input.replace(previous, digest));
  assert.deepEqual(calls.map(c => c.method), ['GET', 'POST', 'POST', 'POST', 'POST']);
  assert.deepEqual(calls[2].body.tree, [{ path: ENVIRONMENT_FILES.development, mode: '100644', type: 'blob', sha: identities[0] }]);
  assert.deepEqual(calls[3].body.parents, [base]);
  assert.deepEqual(calls[4].body, { ref: `refs/heads/${plan.branch}`, sha: identities[2] });
  assert.ok(calls.every(c => !c.path.includes('/pulls') && !Object.hasOwn(c.body ?? {}, 'force')));
});
test('branch collision stops without retry/update, and arbitrary paths are refused', async () => {
  let refs = 0;
  const api = async (method, path) => {
    if (path.endsWith('/refs')) { refs++; throw new Error('HTTP 422: ref already exists'); }
    return method === 'GET' ? { sha: base, tree: { sha: '0'.repeat(40) } } : { sha: '1'.repeat(40) };
  };
  const plan = planPromotion(current(), manifest(), request(), schema);
  await assert.rejects(publishBranch(plan, request(), api, schema), /already exists/);
  assert.equal(refs, 1);
  await assert.rejects(publishBranch({ ...plan, path: '.github/workflows/other.yml' }, request(), api, schema), /target mismatch/);
});
test('local check keeps synchronous ancestor rejection ahead of any linked child lookup', () => {
  const temporary = mkdtempSync(join(tmpdir(), 'crow-gitops-'));
  const script = fileURLToPath(new URL('./update-gitops-image.mjs', import.meta.url));
  const workspace = join(temporary, 'workspace');
  const environment = join(workspace, ENVIRONMENT_FILES.development);
  const schemaFile = join(workspace, 'delivery/chart/values.schema.json');
  const invoke = (root, command = 'check', args = []) => spawnSync(process.execPath, [script, command, ...args], {
    encoding: 'utf8',
    env: {
      SystemRoot: process.env.SystemRoot,
      GITHUB_REPOSITORY: 'synthetic/example', GITHUB_REPOSITORY_ID: '10',
      EXPECTED_CI_WORKFLOW_ID: '20', TRUSTED_CI_BRANCH: 'main',
      EXPECTED_IMAGE_REPOSITORY: request().imageRepository, TARGET_ENVIRONMENT: 'development',
      BUILD_RUN_ID: '30', SOURCE_REVISION: source, IMAGE_DIGEST: digest,
      GITHUB_RUN_ID: '40', GITHUB_RUN_ATTEMPT: '1', DEFAULT_BRANCH: 'main',
      GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main',
      GITHUB_WORKFLOW_REF: 'synthetic/example/.github/workflows/promote-cd.yml@refs/heads/main',
      GITHUB_WORKFLOW_SHA: base, GITHUB_SHA: base, RUNNER_TEMP: temporary, GITHUB_WORKSPACE: root,
    },
  });
  try {
    mkdirSync(join(workspace, 'delivery/environments'), { recursive: true });
    mkdirSync(join(workspace, 'delivery/chart'));
    writeFileSync(environment, current());
    writeFileSync(schemaFile, JSON.stringify(schema));
    writeFileSync(join(temporary, 'crow-release-manifest.json'), JSON.stringify(manifest()));
    const regular = invoke(workspace);
    assert.equal(regular.status, 0, regular.stderr);
    assert.match(regular.stdout, /no repository files written/);
    assert.equal(readFileSync(environment, 'utf8'), current());
    const validation = invoke(workspace, 'validate-environment', [environment, schemaFile]);
    assert.equal(validation.status, 0, validation.stderr);
    const unknown = invoke(workspace, 'unknown');
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /choose download, check or push/);

    const outside = join(temporary, 'empty-target');
    const linkedWorkspace = join(temporary, 'linked-workspace');
    mkdirSync(outside);
    mkdirSync(linkedWorkspace);
    symlinkSync(outside, join(linkedWorkspace, 'delivery'), 'junction');
    const ancestor = invoke(linkedWorkspace);
    assert.equal(ancestor.status, 1);
    // The target has no children: ENOENT would prove traversal before rejection.
    assert.match(ancestor.stderr, /path must be regular, not a symlink/);
    assert.doesNotMatch(ancestor.stderr, /ENOENT/);
    const rootLink = join(temporary, 'root-link');
    symlinkSync(outside, rootLink, 'junction');
    const root = invoke(rootLink);
    assert.equal(root.status, 1);
    assert.match(root.stderr, /workspace must be a real directory/);
  } finally { rmSync(temporary, { recursive: true, force: true }); }
});
