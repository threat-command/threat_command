#!/usr/bin/env node
// Writes the 16 general pairings of Milestone 6b WP-D (packages/sim/scenarios/zh/m6b-ai-<usa-side>-vs-<china-side>.json), Normal against Normal on Tournament Desert with the eight-side
// roster, WITHOUT recorded hashes: `npm run scenario -- packages/sim/scenarios/zh/<file> --packs <packs> --record` adds them (the long runs, one per file).
// The bounds are behavioural and stated here once (plan 10): both sides buy a science, launch at least two waves, report no unsupported kind; the verdict is a bound, not a number.
// Power-fire bounds (a superweapon fired by tick 54,000) are added at integration, when WP-A's real modules are in the pack the pairings run on (`--with-power-bounds`).
import { writeFileSync } from 'node:fs';

const withPower = process.argv.includes('--with-power-bounds');
const USA = { usa: 'FactionAmerica', air: 'FactionAmericaAirForceGeneral', laser: 'FactionAmericaLaserGeneral', superw: 'FactionAmericaSuperWeaponGeneral' };
const CHINA = { china: 'FactionChina', tank: 'FactionChinaTankGeneral', infantry: 'FactionChinaInfantryGeneral', nuke: 'FactionChinaNukeGeneral' };
const lines = [];
for (const [uk, uf] of Object.entries(USA)) {
  for (const [ck, cf] of Object.entries(CHINA)) {
    const id = `zh.m6b-ai-${uk}-vs-${ck}`;
    // MEASURED at integration (recorded once, with the reason). Plain China (FactionChina) fires no special power against plain USA or the Air Force general: it is defeated first
    // (USA wins at tick 21,286 against plain USA, with its one power plant, a few hundred credits and rank 2 only at tick 18,567), so it never reaches the Nuclear Missile Launcher
    // (Propaganda Center, SCIENCE_NukeLauncher, 5,000 credits, 60 s build). It is NOT a gating bug: the same AI with rank 3 and 60,000 credits against an idle USA buys Artillery Barrage at tick 2
    // and fires it from tick 4 on, and fires the Neutron Missile at ticks 42,518 and 53,318 (the launcher comes 15th in its build list). Every other pairing fires on both sides.
    const noPower = (who) => who === 2 && ck === 'china' && (uk === 'usa' || uk === 'air');
    const side = (who, index) => [
      { check: 'event', type: 'sciencePurchased', where: { player: index }, min: 1 },
      { check: 'aiEvent', player: who, type: 'aiFlag', where: { name: '_LAUNCH_ATTACK', value: true }, nth: 2, minTick: 1, maxTick: 72000 },
      ...(withPower && !noPower(index) ? [{ check: 'event', type: 'specialPowerFired', where: { player: index }, min: 1 }] : []),
    ];
    const sc = {
      schema: 'gen.scenario/4',
      id,
      description: `${uf} (usa) against ${cf} (china), Normal against Normal on Tournament Desert, the eight-side roster, 10,000 credits, up to 72,000 ticks. BEHAVIOURAL bounds (plan 10): each side buys at least one `
        + 'science (sciencePurchased), launches at least two attack waves (the AI flag _LAUNCH_ATTACK rises twice), '
        + (withPower ? `fires at least one special power (specialPowerFired: a general power, a superweapon or a unit ability)${uk === 'usa' || uk === 'air' ? (ck === 'china' ? ' (EXCEPT plain China here: it is defeated before its Nuclear Missile Launcher exists, see the generator: not a gating bug)' : '') : ''}, ` : '')
        + 'and no unsupported action or condition kind is reported beyond the budget below. '
        + 'The verdict (gameOver) is not bounded here: a pairing may stalemate, and the recorded final hash and the tick it ended are what the recording keeps.'
        + (uk === 'superw' && ck === 'tank' ? " Follow-up to Milestone 6b (projectile collision): a shell or missile now explodes where it first touches an object its weapon collides with, so every fight differs from the one recorded before; this pairing's game, which USA won at tick 36,766, is now won by China at tick 29,652. The bounds are unchanged and hold; the verdict stays unbounded, as above." : ''),
      ruleset: { pack: 'zh-rules', schema: '^4' },
      seed: 7,
      map: { stockMap: 'zh.tournament-desert' },
      players: [{ id: 'usa', faction: `zh.${uf}`, enemies: ['china'] }, { id: 'china', faction: `zh.${cf}`, enemies: ['usa'] }],
      objects: [],
      skirmish: {
        map: 'zh.tournament-desert', spawnMapObjects: true,
        players: [{ id: 'usa', faction: `zh.${uf}`, start: 1, ai: { difficulty: 'normal' } }, { id: 'china', faction: `zh.${cf}`, start: 2, ai: { difficulty: 'normal' } }],
      },
      roster: 'content/rosters/zh-usa-china-m6b.json',
      commands: [],
      run: { maxTicks: 72000 },
      expect: [...side('usa', 1), ...side('china', 2), { check: 'event', type: 'aiUnsupported', max: 8 }],
    };
    writeFileSync(new URL(`../packages/sim/scenarios/zh/m6b-ai-${uk}-vs-${ck}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
    lines.push(id);
  }
}
console.log(`${lines.length} pairings written`);
