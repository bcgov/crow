// Node 24, built-ins only. Importing this module performs no I/O.
import { readFile, writeFile } from 'node:fs/promises';
import { lstatSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';

export const ENVIRONMENT_FILES = Object.freeze({
  development: 'delivery/environments/development.json',
  test: 'delivery/environments/test.json',
  production: 'delivery/environments/production.json',
});
export const LIMITS = Object.freeze({ archive: 65536, manifest: 8192, api: 1048576 });
const SHA = /^[0-9a-f]{40}$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const IMAGE = /^[a-z0-9]+(?:[.-][a-z0-9]+)+(?::\d{1,5})?\/[a-z0-9]+(?:[._/-][a-z0-9]+)*$/;
const PLACEHOLDER = /REPLACE_|PLACEHOLDER|CHANGEME/i;
const ARTIFACT = 'release-manifest';
const FILE = 'release-manifest.json';

function need(ok, message) {
  if (!ok) throw new Error(message);
}
function keys(value, expected, label) {
  need(value !== null && typeof value === 'object' && !Array.isArray(value)
    && JSON.stringify(Object.keys(value).sort((left, right) => left.localeCompare(right, 'en')))
      === JSON.stringify([...expected].sort((left, right) => left.localeCompare(right, 'en'))), `${label}: unexpected or missing fields`);
}
function text(value, pattern, label, max = 255) {
  need(typeof value === 'string' && value.length <= max && !/[\r\n]/.test(value) && !PLACEHOLDER.test(value)
    && pattern.test(value), `${label}: invalid or placeholder value`);
  return value;
}
function id(value, label) {
  text(value, /^[1-9]\d*$/, label, 16);
  need(Number.isSafeInteger(Number(value)), `${label}: unsafe integer`);
}
function branch(value, label) {
  text(value, /^[A-Za-z0-9][A-Za-z0-9._/-]*$/, label, 128);
  need(!value.includes('..') && !value.includes('//') && !value.endsWith('/')
    && !value.split('/').some(part => part.startsWith('.') || part.endsWith('.') || part.endsWith('.lock')),
  `${label}: invalid branch`);
}
function image(value) {
  keys(value, ['repository', 'digest'], 'image');
  text(value.repository, IMAGE, 'image repository');
  text(value.digest, DIGEST, 'image digest');
}
export function validateRequest(r) {
  text(r.repository, /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/, 'same repository');
  for (const field of ['repositoryId', 'workflowId', 'buildRunId', 'promotionRunId', 'promotionAttempt']) id(r[field], field);
  branch(r.ciBranch, 'trusted CI branch');
  branch(r.defaultBranch, 'default branch');
  text(r.imageRepository, IMAGE, 'reviewed image repository');
  text(r.imageDigest, DIGEST, 'requested image digest');
  text(r.sourceRevision, SHA, 'requested source revision');
  text(r.sourceCommit, SHA, 'trusted workflow commit');
  need(typeof r.environment === 'string' && Object.hasOwn(ENVIRONMENT_FILES, r.environment), 'environment: choose development, test or production');
  need(r.event === 'workflow_dispatch' && r.ref === `refs/heads/${r.defaultBranch}`
    && r.workflowRef === `${r.repository}/.github/workflows/promote-cd.yml@${r.ref}`
    && r.dispatchSha === r.sourceCommit, 'promotion source must be the trusted default-branch workflow and commit');
  return r;
}
export function validateRun(run, r) {
  validateRequest(r);
  need(String(run.id) === r.buildRunId, 'CI run ID mismatch');
  need(run.status === 'completed' && run.conclusion === 'success', 'CI run is not successfully completed');
  need(String(run.workflow_id) === r.workflowId, 'CI workflow ID mismatch');
  for (const field of ['repository', 'head_repository']) {
    need(run[field]?.full_name === r.repository && String(run[field]?.id) === r.repositoryId, 'CI repository mismatch');
  }
  need(run.head_branch === r.ciBranch, 'CI branch mismatch');
  need(['push', 'workflow_dispatch'].includes(run.event), 'CI event is not trusted');
  need(run.head_sha === r.sourceRevision, 'CI source SHA mismatch');
  return run;
}
export function selectArtifact(list, run, r, now = Date.now()) {
  validateRun(run, r);
  need(Number.isInteger(list.total_count) && list.total_count >= 0 && list.total_count <= 100
    && Array.isArray(list.artifacts) && list.artifacts.length === list.total_count,
  'artifact listing is incomplete or too large');
  const matches = list.artifacts.filter(a => a.name === ARTIFACT);
  need(matches.length === 1, 'expected exactly one release-manifest artifact');
  const a = matches[0];
  id(String(a.id), 'artifact ID');
  need(a.expired === false && typeof a.expires_at === 'string'
    && Date.parse(a.expires_at) > now, 'release-manifest artifact expired or expiry unknown');
  need(Number.isInteger(a.size_in_bytes) && a.size_in_bytes > 0 && a.size_in_bytes <= LIMITS.archive,
    'release-manifest artifact is empty or too large');
  const w = a.workflow_run;
  need(w && String(w.id) === r.buildRunId && String(w.repository_id) === r.repositoryId
    && String(w.head_repository_id) === r.repositoryId && w.head_branch === r.ciBranch
    && w.head_sha === r.sourceRevision, 'artifact run/source/repository mismatch');
  return a;
}

// Narrow ZIP reader: one root regular file, stored/deflated, no ZIP64, encryption,
// paths, directories, comments or extra entries. Never extracts onto a filesystem.
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
export function extractManifestZip(zip) {
  need(Buffer.isBuffer(zip) && zip.length >= 100 && zip.length <= LIMITS.archive, 'invalid or oversized artifact ZIP');
  const end = zip.length - 22;
  need(zip.readUInt32LE(end) === 0x06054b50 && zip.readUInt16LE(end + 4) === 0
    && zip.readUInt16LE(end + 6) === 0 && zip.readUInt16LE(end + 8) === 1
    && zip.readUInt16LE(end + 10) === 1 && zip.readUInt16LE(end + 20) === 0, 'ZIP must contain exactly one entry');
  const size = zip.readUInt32LE(end + 12);
  const c = zip.readUInt32LE(end + 16);
  need(c >= 30 && c + size === end && size >= 46, 'invalid ZIP central directory');
  need(zip.readUInt32LE(c) === 0x02014b50, 'invalid ZIP entry');
  const flags = zip.readUInt16LE(c + 8), method = zip.readUInt16LE(c + 10);
  const crc = zip.readUInt32LE(c + 16), compressed = zip.readUInt32LE(c + 20), length = zip.readUInt32LE(c + 24);
  const nameLength = zip.readUInt16LE(c + 28);
  need((flags & ~0x808) === 0 && [0, 8].includes(method) && length > 0 && length <= LIMITS.manifest,
    'unsupported or oversized ZIP entry');
  need(zip.readUInt16LE(c + 34) === 0 && zip.readUInt32LE(c + 42) === 0
    && size === 46 + nameLength + zip.readUInt16LE(c + 30) + zip.readUInt16LE(c + 32),
  'ambiguous ZIP layout');
  const unixType = (zip.readUInt32LE(c + 38) >>> 16) & 0xf000;
  need([0, 0x8000].includes(unixType) && (zip.readUInt32LE(c + 38) & 0x10) === 0, 'ZIP entry must be a regular file');
  need(zip.subarray(c + 46, c + 46 + nameLength).equals(Buffer.from(FILE)), 'ZIP entry must be release-manifest.json at its root');
  need(zip.readUInt32LE(0) === 0x04034b50 && zip.readUInt16LE(6) === flags
    && zip.readUInt16LE(8) === method && zip.readUInt16LE(26) === nameLength, 'ZIP local header mismatch');
  need(zip.subarray(30, 30 + nameLength).equals(Buffer.from(FILE)), 'ZIP local filename mismatch');
  const start = 30 + nameLength + zip.readUInt16LE(28), stop = start + compressed;
  need(start <= c && stop <= c, 'ZIP data exceeds bounds');
  if (flags & 8) {
    const descriptor = stop + ((c - stop === 16 && zip.readUInt32LE(stop) === 0x08074b50) ? 4 : 0);
    need(c - descriptor === 12 && zip.readUInt32LE(descriptor) === crc
      && zip.readUInt32LE(descriptor + 4) === compressed && zip.readUInt32LE(descriptor + 8) === length,
    'ZIP data descriptor mismatch');
  } else {
    need(stop === c && zip.readUInt32LE(14) === crc && zip.readUInt32LE(18) === compressed
      && zip.readUInt32LE(22) === length, 'ZIP local sizes/checksum mismatch');
  }
  const content = method === 0 ? zip.subarray(start, stop)
    : inflateRawSync(zip.subarray(start, stop), { maxOutputLength: LIMITS.manifest });
  need(content.length === length && crc32(content) === crc, 'ZIP content length/checksum mismatch');
  return new TextDecoder('utf-8', { fatal: true }).decode(content);
}
export function parseManifest(input, r) {
  validateRequest(r);
  need(typeof input === 'string' && Buffer.byteLength(input) <= LIMITS.manifest, 'manifest too large');
  let m;
  try { m = JSON.parse(input); } catch { throw new Error('release-manifest.json is not valid JSON'); }
  keys(m, ['schemaVersion', 'buildRunId', 'sourceRevision', 'image'], 'release manifest');
  need(m.schemaVersion === 1 && m.buildRunId === r.buildRunId && m.sourceRevision === r.sourceRevision,
    'manifest schema/run/source mismatch');
  image(m.image);
  need(m.image.repository === r.imageRepository && m.image.digest === r.imageDigest, 'manifest repository/digest mismatch');
  return m;
}
export function promotionBranch(r) {
  validateRequest(r);
  return `cd-promote/${r.environment}/ci-${r.buildRunId}-request-${r.promotionRunId}-${r.promotionAttempt}`;
}
// JSON.parse owns grammar validation. This lexical pass only rejects duplicate
// decoded keys and locates $.image.digest's string token; it never rewrites JSON.
function digestSpan(input) {
  const stack = [];
  let span;
  for (let index = 0; index < input.length; index++) {
    const character = input[index], parent = stack.at(-1);
    if (character === '{') stack.push({ keys: new Set(), expectKey: true });
    else if (character === '[') stack.push({});
    else if (character === '}' || character === ']') stack.pop();
    else if (character === ',' && parent?.keys) parent.expectKey = true;
    else if (character === '"') {
      const start = index++;
      while (input[index] !== '"') {
        if (input[index] === '\\') index++;
        index++;
      }
      const end = index + 1;
      const value = JSON.parse(input.slice(start, end));
      if (parent?.expectKey) {
        need(!parent.keys.has(value), 'environment: duplicate JSON key');
        parent.keys.add(value);
        parent.key = value;
        parent.expectKey = false;
      } else if (stack.length === 2 && stack[0].key === 'image' && parent?.key === 'digest') {
        span = { start, end };
      }
    }
  }
  return span;
}

// Check supplied overrides using the chart's own constraints, not another field
// catalogue. Missing override fields inherit chart defaults: Helm validates the
// complete merged values (including required fields) in mandatory PR checks.
const SCHEMA_KEYWORDS = new Set([
  '$schema', '$ref', 'definitions', 'type', 'properties', 'additionalProperties',
  'propertyNames', 'required', 'items', 'uniqueItems', 'anyOf', 'const', 'enum',
  'minimum', 'maximum', 'maxLength', 'pattern', 'if', 'then', 'not',
]);
function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function scalar(value) {
  return value === null || ['string', 'boolean'].includes(typeof value)
    || (typeof value === 'number' && Number.isFinite(value));
}
function reference(rule, schema) {
  need(typeof rule.$ref === 'string' && /^#\/definitions\/[A-Za-z0-9_-]+$/.test(rule.$ref),
    'unsupported chart schema reference');
  const name = rule.$ref.slice('#/definitions/'.length);
  need(object(schema.definitions) && Object.hasOwn(schema.definitions, name), 'missing chart schema reference');
  return schema.definitions[name];
}
// Audit every schema branch, including unused definitions/conditions. Silently
// ignoring a new keyword would turn a later chart change into a helper bypass.
function assertSchema(rule, schema, scalarContext = false, inNot = false, refs = new Set()) {
  need(object(rule), 'unsupported chart schema rule');
  for (const key of Object.keys(rule)) need(SCHEMA_KEYWORDS.has(key), `unsupported chart schema keyword: ${key}`);
  if (rule.type !== undefined) {
    need(['object', 'array', 'string', 'integer', 'boolean'].includes(rule.type), 'unsupported chart schema type');
    scalarContext = ['string', 'integer', 'boolean'].includes(rule.type);
  }
  if (inNot) {
    need(!['object', 'array'].includes(rule.type)
      && !['properties', 'additionalProperties', 'propertyNames', 'required', 'items', 'uniqueItems', 'definitions']
        .some(key => Object.hasOwn(rule, key)), 'chart schema not supports scalar/key-name rules only');
  }
  if (rule.$schema !== undefined) {
    need(rule.$schema === 'http://json-schema.org/draft-07/schema#', 'unsupported chart schema dialect');
  }
  if (rule.$ref !== undefined) {
    need(Object.keys(rule).length === 1 && !refs.has(rule.$ref), 'unsupported chart schema reference siblings or cycle');
    assertSchema(reference(rule, schema), schema, scalarContext, inNot, new Set([...refs, rule.$ref]));
  }
  assertSchemaObjectRules(rule, schema, inNot, refs);
  assertSchemaApplicators(rule, schema, scalarContext, inNot, refs);
  assertSchemaValueRules(rule);
}
function assertSchemaObjectRules(rule, schema, inNot, refs) {
  for (const key of ['properties', 'definitions']) {
    if (rule[key] === undefined) continue;
    need(object(rule[key]), `unsupported chart schema ${key}`);
    for (const child of Object.values(rule[key])) assertSchema(child, schema, false, inNot, refs);
  }
  if (rule.required !== undefined) {
    need(Array.isArray(rule.required) && rule.required.every(key => typeof key === 'string')
      && new Set(rule.required).size === rule.required.length, 'unsupported chart schema required');
  }
  if (rule.additionalProperties !== undefined && typeof rule.additionalProperties !== 'boolean') {
    assertSchema(rule.additionalProperties, schema, false, inNot, refs);
  }
}
function assertSchemaApplicators(rule, schema, scalarContext, inNot, refs) {
  for (const key of ['items', 'propertyNames', 'if', 'then', 'not']) {
    if (rule[key] === undefined) continue;
    if (key === 'not') need(scalarContext, 'chart schema not supports scalar/key-name rules only');
    assertSchema(rule[key], schema, key === 'propertyNames' || scalarContext, inNot || key === 'not', refs);
  }
  if (rule.anyOf !== undefined) {
    need(Array.isArray(rule.anyOf) && rule.anyOf.length > 0, 'unsupported chart schema anyOf');
    for (const child of rule.anyOf) assertSchema(child, schema, scalarContext, inNot, refs);
  }
}
function assertSchemaValueRules(rule) {
  if (Object.hasOwn(rule, 'const')) need(scalar(rule.const), 'unsupported chart schema const');
  if (rule.enum !== undefined) {
    need(Array.isArray(rule.enum) && rule.enum.length > 0 && rule.enum.every(scalar), 'unsupported chart schema enum');
  }
  for (const key of ['minimum', 'maximum']) {
    if (rule[key] !== undefined) need(Number.isFinite(rule[key]), `unsupported chart schema ${key}`);
  }
  if (rule.maxLength !== undefined) {
    need(Number.isSafeInteger(rule.maxLength) && rule.maxLength >= 0, 'unsupported chart schema maxLength');
  }
  if (rule.uniqueItems !== undefined) need(typeof rule.uniqueItems === 'boolean', 'unsupported chart schema uniqueItems');
  if (rule.pattern !== undefined) {
    // Keep the used regex subset portable to Helm's Go schema engine. No
    // lookaround, special groups, backreferences or JS-only character escapes.
    need(typeof rule.pattern === 'string' && !/\(\?|\\[1-9kguUcC]/.test(rule.pattern),
      'unsupported chart schema pattern');
    try { new RegExp(rule.pattern, 'u'); } catch { throw new Error('unsupported chart schema pattern'); }
  }
}
function matchesObject(value, rule, schema, partial) {
  // NEVER enforce required, even for array items or an activated then rule.
  // Direct image identity/token checks below are separate and remain mandatory.
  return Object.keys(value).every(key => {
    if (rule.propertyNames && !matchesOverride(key, rule.propertyNames, schema, false)) return false;
    if (rule.properties && Object.hasOwn(rule.properties, key)) {
      return matchesOverride(value[key], rule.properties[key], schema, partial);
    }
    return object(rule.additionalProperties)
      ? matchesOverride(value[key], rule.additionalProperties, schema, partial)
      : rule.additionalProperties !== false;
  });
}
function matchesArray(value, rule, schema, partial) {
  if (rule.items && !value.every(item => matchesOverride(item, rule.items, schema, partial))) return false;
  return !rule.uniqueItems || new Set(value.map(item => JSON.stringify(item))).size === value.length;
}
function matchesScalar(value, rule) {
  if (rule.type === 'integer' && !Number.isSafeInteger(value)) return false;
  if (typeof value === 'number' && ((rule.minimum !== undefined && value < rule.minimum)
    || (rule.maximum !== undefined && value > rule.maximum))) return false;
  if (rule.type === 'boolean' && typeof value !== 'boolean') return false;
  if (rule.type === 'string' && typeof value !== 'string') return false;
  if (typeof value !== 'string') return true;
  return !/[\r\n]/.test(value)
    && (rule.maxLength === undefined || [...value].length <= rule.maxLength)
    && (!rule.pattern || new RegExp(rule.pattern, 'u').test(value));
}
function hasConditionInputs(value, rule, schema) {
  if (rule.$ref) return hasConditionInputs(value, reference(rule, schema), schema);
  // A presence-only discriminator can also be inherited. This only defers an
  // unknown condition; it never rejects an override for missing required data.
  if (object(value) && rule.required?.some(key => !Object.hasOwn(value, key))) return false;
  if (object(value) && rule.properties && !Object.entries(rule.properties).every(([key, child]) =>
    Object.hasOwn(value, key) && hasConditionInputs(value[key], child, schema))) return false;
  // Conservatively defer composite discriminators if any input is inherited.
  return !rule.anyOf || rule.anyOf.every(child => hasConditionInputs(value, child, schema));
}
function matchesOverride(value, rule, schema, partial = true) {
  if (rule.$ref) return matchesOverride(value, reference(rule, schema), schema, partial);
  if (rule.anyOf && !rule.anyOf.some(option => matchesOverride(value, option, schema, partial))) return false;
  if (Object.hasOwn(rule, 'const') && !Object.is(value, rule.const)) return false;
  if (rule.enum && !rule.enum.some(option => Object.is(value, option))) return false;
  if (rule.type === 'object' && !object(value)) return false;
  if (rule.type === 'array' && !Array.isArray(value)) return false;
  if (object(value) && !matchesObject(value, rule, schema, partial)) return false;
  if (Array.isArray(value) && !matchesArray(value, rule, schema, partial)) return false;
  if (!matchesScalar(value, rule)) return false;
  // Inversion is full and scalar-only, never an inversion of partial objects.
  if (rule.not && matchesOverride(value, rule.not, schema, false)) return false;
  return !rule.if || (partial && !hasConditionInputs(value, rule.if, schema))
    || !matchesOverride(value, rule.if, schema, false) || !rule.then
    || matchesOverride(value, rule.then, schema, partial);
}
function environmentDocument(input, schema) {
  need(typeof input === 'string' && Buffer.byteLength(input) <= LIMITS.manifest, 'environment is oversized');
  let value;
  try { value = JSON.parse(input); } catch { throw new Error('adopted environment is not valid JSON'); }
  const span = digestSpan(input);
  need(!PLACEHOLDER.test(JSON.stringify(value)), 'environment contains placeholders');
  need(schema?.type === 'object' && schema.additionalProperties === false && schema.properties?.image,
    'reviewed chart values schema is required');
  assertSchema(schema, schema);
  need(matchesOverride(value, schema, schema), 'environment: malformed or unrecognized chart setting');
  image(value.image);
  need(span, 'environment must contain one image.digest string');
  return { value, span };
}
export function validateEnvironment(input, schema) {
  return environmentDocument(input, schema).value;
}
export function planPromotion(current, manifest, r, schema) {
  const m = parseManifest(JSON.stringify(manifest), r);
  const { value: env, span } = environmentDocument(current, schema);
  need(env.image.repository === r.imageRepository, 'adopted image repository mismatch');
  need(env.image.digest !== m.image.digest, 'requested digest is already selected');
  return {
    path: ENVIRONMENT_FILES[r.environment],
    content: current.slice(0, span.start) + JSON.stringify(m.image.digest) + current.slice(span.end),
    branch: promotionBranch(r),
  };
}

async function boundedBody(response, limit) {
  const declared = response.headers.get('content-length');
  need(declared === null || (/^\d+$/.test(declared) && Number(declared) <= limit), 'HTTP response too large');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    need(size <= limit, 'HTTP response exceeds size limit');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
// Authentication is sent only to api.github.com, never to the archive redirect.
export function githubClient(repository, token, fetcher = fetch) {
  text(repository, /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/, 'API repository');
  need(typeof token === 'string' && token.length <= 4096 && /^[A-Za-z0-9_-]+$/.test(token),
    'GitHub token is missing or malformed for this step');
  return async (method, path, body) => {
    const prefix = `/repos/${repository}`;
    const suffix = path.startsWith(`${prefix}/`) ? path.slice(prefix.length) : '';
    const allowed = method === 'GET'
      ? /^\/actions\/runs\/[1-9]\d*(\/artifacts\?per_page=100)?$/.test(suffix)
        || /^\/actions\/artifacts\/[1-9]\d*\/zip$/.test(suffix)
        || /^\/git\/commits\/[0-9a-f]{40}$/.test(suffix)
      : method === 'POST' && /^\/git\/(blobs|trees|commits|refs)$/.test(suffix);
    need(allowed, 'API target outside same-repository allowlist');
    const response = await fetcher(`https://api.github.com${path}`, {
      method, redirect: 'manual', signal: AbortSignal.timeout(30000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2026-03-10', 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (path.endsWith('/zip')) {
      need(response.status === 302, `artifact download failed (HTTP ${response.status})`);
      const location = new URL(response.headers.get('location'));
      need(location.protocol === 'https:' && !location.username && !location.password && !location.port
        && (location.hostname.endsWith('.blob.core.windows.net') || location.hostname.endsWith('.actions.githubusercontent.com')),
      'unapproved archive redirect host');
      const archive = await fetcher(location, { redirect: 'error', signal: AbortSignal.timeout(30000) });
      need(archive.status === 200, `artifact archive unavailable (HTTP ${archive.status})`);
      return boundedBody(archive, LIMITS.archive);
    }
    need(response.ok, `GitHub ${method} failed (HTTP ${response.status}); no retry or overwrite attempted`);
    const bytes = await boundedBody(response, LIMITS.api);
    try { return JSON.parse(bytes.toString('utf8')); } catch { throw new Error('invalid GitHub API JSON'); }
  };
}
export async function downloadManifest(r, api) {
  validateRequest(r);
  const base = `/repos/${r.repository}`;
  const run = validateRun(await api('GET', `${base}/actions/runs/${r.buildRunId}`), r);
  const list = await api('GET', `${base}/actions/runs/${r.buildRunId}/artifacts?per_page=100`);
  const a = selectArtifact(list, run, r);
  return parseManifest(extractManifestZip(await api('GET', `${base}/actions/artifacts/${a.id}/zip`)), r);
}
export async function publishBranch(plan, r, api, schema) {
  validateRequest(r);
  need(plan.path === ENVIRONMENT_FILES[r.environment] && plan.branch === promotionBranch(r), 'promotion target mismatch');
  const environment = validateEnvironment(plan.content, schema);
  parseManifest(JSON.stringify({ schemaVersion: 1, buildRunId: r.buildRunId,
    sourceRevision: r.sourceRevision, image: environment.image }), r);
  const base = `/repos/${r.repository}/git`;
  const commit = await api('GET', `${base}/commits/${r.sourceCommit}`);
  need(commit.sha === r.sourceCommit && SHA.test(commit.tree?.sha), 'trusted base commit/tree mismatch');
  const blob = await api('POST', `${base}/blobs`, { content: Buffer.from(plan.content).toString('base64'), encoding: 'base64' });
  need(SHA.test(blob.sha), 'invalid blob identity');
  const tree = await api('POST', `${base}/trees`, {
    base_tree: commit.tree.sha, tree: [{ path: plan.path, mode: '100644', type: 'blob', sha: blob.sha }],
  });
  need(SHA.test(tree.sha), 'invalid tree identity');
  const next = await api('POST', `${base}/commits`, {
    message: `Promote ${r.environment} to ${r.imageDigest} (CI ${r.buildRunId})`,
    tree: tree.sha, parents: [r.sourceCommit],
  });
  need(SHA.test(next.sha), 'invalid promotion commit identity');
  // Atomic create-ref, NOT update-ref: a collision returns 422, never fast-forwards
  // an existing branch. There is deliberately no PATCH, force option or PR API.
  const created = await api('POST', `${base}/refs`, { ref: `refs/heads/${plan.branch}`, sha: next.sha });
  need(created.ref === `refs/heads/${plan.branch}` && created.object?.sha === next.sha, 'created branch identity mismatch');
  return plan.branch;
}

function fromEnvironment(e) {
  return validateRequest({
    repository: e.GITHUB_REPOSITORY, repositoryId: e.GITHUB_REPOSITORY_ID,
    workflowId: e.EXPECTED_CI_WORKFLOW_ID, ciBranch: e.TRUSTED_CI_BRANCH,
    imageRepository: e.EXPECTED_IMAGE_REPOSITORY, environment: e.TARGET_ENVIRONMENT,
    buildRunId: e.BUILD_RUN_ID, sourceRevision: e.SOURCE_REVISION, imageDigest: e.IMAGE_DIGEST,
    promotionRunId: e.GITHUB_RUN_ID, promotionAttempt: e.GITHUB_RUN_ATTEMPT,
    defaultBranch: e.DEFAULT_BRANCH, event: e.GITHUB_EVENT_NAME, ref: e.GITHUB_REF,
    workflowRef: e.GITHUB_WORKFLOW_REF, sourceCommit: e.GITHUB_WORKFLOW_SHA, dispatchSha: e.GITHUB_SHA,
  });
}
function regularPath(root, relative) {
  let path = root;
  const rootStat = lstatSync(root);
  need(rootStat.isDirectory() && !rootStat.isSymbolicLink(), 'workspace must be a real directory');
  const parts = relative.split('/');
  for (let n = 0; n < parts.length; n++) {
    path = join(path, parts[n]);
    // Reject each ancestor before traversing it to inspect a child.
    const stat = lstatSync(path);
    need(!stat.isSymbolicLink() && (n === parts.length - 1 ? stat.isFile() : stat.isDirectory()),
      'adopted environment path must be regular, not a symlink');
  }
  return path;
}
async function main(command, e = process.env) {
  if (command === 'validate-environment') {
    const input = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(process.argv[3]));
    const schema = JSON.parse(await readFile(process.argv[4], 'utf8'));
    validateEnvironment(input, schema);
    return;
  }
  const r = fromEnvironment(e);
  need(e.RUNNER_TEMP && e.GITHUB_WORKSPACE, 'GitHub runner paths are required');
  const manifestPath = join(e.RUNNER_TEMP, 'crow-release-manifest.json');
  if (command === 'download') {
    const manifest = await downloadManifest(r, githubClient(r.repository, e.GH_TOKEN));
    await writeFile(manifestPath, `${JSON.stringify(manifest)}\n`, { flag: 'wx', mode: 0o600 });
    console.log('Validated successful CI run and exact release-manifest artifact.');
    return;
  }
  need(['check', 'push'].includes(command), 'choose download, check or push');
  const manifest = parseManifest(await readFile(manifestPath, 'utf8'), r);
  const file = regularPath(resolve(e.GITHUB_WORKSPACE), ENVIRONMENT_FILES[r.environment]);
  const schemaFile = regularPath(resolve(e.GITHUB_WORKSPACE), 'delivery/chart/values.schema.json');
  const schema = JSON.parse(await readFile(schemaFile, 'utf8'));
  const input = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(file));
  const plan = planPromotion(input, manifest, r, schema);
  if (command === 'check') {
    console.log(`Validated one-file promotion to ${plan.path}; no repository files written.`);
    return;
  }
  const name = await publishBranch(plan, r, githubClient(r.repository, e.GH_TOKEN), schema);
  console.log(`Created ${name}. A HUMAN must open its PR, verify required checks ran, and satisfy premerge gates.`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await main(process.argv[2]);
  } catch (error) {
    // Do not echo API bodies, tokens, signed URLs or untrusted artifact content.
    console.error(`Promotion failed: ${error.message}`);
    process.exitCode = 1;
  }
}
