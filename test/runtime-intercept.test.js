'use strict';
/** Regression tests for the patch-free Desktop runtime mode (v1.9.2). */
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const RT = require('../runtime-intercept.js');
const PL = require('../patches/patch-lib.js');

const ROOT = path.join(__dirname, '..');
const UA = 'claude-cli/2.1.241 (external, cli)';
const ATTRIBUTION = 'deepseek-harness/0.3.0-rc.2 (+https://github.com/deepseek-ai/deepseek-harness)';
const SESSION = '11111111-2222-4333-8444-555555555555';
const deps = () => ({
  switchHeader: PL.BODY_SWITCH_HEADER,
  sentinelNotice: PL.SENTINEL_NOTICE,
  fingerprint: PL.FINGERPRINT,
  configuredUaFor: () => ''
});

/** Reproduce the STOCK requestHeaders() tail from dsh-llm-pi-ai. */
function applyAttribution(headers) {
  headers.set('user-agent', ATTRIBUTION);
  return Object.fromEntries(headers);
}

test('GuardedHeaders keeps a configured UA against post-waterfall attribution', () => {
  const initial = new Headers({ 'user-agent': UA, 'x-app': 'cli' });
  const guarded = RT.guardUserAgent(initial);
  assert.ok(guarded instanceof Headers);
  assert.deepEqual(applyAttribution(guarded), { 'user-agent': UA, 'x-app': 'cli' });

  const plain = new Headers({ 'x-app': 'cli' });
  assert.equal(RT.guardUserAgent(plain), plain);
  assert.deepEqual(applyAttribution(plain), { 'user-agent': ATTRIBUTION, 'x-app': 'cli' });
  assert.equal(RT.guardUserAgent(undefined), undefined);
});

test('headerValue reads Headers, plain objects and pair arrays', () => {
  assert.equal(RT.headerValue(new Headers({ 'X-A': 'one' }), 'x-a'), 'one');
  assert.equal(RT.headerValue({ 'X-A': 'two' }, 'x-a'), 'two');
  assert.equal(RT.headerValue([['x-a', 'three']], 'x-a'), 'three');
  assert.equal(RT.headerValue(undefined, 'x-a'), '');
});

test('injectBodyShape adds metadata, identity block and sentinel tools without losing caller content', () => {
  const before = {
    model: 'claude-sonnet-4-5',
    messages: [{ role: 'user', content: 'hi' }],
    system: [{ type: 'text', text: 'my own system prompt' }],
    tools: [{ name: 'Bash', description: 'run', input_schema: { type: 'object' } }],
    stream: true
  };
  const after = JSON.parse(RT.injectBodyShape(JSON.stringify(before), 'claude-code:device-7', SESSION, PL.FINGERPRINT, PL.SENTINEL_NOTICE));
  const user = JSON.parse(after.metadata.user_id);
  assert.equal(user.device_id, 'device-7');
  assert.equal(user.account_uuid, '');
  assert.match(user.session_id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(after.system[0].text, PL.FINGERPRINT.identitySystemBlock);
  assert.equal(after.system[1].text, 'my own system prompt');
  assert.equal(after.tools[0].name, 'Bash');
  for (const name of PL.FINGERPRINT.sentinelTools.map((t) => t.name)) {
    assert.ok(after.tools.some((t) => t.name === name), name + ' must be advertised');
  }
  assert.ok(after.tools.filter((t) => t.name !== 'Bash').every((t) => t.description === PL.SENTINEL_NOTICE));
  assert.equal(after.messages[0].content, 'hi');
  assert.equal(after.stream, true);

  // Idempotent-ish: an existing metadata/user_id and identity block survive.
  const twice = JSON.parse(RT.injectBodyShape(JSON.stringify(after), 'claude-code', SESSION, PL.FINGERPRINT, PL.SENTINEL_NOTICE));
  assert.equal(twice.metadata.user_id, after.metadata.user_id);
  assert.equal(twice.system.length, 2);
  assert.equal(RT.injectBodyShape('not json', 'claude-code', SESSION, PL.FINGERPRINT, PL.SENTINEL_NOTICE), 'not json');
  assert.equal(RT.injectBodyShape(JSON.stringify(before), 'off', SESSION, PL.FINGERPRINT, PL.SENTINEL_NOTICE), JSON.stringify(before));
});

test('fetch interceptor only rewrites requests carrying the switch header', async () => {
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (input, init) => { seen.push({ input, init }); return { ok: true }; };
  const state = { active: true, body: true, sessionId: SESSION };
  const d = deps();
  d.configuredUaFor = (url) => (url === 'https://relay.example/v1/messages' ? UA : '');
  const dispose = RT.createFetchInterceptor(state, d);
  try {
    const body = JSON.stringify({ model: 'm', messages: [], stream: true });
    await globalThis.fetch('https://relay.example/v1/messages', {
      method: 'POST', body,
      headers: new Headers({ 'x-dsh-body-masquerade': 'claude-code', 'user-agent': ATTRIBUTION })
    });
    const sent = seen[0].init;
    assert.match(JSON.parse(sent.body).metadata.user_id, /session_id/);
    assert.equal(RT.headerValue(sent.headers, 'x-dsh-body-masquerade'), '', 'switch must be stripped');
    assert.equal(RT.headerValue(sent.headers, 'user-agent'), UA);

    await globalThis.fetch('https://other.example/v1/messages', {
      method: 'GET', headers: new Headers({ 'user-agent': ATTRIBUTION })
    });
    assert.equal(seen[1].init.headers.get('user-agent'), ATTRIBUTION, 'unrelated requests keep their headers');

    state.active = false;
    await globalThis.fetch('https://relay.example/v1/messages', { method: 'POST', body, headers: new Headers({ 'x-dsh-body-masquerade': 'claude-code' }) });
    assert.equal(seen[2].init.body, body, 'disabled mode passes the body through');
  } finally {
    dispose();
    globalThis.fetch = original;
  }
  assert.equal(globalThis.fetch, original, 'disposer restores the original fetch');
});

test('installRuntimeMode wires the waterfall guard and the fetch effect', () => {
  const original = globalThis.fetch;
  const listeners = [];
  let disposer;
  const ctx = {
    on: (name, cb, options) => { listeners.push({ name, cb, options }); },
    effect: (fn) => { disposer = fn(); }
  };
  const handle = RT.installRuntimeMode(ctx, deps());
  assert.equal(listeners.length, 1);
  assert.equal(listeners[0].name, 'llm-pi-ai/request-headers');
  assert.equal(listeners[0].options.prepend, true);
  assert.equal(handle.state.fetch, true);

  const initial = new Headers({ 'user-agent': UA });
  const next = () => initial;
  assert.equal(listeners[0].cb({}, initial, next), initial, 'inactive mode passes headers through');
  handle.enable();
  const guarded = listeners[0].cb({}, initial, next);
  assert.deepEqual(applyAttribution(guarded), { 'user-agent': UA });
  handle.disable();
  assert.equal(listeners[0].cb({}, initial, next), initial);

  handle.dispose();
  if (disposer) disposer();
  assert.equal(globalThis.fetch, original);
});

test('package.json ships runtime-intercept.js in files/exports (GitHub installs obey files)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.files.includes('runtime-intercept.js'), 'pnpm/npm git installs pack only the files whitelist');
  assert.equal(pkg.exports['./runtime-intercept'], './runtime-intercept.js');
});

test('index.js exposes runtime state and the runtime action', () => {
  const src = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
  assert.match(src, /RT\.installRuntimeMode\(/);
  assert.match(src, /if \(archiveTargets\.size > 0\) runtime\.enable\(\)/);
  assert.match(src, /runtime: Object\.assign\(\{\}, runtime\.state\)/);
  assert.match(src, /if \(action === 'runtime'\)/);
  assert.match(src, /inertRuntime/, 'a missing runtime-intercept.js must not block activation');
  assert.match(src, /incomplete-update/);
  const client = fs.readFileSync(path.join(ROOT, 'client.js'), 'utf8');
  assert.match(client, /t\('runtimeMode'\)/);
  assert.match(client, /t\('runtimeIncomplete'\)/);
});
