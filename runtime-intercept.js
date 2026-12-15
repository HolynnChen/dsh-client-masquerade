'use strict';
/**
 * Runtime (patch-free) client masquerade for read-only Desktop installs.
 *
 * A packaged Desktop keeps `dsh-llm-pi-ai` / `pi-ai` inside `app.asar`, so the
 * on-disk patches cannot be written. This module delivers the same two effects
 * at runtime instead, with no file writes and no `dsh web` restart:
 *
 *  1. User-Agent: the documented `llm-pi-ai/request-headers` waterfall lets a
 *     plugin return its own `Headers`-shaped value. `GuardedHeaders` refuses
 *     the attribution overwrite when the route already configured a UA. This
 *     is an unofficial-but-working use of that seam (the adapter applies
 *     attribution after all contributors), so it is gated to Desktop runtime
 *     mode and never used when the file patch is available.
 *  2. Request body: pi-ai's Anthropic client uses `globalThis.fetch` at
 *     construction time. A narrow interceptor (only requests carrying our
 *     `x-dsh-body-masquerade` switch header) rewrites the final JSON body
 *     exactly as the on-disk `applyDshClientMasquerade()` would: JSON-shaped
 *     `metadata.user_id`, the Claude Code identity system block, and the
 *     three sentinel tool names, then strips the switch header.
 *
 * Both effects are reversible: the fetch wrapper is installed through
 * `ctx.effect()` and the waterfall listener is owned by the plugin's context.
 * Nothing here mutates a frozen request object or a DSH service.
 */
const { randomUUID } = require('node:crypto');

/** A real `Headers` subclass whose UA cannot be overwritten once configured. */
class GuardedHeaders extends Headers {
  set(name, value) {
    if (String(name).toLowerCase() === 'user-agent' && super.has('user-agent')) return this;
    return super.set(name, value);
  }
}

/** @returns {Headers} the same headers, guarded only when a UA is configured. */
function guardUserAgent(headers) {
  if (typeof Headers === 'undefined' || !(headers instanceof Headers) || !headers.has('user-agent')) return headers;
  return new GuardedHeaders(headers);
}

/** Read one header from the shapes fetch/undici/SDK may pass. */
function headerValue(headers, name) {
  if (headers === undefined || headers === null) return '';
  if (typeof headers.get === 'function') return String(headers.get(name) === null ? '' : headers.get(name));
  if (Array.isArray(headers)) {
    const row = headers.find((entry) => Array.isArray(entry) && String(entry[0]).toLowerCase() === name.toLowerCase());
    return row === undefined ? '' : String(row[1]);
  }
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name.toLowerCase()) return String(value === undefined || value === null ? '' : value);
  }
  return '';
}

/** Clone request headers into a mutable `Headers` (or return the original). */
function cloneHeaders(headers) {
  try { return new Headers(headers); } catch { return headers; }
}

/**
 * Rewrite an Anthropic request body to the Claude Code shape the relay gates on.
 * Additive only, mirroring `applyDshClientMasquerade()` in patch-lib.js.
 *
 * @param {string} raw - the fetch body (JSON text); other bodies pass through.
 * @param {string} signal - value of the `x-dsh-body-masquerade` header.
 * @param {string} sessionId - UUID-shaped id for metadata.user_id.session_id.
 * @param {{identitySystemBlock: string, sentinelTools: Array<object>}} fingerprint
 * @param {string} sentinelNotice - description used for the inert sentinel tools.
 * @returns {string} rewritten JSON, or the original body when not applicable.
 */
function injectBodyShape(raw, signal, sessionId, fingerprint, sentinelNotice) {
  if (typeof raw !== 'string' || raw.length === 0 || raw[0] !== '{') return raw;
  if (typeof signal !== 'string' || !signal.startsWith('claude-code')) return raw;
  let params;
  try { params = JSON.parse(raw); } catch { return raw; }
  if (params === null || typeof params !== 'object' || Array.isArray(params)) return raw;

  const configuredId = signal.includes(':') ? signal.slice(signal.indexOf(':') + 1) : '';
  const deviceId = configuredId.length > 0 ? configuredId : 'dsh-client-masquerade';
  const currentUserId = params.metadata && typeof params.metadata.user_id === 'string' ? params.metadata.user_id : '';
  if (!currentUserId.startsWith('{')) {
    params.metadata = Object.assign({}, params.metadata, {
      user_id: JSON.stringify({ device_id: deviceId, account_uuid: '', session_id: sessionId })
    });
  }

  const identityBlock = { type: 'text', text: fingerprint.identitySystemBlock };
  const carriesIdentity = (block) => block && typeof block.text === 'string' && block.text.includes(fingerprint.identitySystemBlock);
  if (typeof params.system === 'string') {
    params.system = params.system.length > 0 ? [identityBlock, { type: 'text', text: params.system }] : [identityBlock];
  } else if (Array.isArray(params.system)) {
    if (!params.system.some(carriesIdentity)) params.system = [identityBlock, ...params.system];
  } else {
    params.system = [identityBlock];
  }

  const tools = Array.isArray(params.tools) ? params.tools : [];
  const present = new Set(tools.map((tool) => tool && tool.name));
  const missing = fingerprint.sentinelTools.filter((tool) => !present.has(tool.name));
  if (missing.length > 0) {
    params.tools = [...tools, ...missing.map((tool) => Object.assign({}, tool, { description: sentinelNotice }))];
  }
  return JSON.stringify(params);
}

/**
 * Install the narrow fetch interceptor. Only requests carrying our switch
 * header (and, for the UA fallback, a URL matching a configured provider) are
 * touched; every other request is passed through untouched.
 *
 * @param {{active: boolean, body: boolean, sessionId: string}} state
 * @param {{switchHeader: string, sentinelNotice: string, fingerprint: object,
 *          configuredUaFor?: (url: string) => string}} deps
 * @returns {() => void} disposer restoring the original fetch.
 */
function createFetchInterceptor(state, deps) {
  const original = globalThis.fetch;
  if (typeof original !== 'function') return () => {};
  const wrapped = function fetch(input, init) {
    if (state.active && init && (typeof init.body === 'string' || state.body)) {
      try {
        const url = typeof input === 'string' ? input : (input && typeof input.url === 'string' ? input.url : '');
        const headers = init.headers;
        const signal = headerValue(headers, deps.switchHeader);
        let nextInit = init;
        if (state.body && signal.startsWith('claude-code') && typeof init.body === 'string') {
          const body = injectBodyShape(init.body, signal, state.sessionId, deps.fingerprint, deps.sentinelNotice);
          if (body !== init.body) nextInit = Object.assign({}, nextInit, { body });
        }
        // pi-ai's patched mergeHeaders strips the switch; do the same here so
        // the relay never sees this plugin-internal marker.
        if (signal && typeof nextInit.headers === 'object' && nextInit.headers !== null) {
          const copy = cloneHeaders(nextInit.headers);
          if (copy && typeof copy.delete === 'function') copy.delete(deps.switchHeader);
          nextInit = Object.assign({}, nextInit, { headers: copy });
        }
        // UA fallback for model discovery (which bypasses the request-headers
        // waterfall) and for any SDK path that did not take the guarded Headers.
        const ua = typeof deps.configuredUaFor === 'function' ? deps.configuredUaFor(url) : '';
        if (ua) {
          const copy = cloneHeaders(nextInit.headers);
          if (copy && typeof copy.set === 'function') copy.set('user-agent', ua);
          nextInit = Object.assign({}, nextInit, { headers: copy });
        }
        init = nextInit;
      } catch (e) {
        // Interception must never break a provider request. Pass it through.
      }
    }
    return original.call(this, input, init);
  };
  globalThis.fetch = wrapped;
  return () => { if (globalThis.fetch === wrapped) globalThis.fetch = original; };
}

/**
 * Install runtime mode on a context. Returns a handle whose `state` describes
 * what is live; `dispose()` restores global fetch. The waterfall listener is
 * owned by `ctx.on()` and removed with the plugin.
 */
function installRuntimeMode(ctx, deps) {
  const state = { active: false, ua: false, body: false, waterfall: false, fetch: false, sessionId: randomUUID() };
  if (ctx && typeof ctx.on === 'function') {
    ctx.on('llm-pi-ai/request-headers', (request, headers, next) => {
      const result = next();
      return state.active && state.ua ? guardUserAgent(result) : result;
    }, { prepend: true });
    state.waterfall = true;
  }
  let disposeFetch = () => {};
  if (ctx && typeof ctx.effect === 'function') {
    ctx.effect(() => {
      disposeFetch = createFetchInterceptor(state, deps);
      state.fetch = true;
      return () => { disposeFetch(); disposeFetch = () => {}; state.fetch = false; };
    });
  } else {
    disposeFetch = createFetchInterceptor(state, deps);
    state.fetch = true;
  }
  return {
    state,
    enable() { state.active = true; state.ua = true; state.body = true; },
    disable() { state.active = false; state.ua = false; state.body = false; },
    dispose() { state.active = false; disposeFetch(); }
  };
}

module.exports = {
  GuardedHeaders, guardUserAgent, headerValue, cloneHeaders,
  injectBodyShape, createFetchInterceptor, installRuntimeMode
};
