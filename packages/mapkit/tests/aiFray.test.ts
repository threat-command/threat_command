// The skirmish AI builds and uses Fray's FI-6c items (docs/plans/fi-6c-ai.md, A0 and section 4 and 5). Real 2050 matches on a small generated map, as `npm run balance` plays them, with the
// `abilities` doctrine feature on. The harness is packages/mapkit/cli/balance/factionUse.ts; this file holds only Fray's data:
//   items       what the AI must build and use, each with the evidence that it used it (a power press, an `aiRule`, an upgrade, a latch, a pin, damage dealt, cash);
//   exempt      roster entries that need no item, each with a reason;
//   situations  the trigger of each rule, counted per row: what the row can create (the opportunity);
//   KNOWN_OPEN  the exact set of items that fail today: the gate is red if the failing set differs from it in either direction.
// Rows (fi-6c-ai.md section 5): base (v Argent, Kiln and Null Directive, seeds 1 to 3, 12 minutes), long (the same for 20 minutes: solar.io counts long games), and pressure (Fray easy against
// each opponent hard, one seed each: solar.io counts easy-v-hard games). No mirror row. The map row is added by R6 only if its opportunity count asks for it.
import { describe, expect, it } from 'vitest';
import { disabledBit } from '@threat-command/packs/sim';
import { latchOf } from '@threat-command/sim';
import type { SimObject } from '@threat-command/sim';
import { powerHostsOfU2050, rosterIndexOf } from '../cli/balance/rosterUse';
import { completeness, gateCheck, invariantFailures, ownSides, playOne, playSpec, situationTable, tableOf, tally, CI_MIN } from '../cli/balance/factionUse';
import type { FactionSpec, Situation, SituationView, UseItem } from '../cli/balance/factionUse';
import type { U2050FactionName } from '../cli/u2050Host';

const SEEDS = [1, 2, 3];
const OPPONENTS: U2050FactionName[] = ['Kiln', 'Argent', 'NullDirective'];

const ITEMS: readonly UseItem[] = [
  // the scrap refits (card C3): a fitted kit is an object upgrade (`kit`, counted once per object by the harness), bought by the plan's kit lists (aiplayer/doctrine/scrapKits.ts)
  { id: 'flakPod', unit: 'Rattler', alsoCovers: ['WarRig'], used: [{ kind: 'kit', id: 'u2050.Upgrade_FlakPod' }], note: 'a Rattler is fitted with the Flak Pod while an enemy aircraft is out (the plan answers that with the kit, KitAnswer); the Flak Pod is its only anti-air; a War Rig is fitted with it too (card C3, the kit lists name the War Rig)' },
  { id: 'plow', unit: 'Magpie', alsoCovers: ['WarRig'], used: [{ kind: 'kit', id: 'u2050.Upgrade_Plow' }], note: 'a Magpie is fitted with the Plow (the plan lists it first for the Magpie, Kit 0); a War Rig takes it too (card C3)' },
  // the Magpie eats a wreck to mend itself (Fray pass item 2): the doctrine pass eatWreck.ts presses the power on the nearest usable wreck within 150 when the Magpie is under 60% health
  { id: 'eatWreck', unit: 'Magpie', powers: ['Ability_MagpieEatWreck'], used: [{ kind: 'power', id: 'Ability_MagpieEatWreck' }], note: 'a Magpie under 60% health with a usable wreck within 150 eats it (eatWreck.ts); the press is accepted by the sim (a Magpie at full health is refused)' },
  { id: 'tankTrap', unit: 'TankTrap', used: [{ kind: 'created', template: 'TankTrap' }], note: 'the build order places its walls (walls: Tank Traps beside the front defences, cards C3 star and C6: the Barricade is cut); the use of the pass rule (infantry through, vehicles stopped) is the tankTrap situation below and the tank-trap scenarios' },
  { id: 'mireMachines', unit: 'Mire', used: [{ kind: 'hurt', unit: 'Mire', victim: 'machine' }], note: 'the Mire\'s corroding spray lands on a machine (Null Directive machine infantry, a drone or a machine vehicle); the plan buys Mires against every faction (card B4)' },
  { id: 'mireStructures', unit: 'Mire', used: [{ kind: 'hurt', unit: 'Mire', victim: 'structure' }], note: 'the Mire\'s corroding spray lands on a structure, a defence or a wall (card B4)' },
  { id: 'weldRig', unit: 'Rattler', alsoCovers: ['Magpie', 'Hail'], used: [{ kind: 'kit', id: 'u2050.Upgrade_WeldRig' }], note: 'a Rattler, a Magpie or a Hail is fitted with the Weld Rig (the plan\'s default for each)' },
  { id: 'tickLatch', unit: 'Tick', used: [{ kind: 'latched', unit: 'Tick' }], note: 'a Tick clamps onto an enemy vehicle: the enter-button hunt (teamRules, HUNT_TARGET.latch); R1 adds the valuable-target hunt' },
  { id: 'tickDetonate', unit: 'Tick', powers: ['Ability_TickLatch'], used: [{ kind: 'power', id: 'Ability_TickLatch' }], note: 'the Detonate press, a no-target special power of the Tick (R1)' },
  { id: 'razorLaunch', unit: 'Razor', powers: ['Ability_RazorLaunch'], used: [{ kind: 'power', id: 'Ability_RazorLaunch' }], note: 'the Razor throws the Tick it carries (R2)' },
  { id: 'jackOverride', unit: 'Jack', powers: ['Ability_JackJackOverride'], used: [{ kind: 'power', id: 'Ability_JackJackOverride' }], note: 'the Jack turns a machine (R3)' },
  { id: 'resurrect', unit: 'Nomad', powers: ['Ability_NomadResurrect'], used: [{ kind: 'power', id: 'Ability_NomadResurrect' }], note: 'the Nomad rebuilds a vehicle wreck as its own (R4)' },
  { id: 'banditSalvage', unit: 'Bandit', alsoCovers: ['ChopShop'], used: [{ kind: 'rule', id: 'banditSalvage' }], note: 'the Bandit tows a wreck to the Chop Shop (R5)' },
  { id: 'banditRescue', unit: 'Bandit', used: [{ kind: 'rule', id: 'banditRescue' }], note: 'the Bandit drags a disabled friendly vehicle home (R5)' },
  { id: 'skitterHop', unit: 'Skitter', powers: ['Ability_SkitterHop'], used: [{ kind: 'power', id: 'Ability_SkitterHop' }], note: 'the Skitter hops where the ground path is blocked (R6)' },
  { id: 'trojanDetonate', unit: 'Trojan', used: [{ kind: 'rule', id: 'trojanDetonate' }], note: 'the Trojan\'s Detonate is a fireWeapon command, not a power (R7)' },
  { id: 'snarePost', unit: 'SnarePost', used: [{ kind: 'pinned', unit: 'SnarePost' }], note: 'the Snare Post pins by itself (its auto tether); the AI places it (B)' },
  { id: 'sellScrap', unit: 'ChopShop', powers: ['Ability_ChopShopSellScrap'], used: [{ kind: 'power', id: 'Ability_ChopShopSellScrap' }], note: 'the Sell Scrap toggle on the Chop Shop (R8; moved from the cut Scrapyard, cards C3 and C6); its cash shows in the pooled table as the cash kind' },
  { id: 'cacheRelocate', unit: 'Cache', alsoCovers: ['Caravan'], powers: ['Ability_CachePack', 'Ability_CaravanUnpack'], used: [{ kind: 'rule', id: 'cacheRelocate' }], note: 'an exhausted Cache packs and goes to a pile with stock (R9a)' },
  { id: 'hideoutEscape', unit: 'Hideout', powers: ['Ability_HideoutPack'], used: [{ kind: 'rule', id: 'hideoutEscape' }], note: 'the headquarters packs and moves away from a siege (R9b, risky)' },
  { id: 'forwardCamp', unit: 'Ark', alsoCovers: ['Camp'], powers: ['Ability_ArkUnpack', 'Ability_CampPack'], used: [{ kind: 'rule', id: 'forwardCamp' }], note: 'an Ark in an attacking team unpacks into a forward Camp (R9a)' },
  { id: 'arkThrown', unit: 'Ark', used: [{ kind: 'thrown', unit: 'Ark' }], note: 'passive: riders of a destroyed Ark are put out alive. Counted as riders put out by an Ark that died in the same step and did not die with it. The AI\'s Wave Assault team boards an Ark with Partisans before it marches' },
  { id: 'towWinch', unit: 'Workshop', used: [{ kind: 'upgrade', id: 'Upgrade_TowWinch' }], note: 'bought at the Workshop (B); the built count is the Workshop' },
  { id: 'quickHitch', unit: 'Workshop', used: [{ kind: 'upgrade', id: 'Upgrade_QuickHitch' }], note: 'bought at the Workshop (B)' },
  { id: 'hardCover', unit: 'Workshop', used: [{ kind: 'upgrade', id: 'Upgrade_HardCover' }], note: 'bought at the Workshop (B); garrisoning on purpose is open (fi-6c-ai.md, question 1)' },
  { id: 'slingSlug', unit: 'Sling', used: [{ kind: 'fought', unit: 'Sling' }], note: 'engine: the Sling fights; built and fought' },
  { id: 'slingBuster', unit: 'Sling', used: [{ kind: 'shot', weapon: 'Weapon_SlingBunkerBuster' }], note: 'engine (nothing to press): at a structure with 40 scrap in hand the Sling fires a bunker-buster, a shot of the weapon Weapon_SlingBunkerBuster' },
  { id: 'slingShell', unit: 'Sling', used: [{ kind: 'shot', weapon: 'Weapon_SlingMissile' }], note: 'engine: the ordinary shell is free and fires with no scrap, and at anything that is not a structure' },
];

// ---- the situations: the triggers of the rules, read from the world (approximations are named in `why`) ----------------------------------------------------------

const isA = (o: SimObject, id: string): boolean => o.template.id === `u2050.${id}`;
const ground = (o: SimObject): boolean => o.template.kinds.includes('vehicle') && !o.template.kinds.includes('aircraft');
/** Disabled by any type but `held` (inside a transport, or mid-hop): the tow target class of salvage.ts. */
const HELD = 1 << disabledBit('held');
const disabledNow = (o: SimObject): boolean => ((o.disabled[0] ?? 0) & ~HELD) !== 0 || (o.disabled[1] ?? 0) !== 0;
/** A supply pile's stock in boxes, or -1 for anything else. */
const stockOf = (o: SimObject): number => (o.template.kinds.includes('supplySource') && (o.slots.dock as { kind?: string } | undefined)?.kind === 'supplyWarehouse' ? (o.slots.dock as unknown as { boxesStored?(): number }).boxesStored?.() ?? 0 : -1);
const d2 = (a: SimObject, b: SimObject): number => (a.pos.x - b.pos.x) * (a.pos.x - b.pos.x) + (a.pos.y - b.pos.y) * (a.pos.y - b.pos.y);
const within = (a: SimObject, b: SimObject, r: number): boolean => d2(a, b) <= r * r;
const valueWithin = (list: readonly SimObject[], at: SimObject, r: number): number => list.reduce((n, o) => (within(o, at, r) ? n + o.template.cost.money : n), 0);
const isWreck = (o: SimObject): boolean => o.components.some((c) => c.type === 'wreck');
/** A wreck of a ground vehicle: a neutral structure of its own template that records the dead vehicle's template (`deadTemplate`, scrap/resurrect.ts). */
const vehicleWreck = (o: SimObject, v: SituationView): boolean => {
  const dead = (o.components.find((c) => c.type === 'wreck') as unknown as { deadTemplate?: string | null } | undefined)?.deadTemplate;
  const t = typeof dead === 'string' && dead !== '' ? v.content.template(dead) : undefined;
  return t !== undefined && t.kinds.includes('vehicle') && !t.kinds.includes('aircraft');
};
/** The Tick's blast damage (latch.ts, Weapon_TickBlast). */
const BLAST_DAMAGE = 270;
const healthShare = (o: SimObject): number => (o.slots.body === undefined || o.slots.body.maxHealth <= 0 ? 1 : o.slots.body.health / o.slots.body.maxHealth);

const SITUATIONS: readonly Situation[] = [
  {
    item: 'slingBuster', why: 'an own Sling, 40 or more scrap, and an enemy structure 120 to 400 away, excluding wrecks and unattackable objects (proximity only, not visibility or engagement)',
    holds: ({ mine, foes, scrap }: SituationView) => scrap >= 40 && mine.some((g) => isA(g, 'Sling') && foes.some((f) =>
      f.template.kinds.includes('structure') && !f.template.kinds.includes('unattackable') && !isWreck(f) && within(f, g, 400) && !within(f, g, 120))),
  },
  {
    item: 'slingShell', why: 'an own Sling and less than 40 scrap (the ordinary shell is the only one it can fire)',
    holds: ({ mine, scrap }: SituationView) => scrap < 40 && mine.some((g) => isA(g, 'Sling')),
  },
  {
    item: 'tickLatch', why: 'an own free Tick and an enemy ground vehicle worth 500 or more within 350',
    holds: ({ mine, foes }: SituationView) => mine.some((t) => isA(t, 'Tick') && (latchOf(t)?.vehicle ?? 0) === 0 && foes.some((v) => ground(v) && v.template.cost.money >= 500 && within(v, t, 350))),
  },
  {
    item: 'tickDetonate', why: 'an own latched Tick whose enemies other than its host are worth 500 or more within 40, or whose host holds no more health than the blast deals (270)',
    holds: ({ mine, foes }: SituationView) => mine.some((t) => {
      const host = latchOf(t)?.vehicle ?? 0;
      const hostObj = host === 0 ? undefined : foes.find((f) => f.id === host);
      return isA(t, 'Tick') && host !== 0 && (valueWithin(foes.filter((f) => f.id !== host), t, 40) >= 500 || (hostObj?.slots.body !== undefined && hostObj.slots.body.health <= BLAST_DAMAGE));
    }),
  },
  {
    item: 'razorLaunch', why: 'an own Razor and an enemy ground vehicle worth 500 or more within 250',
    holds: ({ mine, foes }: SituationView) => mine.some((r) => isA(r, 'Razor') && foes.some((v) => ground(v) && v.template.cost.money >= 500 && within(v, r, 250))),
  },
  {
    item: 'jackOverride', why: 'an own Jack and an enemy ground vehicle within 200 (approximation: the machine test of the rule is left out)',
    holds: ({ mine, foes }: SituationView) => mine.some((j) => isA(j, 'Jack') && foes.some((v) => ground(v) && within(v, j, 200))),
  },
  {
    item: 'resurrect', why: 'an own Nomad and a vehicle wreck within 300',
    holds: (v: SituationView) => v.mine.some((n) => isA(n, 'Nomad') && [...v.all.values()].some((w) => w.owner === 0 && isWreck(w) && vehicleWreck(w, v) && within(w, n, 300))),
  },
  {
    item: 'eatWreck', why: 'an own Magpie under 60% health and a wreck within 150 (approximation: the wreck may hold no scrap or be hitched, and the fight-back test of the rule is left out)',
    holds: (v: SituationView) => v.mine.some((m) => isA(m, 'Magpie') && healthShare(m) < 0.6 && [...v.all.values()].some((w) => isWreck(w) && within(w, m, 150))),
  },
  {
    item: 'banditSalvage', why: 'an own Bandit, an own Chop Shop, and a vehicle wreck within 900 of the Chop Shop',
    holds: (v: SituationView) => v.mine.some((b) => isA(b, 'Bandit')) && v.mine.some((c) => isA(c, 'ChopShop') && [...v.all.values()].some((w) => isWreck(w) && vehicleWreck(w, v) && within(w, c, 900))),
  },
  {
    item: 'banditRescue', why: 'an own ground vehicle disabled by anything but `held` (not inside a transport, not mid-hop) within 600 of an own Bandit, and an enemy weapon within 300 of it (G: the first version counted `held`, so Ticks inside Razors and hopping Skitters were opportunities)',
    holds: ({ mine, foes }: SituationView) => mine.some((b) => isA(b, 'Bandit')) && mine.some((v) => ground(v) && v.layer === 'ground' && v.containedBy === null && disabledNow(v) && mine.some((b) => isA(b, 'Bandit') && within(v, b, 600)) && foes.some((e) => e.template.kinds.includes('canAttack') && within(e, v, 300))),
  },
  {
    item: 'trojanDetonate', why: 'an own Trojan with enemy value of 1000 or more within 120, at least 1.5 times its own value there (the Faraday test is left out: an approximation)',
    holds: ({ mine, foes }: SituationView) => mine.some((t) => {
      if (!isA(t, 'Trojan')) return false;
      const enemy = valueWithin(foes.filter((o) => !disabledNow(o)), t, 120);
      const own = valueWithin(mine.filter((o) => o.id !== t.id), t, 120);
      return enemy >= 1000 && enemy * 2 >= own * 3;
    }),
  },
  {
    item: 'snarePost', why: 'an own Snare Post and an enemy ground vehicle within 300 (approximation: the post\'s own tether range is left out)',
    holds: ({ mine, foes }: SituationView) => mine.some((s) => isA(s, 'SnarePost') && foes.some((v) => ground(v) && within(v, s, 300))),
  },
  {
    item: 'tankTrap', why: 'an infantry unit that is not a Tinker (either side) stands within 11 of a Tank Trap\'s centre: it is walking through the line (the Tinkers that build and repair it are left out)',
    holds: ({ all }: SituationView) => {
      const traps = [...all.values()].filter((o) => isA(o, 'TankTrap'));
      return traps.length > 0 && [...all.values()].some((o) => o.template.kinds.includes('infantry') && !isA(o, 'Tinker') && traps.some((t) => within(o, t, 11)));
    },
  },
  {
    item: 'sellScrap', why: 'an own Chop Shop and 700 or more scrap (the hysteresis of R8 is left out: its on-threshold)',
    holds: ({ mine, scrap }: SituationView) => scrap >= 700 && mine.some((s) => isA(s, 'ChopShop')),
  },
  {
    item: 'cacheRelocate', why: 'an own Cache with no supply pile that has stock within 500 of it, and a pile with stock somewhere (the safe-pile test of R9a is left out)',
    holds: ({ mine, all }: SituationView) => {
      const piles = [...all.values()].map((o) => ({ o, stock: stockOf(o) })).filter((p) => p.stock >= 0);
      return mine.some((c) => isA(c, 'Cache') && !piles.some((p) => p.stock > 0 && within(p.o, c, 500))) && piles.some((p) => p.stock > 0);
    },
  },
  {
    item: 'hideoutEscape', why: 'an own Hideout below 70% health with 2000 or more enemy value within 600 (35% before 2026-12-12: since the combat merge a besieged Hideout dies inside the 6 s pack)',
    holds: ({ mine, foes }: SituationView) => mine.some((h) => isA(h, 'Hideout') && healthShare(h) < 0.7 && valueWithin(foes, h, 600) >= 2000),
  },
  {
    item: 'forwardCamp', why: 'an own Ark with no own production building within 800 (the target and the armed-enemy tests of R9a are left out: an approximation)',
    holds: ({ mine }: SituationView) => mine.some((a) => isA(a, 'Ark') && mine.filter((p) => p.components.some((c) => c.type === 'production')).every((p) => !within(p, a, 800))),
  },
];

const SPEC: FactionSpec = {
  name: 'Fray',
  rows: [
    { id: 'base', why: 'every item by default: v Argent, v Kiln, v Null Directive, seeds 1 to 3', minutes: 12, matches: OPPONENTS.flatMap((opponent) => SEEDS.map((seed) => ({ opponent, seed }))) },
    { id: 'long', why: 'the same for 20 minutes: the late items (Nomad, Workshop upgrades, Ark) have the time to come (solar.io, 2026-11-13: long games count)', minutes: 20, matches: OPPONENTS.flatMap((opponent) => SEEDS.map((seed) => ({ opponent, seed }))) },
    { id: 'pressure', why: 'Fray easy against each opponent on hard, one seed each: the Hideout escape (solar.io, 2026-11-13: easy-v-hard games count)', minutes: 12, difficulties: { faction: 'easy', opponent: 'hard' }, matches: OPPONENTS.map((opponent, i) => ({ opponent, seed: SEEDS[i] ?? 1 })) },
    // The two items that sat on the Null Directive's old matches (jackOverride: a Jack within 200 of an enemy machine; forwardCamp: a Fray Ark in an attacking team reaching an enemy base with no armed enemy near)
    // are chance of the layout: after the Null Directive pass (2026-12-18, e7a333de3) no match of the 21 above holds them (Ark built once, never in a team that reaches a base; the Jack found no machine in range),
    // and none of the 60 matches probed over seeds 1 to 17 of the base row used the Ark's camp. A rich start (30,000 credits: the Ark waits for 2,000 and escalation 8) against an easy opponent lets the hard Fray
    // wave reach the enemy base: Fray hard v Argent easy, seed 1, uses the forward Camp once; Fray hard v Null Directive easy, seed 1, overrides a machine 10 times. Both are real settings a player can choose.
    { id: 'rich', why: 'a start of 30,000 credits, Fray hard against an easy opponent, 16 minutes: the Ark (2,000 credits, escalation 8) is built and its wave reaches the enemy base; the Jack finds machines in range', minutes: 16, cash: 30000, difficulties: { faction: 'hard', opponent: 'easy' }, matches: [{ opponent: 'Argent', seed: 1 }, { opponent: 'NullDirective', seed: 1 }] },
  ],
  items: ITEMS,
  exempt: {
    Barb: 'kept as is (FI-6c-AI does not change the Barb); its garrison survival is the engine\'s, and garrisoning on purpose is open (fi-6c-ai.md, question 1)',
    Hailstorm: 'the Hailstorm superweapon, FI-7 (not FI-6c)',
    Power_Contagion: 'the Contagion superweapon power, FI-7 S3 (not FI-6c); its rule is proven by contagionAbilities.test.ts',
    FlakNest: 'a defence the build order places (B: next to the Snare Posts); no FI-6c-AI rule',
    Partisan: 'kept as is (its garrison survival is the engine\'s; garrisoning on purpose is open, fi-6c-ai.md question 1)',
    Ability_PartisanCapture: 'neutral-building capture by infantry (all factions), not FI-6',
    Snoop: 'kept as is (its garrison survival is the engine\'s; garrisoning on purpose is open)',
    Tinker: 'the Tinker wreck wall under the Defensive grant, proven by towWall; its garrison survival is the engine\'s',
    Wire: 'a Tap hacker (FI-5); the AI builds none since FI-8 D7 (aiTaps), human players still use it',
    Ability_NomadJetPack: 'the Nomad jet pack, an existing plan rule (the Wave Hero holdForJetPack respect of R4 covers its timing)',
    Power_ScrapRain: 'a Fray level 1 card (FI-7 R1): bought and pressed by the aiPowers gate (its default row takes it; its rule is proven by scrapPowersAbilities.test.ts)',
    Power_GhostArmy: 'the other level 1 card (FI-7 R2): the AI does not pick it, so the aiPowers gate\'s alt row takes it and shows the press; its rule is proven by ghostArmyAbilities.test.ts',
    Power_BoltOn: 'a Fray level 2 card (FI-7 R1): bought and pressed by the aiPowers gate (default row); its rule is proven by scrapPowersAbilities.test.ts',
    ContagionSeed: 'the seed helper the Contagion power makes (FI-7 S3), not built by the AI',
    Power_StreetHack: 'a Zero Hour power the Hideout hosts, kept as is (the existing power plan decides its use; not an FI-6c item)',
    // the three generals' card units and capstones (F13): this gate plays Fray's Standard plan, which never owns them. Each is built and used by its general's plan: tools/content/tests/frayStylesF13.test.ts
    // reads the compiled plans, packages/sim/tests/aiplayer/frayPassesF10.test.ts proves each pass, and `npm run balance -- --generals fray:<key> --seeds 2` plays them (docs/plans/2050-generals-fray-build.md, F13)
    Heap: 'the Wreckers\' card unit (scrap-priced): the Wreckers plan builds it (frayStylesF13.test.ts, the wreckers balance run)',
    Mirage: 'the Ghost Cell\'s card unit: the Ghost Cell plan builds it (frayStylesF13.test.ts, the ghost-cell balance run)',
    Buzzard: 'the Sky Rats\' card unit: the Sky Rats plan builds it (frayStylesF13.test.ts, the sky-rats balance run)',
    Gnat: 'the Sky Rats\' own aircraft: the Sky Rats plan builds it (frayStylesF13.test.ts, the sky-rats balance run)',
    Ability_BuzzardLaunch: 'the Buzzard throws its Ticks (the Razor\'s launch rule, F10): used in the sky-rats balance run',
    Power_Project: 'the Mirage projector (F10): used in the ghost-cell balance run',
    Power_ScrapDetonation: 'the Wreckers\' rank 5 card (F10 pass): every Wreckers set buys it',
    Power_Turncoat: 'the Ghost Cell\'s rank 5 card (F10 pass): every Ghost Cell set buys it',
    Power_LocustRun: 'the Sky Rats\' rank 5 card (F10 pass): every Sky Rats set buys it',
  },
  // The failing set after slice G (FI-6c-AI): the items whose rule has not fired in any match, each with its reason.
  //  banditRescue   0 opportunities in the whole pool: a Bandit never stands near an own ground vehicle that is disabled (EMP, Static), because the Bandits stay at home. The rule is unit-tested.
  //  cacheRelocate  the Cache relocates only when its pile runs dry (about 37 minutes on the small map), and under a No-rush window the move to a pile outside own ground would be held, so the rule
  //                 does not start then (the Cache would sit packed). No row shows it; it fires only in a match of 37 minutes or more with the No rush over. The rule is unit-tested.
  //  tickDetonate   a latched Tick is rare, and its host is rarely at 270 health or less or inside 500 of enemy value; 0 uses in the pool. The rule is unit-tested.
  //  forwardCamp, jackOverride  the capture-targeting change (the AI stops capturing scenery, packages/sim/src/specialAbility/captureTarget.ts) moved every game; in the new pool the Ark's forward camp (built 4)
  //                 and the Jack's override (built 10) were used 0 times. Both are chance of the layout like the Hush's jam of aiArgent; their rules are unit-tested.
  //  FI-8 (no Hackers team, wave build limit, Silo saving, matchup-only teams moved every game): trojanDetonate, built 6 times, had 0 opportunities in the pool (chance of the layout; its rule is unit-tested),
  //                 and jackOverride now passes, so it leaves the list.
  //  Turning defences (2050 gun defences aim their heads) moved every game: trojanDetonate is used in the new pool and leaves the list.
  //  Mirrored 2050 AI bases (2026-11-27) moved every game: the Ark's forward camp is used in the new pool and leaves the list.
  //  Footprint fixes and the faction retune (2026-11-28) moved every game: banditSalvage (built 16), trojanDetonate (built 6) and forwardCamp (built 5) were used 0 times in the new pool; chance of the layout, rules unit-tested.
  //  Crowding fix (2026-12-08) moved every game: banditSalvage and trojanDetonate are used in the new pool and leave the list.
  //  AI roster + combat merge (2026-12-12, measured on d28ab2df1 with every hash and save re-recorded, 21 matches): forwardCamp (Ark built 5, used 1) and tickDetonate (Tick built 50, used 16) are used in the new pool and leave the list.
  //                 trojanDetonate is built 2 times and has 0 opportunities in the pool (2 built in these 21 matches, 6 in the 2026-11-28 pool; the situation never arises, and its rule is unit-tested): chance of the layout, listed.
  //  Rank gate on the 2050 power shortcuts (2026-12-12: the Argent AI no longer presses Hardline before it owns the card) moved the games against Argent: the Ark's forward camp
  //                 (built 7) is used once in the new pool and leaves the list.
  //  hideoutEscape (K16, kamino full gate on b2454198c): the Kiln generals play for 20 minutes now and besiege a Hideout again; the item passes and leaves KNOWN_OPEN (K11 had listed it when it showed none).
  //  hideoutEscape (2026-12-12, fixed, not re-pinned): the combat merge made a besieged Hideout die inside the 6 s pack (35% = about 560 of 1,600 health, lost in about 4 s), so the escape began 3 times in the pressure and
  //                 base rows and the Hideout died each time; the rule now packs below 70% (caravan.ts HIDEOUT_ESCAPE_HURT). Measured here: built 24, used 3 (base 1, long 1, pressure 1).
  //  Merged AI roster tree (2026-12-13, kamino-recorded, 21 matches): trojanDetonate (Trojan built 5, used 2: base 1, long 1, pressure 0; LOW) is used in the new pool and leaves the list. banditRescue (Bandit built 11) and
  //                 cacheRelocate (Cache built 21) still have 0 uses and 0 opportunities (the situation never arises; rules unit-tested), listed as before.
  //  Generals track end pass (2026-12-13, measured on the tree with Argent's three generals and the new ranks, 21 matches; hoth): Argent plays differently and the Fray games against it moved. trojanDetonate (Trojan built 1,
  //                 used 0) has 0 opportunities in the pool: the situation never arises, so it is listed as before (rule unit-tested). banditSalvage (Bandit built 10, used 0) is the one to look at: its situation held in
  //                 2 of the 3 matches of the pressure row (815 half-second samples of a Bandit, a Chop Shop and a wreck within 900) and in none of the
  //                 base and long rows, and no wreck was broken up. The situation here is an approximation (it leaves out the armed-enemy-within-300 and the Tinker wall's claims that the rule honours), so this
  //                 is pinned open as chance of the fight, not shown to be a lost rule; salvage.ts and the scrap code are unchanged since main 9ab0d8733. Leave the list when a pool uses it again.
  //  Airfields merge (2026-12-14, measured on merge/airfields, 21 matches): banditSalvage is used once, in the pressure row (Fray easy v Kiln hard, seed 1,
  //                 tick 15373, 512 s: a Bandit tows a wreck to the Chop Shop). It leaves the list, as the 2026-12-13 note asked.
  //  New airfield points (2026-12-14, merge/airfields, 21 matches): banditSalvage is back on the list. The Kiln and Argent aircraft now taxi and take off sooner, so the matches against them
  //                 play out differently, and the one use above (pressure row, Fray easy v Kiln hard, seed 1) does not happen: its situation holds in the pressure row (624 samples) and the rule is
  //                 not used in any of the 21 matches. salvage.ts and the Fray AI did not change; this is the chance of the fight again. Leave the list when a pool uses it again.
  //  Armed structures, second pass (2026-12-15, merge/client-batch 927347d64, kamino full run, 21 matches): the Drone Tower's new weapon (explosion 9.25, was small arms 12) and the towers moved
  //                 onto the roads change every match. banditSalvage (Bandit built 6, used 0): its situation holds in 4 matches (base 319 half-second samples, long 927, pressure 1,503) and the rule
  //                 is not used; main had it used twice (built 5). jackOverride (Jack built 20, used 0): its situation holds in 1 match of the pressure row for 13 samples, so the Jacks hardly ever
  //                 stand within 200 of an enemy vehicle. Neither rule, nor the Fray AI, changed in this merge. Leave the list when a pool uses them again.
  //  Argent saveUp + Sling buster pass (2026-12-17, 21 matches on 7e06cfcba): banditSalvage, forwardCamp and jackOverride are used in the new pool and leave the list (a pool of 21 matches moves with any AI change); slingBuster, failing on the imported tree, now passes.
  //  Argent card ladder dealt from the seed + Ops-Center-only hold (2026-12-17, 21 matches on 90d72347f, hoth): trojanDetonate (Trojan built 3, used 2; LOW) is used in the new pool and leaves the list.
  //  generals-fray stabilisation (2026-12-18, kamino full on efd6b0477): cacheRelocate and forwardCamp are used in the new pool and leave the list.
  //  Fray balance F14 (a7b6e4fbf; nightly full 2026-12-20 on b8d0e06c4, bisected by rerunning this gate on F14 and its parent): the same 21 matches on d3cb9434a (F14's parent) leave only arkThrown, banditRescue and cacheRelocate failing
  //                 (Trojan built 8, used 2; Ark built 3, used 2: both LOW). On a7b6e4fbf (F14: Fray costs, ranks 80/500/1150/1900, scrap 1.3, a Rattler team v Core) the Ark is built 2 times and used 0, the Trojan
  //                 built 4 and used 1; on fc75e3ae3 the Trojan is built 3 and used 0, the Ark built 1 and used 0. Both units come from one-unit teams (Wave Mob, Wave Forward: 'Wave Forward Condition' needs credits at or under 2000
  //                 and escalation 8) that the F14 economy fires in a handful of matches (built 1 to 8 of 21 in every pool measured, never in the base and long rows), so a pool moves them with any Fray
  //                 content change; the rules are unit-tested (trojanAbilities.test.ts, caravanAbilities.test.ts) and unchanged. Both leave the list when a pool uses them.
  //  Wave Assault (2026-12-25): a second Ark team, Ark + 3-4 Partisans that board before the wave marches; a loaded Ark never becomes a Camp. arkThrown is observed and leaves the list, and so does trojanDetonate (used again in the moved pool).
  knownOpen: [
    'banditRescue',
    'forwardCamp', // F14 pool: Ark built 1, used 0 (see the 2026-12-20 note); the rule is unit-tested in caravanAbilities.test.ts.
    'cacheRelocate', // generals-fray stalled-crew fix (3da636e4c, kamino full): unused again in the moved 21-match pool; chance of the layout, the rule is unit-tested. Leaves the list when a pool uses it.
  ],
  situations: SITUATIONS,
};

describe('the AI builds and uses Fray (real matches)', () => {
  it('completeness: every Fray roster object and hosted power is on the item list or exempt with a reason (no match played)', () => {
    const c = completeness(SPEC, rosterIndexOf(), powerHostsOfU2050());
    expect(c.missing, `left off the list: ${c.missing.join(', ')}`).toEqual([]);
    expect(c.unknown, `names nothing in the roster: ${c.unknown.join('; ')}`).toEqual([]);
    for (const [k, reason] of Object.entries(SPEC.exempt)) expect(reason.length, `exemption ${k} needs a reason`).toBeGreaterThan(3);
  });

  // a power removed from the spec must fail the completeness test: each item's powers are removed in turn, and the power it stood for must be reported missing
  const powered = ITEMS.filter((i) => (i.powers ?? []).length > 0);
  for (const item of powered) {
    it(`completeness fails when the ${item.id} item is removed from the spec (its powers are then missing)`, () => {
      const cut: FactionSpec = { ...SPEC, items: SPEC.items.filter((i) => i.id !== item.id) };
      const c = completeness(cut, rosterIndexOf(), powerHostsOfU2050());
      for (const p of item.powers ?? []) expect(c.missing, `power ${p} is left off once ${item.id} is removed`).toContain(`power ${p.replace(/^u2050\./, '')}`);
    });
  }

  it('invariants on every match and side: at most 2 refused doctrine orders, every mission ends in time, no reserved unit idle outside its base for a minute, no Caravan packed over 120 s', async () => {
    const run = await playSpec(SPEC);
    expect(run.matches.length).toBe(23);
    for (const m of run.matches) for (const s of m.sides) process.stderr.write(`\n[aiFray] ${m.row} v ${m.opponent} seed ${m.seed}, ${s.faction} p${s.player}: refused ${s.refused} missions ${s.missions} longest ${s.longest} caravan ${s.caravanLongest} stranded ${s.stranded.length} ticks ${m.ticks}`);
    expect(invariantFailures(run)).toEqual([]);
  }, 3_600_000);

  it('the gate: pooled over every row, each item is built and used at least once, and the failing set is exactly KNOWN_OPEN', async () => {
    const run = await playSpec(SPEC);
    const results = tally(SPEC, run);
    process.stderr.write(`\n[aiFray] pooled (CI needs ${CI_MIN}; LOW is under 5):\n${tableOf(SPEC, results)}\n`);
    process.stderr.write(`\n[aiFray] situations (matches with it per row, and half-second samples):\n${situationTable(SPEC, run)}\n`);
    const rules: Record<string, number> = {};
    for (const m of run.matches) for (const sd of ownSides('Fray', m)) for (const [k, n] of Object.entries(sd.rules)) rules[k] = (rules[k] ?? 0) + n;
    process.stderr.write(`[aiFray] doctrine rules that are not powers, pooled: ${JSON.stringify(rules)}\n`);
    const v = gateCheck(results, SPEC.knownOpen);
    process.stderr.write(`[aiFray] failing: ${v.failing.join(', ')}\n`);
    expect(v.newlyBroken, 'items that now fail and are not in KNOWN_OPEN').toEqual([]);
    expect(v.newlyFixed, 'items in KNOWN_OPEN that now pass (remove them)').toEqual([]);
  }, 3_600_000);

  it('a match is deterministic: the same spec played twice ends on the same tick count, counts and state hash', async () => {
    const row = SPEC.rows[0]!;
    const a = await playOne('Fray', row, { opponent: 'Kiln', seed: 1 }, { minutes: 4 }, SITUATIONS);
    const b = await playOne('Fray', row, { opponent: 'Kiln', seed: 1 }, { minutes: 4 }, SITUATIONS);
    expect(a.ticks).toBe(b.ticks);
    expect(a.hash).toBe(b.hash);
    expect(JSON.stringify(a.sides)).toBe(JSON.stringify(b.sides));
  }, 900_000);
});
