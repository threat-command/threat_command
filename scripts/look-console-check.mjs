#!/usr/bin/env node
// Counts the WebGL warnings a game page logged (a warning is not an error, so a check of "0 console errors" misses them, and every draw that logs one has failed):
//   node scripts/look-console-check.mjs <console log of Agent Brave (.playwright-mcp/console-*.log)>...
// It prints one line per file and exits 1 when any file has a `GL_INVALID_OPERATION` line (the "Two textures of different types use the same sampler location" kind) or a
// "too many errors" line (the browser stopped reporting after 256), 0 when every file is clean, 2 on usage.
import { readFileSync } from 'node:fs';

const files = process.argv.slice(2);
if (files.length === 0) { console.error('usage: look-console-check.mjs <console log>...'); process.exit(2); }
let bad = 0;
for (const f of files) {
  const lines = readFileSync(f, 'utf8').split('\n');
  const gl = lines.filter((l) => /GL_INVALID_(OPERATION|ENUM|VALUE)|GL_OUT_OF_MEMORY/.test(l));
  const flood = lines.filter((l) => /WebGL: too many errors/.test(l)).length;
  const kinds = new Map();
  for (const l of gl) { const m = /(GL_[A-Z_]+: [^@]*)/.exec(l); const k = m ? m[1].replace(/\s+$/, '') : l.slice(0, 80); kinds.set(k, (kinds.get(k) ?? 0) + 1); }
  console.log(`${f}: ${gl.length} GL warnings${flood > 0 ? ' (the browser stopped reporting: too many)' : ''}`);
  for (const [k, n] of kinds) console.log(`  ${n} x ${k}`);
  if (gl.length > 0 || flood > 0) bad++;
}
process.exit(bad > 0 ? 1 : 0);
