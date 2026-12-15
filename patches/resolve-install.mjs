#!/usr/bin/env node
/**
 * Locate the DSH INSTALLATION's own node_modules from a plain `node` process.
 *
 * DSH 0.3.x ships `@deepseek-ai/dsh-llm-pi-ai` and `@earendil-works/pi-ai`
 * inside the CLI package's node_modules, not in the profile's. The Host plugin
 * uses `ctx.get('profileContext').installAnchor`; a standalone patch script has
 * no Cordis context, so it derives the same place from the running Node
 * executable and the documented npm-global / nvm / pnpm layouts. This is the
 * fallback that makes the manual patch commands work on 0.3.x and Windows.
 */
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

const DSH_PACKAGE = ['node_modules', '@deepseek-ai', 'dsh'];

/** Candidate installation roots, most trustworthy first. */
export function installationRoots() {
  const roots = [];
  const add = (dir) => {
    if (typeof dir === 'string' && dir.length > 0 && roots.indexOf(dir) === -1) roots.push(dir);
    // Desktop packs the CLI inside a read-only app.asar. A plain `node` on
    // PATH cannot traverse the archive, but electron-builder unpacks some
    // packages into app.asar.unpacked as real, writable files; DSH itself uses
    // this mapping for native resources, so try that twin as a second root.
    if (typeof dir === 'string') {
      const m = /([\\/])([^\\/]*\.asar)(?=[\\/]|$)/i.exec(dir);
      if (m !== null) {
        const twin = dir.slice(0, m.index) + m[1] + m[2].replace(/\.asar$/i, '.asar.unpacked') + dir.slice(m.index + m[0].length);
        if (roots.indexOf(twin) === -1) roots.push(twin);
      }
    }
  };
  const addChildren = (dir, suffix) => {
    try {
      for (const name of readdirSync(dir)) add(join(dir, name, ...suffix));
    } catch { /* absent on this platform / layout */ }
  };

  // Trusted shell environment (dsh-shell-env sets DSH_INSTALL_DIR).
  add(process.env.DSH_INSTALL_DIR);
  const home = process.env.DSH_HOME || join(homedir(), '.dsh');
  add(join(home, 'node_modules', '@deepseek-ai', 'dsh'));

  // npm global install: <node-prefix>/lib/node_modules/@deepseek-ai/dsh on
  // macOS/Linux; on Windows the Node executable and npm's global prefix differ,
  // so %APPDATA%\npm is checked separately below.
  for (const exe of [process.env.DSH_NODE_EXECUTABLE, process.execPath]) {
    if (typeof exe !== 'string' || exe.length === 0) continue;
    add(join(dirname(exe), '..', 'lib', ...DSH_PACKAGE));
    add(join(dirname(exe), '..', ...DSH_PACKAGE));
  }

  const appdata = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
  add(join(appdata, 'npm', ...DSH_PACKAGE));
  add(join(appdata, '..', 'Local', 'pnpm', 'global', '5', ...DSH_PACKAGE));
  add(join(homedir(), '.local', 'share', 'pnpm', 'global', '5', ...DSH_PACKAGE));
  addChildren(join(homedir(), '.nvm', 'versions', 'node'), ['lib', ...DSH_PACKAGE]);
  addChildren(join(homedir(), '.local', 'share', 'pnpm', 'global'), DSH_PACKAGE);
  addChildren(join(appdata, '..', 'Local', 'pnpm', 'global'), DSH_PACKAGE);
  return roots;
}

/**
 * Resolve a file inside the installation's node_modules.
 * @param {string[]} parts - path segments after `node_modules/`, e.g.
 *   `['@earendil-works', 'pi-ai', 'dist', 'api', 'anthropic-messages.js']`.
 * @returns {string|undefined} absolute path, or undefined when not found.
 */
export function resolveInstalledFile(parts) {
  for (const root of installationRoots()) {
    const candidate = join(root, 'node_modules', ...parts);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}
