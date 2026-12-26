// Appends the integration re-record notes of scripts/gla-int-rerecord-notes.json to the description of each named zh scenario (idempotent). The generators write descriptions without
// them, so run this after regenerating a scenario and before `--record`. Usage: node scripts/apply-rerecord-notes.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const notes = JSON.parse(readFileSync(new URL('./gla-int-rerecord-notes.json', import.meta.url), 'utf8'));
let changed = 0;
for (const [id, note] of Object.entries(notes)) {
  const path = new URL(`../packages/sim/scenarios/zh/${id.replace(/^zh\./, '')}.json`, import.meta.url);
  const s = JSON.parse(readFileSync(path, 'utf8'));
  if (s.description.includes(note)) continue;
  s.description = `${s.description} ${note}`;
  writeFileSync(path, `${JSON.stringify(s, null, 2)}\n`);
  changed++;
}
console.log(`${changed} descriptions extended`);
