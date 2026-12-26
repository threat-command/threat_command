#!/usr/bin/env node
// Writes the Milestone 6b integration zh twins (packages/sim/scenarios/zh/m6b-{a,b,c}-*.json) WITHOUT recorded hashes: the real gen.rules/4 stock ruleset, a flat synthetic map, one or two
// real structures and the real power. `npm run scenario -- packages/sim/scenarios/zh/m6b-[abc]-*.json --packs <v4 pack> --record` adds the hashes (once, at the end of integration).
// Every expected number comes from the INI values (read independently by packages/importer/tests/realdata/oracle/m6bOracle.ts and the stock INI; the sources are named in each
// description) and EA's rules; the description states the arithmetic. None is read back from a run. `--out <dir>` writes elsewhere (drafts).
import { writeFileSync } from 'node:fs';

const argOut = process.argv.indexOf('--out');
const OUT = argOut >= 0 ? process.argv[argOut + 1] : fileURLToPath(new URL('../packages/sim/scenarios/zh/', import.meta.url));
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;

export const flat = (cells = 200) => ({ synthetic: { kind: 'flat', cells: [cells, cells], height: 0 } });
export const players = (usa = {}, china = {}, usaFaction = 'zh.FactionAmerica', chinaFaction = 'zh.FactionChina') => [
  { id: 'usa', faction: usaFaction, money: 5000, enemies: ['china'], ...usa },
  { id: 'china', faction: chinaFaction, money: 5000, enemies: ['usa'], ...china },
];
export const scenario = (name, description, over) => ({
  schema: 'gen.scenario/4', id: `zh.${name}`, description, ruleset: { pack: 'zh-rules', schema: '^4' }, seed: 7, map: flat(), players: players(), objects: [], commands: [],
  run: { maxTicks: 600 }, expect: [], ...over,
});
const written = [];
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
mkdirSync(OUT, { recursive: true });
export const out = (name, sc) => {
  if (only !== null && !name.startsWith(only)) return;
  writeFileSync(`${OUT}/${name}.json`, `${JSON.stringify(sc, null, 2)}\n`);
  written.push(name);
};
export const fire = (tick, object, power, pos, player = 'usa') => ({ tick, player, type: 'specialPower', objects: [object], power, ...(pos === undefined ? {} : { pos }) });
export const fireAt = (tick, object, power, target, player = 'usa') => ({ tick, player, type: 'specialPower', objects: [object], power, target });
export const buy = (tick, science, player = 'usa') => ({ tick, player, type: 'purchaseScience', science });
export const obj = (ref, template, owner, x, y, extra = {}) => ({ ref, template, owner, pos: [x, y], ...extra });

const modules = await Promise.all(['a', 'b', 'c', 'd'].map((p) => import(`./m6b-int-zh/${p}.mjs`).catch(() => null)));
for (const m of modules) if (m !== null) m.default({ scenario, players, out, fire, fireAt, buy, obj, flat });
console.log(`${written.length} scenarios written to ${OUT}`);
