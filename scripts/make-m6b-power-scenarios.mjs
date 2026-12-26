#!/usr/bin/env node
// Writes the generated Milestone 6b power twins `packages/sim/scenarios/zh/m6b-power-<id>.json` (plan section 10: "Generated per template, `zh/m6b-power-<id>`") WITHOUT recorded hashes;
// `npm run scenario -- <files> --packs <v4 pack> --record` adds them. Run it with tsx: `GEN_ZH_DATA=<install> npx tsx scripts/make-m6b-power-scenarios.mjs [--out <dir>] [--list]`.
//
// Every number comes from the stock INI (INIZH.big.stock.bak, read here with the raw INI parser of @threat-command/formats and nothing from the importer or the pack): the SpecialPower block's ReloadTime,
// RequiredScience and SharedSyncedTimer, the Science block's prerequisites and purchase cost, the PlayerTemplate's StartingBuilding (the source of the power) and the OCLSpecialPower module on it
// (the OCL that the power requests). A power is generated when its source is a faction's starting building, its module is an `OCLSpecialPower`, a player has a button for it and its timer is
// shared-synced: that is the (usually science-gated) shared-synced kind (EA SpecialPowerModule.cpp, Player.cpp shared table) that the plan's lifecycle describes. Per power the twin checks:
//   - a science that can be bought (cost above 0): the power is refused `noScience` at tick 50; the science is bought at tick 100 (the player starts at the rank its prerequisites need);
//   - a science that cannot be bought (granted by a promotion or an upgrade): the player owns it from the start; no RequiredScience at all: nothing gates the power;
//   - the power fires at a target at tick 200 (`specialPowerFired` once, the OCL requested), and the same order one tick later is refused `notReady`;
//   - it is ready again exactly `reloadTicks` after the firing (ReloadTime x 30 / 1000 rounded up) and not a tick sooner;
// A shared-synced power is "ready" in the timer sense before its science is bought (EA Player.cpp getOrStartSpecialPowerReadyFrame answers `now` for a template with no entry); the science
// gate is the command's (`noScience`), so the twin does not claim the timer is closed.
// What each power DOES when it lands is pinned by the hand-written twins (`m6b-a-*`: A-10, carpet bomb, paradrop, EMP, leaflet, cash hack, ...); a generated twin checks the request, not the effect.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildVfs, decodeIniText, memorySource, parseIni } from '@threat-command/formats';
import { fileURLToPath } from 'node:url';

const argOut = process.argv.indexOf('--out');
const OUT = argOut >= 0 ? process.argv[argOut + 1] : fileURLToPath(new URL('../packages/sim/scenarios/zh/', import.meta.url));
const LIST = process.argv.includes('--list');
const ZH = process.env.GEN_ZH_DATA;
if (!ZH) throw new Error('GEN_ZH_DATA is not set');

const vfs = await buildVfs([{ name: 'INIZH.big', source: memorySource(new Uint8Array(readFileSync(join(ZH, 'INIZH.big.stock.bak')))) }]);
const blocks = [];
for (const k of vfs.list('data/ini').map((f) => f.key).filter((x) => x.endsWith('.ini')).sort()) blocks.push(...parseIni(decodeIniText(await vfs.read(k)), k).blocks);

const lc = (s) => s.toLowerCase();
const field = (b, key) => { for (let i = b.entries.length - 1; i >= 0; i--) { const e = b.entries[i]; if (e.kind === 'field' && lc(e.key) === lc(key)) return e; } return undefined; };
const val = (b, key) => field(b, key)?.values[0];
const vals = (b, key) => field(b, key)?.values ?? [];
const ticks = (ms) => Math.ceil((ms * 30) / 1000 - 1e-9); // EA parseDurationUnsignedInt: ceil of ms * LOGICFRAMES_PER_MSEC
const byType = (t) => blocks.filter((b) => b.type === t);

const powers = new Map(byType('SpecialPower').map((b) => [b.args[0], {
  name: b.args[0], reloadMs: Number(val(b, 'ReloadTime') ?? 0), science: val(b, 'RequiredScience') ?? null, shared: lc(val(b, 'SharedSyncedTimer') ?? 'No') === 'yes',
}]));
const sciences = new Map(byType('Science').map((b) => [b.args[0], {
  name: b.args[0], prereqs: vals(b, 'PrerequisiteSciences').filter((s) => lc(s) !== 'none'), cost: Number(val(b, 'SciencePurchasePointCost') ?? 0),
}]));
const objects = new Map(byType('Object').map((b) => [b.args[0], b]));
// a power a player can use has a button in the source's command set (`CommandButton ... SpecialPower = <template>`, listed in the object's `CommandSet`)
const buttons = new Map(byType('CommandButton').map((b) => [b.args[0], val(b, 'SpecialPower') ?? null]));
const commandSets = new Map(byType('CommandSet').map((b) => [b.args[0], b.entries.filter((e) => e.kind === 'field').map((e) => e.values[0])]));
const hasButton = (source, power) => {
  const set = commandSets.get(val(objects.get(source), 'CommandSet') ?? '');
  return set !== undefined && set.some((btn) => buttons.get(btn) === power);
};
const factions = byType('PlayerTemplate').filter((b) => lc(val(b, 'PlayableSide') ?? 'No') === 'yes' && /^(USA|China)$/i.test(val(b, 'BaseSide') ?? '') && !/Boss/.test(b.args[0]));

// the faction's side (scenario player), faction id and starting building
const rows = [];
for (const f of factions) {
  const start = val(f, 'StartingBuilding');
  const o = objects.get(start);
  if (o === undefined) continue;
  for (const m of o.entries.filter((e) => e.kind === 'block' && e.type === 'Behavior')) {
    const type = m.args[0];
    const template = val(m, 'SpecialPowerTemplate');
    if (template === undefined || !powers.has(template)) continue;
    rows.push({ faction: f.args[0], side: lc(val(f, 'BaseSide')) === 'usa' ? 'usa' : 'china', source: start, module: type, power: powers.get(template), ocl: val(m, 'OCL') ?? null });
  }
}

// hand-written twins already pin these powers' effects (and lifecycle): not generated again
const HAND = new Set(['SuperweaponA10ThunderboltMissileStrike', 'SuperweaponParadropAmerica', 'SuperweaponEMPPulse', 'SuperweaponLeafletDrop', 'SuperweaponCashHack', 'SuperweaponCarpetBomb']);
const kebab = (s) => s.replace(/_/g, '-').replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2').toLowerCase();

const seen = new Set();
const generated = [];
const skipped = [];
for (const r of rows) {
  const p = r.power;
  if (seen.has(p.name)) continue; // the first faction (declaration order) that gets the power
  seen.add(p.name);
  if (HAND.has(p.name)) { skipped.push([p.name, 'pinned by a hand-written m6b-a twin']); continue; }
  if (r.module === 'OCLSpecialPower' && !hasButton(r.source, p.name)) { skipped.push([p.name, `no button for it in ${r.source}'s command set: no player can fire it (a script's power)`]); continue; }
  if (r.module !== 'OCLSpecialPower') { skipped.push([p.name, `module ${r.module}: its twin is hand-written (m6b-a / m6b-b / m6b-c)`]); continue; }
  if (!p.shared) { skipped.push([p.name, 'its own timer (SharedSyncedTimer No): counts from the module\'s creation, not the shared-table lifecycle']); continue; }
  generated.push(r);
}
for (const [id, why] of skipped) if (LIST) console.log(`skip ${id}: ${why}`);

const flat = { synthetic: { kind: 'flat', cells: [200, 200], height: 0 } };
const mkPlayers = (r, extra) => {
  const mine = { id: r.side, faction: `zh.${r.faction}`, money: 5000, enemies: [r.side === 'usa' ? 'china' : 'usa'], ...extra };
  const other = r.side === 'usa'
    ? { id: 'china', faction: 'zh.FactionChina', money: 5000, enemies: ['usa'] } : { id: 'usa', faction: 'zh.FactionAmerica', money: 5000, enemies: ['china'] };
  return r.side === 'usa' ? [mine, other] : [other, mine];
};
mkdirSync(OUT, { recursive: true });
for (const r of generated) {
  const p = r.power;
  const sci = sciences.get(p.science);
  const reload = ticks(p.reloadMs);
  const gated = p.science !== null;
  const buyable = sci !== undefined && sci.cost > 0;
  const T = 100; // purchase
  const F = 200; // fire
  const pid = `zh.${p.name}`;
  const power = (extra) => ({ check: 'power', player: r.side, power: pid, ...extra });
  const rankNeeded = sci === undefined ? 1 : Math.max(1, ...sci.prereqs.map((s) => { const m = /Rank(\d)$/.exec(s); return m ? Number(m[1]) : 1; }));
  const owned = (sci?.prereqs ?? []).filter((s) => !/Rank\d$/.test(s) && !/^SCIENCE_(AMERICA|CHINA|GLA)$/.test(s));
  const playerExtra = buyable ? { rank: Math.max(rankNeeded, 1), ...(owned.length > 0 ? { sciences: owned.map((s) => `zh.${s}`) } : {}) } : gated ? { sciences: [`zh.${p.science}`] } : {};
  const reloadMsText = `ReloadTime ${p.reloadMs.toLocaleString('en-US')} ms = ${reload.toLocaleString('en-US')} ticks`;
  const start = F; // the first firing
  const fireCmd = (tick) => ({ tick, player: r.side, type: 'specialPower', objects: ['src'], power: pid, pos: [1000, 1000] });
  const intro = `The real ${r.faction.replace(/^Faction/, '')} starting building ${r.source} (OCLSpecialPower ${p.name}: ${reloadMsText}, RequiredScience ${p.science ?? 'none'}, SharedSyncedTimer Yes; `
    + `OCL ${r.ocl}) is placed finished. `;
  const scienceText = buyable
    ? `The player starts at rank ${playerExtra.rank} (ranks grant purchase points 1, 1, 1, 1, 3) and buys ${p.science} (PrerequisiteSciences ${sci.prereqs.join(' ') || 'none'}, cost ${sci.cost}) at tick ${T}; until then the order to fire is refused noScience (tick 50: the command is accepted exactly when its button is active, and the button needs the science), after it the power can be used (science owned at tick ${T}). `
    : gated ? `${p.science} cannot be bought (cost ${sci?.cost ?? 0}, it is granted by a promotion or an upgrade), so the player owns it from the start. `
      : 'The power names no science, so nothing gates it. ';
  const timerText = `A shared-synced timer lives on the player (EA Player.cpp 3293-3366): with no entry yet it answers "now", so the power is timer-ready from the start and what gates it is the science. `;
  const description = intro + scienceText + timerText
    + `INDEPENDENT BASIS (SpecialPowerModule.cpp 389-425 and 752-776, the INI values above): the power is fired at (1,000, 1,000) at tick ${start} (specialPowerFired once, the OCL requested once); `
    + `the same order at tick ${start + 1} is refused notReady; the timer is reset to ${start} + ${reload} = ${start + reload}: not ready at ${start + reload - 1}, ready at ${start + reload}. `
    + 'What the power does when it lands is pinned by the hand-written m6b-a twins; this twin pins the request, the gate and the timer.';
  const sc = {
    schema: 'gen.scenario/4', id: `zh.m6b-power-${kebab(p.name)}`, description, ruleset: { pack: 'zh-rules', schema: '^4' }, seed: 7, map: flat,
    players: mkPlayers(r, playerExtra),
    objects: [{ ref: 'src', template: `zh.${r.source}`, owner: r.side, pos: [200, 200] }],
    commands: [
      ...(buyable ? [fireCmd(50), { tick: T, player: r.side, type: 'purchaseScience', science: `zh.${p.science}` }] : []),
      fireCmd(start), fireCmd(start + 1),
    ],
    run: { maxTicks: start + reload + 30 },
    expect: [
      ...(buyable ? [
        { check: 'event', type: 'commandRejected', where: { reason: 'noScience', tick: 50 }, count: 1 },
        { check: 'science', player: r.side, science: `zh.${p.science}`, owns: false, atTick: T - 1 }, { check: 'science', player: r.side, science: `zh.${p.science}`, owns: true, atTick: T },
      ] : []),
      power({ ready: true, atTick: start - 1 }),
      { check: 'event', type: 'specialPowerFired', where: { tick: start }, count: 1 },
      { check: 'event', type: 'specialPowerFired', count: 1 },
      { check: 'event', type: 'oclRequested', where: { tick: start }, count: 1 },
      { check: 'event', type: 'commandRejected', where: { reason: 'notReady', tick: start + 1 }, count: 1 },
      { check: 'event', type: 'commandRejected', count: buyable ? 2 : 1 },
      power({ ready: false, atTick: start + 2 }), power({ ready: false, atTick: start + reload - 1 }), power({ ready: true, atTick: start + reload }),
      power({ fired: 1 }),
    ],
  };
  writeFileSync(join(OUT, `m6b-power-${kebab(p.name)}.json`), `${JSON.stringify(sc, null, 2)}\n`);
  if (LIST) console.log(`gen  ${p.name}  <- ${r.faction} ${r.source}, ${buyable ? `buy ${p.science} (cost ${sci.cost}, rank ${playerExtra.rank})` : `owns ${p.science}`}, reload ${reload}`);
}
console.log(`${generated.length} power twins written to ${OUT}; ${skipped.length} powers skipped`);
