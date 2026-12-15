'use strict';
/**
 * Regression tests for the DeepSeek Harness 0.3.0-rc.2 port (v1.9.0).
 *
 * They check the version gate, the new WebServer admission contract, the
 * runtime package lookup, and — most importantly — that the shipped patch
 * anchors still match the files in the running DSH installation. The patch
 * round-trip runs on COPIES in a temporary directory, so these tests never
 * modify the installation.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const pkg = JSON.parse(read('package.json'));
const pl = require('../patches/patch-lib.js');

/** Locate the DSH installation that owns the running Node, if there is one. */
function findInstall() {
  if (process.env.DSH_INSTALL_DIR) return process.env.DSH_INSTALL_DIR;
  let dir = path.dirname(process.execPath);
  for (;;) {
    for (const rel of [path.join('lib', 'node_modules', '@deepseek-ai', 'dsh'), path.join('node_modules', '@deepseek-ai', 'dsh')]) {
      const candidate = path.join(dir, rel);
      if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}
const INSTALL = findInstall();
const NM = INSTALL === undefined ? undefined : path.join(INSTALL, 'node_modules');
const UA_LIB = NM === undefined ? undefined : path.join(NM, '@deepseek-ai', 'dsh-llm-pi-ai', 'lib', 'index.js');
const BODY_LIB = NM === undefined ? undefined : path.join(NM, '@earendil-works', 'pi-ai', 'dist', 'api', 'anthropic-messages.js');
const hasLibs = UA_LIB !== undefined && fs.existsSync(UA_LIB) && BODY_LIB !== undefined && fs.existsSync(BODY_LIB);
const SKIP = !hasLibs ? 'DSH installation packages are not available' : false;

/** Semver is shipped by dsh-app-boot; use it so prerelease rules match the launcher. */
function semver() {
  if (NM === undefined) return undefined;
  for (const rel of [path.join('@deepseek-ai', 'dsh-app-boot', 'node_modules', 'semver'), 'semver']) {
    try { return require(path.join(NM, rel)); } catch { /* next candidate */ }
  }
  return undefined;
}

test('engines.dsh and the dsh peers accept 0.3.0-rc.2', () => {
  const sem = semver();
  if (sem === undefined) return; // no installed semver to check with
  const satisfies = (range) => sem.satisfies('0.3.0-rc.2', range, { includePrerelease: true });
  assert.equal(satisfies(pkg.engines.dsh), true, pkg.engines.dsh + ' must accept 0.3.0-rc.2');
  assert.equal(satisfies('0.3.0-rc.2', pkg.peerDependencies['@deepseek-ai/dsh-llm']), true);
  assert.equal(satisfies(pkg.peerDependencies['@deepseek-ai/dsh-settings']), true);
  assert.equal(satisfies(pkg.peerDependencies['@deepseek-ai/dsh-tools']), true);
  assert.equal(sem.satisfies('0.2.2-rc.5', pkg.engines.dsh, { includePrerelease: true }), true, '0.2.x must stay supported');
});

test('0.3 panel RPC declares required admission and checks the owner Peer', () => {
  const src = read('index.js');
  assert.match(src, /auth: 'required'/, '0.3 WebServer routes need auth: required');
  assert.match(src, /typeof webServer\.readResource === 'function'/, 'auth must be gated on the 0.3 WebServer');
  assert.match(src, /admitted\(req, peer\)/, 'handler must receive and check the Peer');
  assert.match(src, /peer\.principal\.kind === 'owner'/, 'only the owner Peer may use the panel RPC');
  assert.match(src, /ctx\.effect\(\(\) => webServer\.register/, 'route registration must be an owned effect');
  assert.ok(src.includes('function isLocalHost'), '0.1.x/0.2.x fallback must remain');
});

test('client fetch carries same-origin credentials for 0.3 admission', () => {
  const src = read('client.js');
  assert.match(src, /credentials: 'same-origin'/);
  assert.match(src, /window\.__ModuleLoader__\.load/);
  assert.match(src, /slots\.inject\('settings\.section'/);
  assert.match(src, /exports\.inject = \['slots', 'locale'\]/);
});

test('bundle display resources are declared and valid', () => {
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
  assert.equal(pkg.exports['./icon'], './icon.svg');
  for (const entry of ['locale/*.json', 'icon.svg', 'cordis.patch.yml', 'index.js', 'client.js']) {
    assert.ok(pkg.files.includes(entry), entry + ' must be in files');
  }
  for (const lang of ['en', 'zh']) {
    const meta = JSON.parse(read(path.join('locale', lang + '.json'))).meta;
    assert.ok(meta.title && meta.description, lang + ' locale needs meta.title and meta.description');
  }
  const icon = read('icon.svg');
  assert.match(icon, /<svg/);
  assert.ok(!/<script|<style|foreignObject|<text\b/i.test(icon));
  assert.ok(Buffer.byteLength(icon) < 256 * 1024);
});

/** Evaluate the pure package-file resolver with a simulated dsh launch. */
function resolver() {
  const src = read('index.js');
  const start = src.indexOf('/**\n * Extra package-resolution roots');
  const end = src.indexOf('/** Resolve the installed @deepseek-ai/dsh-llm-pi-ai lib/index.js path. */');
  const sandbox = {
    require: require('node:module').createRequire(path.join(ROOT, 'index.js')),
    process, console, __dirname: ROOT, dirname: path.dirname, join: path.join, existsSync: fs.existsSync
  };
  vm.createContext(sandbox);
  vm.runInContext(src.slice(start, end) + '\nthis.findPackageFile = findPackageFile; this.addInstallRoot = addInstallRoot;', sandbox);
  return { find: sandbox.findPackageFile, addRoot: sandbox.addInstallRoot };
}

test('findPackageFile resolves the 0.3 installation packages', { skip: SKIP }, () => {
  const previous = process.argv[1];
  try {
    process.argv[1] = path.join(INSTALL, 'lib', 'bin.js');
    const { find, addRoot } = resolver();
    // The live Host seeds this from ctx.get('profileContext').installAnchor;
    // argv[1] is deliberately removed below to test that seed alone.
    addRoot(INSTALL);
    process.argv[1] = undefined;
    assert.equal(find('@deepseek-ai/dsh-llm-pi-ai', path.join('lib', 'index.js')), UA_LIB);
    assert.equal(find('@earendil-works/pi-ai', path.join('dist', 'api', 'anthropic-messages.js')), BODY_LIB);
  } finally {
    process.argv[1] = previous;
  }
});

test('apply() seeds the install anchor before checking patch state', () => {
  const src = read('index.js');
  const call = src.indexOf('async function apply(ctx)');
  assert.ok(call > 0);
  const head = src.slice(call, call + 700);
  assert.match(head, /profileContext\.installAnchor/);
  assert.ok(head.indexOf('addInstallRoot') < head.indexOf('checkUserAgentPatch()'), 'seed must precede the patch-state checks');
});

test('manual patch scripts can resolve 0.3 installation packages without DSH_* env vars', { skip: SKIP }, async () => {
  const { pathToFileURL } = require('node:url');
  const keys = ['DSH_INSTALL_DIR', 'DSH_HOME', 'DSH_NODE_EXECUTABLE'];
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    const { resolveInstalledFile } = await import(pathToFileURL(path.join(ROOT, 'patches', 'resolve-install.mjs')).href);
    assert.equal(resolveInstalledFile(['@deepseek-ai', 'dsh-llm-pi-ai', 'lib', 'index.js']), UA_LIB);
    assert.equal(resolveInstalledFile(['@earendil-works', 'pi-ai', 'dist', 'api', 'anthropic-messages.js']), BODY_LIB);
  } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});

/**
 * The reference installation may already be patched (that is the working
 * state of an installed plugin). Derive stock text by reverting a scratch
 * copy, so the anchor and round-trip tests hold in both states and never
 * write to the installation.
 */
function stockText(file, marker, revert) {
  const src = fs.readFileSync(file, 'utf8');
  if (!src.includes(marker)) return src;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dshcm-stock-'));
  const copy = path.join(dir, 'lib.js');
  try {
    fs.writeFileSync(copy, src, 'utf8');
    assert.equal(revert(copy).reverted, true, 'cannot derive stock text from the patched installation file');
    return fs.readFileSync(copy, 'utf8');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('0.3 UA attribution loop matches the 0.2.x/0.3.x patch shape twice', { skip: SKIP }, () => {
  const src = stockText(UA_LIB, pl.MARKER_UNIFIED, pl.revertPatch);
  assert.equal(src.split(pl.OLD_UNIFIED).length - 1, 2, 'request path + model discovery must both be patched');
  assert.ok(pl.UA_PATCHES.some((v) => src.includes(v.old)), 'at least one shipped UA variant must match');
});

test('0.3 pi-ai 1.10 buildParams and mergeHeaders anchors match', { skip: SKIP }, () => {
  const src = stockText(BODY_LIB, pl.BODY_MARKER, pl.revertBodyPatch);
  assert.ok(src.includes(pl.BODY_HEADERS_ANCHOR), 'mergeHeaders anchor');
  assert.ok(src.includes(pl.BODY_PARAMS_ANCHOR_02), 'pi-ai 1.x buildParams tail');
});

test('0.3 patch apply→revert round-trips the real files byte-for-byte (on copies)', { skip: SKIP }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dshcm-030-'));
  const uaCopy = path.join(dir, 'index.js');
  const bodyCopy = path.join(dir, 'anthropic-messages.js');
  const uaStock = Buffer.from(stockText(UA_LIB, pl.MARKER_UNIFIED, pl.revertPatch));
  const bodyStock = Buffer.from(stockText(BODY_LIB, pl.BODY_MARKER, pl.revertBodyPatch));
  fs.writeFileSync(uaCopy, uaStock);
  fs.writeFileSync(bodyCopy, bodyStock);
  try {
    const ua = pl.applyPatch(uaCopy);
    assert.equal(ua.applied, true);
    assert.equal(ua.runtime, '0.2.x/0.3.x');
    assert.equal(ua.occurrences, 2);
    const body = pl.applyBodyPatch(bodyCopy);
    assert.equal(body.applied, true);
    assert.equal(body.runtime, 'pi-ai 1.x');
    assert.ok(fs.readFileSync(bodyCopy, 'utf8').includes(pl.BODY_MARKER));

    assert.equal(pl.revertPatch(uaCopy).reverted, true);
    assert.equal(pl.revertBodyPatch(bodyCopy).reverted, true);
    assert.deepEqual(fs.readFileSync(uaCopy), uaStock, 'UA file must be byte-identical after revert');
    assert.deepEqual(fs.readFileSync(bodyCopy), bodyStock, 'body file must be byte-identical after revert');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
