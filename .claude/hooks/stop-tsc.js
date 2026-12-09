#!/usr/bin/env node
// Stop hook: run the project's own `tsc --noEmit` once per response when
// .ts/.tsx files changed since the last successful check.
// Exit 2 (with errors on stderr) makes Claude fix them before finishing.
// Never downloads anything: uses node_modules/.bin/tsc only.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const FALLBACK_WINDOW_MS = 30 * 60 * 1000; // first run: look back 30 min
const TSC_TIMEOUT_MS = 150 * 1000;
const MAX_ERROR_LINES = 40;

function readStdin() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

function changedTsFiles(cwd, sinceMs) {
  const r = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'],
    { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) return null; // not a git repo -> skip
  return r.stdout.split('\n')
    .filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes('node_modules/'))
    .filter((f) => {
      try { return fs.statSync(path.join(cwd, f)).mtimeMs > sinceMs; } catch { return false; }
    });
}

function main() {
  const input = readStdin();
  if (input.stop_hook_active) return 0; // already re-prompted once: avoid loops
  const cwd = input.cwd || process.cwd();
  const tsconfigPath = path.join(cwd, 'tsconfig.json');
  if (!fs.existsSync(tsconfigPath)) return 0;
  // A project that ships its own copy of this hook runs it itself: don't double-run.
  const projectCopy = path.join(cwd, '.claude', 'hooks', 'stop-tsc.js');
  if (path.resolve(__filename) !== path.resolve(projectCopy) && fs.existsSync(projectCopy)) return 0;

  const tscBin = path.join(cwd, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc');
  if (!fs.existsSync(tscBin)) return 0;

  const key = crypto.createHash('sha1').update(path.resolve(cwd)).digest('hex').slice(0, 16);
  const marker = path.join(os.tmpdir(), `claude-stop-tsc-${key}`);
  let since = Date.now() - FALLBACK_WINDOW_MS;
  try { since = fs.statSync(marker).mtimeMs; } catch { /* first run */ }

  const changed = changedTsFiles(cwd, since);
  if (!changed || changed.length === 0) return 0;

  const started = Date.now();
  // Solution-style tsconfig (with "references") needs build mode to check anything.
  const usesReferences = /"references"\s*:/.test(fs.readFileSync(tsconfigPath, 'utf8'));
  const args = usesReferences ? ['-b', '--noEmit'] : ['--noEmit', '-p', 'tsconfig.json'];
  const r = spawnSync(tscBin, args,
    { cwd, encoding: 'utf8', timeout: TSC_TIMEOUT_MS, shell: process.platform === 'win32' });

  if (r.error) {
    process.stderr.write(`[stop-tsc] tsc could not run: ${r.error.message}\n`);
    return 0; // tool failure is not a type error: don't block
  }
  if (r.status === 0) {
    fs.writeFileSync(marker, String(started));
    return 0;
  }
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n');
  const shown = out.slice(0, MAX_ERROR_LINES).join('\n');
  const more = out.length > MAX_ERROR_LINES ? `\n... (${out.length - MAX_ERROR_LINES} more lines)` : '';
  process.stderr.write(`tsc ${args.join(' ')} failed (${changed.length} changed TS file(s)). Fix these type errors before finishing:\n${shown}${more}\n`);
  return 2;
}

process.exit(main());
