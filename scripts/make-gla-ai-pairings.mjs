#!/usr/bin/env node
// Writes the 12 GLA pairings of the GLA milestone (G-D6; packages/sim/scenarios/zh/gla-ai-<a>-vs-<b>.json), Normal against Normal on Tournament Desert with the 12-side roster, WITHOUT
// recorded hashes: `npm run scenario -- packages/sim/scenarios/zh/gla-ai-*-vs-*.json --packs <v5 pack> --record` adds them (long runs). Each GLA side plays three games, every one of the
// 8 USA and China sides appears once, GLA-against-GLA twice; `usa-vs-gla` and `china-vs-demo` seat GLA second (plan 9).
// BOUNDS (behavioural, stated once at the integration with their reasons; the verdict is not a bound): both sides buy a science and launch at least two waves (the flag _LAUNCH_ATTACK rises
// twice); both fire a power; no unsupported kind. For each GLA side (plan 9): a tunnel network is built, and by tick 9,000 at least three workers stand and a Supply Stash exists, the economy
// that gathers (a scenario `event` check cannot select a player by box events, so the bound is on the objects). Two exemptions, each with its measured reason (EXEMPT below).
import { readFileSync, writeFileSync } from 'node:fs';

/** The recorded verdict and GLA facts of each pairing (measured by the integration run; the generator appends them to the description). */
const RESULTS = JSON.parse(readFileSync(new URL('./gla-ai-pairings-results.json', import.meta.url), 'utf8'));

const F = {
  gla: 'FactionGLA', demo: 'FactionGLADemolitionGeneral', stealth: 'FactionGLAStealthGeneral', toxin: 'FactionGLAToxinGeneral',
  usa: 'FactionAmerica', airforce: 'FactionAmericaAirForceGeneral', laser: 'FactionAmericaLaserGeneral', superweapon: 'FactionAmericaSuperWeaponGeneral',
  china: 'FactionChina', tank: 'FactionChinaTankGeneral', infantry: 'FactionChinaInfantryGeneral', nuke: 'FactionChinaNukeGeneral',
};
/** The object-name prefix of each GLA general's templates. */
const PREFIX = { gla: '', demo: 'Demo_', stealth: 'Slth_', toxin: 'Chem_' };
const PAIRS = [
  ['gla', 'usa'], ['gla', 'china'], ['gla', 'toxin'], ['demo', 'airforce'], ['demo', 'tank'], ['demo', 'stealth'],
  ['stealth', 'laser'], ['stealth', 'infantry'], ['toxin', 'superweapon'], ['toxin', 'nuke'], ['usa', 'gla'], ['china', 'demo'],
];
/**
 * A bound a side cannot meet, with the measured reason (the M6b precedent: a side defeated before the thing can exist is exempt, and the scenario says so).
 * key `<a>-vs-<b>` -> { seat, check: 'science' | 'power', text }
 */
const EXEMPT = {
  'stealth-vs-infantry': {
    seat: 1, check: 'science',
    text: 'EXEMPT: the Stealth General buys no science. Its first science needs rank 3 (every other side here buys one at tick 2) and it is defeated at tick 12,684 at rank 1, before it kills enough to rank up (Infantry General: rank 2 at tick 7,900, rank 3 at 9,857).',
  },
  'china-vs-demo': {
    seat: 1, check: 'power',
    text: 'EXEMPT: plain China fires no power. It reaches only rank 1 (a science at tick 2, no rank-up) before the Demolition General defeats it at tick 18,972, and its first power needs rank 3 (the same as the M6b pairings of plain China, which the AI loses before its Nuclear Missile Launcher can exist).',
  },
};

for (const [a, b] of PAIRS) {
  const id = `zh.gla-ai-${a}-vs-${b}`;
  const key = `${a}-vs-${b}`;
  const exempt = EXEMPT[key];
  const side = (who, index) => [
    ...(exempt?.seat === index && exempt.check === 'science' ? [] : [{ check: 'event', type: 'sciencePurchased', where: { player: index }, min: 1 }]),
    { check: 'aiEvent', player: who, type: 'aiFlag', where: { name: '_LAUNCH_ATTACK', value: true }, nth: 2, minTick: 1, maxTick: 72000 },
    ...(exempt?.seat === index && exempt.check === 'power' ? [] : [{ check: 'event', type: 'specialPowerFired', where: { player: index }, min: 1 }]),
  ];
  /** The GLA side's economy: a tunnel network built at some point; three workers and a Supply Stash standing at tick 9,000. */
  const glaSide = (general, index, owner) => {
    const p = PREFIX[general];
    return [
      { check: 'event', type: 'objectCreated', where: { template: `zh.${p}GLATunnelNetwork`, owner: index }, min: 1 },
      { check: 'templateCount', owner, template: `zh.${p}GLAInfantryWorker`, min: 3, max: 1000, atTick: 9000 },
      { check: 'templateCount', owner, template: `zh.${p}GLASupplyStash`, min: 1, max: 1000, atTick: 9000 },
    ];
  };
  const glaChecks = [...(a in PREFIX ? glaSide(a, 1, 'p1') : []), ...(b in PREFIX ? glaSide(b, 2, 'p2') : [])];
  const sc = {
    schema: 'gen.scenario/5',
    id,
    description: `${F[a]} (seat 1) against ${F[b]} (seat 2), Normal against Normal on Tournament Desert, the 12-side roster, up to 72,000 ticks. BEHAVIOURAL bounds (G-D6): each side buys at least one science, `
      + 'launches at least two attack waves (the AI flag _LAUNCH_ATTACK rises twice) and fires a special power; no unsupported action or condition kind is reported (aiUnsupported 0, measured in all twelve); '
      + `${a in PREFIX && b in PREFIX ? 'each GLA side' : 'the GLA side'} builds a tunnel network and has three workers and a Supply Stash standing at tick 9,000. `
      + 'The verdict (gameOver) is not bounded: a pairing may stalemate, and the recorded final hash and the tick it ended are what the recording keeps.'
      + (exempt === undefined ? '' : ` ${exempt.text}`)
      + ` ${RESULTS[key]}`,
    ruleset: { pack: 'zh-rules', schema: '^5' },
    seed: 7,
    map: { stockMap: 'zh.tournament-desert' },
    players: [{ id: 'p1', faction: `zh.${F[a]}`, enemies: ['p2'] }, { id: 'p2', faction: `zh.${F[b]}`, enemies: ['p1'] }],
    objects: [],
    skirmish: {
      map: 'zh.tournament-desert', spawnMapObjects: true,
      players: [{ id: 'p1', faction: `zh.${F[a]}`, start: 1, ai: { difficulty: 'normal' } }, { id: 'p2', faction: `zh.${F[b]}`, start: 2, ai: { difficulty: 'normal' } }],
    },
    roster: 'content/rosters/zh-all-sides.json',
    commands: [],
    run: { maxTicks: 72000 },
    expect: [...side('p1', 1), ...side('p2', 2), { check: 'event', type: 'aiUnsupported', max: 0 }, ...glaChecks],
  };
  writeFileSync(new URL(`../packages/sim/scenarios/zh/gla-ai-${a}-vs-${b}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
}
console.log(`${PAIRS.length} pairings written`);
