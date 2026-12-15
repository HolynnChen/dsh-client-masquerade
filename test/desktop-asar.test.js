'use strict';
/**
 * Regression tests for the Windows Desktop / app.asar case (v1.9.1).
 *
 * A packaged Desktop app keeps the runtime packages inside a read-only
 * `app.asar`. stat/exists can succeed on such a logical path while a read or a
 * write fails with ENOENT; the settings page used to surface that raw error.
 * These tests load index.js in a sandbox with a fake fs so the archive-only and
 * physically-unpacked layouts can both be exercised without a Desktop install.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
const PL = require('../patches/patch-lib.js');

const FAKE = path.join(path.sep, 'fake', 'Programs', 'DeepSeek Harness');
const ASAR = path.join(FAKE, 'resources', 'app.asar');
const DSH = path.join(ASAR, 'dsh');
const UA = path.join(DSH, 'node_modules', '@deepseek-ai', 'dsh-llm-pi-ai', 'lib', 'index.js');
const BODY = path.join(DSH, 'node_modules', '@earendil-works', 'pi-ai', 'dist', 'api', 'anthropic-messages.js');
const UNPACKED_UA = path.join(FAKE, 'resources', 'app.asar.unpacked', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-llm-pi-ai', 'lib', 'index.js');

/** Load index.js with a fake fs and expose its internals for assertions. */
function loadHost(existing, readable) {
  const fsStub = {
    existsSync: (p) => existing.has(path.normalize(String(p))),
    readFileSync: (p, enc) => {
      const key = path.normalize(String(p));
      if (!readable.has(key)) {
        const err = new Error('ENOENT: no such file or directory, open ' + JSON.stringify(String(p)));
        err.code = 'ENOENT';
        throw err;
      }
      return enc === 'utf8' ? readable.get(key) : Buffer.from(readable.get(key));
    }
  };
  const requireStub = (name) => {
    if (name === 'node:fs') return fsStub;
    if (name === 'node:path') return path;
    if (name === 'node:crypto') return require('node:crypto');
    if (name === './patches/patch-lib.js') return PL;
    if (name === './package.json') return { version: '1.9.3' };
    if (name === './runtime-intercept.js') return require('../runtime-intercept.js');
    throw new Error('unexpected require: ' + name);
  };
  requireStub.resolve = () => { throw new Error('not resolvable in the fake layout'); };
  const sandbox = {
    module: { exports: {} }, exports: {}, require: requireStub,
    console: { log() {}, warn() {} }, Buffer,
    __dirname: path.join(DSH, 'node_modules', 'dsh-client-masquerade'),
    process: {
      cwd: () => path.join(path.sep, 'fake', 'workspace'),
      argv: ['node', path.join(path.sep, 'fake', 'workspace', 'boot.mjs')],
      execPath: path.join(path.sep, 'fake', 'node.exe'),
      env: {}, versions: { electron: '30.0.0' }
    }
  };
  sandbox.exports = sandbox.module.exports;
  const code = SRC + '\nmodule.exports.__internals = { addInstallRoot, installRoots, asarUnpackedTwin, patchFile, archiveBlocked, uaPatchState, bodyPatchState, applyPatches, revertPatches, desktopPatchInfo };';
  vm.runInNewContext(code, sandbox, { filename: 'index.js' });
  const internals = sandbox.module.exports.__internals;
  internals.addInstallRoot(DSH);
  return internals;
}

test('asarUnpackedTwin maps Windows and POSIX archive paths to app.asar.unpacked', () => {
  const h = loadHost(new Set(), new Map());
  assert.equal(
    h.asarUnpackedTwin('C:\\Users\\<user>\\AppData\\Local\\Programs\\DeepSeek Harness\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-llm-pi-ai\\lib\\index.js'),
    'C:\\Users\\<user>\\AppData\\Local\\Programs\\DeepSeek Harness\\resources\\app.asar.unpacked\\dsh\\node_modules\\@deepseek-ai\\dsh-llm-pi-ai\\lib\\index.js'
  );
  assert.equal(h.asarUnpackedTwin('/opt/DSH/resources/app.asar/dsh/lib/index.js'), '/opt/DSH/resources/app.asar.unpacked/dsh/lib/index.js');
  assert.equal(h.asarUnpackedTwin('/opt/DSH/resources/app.asar.unpacked/dsh/lib/index.js'), undefined);
  assert.equal(h.asarUnpackedTwin('/opt/DSH/node_modules/pkg/lib/index.js'), undefined);
  assert.equal(h.asarUnpackedTwin(undefined), undefined);
});

test('archive-only target is diagnosed instead of surfacing a raw ENOENT', () => {
  // existsSync succeeds on the logical archive path (asar header) but the file
  // cannot be opened — exactly the Windows Desktop failure in the screenshot.
  const h = loadHost(new Set([UA, BODY]), new Map());
  assert.equal(h.archiveBlocked(h.patchFile('@deepseek-ai/dsh-llm-pi-ai', path.join('lib', 'index.js'))), true);

  const state = h.uaPatchState();
  assert.equal(state.supported, false);
  assert.equal(state.desktopAsar, true);
  assert.equal(state.patched, null);
  assert.match(state.error, /read-only app\.asar/);
  assert.match(state.hintZh, /npm CLI/);
  assert.ok(!state.error.includes('ENOENT'));

  const applied = h.applyPatches();
  assert.equal(applied.ok, false);
  assert.equal(applied.desktopAsar, true);
  assert.match(applied.hint, /npm i -g @deepseek-ai\/dsh/);
  assert.equal(applied.uaPatch.desktopAsar, true);
  assert.equal(applied.bodyPatch.desktopAsar, true);

  const reverted = h.revertPatches();
  assert.equal(reverted.ok, true, 'unpatch on an archive-only install is a no-op, not an error');
  assert.equal(reverted.desktopAsar, true);

  const info = h.desktopPatchInfo();
  assert.equal(info.asarBlocked, true);
  assert.ok(info.blockedTargets.includes(UA));
});

test('a physically unpacked twin is the writable patch target', () => {
  const h = loadHost(new Set([UA, UNPACKED_UA]), new Map([[UNPACKED_UA, 'stock pi-ai adapter source']]));
  const target = h.patchFile('@deepseek-ai/dsh-llm-pi-ai', path.join('lib', 'index.js'));
  assert.equal(target, UNPACKED_UA);
  assert.equal(h.archiveBlocked(target), false);
  assert.equal(h.desktopPatchInfo().asarBlocked, false);
  const state = h.uaPatchState();
  assert.equal(state.supported, true);
  assert.equal(state.patched, false);
  assert.equal(state.desktopAsar, undefined);
});

test('client dictionaries and panel carry the Desktop diagnosis', () => {
  const client = fs.readFileSync(path.join(ROOT, 'client.js'), 'utf8');
  assert.match(client, /desktopAsar:/);
  assert.match(client, /hintFor\(res\)/);
  assert.match(client, /state\.desktop && state\.desktop\.asarBlocked/);
  assert.match(client, /t\('desktopAsar'\)/);
  const host = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
  assert.match(host, /desktop: desktopPatchInfo\(\)/);
  assert.match(host, /version: VERSION/);
});

test('manual patch CLI considers an app.asar.unpacked installation root', async () => {
  const { pathToFileURL } = require('node:url');
  const { installationRoots } = await import(pathToFileURL(path.join(ROOT, 'patches', 'resolve-install.mjs')).href);
  const saved = process.env.DSH_INSTALL_DIR;
  try {
    process.env.DSH_INSTALL_DIR = DSH;
    const roots = installationRoots();
    assert.ok(roots.includes(DSH), 'archive root is still considered');
    assert.ok(roots.includes(path.join(FAKE, 'resources', 'app.asar.unpacked', 'dsh')), 'unpacked twin is a candidate root');
  } finally {
    if (saved === undefined) delete process.env.DSH_INSTALL_DIR;
    else process.env.DSH_INSTALL_DIR = saved;
  }
});
