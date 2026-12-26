// The skirmish AI builds and uses Argent's FI-6 items (docs/plans/2050-faction-identity.md section 5 and FI-6a; .scratch/fi6-ai-architect.md section 3). Real 2050 matches on a small generated
// map, as `npm run balance` plays them, with the `abilities` doctrine feature on (the shipped plans carry it). The fixed layouts in packages/sim/tests/aiplayer pin each rule; what a chaotic real
// match can show is an invariant and a count. The harness is packages/mapkit/cli/balance/factionUse.ts; this file holds only Argent's data:
//   items       what the AI must build and use, each with the evidence that it used it (a power press, an `aiRule`, damage dealt, an effect event);
//   exempt      roster entries that need no item, each with a reason;
//   KNOWN_OPEN  the exact set of items that fail today: the gate is red if the failing set differs from it in either direction.
// Rows: base (v Kiln, Fray and Null Directive, seeds 1 to 3), long (the same for 20 minutes: solar.io counts long games as real ones), the Skyward, Hardlight and Netrunner general rows, the
// late-pressure row (Hardlight v an Ironclad Kiln, first twelve recipes, 30 minutes; K11: the Ironclad general took the Defensive mode's defences) and the Argent mirror (the only match in which Argent meets aircraft before Kiln and Fray fly: Overwatch, Lumen, Perch).
import { describe, expect, it } from 'vitest';
import { rosterIndexOf } from '../cli/balance/rosterUse';
import { completeness, gateCheck, invariantFailures, ownSides, playOne, playSpec, tableOf, tally, CI_MIN } from '../cli/balance/factionUse';
import type { FactionSpec, UseItem } from '../cli/balance/factionUse';
import type { U2050FactionName } from '../cli/u2050Host';

const SEEDS = [1, 2, 3];
const OPPONENTS: U2050FactionName[] = ['Kiln', 'Fray', 'NullDirective'];

const ITEMS: readonly UseItem[] = [
  { id: 'brace', unit: 'Warden', powers: ['Ability_WardenBrace'], used: [{ kind: 'power', id: 'Ability_WardenBrace' }] },
  { id: 'overwatch', unit: 'Lancer', powers: ['Ability_LancerOverwatch'], used: [{ kind: 'power', id: 'Ability_LancerOverwatch' }] },
  { id: 'blink', unit: 'Wraith', powers: ['Ability_WraithBlink'], used: [{ kind: 'power', id: 'Ability_WraithBlink' }] },
  { id: 'override', unit: 'Wraith', powers: ['Ability_WraithOverride'], used: [{ kind: 'power', id: 'Ability_WraithOverride' }] },
  { id: 'recall', unit: 'Mender', powers: ['Ability_MenderRecall'], used: [{ kind: 'power', id: 'Ability_MenderRecall' }] },
  { id: 'projector', unit: 'Vigil', powers: ['Ability_VigilProjector'], used: [{ kind: 'power', id: 'Ability_VigilProjector' }] },
  { id: 'sensorStake', unit: 'Dart', powers: ['Power_SensorStake'], used: [{ kind: 'power', id: 'Power_SensorStake' }] },
  { id: 'perch', unit: 'Mantis', powers: ['Ability_MantisPerch'], used: [{ kind: 'power', id: 'Ability_MantisPerch' }] },
  { id: 'lineRun', unit: 'Comet', powers: ['Ability_CometLineRun'], used: [{ kind: 'power', id: 'Ability_CometLineRun' }] },
  { id: 'meshRefill', unit: 'Shrike', used: [{ kind: 'rule', id: 'meshRefill' }], note: 'the Shrike flies to the Mesh to reload (a doctrine rule, not a power)' },
  { id: 'kiteForward', unit: 'Kite', used: [{ kind: 'rule', id: 'kiteForward' }], note: 'the Kite carries the Mesh one hop past a pylon (a doctrine pass, not a power): it is held at the point nearest the army from which it is joined, told once for each order to a point held through a pylon' },
  { id: 'pierce', unit: 'Needle', used: [{ kind: 'fought', unit: 'Needle' }], note: 'engine: the rail round pierces a line; built and fought' },
  { id: 'railPierce', unit: 'RailBattery', used: [{ kind: 'fought', unit: 'RailBattery' }], note: 'engine: as the Needle; built and fought' },
  { id: 'aegis', unit: 'Sabre', used: [{ kind: 'fought', unit: 'Sabre' }], note: 'engine: the shield absorbs a hit; built and fought' },
  { id: 'chain', unit: 'Lumen', used: [{ kind: 'fought', unit: 'Lumen' }], note: 'engine: the beam chains across aircraft; built and fought' },
  { id: 'hushPulse', unit: 'Hush', powers: ['Ability_HushPulse'], used: [{ kind: 'power', id: 'Ability_HushPulse' }], note: 'the Hush pulse: the doctrine pass hushForward.ts takes the Hush with the army and hush.ts presses when 400 credits of enemy ability holders and aura sources stand within 200' },
  { id: 'hushJam', unit: 'Hush', used: [{ kind: 'jammed', unit: 'Hush' }], note: 'engine: enemy defences in its radius lose range; the Hush has no weapon, so the evidence is a jammed defence' },
  { id: 'shade', unit: 'Shade', used: [{ kind: 'created', template: 'ShadeMunition' }], note: 'the Shade drops its loitering munitions' },
  { id: 'interceptor', unit: 'Interceptor', used: [{ kind: 'intercepted', unit: 'Interceptor' }], note: 'an Interceptor spends a missile of its clip to shoot down a shell or missile aimed at it or a friend (a point-defence shot, combat/pointDefense.ts)' },
  { id: 'ferry', unit: 'Ferry', used: [{ kind: 'delivered', unit: 'Ferry' }], note: 'the flying harvester delivers supply' },
  { id: 'exchange', unit: 'DropPad', used: [{ kind: 'cash', unit: 'DropPad' }], note: 'the Exchange pays surplus power as money' },
  // the Skyward general (A1a): the Raider plays from the air. Played in the `skyward` row only; the pool counts it
  { id: 'talon', unit: 'Talon', used: [{ kind: 'fought', unit: 'Talon' }], note: 'Skyward: the interceptor drone, built from the start and sent to raid; built and fought' },
  { id: 'stratos', unit: 'Stratos', used: [{ kind: 'fought', unit: 'Stratos' }], note: 'Skyward: the armed flying Mesh node, from the start; built and fought (its light guns and the Mesh it carries)' },
  // the Hardlight general (A1b): the Turtle plays from behind its walls. Played in the `hardlight` row only; the pool counts it
  { id: 'canopy', unit: 'Canopy', used: [{ kind: 'science', id: 'Science_Card_Hardlight_R2_Canopy' }], note: 'Hardlight: the dome carrier, built once the rank 2 card is held (it has no weapon: the evidence is the card bought, a `sciencePurchased` event; the unit science it grants is not bought)' },
  { id: 'standFast', unit: '', powers: ['Power_StandFast'], used: [{ kind: 'power', id: 'Power_StandFast' }], note: 'Hardlight capstone: the doctrine pass (doctrine/standFast.ts) presses it when a hurt wall or dome has enemy units beside it' },
  // the Netrunner general (A1c): the Economist fights inside its own Mesh. Played in the `netrunner` row only; the pool counts it
  { id: 'rookery', unit: 'Rookery', used: [{ kind: 'science', id: 'Science_Card_Netrunner_R2_Rookery' }], note: 'Netrunner: the drone carrier, built once the rank 2 card is held (the evidence is the card bought; its drones are the Rookery\'s own weapon)' },
  { id: 'totalNetwork', unit: '', powers: ['Power_TotalNetwork'], used: [{ kind: 'power', id: 'Power_TotalNetwork' }], note: 'Netrunner capstone: the doctrine pass (doctrine/totalNetwork.ts) presses it when five or more units fight outside the Mesh' },
  { id: 'strikeCorridor', unit: '', powers: ['Power_StrikeCorridor'], used: [{ kind: 'power', id: 'Power_StrikeCorridor' }], note: 'Skyward capstone: the doctrine pass (doctrine/strikeCorridor.ts) draws a line through the densest enemy structures' },
];

const SPEC: FactionSpec = {
  name: 'Argent',
  rows: [
    { id: 'base', why: 'every item by default: v Kiln, v Fray, v Null Directive, seeds 1 to 3', minutes: 12, matches: OPPONENTS.flatMap((opponent) => SEEDS.map((seed) => ({ opponent, seed }))) },
    { id: 'long', why: 'v Kiln, Fray and Null Directive for 20 minutes: an ordinary skirmish length (solar.io, 2026-11-13: long games count). The late items (Drop Pad, Comet, Shade, Vigil, Wraith) have the time to come', minutes: 20, matches: OPPONENTS.flatMap((opponent) => SEEDS.map((seed) => ({ opponent, seed }))) },
    { id: 'skyward', why: 'the Skyward general (A1a) v Kiln, Fray and Null Directive, seeds 1 to 3, 20 minutes: the added units, a card at each rank and the capstone', minutes: 20, generals: { Argent: 'skyward' }, matches: OPPONENTS.flatMap((opponent) => SEEDS.map((seed) => ({ opponent, seed }))) },
    { id: 'hardlight', why: 'the Hardlight general (A1b) v Kiln, Fray and Null Directive, seeds 1 to 3, 20 minutes: the Canopy, the fortress build, a card at each rank and Stand Fast', minutes: 20, generals: { Argent: 'hardlight' }, matches: OPPONENTS.flatMap((opponent) => SEEDS.map((seed) => ({ opponent, seed }))) },
    // The late-pressure row takes the first twelve recipes in release-reference order: small generated map seed 1; sim seeds 1 to 6, Hardlight start 1 then start 2 for each.
    // Normal against Normal, default cash, no no-rush window. Keep all six original recipes; this extends the sample without swapping out individual misses.
    { id: 'latePressure', why: 'the Hardlight general v an Ironclad Kiln (K11: Kiln has generals, no Defensive mode; Ironclad holds the defences) for 30 minutes on small map seed 1, sim seeds 1 to 6 from both starts', minutes: 30, generals: { Argent: 'hardlight', Kiln: 'ironclad' }, matches: [1, 2, 3, 4, 5, 6].flatMap((seed) => [{ opponent: 'Kiln' as const, seed, start: 1 as const }, { opponent: 'Kiln' as const, seed, start: 2 as const }]) },
    { id: 'netrunner', why: 'the Netrunner general (A1c) v Kiln, Fray and Null Directive, seeds 1 to 3, 20 minutes: the Forward Relay, the Rookery, a card at each rank and Total Network', minutes: 20, generals: { Argent: 'netrunner' }, matches: OPPONENTS.flatMap((opponent) => SEEDS.map((seed) => ({ opponent, seed }))) },
    { id: 'mirror', why: 'Argent v Argent: the only real match in which Argent faces aircraft (Overwatch, Lumen, Perch); counts for every item', minutes: 12, matches: SEEDS.map((seed) => ({ opponent: 'Argent' as const, seed })) },
  ],
  items: ITEMS,
  exempt: {
    ArgentWall: 'generic, kept as is',
    Depot: 'generic, kept as is',
    FusionPlant: 'generic, kept as is',
    Foundry: 'generic, kept as is (no longer needs the Depot)',
    FlightDeck: 'generic production building; built as the gate for the air items above',
    MusterPoint: 'generic, kept as is',
    Cipher: 'a Tap hacker (FI-5); the AI builds none since FI-8 D7 (aiTaps), human players still use it',
    Conductor: 'drone carrier gated by the Mesh (FI-3)',
    Longbow: 'retune only: the Mesh range bonus (FI-3)',
    Mason: 'kept as is; builds the Relay Pylon',
    ForwardRelay: 'a Mesh node with point defence (FI-3, task D)',
    RelayPylon: 'a Mesh node and the Seer Lenses detector (FI-3)',
    OpsCenter: 'research only; its Signals Intercept is a Zero Hour power kept as is',
    OrbitalLance: 'the structure of the Drone Cloud superweapon, proven by the aiPowers gate (FI-7 S1)',
    Power_DroneCloud: 'the Drone Cloud superweapon: fired and steered by the aiPowers gate (FI-7 S1)',
    CommandHub: 'the headquarters: the base starts with it, and a lost one is raised again by the build list (report threat_command-21), not an FI-6 behaviour',
    Power_Blind: 'a general power the headquarters hosts, fired and gated by aiPowers (FI-7 V)',
    Power_Hardline: 'a general power the headquarters hosts, fired and gated by aiPowers (FI-7 A2)',
    Power_Recall: 'a general power the headquarters hosts, fired and gated by aiPowers (FI-7 A3)',
    Power_RelayDrop: 'a general power the headquarters hosts, fired and gated by aiPowers (FI-7 A1)',
    Power_MeshHack: 'the hack the headquarters hosts, fired by the registry (abilities.ts, GLOBAL_PLANS)',
    Ability_WardenCapture: 'neutral-building capture by ordinary infantry (all factions), not FI-6',
  },
  // Recorded on the Argent build order of FI-6 piece 3 (21 matches). The Hush's jam now passes (it moves with the match and its evidence is chance). The Projector fires since the Vigil Guard, a
  // one-Vigil team that stays home, stands still when raiders come to the base. Under the headroom of 5 (marked LOW): the Lumen's chain (built 2, used 8: it is built only against enemy air).
  // solar.io, 2026-11-14: the Wraith's Override and the Mender's Recall are built but never used (0 times) in these matches. Ship Argent with the two marked open and revisit after Kiln and Fray.
  // The fixed-layout tests prove each rule: wraithAbilities (Override) and recallProjectorAbilities (Recall).
  // Open map (switch-on, docs/plans/base-shield.md), re-measured over the same 21 matches: the Wraith's Override is used (3 times, LOW); the Mender's Recall is still never used; the Hush's jam is built 10 times and
  // used 0 times. Traced (docs/plans/base-shield.md, "Traced after the switch-on"): not the shields. The Hush belongs only to Wave Heavy (2 Vigils and a Hush); the first Vigil goes to Vigil Guard, so the
  // team sits queued at home with the Hush in it and never launches, in the fog build too. A Hush that does launch walks up to a shielded defence (44 from a Sentinel) and jams it. A doctrine question for the Argent plan.
  // FI-7 close-out: the Hush's jam is chance and moves with the base layout (used 6 times in one layout of the Lance and its pylons, 0 in the next; built 12 to 13 either way), so it stays open with the Recall.
  // Capture targeting (the AI stops capturing scenery, packages/sim/src/specialAbility/captureTarget.ts) moved every game: the Sabre's Aegis, built 4 times, was used 0 times in the pool (chance of the layout, like the Hush's jam).
  // FI-8 (no Hackers team, wave build limit, Silo saving moved every game): the Mender's Recall and the Sabre's Aegis are used in the new pool and leave the list; the Hush's jam stays open.
  // Turning defences (the Rotary Turret, Interceptor and Rail Battery aim their heads, 180°/s) moved every game: the Mender's Recall, used in the FI-8 pool, had 0 uses in the new one. It needs a
  // loaded Mender with hurt infantry, chance of the fight like before FI-8 (solar.io 2026-11-14 shipped it open); its rule is proven by recallProjectorAbilities.
  // Herald +4 power (Null Directive weaker, 2026-11-26) moved the three long games against it: Darts are built in fewer of them (7 against 17) and the Sensor stake, used 5 times in that
  // pool, had 0 uses. It needs a Dart engaged beside three armed units with no Mesh node near: chance of the fight, only the long v Null Directive games build Darts. Its rule is proven by abilities.test.ts.
  // Mirrored 2050 AI bases (2026-11-27) moved every game: the Sensor stake is used in the new pool and leaves the list.
  // The idle-enemy hold fix (2026-12-09) moved every game again: the Mender's Recall is used in the new pool and leaves the list.
  // The rank gate on the 2050 power shortcuts (2026-12-12: the AI no longer presses Hardline before it owns the card) moved every game: the Sensor stake (25 Darts built) had 0 uses.
  // Measured on the nine long games: a Dart stood engaged beside three armed units on 438 half-second samples and a Mesh node already covered them on all 438, so the rule rightly held
  // the stake. Before the gate it was 694 samples, 44 of them uncovered, all in one game (v Null Directive, seed 2), and that game made every use. Chance of the fight; the rule is
  // proven by abilities.test.ts.
  // AI roster D2 (2026-12-12, which carries the same rank gate; measured on d28ab2df1 with every hash and save re-recorded): Argent's new plan fields Darts in more games and the
  // Sensor stake is used in the new pool, so it leaves the list again.
  // The merged AI roster track (2026-12-13; measured on the 21 matches of this pool with every hash and save re-recorded, hoth): the Wraith's Override is built 19 times and used 0 (blink 2, LOW), the
  // Mender's Recall built 32 times and used 0; the Vigil's projector is used 4 times (a full-suite run of main 946b2e903 had it and the Recall at 0 uses) and the Sensor stake 13. The track did not touch either rule (no commit
  // since 946b2e903 changes the Override or Recall code in doctrine/abilities.ts; recallProjectorAbilities and wraithAbilities still prove them), and both have gone 0 and back before on layout moves (the notes above):
  // the Override needs an enemy defence the wave stands in range of with the Wraith's Override ready, the Recall a loaded Mender beside hurt infantry, so both are the chance of the fight in these
  // 21 games, not a lost rule. Pinned open with the Hush's jam; leave the list when a pool uses them again.
  // A1b measured (9 Skyward matches of this pool, sim seed 1, 20 minutes): the Raider reaches rank 5 and the Strike Corridor card in one game of nine and presses it in none, so the capstone is open here;
  // its rule is proven by strikeCorridorAbilities.test.ts. The Stratos item named the unit science (granted, never bought); it now names the card.
  // The Hardlight row (A1b) adds 9 matches in which the Vigil, the Hush, the Wraith and the Mender are built and fought more; the Hush's jam, the Wraith's Override and the Mender's Recall are used in the new pool
  // (chance of the fight, as the notes above say) and leave the list.
  // Generals track end pass (2026-12-13, 51 matches of this pool on the tree with Skyward's Talon flights two or three with a loss budget of six, Foundry not delayed, and the ranks at 3, 7, 12 and 18 minutes;
  // hoth): Strike Corridor is pressed once, in the Skyward row (strikeCorridor built 51 over the six rows, used 1: base 0/9, long 0/9, skyward 1/9, hardlight 0/9, netrunner 0/9, mirror 0/6; LOW), so it leaves the list.
  // It was never pressed before because the old Skyward plan rarely reached rank 5; the pass (doctrine/strikeCorridor.ts) and its 3,000 threshold are untouched. One use in nine Skyward games is a thin pass: the
  // gate wants one use anywhere, which a rule that never fires cannot give.
  knownOpen: [],
};

describe('the AI builds and uses Argent (real matches)', () => {
  it('completeness: every Argent roster object and hosted power is on the item list or exempt with a reason (no match played)', () => {
    const c = completeness(SPEC, rosterIndexOf());
    expect(c.missing, `left off the list: ${c.missing.join(', ')}`).toEqual([]);
    expect(c.unknown, `names nothing in the roster: ${c.unknown.join('; ')}`).toEqual([]);
    for (const [k, reason] of Object.entries(SPEC.exempt)) expect(reason.length, `exemption ${k} needs a reason`).toBeGreaterThan(3);
  });

  it('invariants on every match and side: at most 2 refused doctrine orders, every mission ends in time, no hacker idle outside its base for a minute', async () => {
    const run = await playSpec(SPEC);
    expect(run.matches.length).toBe(60);
    for (const m of run.matches) for (const s of m.sides) process.stderr.write(`\n[aiArgent] ${m.row} v ${m.opponent} seed ${m.seed}, ${s.faction} p${s.player}: refused ${s.refused} missions ${s.missions} longest ${s.longest} stranded ${s.stranded.length} ticks ${m.ticks}`);
    // K16: the one stranded Hush K11 pinned (late-pressure row, seed 5) no longer shows against the Kiln generals; the general invariant stays: nothing is stranded.
    const failures = invariantFailures(run);
    expect(failures).toEqual([]);
  }, 3_600_000);

  it('the gate: pooled over every row, each item is built and used at least once, and the failing set is exactly KNOWN_OPEN', async () => {
    const run = await playSpec(SPEC);
    const results = tally(SPEC, run);
    process.stderr.write(`\n[aiArgent] pooled (CI needs ${CI_MIN}; LOW is under 5):\n${tableOf(SPEC, results)}\n`);
    const rules: Record<string, number> = {};
    for (const m of run.matches) for (const sd of ownSides('Argent', m)) for (const [k, n] of Object.entries(sd.rules)) rules[k] = (rules[k] ?? 0) + n;
    process.stderr.write(`[aiArgent] doctrine rules that are not powers, pooled: ${JSON.stringify(rules)}\n`);
    const v = gateCheck(results, SPEC.knownOpen);
    expect(v.newlyBroken, 'items that now fail and are not in KNOWN_OPEN').toEqual([]);
    expect(v.newlyFixed, 'items in KNOWN_OPEN that now pass (remove them)').toEqual([]);
  }, 3_600_000);

  // Reuse the pooled run, but check the exact late-pressure recipes and at least one accepted press in this row alone.
  // K11: against the Standard Kiln and the new generals the press is thin: one accepted press in the twelve matches (seed 4, start 1), none elsewhere.
  it('the late-pressure row: the Hardlight side\'s Stand Fast is accepted across the twelve fixed Ironclad Kiln recipes', async () => {
    const run = await playSpec(SPEC);
    const matches = run.matches.filter((m) => m.row === 'latePressure');
    expect(matches.map((m) => m.id)).toEqual([
      'Argent-Kiln|normal:normal|gen-S-1|seed1|30m|generals Argent=hardlight,Kiln=ironclad',
      'Kiln-Argent|normal:normal|gen-S-1|seed1|30m|generals Kiln=ironclad,Argent=hardlight',
      'Argent-Kiln|normal:normal|gen-S-1|seed2|30m|generals Argent=hardlight,Kiln=ironclad',
      'Kiln-Argent|normal:normal|gen-S-1|seed2|30m|generals Kiln=ironclad,Argent=hardlight',
      'Argent-Kiln|normal:normal|gen-S-1|seed3|30m|generals Argent=hardlight,Kiln=ironclad',
      'Kiln-Argent|normal:normal|gen-S-1|seed3|30m|generals Kiln=ironclad,Argent=hardlight',
      'Argent-Kiln|normal:normal|gen-S-1|seed4|30m|generals Argent=hardlight,Kiln=ironclad',
      'Kiln-Argent|normal:normal|gen-S-1|seed4|30m|generals Kiln=ironclad,Argent=hardlight',
      'Argent-Kiln|normal:normal|gen-S-1|seed5|30m|generals Argent=hardlight,Kiln=ironclad',
      'Kiln-Argent|normal:normal|gen-S-1|seed5|30m|generals Kiln=ironclad,Argent=hardlight',
      'Argent-Kiln|normal:normal|gen-S-1|seed6|30m|generals Argent=hardlight,Kiln=ironclad',
      'Kiln-Argent|normal:normal|gen-S-1|seed6|30m|generals Kiln=ironclad,Argent=hardlight',
    ]);
    const fires = matches.reduce((n, m) => n + ownSides('Argent', m).reduce((a, s) => a + (s.powers['u2050.Power_StandFast'] ?? 0), 0), 0);
    process.stderr.write(`\n[aiArgent] late-pressure row: Power_StandFast accepted ${fires} times over ${matches.length} matches\n`);
    expect(fires, 'Power_StandFast accepted presses on the Hardlight side of the late-pressure row').toBeGreaterThanOrEqual(1);
  }, 3_600_000);

  it('the duel table (reported, not gated): Argent against each other faction', async () => {
    const run = await playSpec(SPEC);
    const lines: string[] = [];
    for (const opponent of [...OPPONENTS, 'Argent' as const]) {
      const ms = run.matches.filter((m) => m.opponent === opponent);
      const drawn = ms.filter((m) => m.winner === null).length;
      if (opponent === 'Argent') { lines.push(`Argent v Argent: ${ms.length - drawn} decided, ${drawn} drawn of ${ms.length} (a mirror: no side to count)`); continue; }
      const won = ms.filter((m) => m.winner !== null && ownSides('Argent', m).some((s) => s.player === m.winner)).length;
      lines.push(`Argent v ${opponent}: ${won} won, ${ms.length - won - drawn} lost, ${drawn} drawn of ${ms.length}`);
    }
    process.stderr.write(`\n[aiArgent] duel table:\n${lines.join('\n')}\n`);
    expect(lines.length).toBe(4);
  }, 3_600_000);

  // that the pad gets built is an outcome bound (asserted on three sim seeds, FI-6); no pad in the first two minutes is a contract of the plan (escalation 8)
  // seed 2 once stranded the Mason 62 short of a Relay Pylon behind an own Vigil (a locomotion wedge); the planner now carries a builder that stands still short of its site (base/index.ts `unstick`, builderYield.test.ts iii)
  for (const seed of SEEDS) {
    it(`the Drop Pad step (sim seed ${seed}): with money and a long game the AI builds the pad; in the first two minutes it does not`, async () => {
      // K16: on the Kiln generals branch seed 2 once needed 300,000 here (the AI's army and defences took the 30,000 before the Exchange step's 2,800 was free). On the merged tree (Ironclad, Fray generals) it builds the pad
      // with the normal 30,000 on all three seeds, so the step is gated by credits and escalation, not by a site; the reserve (`saveForTechStructure`, `holdsBack`) holds the money.
      const row = SPEC.rows[0]!;
      const rich = await playOne('Argent', row, { opponent: 'Kiln', seed }, { minutes: 14, cash: 30000, noRushMinutes: 14 });
      const early = await playOne('Argent', row, { opponent: 'Kiln', seed }, { minutes: 2, cash: 30000 });
      const mine = (r: typeof rich): number => ownSides('Argent', r).reduce((n, s) => n + (s.created['DropPad'] ?? 0), 0);
      process.stderr.write(`\n[aiArgent] Drop Pad seed ${seed}: built ${mine(rich)} in 14 min, ${mine(early)} in 2 min\n`);
      expect(mine(rich)).toBeGreaterThanOrEqual(1);
      expect(mine(early)).toBe(0);
    }, 900_000);
  }

  it('a match is deterministic: the same spec played twice ends on the same tick count, counts and state hash', async () => {
    const row = SPEC.rows[0]!;
    const a = await playOne('Argent', row, { opponent: 'Kiln', seed: 1 }, { minutes: 4 });
    const b = await playOne('Argent', row, { opponent: 'Kiln', seed: 1 }, { minutes: 4 });
    expect(a.ticks).toBe(b.ticks);
    expect(a.hash).toBe(b.hash);
    expect(JSON.stringify(a.sides)).toBe(JSON.stringify(b.sides));
  }, 900_000);
});
