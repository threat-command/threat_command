// `npm run content -- ai`: a skirmish AI plan per faction from the roster (the faction documents + assignments) and a build-order file (`tools/content/ai/build-orders/<faction>.json`).
//
// The plan is written in the engine vocabulary of `docs/components/skirmish-ai.md`: a money gift, an escalation counter, the build order as one script per step, a wave per difficulty, two
// teams, and the attack sequence (move to the approach path, follow it, hunt). Every template comes from the build order by slug and is resolved against the roster, so a plan can only name
// what the faction has. The pacing numbers are the library's defaults (`archetypes/defaults.json`, `ai`) and are listed in the draft report like every other number of ours.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NS, upgradeIdOf } from './lib/model';
import { generalUpgradeName } from './lib/generals';
import type { Entry, FactionModel } from './lib/model';
import type { ArchetypeLibrary } from './lib/archetypes';
import { OPEN_MAP_UPGRADES } from './lib/openMap';

type Rec = Record<string, unknown>;

export interface BuildOrderStep {
  name: string; slug: string; below: number; requires?: string; supplyCenter?: boolean; lowPower?: boolean;
  /** Wait for the escalation counter to reach this level (a tech structure waits for the army to be under way). */
  afterEscalation?: number;
  /** Wait until the player holds at least this much money (the cost of the structure and a margin). */
  creditsAtLeast?: number;
  /** The AI holds the army back from this structure's price once the step has asked for it (`buildBuilding`'s second argument), so the credits can reach it: the Ops Center, which leads to the Logistics AI. The script keeps its own `creditsAtLeast` gate. */
  saveUp?: boolean;
  /** Build while the player's spare power (supply minus demand) is below this: a power plant asked for ahead of the army's draw, not after the brown-out. */
  excessPowerBelow?: number;
  /** Seconds between two asks of this step (default 2). A step that marks a build-list entry each time it runs (a row of power plants) wants it spaced to the plant's build time. */
  delaySeconds?: number;
  /** Wait until the player owns this upgrade (a name of the faction document): a structure behind a tech gate, such as the Blackout behind Escalation Protocol. */
  requiresUpgrade?: string;
  /** Build once the supply stock within the player's harvesters' reach is below this much money, as well as at `afterEscalation`: either one opens the step (the long-term income sources, docs/plans/2050-long-term-income.md section 4). The other conditions of the step hold either way. */
  stockBelow?: number;
  /** More structures that must stand before the step asks (the Flight Deck waits for the Depot it needs and for a Mesh Pylon, so its priority build cannot hold the pylons back). */
  alsoRequires?: string[];
  /** Only asked for while the enemy has at least `atLeast` of this slug (any faction's roster): a plan that builds differently against one enemy, with a marker unit that stays while the enemy's headquarters is packed. */
  requiresEnemy?: EnemyCount;
  /** The inverse of `requiresEnemy`: only asked for while the enemy has fewer than `atLeast` of this slug. */
  unlessEnemy?: EnemyCount;
}
/** A player upgrade the plan buys (Phase J). The upgrade is researched at `structure`, which must stand; `after` is an upgrade that must be owned first (the order is the plan's). */
export interface BuildOrderDefense { slug: string; requires?: string; afterEscalation: number; creditsAtMost: number; count?: number; /** Asked for only while the spare power (supply minus demand) is at least this: a powered defence never goes up into a brown-out. */ minExcessPower?: number;/** Asked for only while the enemy has an aircraft (the same "EnemyAir" list as a team's `requiresEnemyAir`). */ requiresEnemyAir?: boolean; /** Asked for only while the enemy has at least `atLeast` of this slug. */ requiresEnemy?: EnemyCount; /** Asked for only while the enemy has fewer than `atLeast` of this slug, as a step's `unlessEnemy`. */ unlessEnemy?: EnemyCount }
export interface BuildOrderUpgrade {
  name: string; structure: string; creditsAtLeast: number; afterEscalation?: number; after?: string;
  /** The upgrade's script has no `credits` condition: it asks from `afterEscalation` and the AI saves for it (`buildUpgrade`'s second argument), so the army cannot spend the money between two looks of a script that waits for `creditsAtLeast` (income comes in lumps of 600). `creditsAtLeast` stays the figure the teams that `savesFor` it wait for. */
  saveUp?: boolean;
  /** The upgrade is only asked for once the player owns at least one of this slug (Tow Winch, once a Bandit exists). */
  requiresUnit?: string;
  /** The upgrade is asked for once the player owns at least one of any of these slugs (Ablative Airframes, once any combat aircraft flies): one condition group per alternative, like `requiresEnemyAny`. */
  requiresAnyUnit?: string[];
  /** An object upgrade (Base Stealth): researched on that structure itself (`buildObjectUpgrade`), and asked for again whenever a structure of its kind stands without it (a rebuilt headquarters). */
  object?: boolean;
  /** Research once the supply stock within the player's harvesters' reach is below this much money, as well as at `afterEscalation`: either one opens it (the long-term income sources, docs/plans/2050-long-term-income.md section 4). The other conditions hold either way. */
  stockBelow?: number;
  /** Only asked for while the enemy has at least `atLeast` of any one of these (any faction's roster): a firewall against the one enemy that hacks, a sweep against the enemies that tap (ai-roster D2 upgrades). One condition group per alternative. */
  requiresEnemyAny?: EnemyCount[];
}
export interface EnemyCount { slug: string; atLeast: number }
export interface BuildOrderTeam {
  name: string; units: { slug: string; min: number; max: number }[]; priority: number; maxInstances: number; wave: 'any'; requires?: string;
  autoReinforce?: boolean; recruitable?: boolean;
  /** Frames a queued team may wait to finish its build (0 = no limit). Absent: a team that joins waves gets `WAVE_TEAM_BUILD_FRAMES`, a team that stays home or is entered gets 0. */
  initialIdleFrames?: number;
  /** A unit behind a promotion science: the team is only asked for once the science is owned (the science itself is bought from `sciences`). */
  requiresScience?: string;
  /** The team is only asked for while the player's spare power (supply minus demand) is at least this much: an army of machines that each draw power is not built into a brown-out. */
  minExcessPower?: number;
  /** The team is only asked for once the player owns this upgrade (a name of the faction document, e.g. "Mode Aggressive" for the Herald, "Hack Uplink" for the hackers). */
  requiresUpgrade?: string;
  /** The team is only asked for while the enemy has an aircraft (an object list of every other faction's aircraft is made for the plan): anti-air that waits for a target. */
  requiresEnemyAir?: boolean;
  /** The team is only asked for while the enemy has at least `atLeast` objects of this slug (any faction's roster): an answer to what the enemy fields (FI-8 C4l2: Rattlers against a Spindle army). */
  requiresEnemy?: EnemyCount;
  /** Like `requiresEnemy`, with alternatives: the team is only asked for while the enemy has at least `atLeast` of any one of these (a detector for whatever stealth the enemy may field, ai-roster D2). One condition group per alternative. */
  requiresEnemyAny?: EnemyCount[];
  /** The inverse of `requiresEnemy`: the team is only asked for while the enemy has fewer than `atLeast` of this slug (the infantry team that stops once the Spindles are out). */
  unlessEnemy?: EnemyCount;
  /** The team does not join the attack waves: it guards the base (a unit whose use is what it does at home, such as a walking reactor). */
  stayHome?: boolean;
  /** The team stays with the home guard and joins an attack launch only while the plan's `jetPack` power is ready, and is not recruited into other teams: a hero whose pack recharges for 90 s is shot up on the way if sent before it, and then never uses it. */
  holdForJetPack?: boolean;
  /** The team, once made, enters the player's own structure of this slug instead of guarding (hackers into the headquarters); it neither attacks nor takes reinforcements. */
  enterOwn?: string;
  /** A carrier's team (the Ark): when its wave launches, the team's other units board its transports first, and it marches once they are aboard (`teamBoardTransports`). */
  loadFirst?: boolean;
  /** The name of a build step the team waits behind: from that step's `afterEscalation` until its structure stands, the team is asked for only while the player holds that step's `creditsAtLeast`, so an army that spends everything it earns does not keep the structure (the Blackout, $3,500) from ever being paid for.  An upgrade of the plan's `upgrades` list works the same way (the team waits until it is owned, with the upgrade's own `afterEscalation` and `creditsAtLeast`). */
  /** The team is only asked for while the player holds at least this much (its own gate; `creditsAtLeast` is the figure other teams save towards): a forward Ark is not bought out of the cash a Workshop is waiting for. */
  needsCredits?: number;
  savesFor?: string | string[];
  /** The escalation level the team waits for, on top of the attack wave: the hackers that Tap from the sixth minute of escalation, not the first wave. For a team another team `savesFor`: the escalation level the saving starts at (the hero's first unit; the same three-way rule as a build step). */
  afterEscalation?: number;
  creditsAtLeast?: number;
  /** A hacker team the AI stops replacing once this many of its units have died (FI-8 B3c): a hacker that dies is replaced for 150 to 550 each time, and most die before they do anything. Every death of the team's units counts, through the team's own "Lost" script and a counter. A hacker the doctrine's flush buys for the faction is charged to the same counter (the plan's `Budget <team>` script holds while the budget is not spent; `abilities.ts` `lossBudgetOf`), so team size plus budget is all the side ever builds of it. */
  lossBudget?: number;
}
/** A hack the AI launches whenever its module is ready and enough hackers are inside (`skirmishFireHack`, docs/components/skirmish-ai.md). */
export interface BuildOrderHack {
  /** Suffix of `u2050.Power_<Name>`. */
  power: string;
  /** A category of the power (`power`, `supply`, `production`, `defences`, `radar`) or `cash`. */
  category: string;
  /** Hackers that must be inside the building; the hack lasts a second for each (docs/components/hack-power.md H1). */
  minHackers: number;
  /** The escalation level the hack waits for (default 12). */
  afterEscalation?: number;
}
export interface BuildOrder {
  schema: 'gen.build-order/0'; faction: string; draft: boolean;
  buildList: { slug: string; pos: [number, number]; angleDeg: number; rebuilds?: number; automatic?: boolean }[];
  /** The doctrine features this plan switches on (`"abilities"`); absent = none, so the plan writes no doctrine block. */
  doctrine?: string[];
  /**
   * The base centre and radius in build-list coordinates, pinned (FI-6): the sim would otherwise average every entry, so one new entry would move every rally point and the base-defence ring from tick 0.
   * Required: a 2050 plan always pins them, and every build-list entry must stand inside the radius.
   */
  center: [number, number];
  radius: number;
  steps: BuildOrderStep[];
  /** One defence, or a list: the first is the side's base defence (`sideInfo.baseDefense`), each later entry is placed by its own template on the front (`buildStructureFront`). A script per entry, `count` structures each (default 1). */
  defense: BuildOrderDefense | BuildOrderDefense[];
  teams: BuildOrderTeam[];
  upgrades?: BuildOrderUpgrade[];
  /**
   * The skill set the AI buys sciences from, in priority order (suffixes of `u2050.Science_<Name>`): it buys the first of them it can afford and has the prerequisites for, whenever it has a purchase point.
   * A list of lists is several skill sets (at most five): the AI draws one per game from its own random stream and keeps it (`Economy.doUpgrades`), so rival promotion cards each get played.
   */
  sciences?: string[] | string[][];
  /** Which scrap kit each kit-taking vehicle is fitted with, and what the enemy fields that calls a kit forward (`BuildOrderKits`). */
  kits?: BuildOrderKits;
  /** The special powers the AI fires at the enemy when their module is ready (suffixes of `u2050.Power_<Name>`). */
  powers?: string[];
  /** The escalation level the powers wait for (default 12, two minutes at Normal): a power fired in the first seconds only wrecks the opponent's start and leaves nothing for the wave. */
  powersAfterEscalation?: number;
  /**
   * The massed push (FI-8 B3): the launch flag that sends the waiting teams rises only while the units in formed, not yet marched teams cost at least `value` (`stagedValue`) or at least `enemyPercent` percent
   * of the enemy's units (`stagedOverEnemy`: a beaten enemy is not waited for), so the army leaves as one wave instead of team by team; from escalation level `fallbackAfter` it rises on any staged team again, so an army that cannot reach `value` still attacks. Absent: the flag rises every launch period.
   * `stolenAtLeast` (Ghost Cell): it also rises once the player holds that many units an enemy built (taken by Override or Turncoat; condition `stolenUnits`).
   */
  mass?: { value: number; enemyPercent?: number; fallbackAfter?: number; stolenAtLeast?: number; needs?: { slugs: string[]; atLeast: number } };
  /** The Raider's aim (Firestorm): the enemy's harvesters and supply centres rank above its units in the launched waves' attack priority set (7, over the units' 6), so a wave burns the economy before it fights the base. Absent: the Standard set. */
  attackFirst?: ('harvester' | 'supply')[];
  /** With `attackFirst`: the priority of those targets, where the default (RAID_PRIORITY, 7) is one over the units' 6. A hunter discounts a target by one per 100 units of distance (`priority.ts`), so one point lets the nearest defender win as soon as it is 100 units nearer than the harvester; a higher value keeps the raid on the economy until the defender is that many hundred units nearer (Sky Rats). Absent: 7, so Firestorm's compiled plan is unchanged. */
  raidPriority?: number;
  /**
   * From this escalation level every wave team that has been sent and now stands idle or on guard is armed again (the global script `Rearm Waves`, `skirmishRearmWave`), so the next wave sends it. Without it a team whose hunt ended, or
   * whose members stop where an attack-move leaves them, keeps its slot (`maxInstances`) for the rest of the game: nothing new is built for it, the bank grows and a side far ahead does not close a won
   * game. Absent: a team is sent once (Zero Hour's rule). Set it where the game is long enough to be won (the same level as `mass.fallbackAfter`), so the opening is not changed.
   */
  rearmAfterEscalation?: number;
  /**
   * Units of a wave team's kinds that stand in the default team (produced outside the team system, e.g. by a captured neutral factory) are formed into that team again from escalation level `afterEscalation`
   * (a global script `Recruit Idle <team>` per entry, action `recruitTeam`, every `everySeconds`, default 10). No other path ever sends them: only a team's attack hook marches, and the power those idle units draw keeps the
   * team's own production gate (`minExcessPower`) shut. Absent: they stand at home for good (EA's rule).
   */
  recruitIdle?: { team: string; afterEscalation: number; everySeconds?: number }[];
  hack?: BuildOrderHack;
  /** A no-target power the AI fires in a fight (`skirmishFireBlackout`, docs/components/skirmish-ai.md). */
  blackout?: BuildOrderBlackout;
  /** A unit-hosted jump the AI launches at a lightly defended enemy gatherer, supply or power structure (`skirmishFireJetPack`, docs/components/skirmish-ai.md). */
  jetPack?: BuildOrderJetPack;
  /** Wall segments the AI lays beside its base defences (see `BuildOrderWall`). */
  walls?: BuildOrderWall[];
  /**
   * Buildable units and structures of the faction document this plan leaves out on purpose, with the reason (docs/plans/2050-ai-roster-d2.md). `npm run content -- check` fails when a buildable
   * object is named nowhere in the plan (build list, steps, defence, teams, walls) and is not listed here, and when a slug is both named and listed. Not read by the compiler.
   */
  notBuilt?: { slug: string; reason: string }[];
  /** The same for promotion cards: purchasable sciences (suffixes of `u2050.Science_<Name>`) that no set of `sciences` buys, with the reason. Not read by the compiler. */
  notBought?: { science: string; reason: string }[];
  /** The same for player and object upgrades a player can buy (the faction document's `upgrades` list, less the hidden ones and the lobby's modes) that neither `upgrades` nor `kits` buys, with the reason. Not read by the compiler. */
  notBoughtUpgrades?: { upgrade: string; reason: string }[];
  /**
   * The generals of the faction (2050, docs/plans/2050-generals-build.md; `tools/content/generals.json`), each an overlay on this file: the plan of the general's computer player (`resolveGeneral`). The file's own lists are
   * Standard, the faction with no general; every general of the faction needs an entry here, even an empty one (the coverage check says so), and the compiled plan of each is a second `skirmishAi` entry carrying the general's upgrade.
   * Not read for any faction that has no generals.
   */
  generals?: Record<string, BuildOrderGeneral>;
}
/**
 * One general's overlay on the build order. A list of named things (`steps`, `teams`, `upgrades`) is changed by name: `removeX` drops the base's entries of those names, and each entry of `X` replaces the base's of its name in place
 * or is added at the end. `moveFirstBuildAfter` reorders one existing build-list entry. Other values (`sciences`, `notBuilt`, `notBought`, `notBoughtUpgrades`, `powers`, `defense`, `walls`, `mass`, ...) replace the base's when present. The coverage check
 * (`ai-coverage.ts`) runs on the result, so the overlay must name every unit the general adds, buy every card of its ladder (or say why not), and name nothing the general cannot build.
 */
export interface BuildOrderGeneral {
  /** What this general's plan is for, one line (not read by the compiler). */
  note?: string;
  /** Move the first build-list entry of `slug` just after the first entry of `after`, without changing either site. */
  moveFirstBuildAfter?: { slug: string; after: string };
  removeSteps?: string[]; steps?: BuildOrderStep[];
  removeTeams?: string[]; teams?: BuildOrderTeam[];
  removeUpgrades?: string[]; upgrades?: BuildOrderUpgrade[];
  /** Names (of a step, an upgrade or a team) that every team of the merged plan which saves for anything also saves for: the structure the general's plan wants first (the Raider's Flight Deck), so its army does not spend the money it is waiting for. */
  teamsSaveFor?: string[];
  /** The general's own promotion sets: required, because a Standard card is not on the general's ladder (a draw of one would buy nothing). */
  sciences: string[][];
  powers?: string[]; powersAfterEscalation?: number;
  defense?: BuildOrder['defense']; walls?: BuildOrderWall[]; mass?: BuildOrder['mass']; attackFirst?: BuildOrder['attackFirst']; raidPriority?: BuildOrder['raidPriority']; kits?: BuildOrderKits;
  notBuilt?: BuildOrder['notBuilt']; notBought?: BuildOrder['notBought']; notBoughtUpgrades?: BuildOrder['notBoughtUpgrades'];
}
/**
 * Wall segments: the faction's wall piece (Argent's wall, Kiln's wall, the Fray tank trap), laid by its builder with the ordinary build order. Each entry is one script, one-shot, that asks
 * for `count` segments at once (`buildWallSegment`, a priority build like a front defence). They stand on the circle of the front defences but beside the defences' fan, to the left and
 * right of the base's way out, never on the base's own paths or beside its supply centres (`packages/sim/src/aiplayer/base/walls.ts`), so its army and harvesters are not walled in. Keep `count` small.
 */
export interface BuildOrderWall {
  slug: string;
  /** Segments to lay (the pieces cost 50 each). */
  count: number;
  /** The escalation level the walls wait for. */
  afterEscalation: number;
  /** Wait until the player holds at least this much money (walls are an afterthought, never ahead of the army). */
  creditsAtLeast: number;
  /** A structure that must stand first (the defence the walls stand beside). */
  requires?: string;
}
export interface BuildOrderJetPack {
  /** Suffix of `u2050.Ability_<Name>`. */
  power: string;
  /** Fire only at a target whose defence (build cost of enemy anti-ground weapons within 250) is below this. */
  maxDefence: number;
  /** The escalation level the jump waits for (default 12). */
  afterEscalation?: number;
}
/** The Blackout: fired when its module is ready and enough of the AI's units are engaged close to enemy structures (the 5 s are too short to spend on a quiet map). */
export interface BuildOrderBlackout {
  /** Suffix of `u2050.Power_<Name>`. */
  power: string;
  /** How many of the AI's own units must be fighting near an enemy structure. */
  minEngaged: number;
  /** "Near": the distance from an enemy structure within which an engaged unit counts. */
  reach: number;
  /** The escalation level the Blackout waits for (default 12). */
  afterEscalation?: number;
}

/**
 * Scrap kits (ai-roster D2, Fray): which kit a vehicle that takes kits is fitted with, read by the doctrine's `scrapKits` pass (`doctrine/scrapKits.ts`), which keys on the engine's `scrapKits` component and names no unit.
 * `defaults` lists a unit's kits in order of preference (names of the faction document's object upgrades): the unit is fitted with the first it takes and lacks, and waits for the scrap rather than take a later one.
 * `answers` calls a kit forward over the defaults, for every unit that takes it, while the enemy fields something: `enemyAir` (any aircraft that can attack, the plan's own air list) and/or `enemy` (slugs of any faction).
 * The compiler writes them as object lists of the plan: `Kit <rank> <upgrade id>` (the units that have it at that rank) and `KitAnswer <upgrade id>` (the enemy templates that call it).
 */
export interface BuildOrderKits {
  defaults: { unit: string; kits: string[] }[];
  answers?: { kit: string; enemyAir?: boolean; enemy?: string[] }[];
}

export class BuildOrderError extends Error {}

const GENERAL_KEYS = new Set(['note', 'moveFirstBuildAfter', 'removeSteps', 'steps', 'removeTeams', 'teams', 'removeUpgrades', 'upgrades', 'teamsSaveFor', 'sciences', 'powers', 'powersAfterEscalation', 'defense', 'walls', 'mass', 'attackFirst', 'raidPriority', 'kits', 'notBuilt', 'notBought', 'notBoughtUpgrades']);
/** A named list changed by an overlay: the base's entries without `remove`, each entry of `put` replacing the one of its name in place or joining the end. A name in `remove` or `put` that the base lacks is an error (a typo would change nothing). */
function overlayList<T extends { name: string }>(base: readonly T[], remove: readonly string[] | undefined, put: readonly T[] | undefined, where: string): T[] {
  const names = new Set(base.map((x) => x.name));
  for (const n of remove ?? []) if (!names.has(n)) throw new BuildOrderError(`${where}: removes "${n}", which the build order does not have`);
  let out = base.filter((x) => !(remove ?? []).includes(x.name));
  for (const x of put ?? []) {
    if ((remove ?? []).includes(x.name)) throw new BuildOrderError(`${where}: both removes and puts "${x.name}"`);
    out = out.some((y) => y.name === x.name) ? out.map((y) => (y.name === x.name ? x : y)) : [...out, x];
  }
  return out;
}

/** The build order of one general: Standard's (the file's own lists) with the general's overlay applied. Standard is the order with `generals` taken off. */
export function resolveGeneral(order: BuildOrder, key: string): BuildOrder {
  const g = order.generals?.[key];
  if (g === undefined) throw new BuildOrderError(`${order.faction} build order: no general "${key}" in "generals"`);
  const where = `${order.faction} build order, general "${key}"`;
  for (const k of Object.keys(g)) if (!GENERAL_KEYS.has(k)) throw new BuildOrderError(`${where}: unknown key "${k}"`);
  if (!Array.isArray(g.sciences) || g.sciences.length === 0) throw new BuildOrderError(`${where}: "sciences" must list the general's promotion sets`);
  const { generals: _generals, ...standard } = order;
  const out: BuildOrder = { ...standard, steps: overlayList(order.steps, g.removeSteps, g.steps, `${where}, steps`), teams: overlayList(order.teams, g.removeTeams, g.teams, `${where}, teams`), sciences: g.sciences };
  if (g.moveFirstBuildAfter !== undefined) {
    const { slug, after } = g.moveFirstBuildAfter;
    const from = order.buildList.findIndex((b) => b.slug === slug);
    const anchor = order.buildList.findIndex((b) => b.slug === after);
    if (from < 0 || anchor < 0 || from === anchor) throw new BuildOrderError(`${where}: moveFirstBuildAfter needs two different build-list slugs (got "${slug}" and "${after}")`);
    out.buildList = [...order.buildList];
    out.buildList.splice(from, 1);
    out.buildList.splice(anchor + (from < anchor ? 0 : 1), 0, order.buildList[from]!);
  }
  if (g.teamsSaveFor !== undefined) {
    out.teams = out.teams.map((t) => {
      if (t.savesFor === undefined) return t;
      const had = Array.isArray(t.savesFor) ? t.savesFor : [t.savesFor];
      return { ...t, savesFor: [...g.teamsSaveFor!.filter((n) => !had.includes(n)), ...had] };
    });
  }
  const upgrades = overlayList(order.upgrades ?? [], g.removeUpgrades, g.upgrades, `${where}, upgrades`);
  if (upgrades.length > 0) out.upgrades = upgrades; else delete out.upgrades;
  for (const k of ['powers', 'powersAfterEscalation', 'defense', 'walls', 'mass', 'attackFirst', 'raidPriority', 'kits', 'notBuilt', 'notBought', 'notBoughtUpgrades'] as const) if (g[k] !== undefined) (out as unknown as Rec)[k] = g[k];
  return out;
}
/** Standard's build order: the file's own lists, without the generals' overlays. */
export function standardOrder(order: BuildOrder): BuildOrder {
  const { generals: _generals, ...standard } = order;
  return standard;
}

export function loadBuildOrder(repo: string, faction: string): BuildOrder {
  const o = JSON.parse(readFileSync(join(repo, 'tools/content/ai/build-orders', `${faction}.json`), 'utf8')) as BuildOrder;
  if (o.schema !== 'gen.build-order/0') throw new BuildOrderError(`${faction}: schema must be "gen.build-order/0"`);
  if (o.faction !== faction) throw new BuildOrderError(`${faction}: the file says it is for "${o.faction}"`);
  if (!Array.isArray(o.center) || o.center.length !== 2 || o.center.some((v) => typeof v !== 'number') || typeof o.radius !== 'number' || !(o.radius > 0)) {
    throw new BuildOrderError(`${faction}: the build order must pin "center": [x, y] and "radius": r (build-list coordinates)`);
  }
  for (const b of o.buildList) {
    const d = Math.hypot(b.pos[0] - o.center[0], b.pos[1] - o.center[1]);
    if (d > o.radius) throw new BuildOrderError(`${faction}: build-list entry "${b.slug}" at [${b.pos}] is ${d.toFixed(1)} from the pinned center, outside the pinned radius ${o.radius}`);
  }
  return o;
}

const step = (kind: string, ...args: unknown[]): Rec => ({ kind, args });
const cmp = (c: 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne'): Rec => ({ cmp: c });
const ALL = ['easy', 'normal', 'hard'];
const script = (name: string, over: Partial<Rec> & { when: Rec[][]; then: Rec[] }): Rec => ({ name, active: true, oneShot: false, difficulties: ALL, subroutine: false, delaySeconds: 0, otherwise: [], ...over });

/** The plan of one faction. Throws a `BuildOrderError` naming the slug when the build order names something the faction does not have. */
export function buildPlan(f: FactionModel, order: BuildOrder, lib: ArchetypeLibrary, hqs: readonly string[] = [], airIds: readonly string[] = [], doctrineFeatures: readonly string[] = [], targets: readonly { template: string; priority: number }[] = [], rosterIds: ReadonlyMap<string, readonly string[]> = new Map()): Rec {
  const features = doctrineFeatures.length > 0 ? doctrineFeatures : order.doctrine ?? [];
  const entry = (slug: string, where: string): Entry => {
    const e = f.bySlug.get(slug);
    if (e === undefined) throw new BuildOrderError(`${f.slug} build order, ${where}: "${slug}" is not an entry of docs/skins/2050/${f.slug}.json`);
    return e;
  };
  // the id of a slug of any faction's roster (an enemy count names the enemy's units); the plan's own entries answer first
  const rosterId = (slug: string, where: string): string => {
    const own = f.bySlug.get(slug);
    if (own !== undefined) return own.id;
    const ids = rosterIds.get(slug) ?? [];
    if (ids.length !== 1) throw new BuildOrderError(`${f.slug} build order, ${where}: "${slug}" is ${ids.length === 0 ? 'not an entry of any faction document' : 'in several faction documents'}`);
    return ids[0]!;
  };
  const ai = lib.defaults.ai;
  const hq = order.buildList[0];
  if (hq === undefined || entry(hq.slug, 'buildList[0]').id !== f.roles.hq) throw new BuildOrderError(`${f.slug} build order: the first build-list entry must be the headquarters`);

  const scripts: Rec[] = [
    script('Give AI Money', { oneShot: true, when: [[step('always')]], then: [step('giveMoney', ai.gift)] }),
    ...ALL.map((d) => script(`Escalation ${d[0]!.toUpperCase()}${d.slice(1)}`, { difficulties: [d], delaySeconds: ai.escalationSeconds[d], when: [[step('always')]], then: [step('incrementCounter', '_ESCALATION', 1)] })),
  ];
  for (const s of order.steps) {
    const e = entry(s.slug, `step "${s.name}"`);
    const when: Rec[] = [];
    if (s.requires !== undefined) when.push(step('builtByPlayer', entry(s.requires, `step "${s.name}" requires`).id));
    for (const r of s.alsoRequires ?? []) when.push(step('builtByPlayer', entry(r, `step "${s.name}" alsoRequires`).id));
    when.push(step('hasObjectCount', e.id, cmp('lt'), s.below));
    if (s.lowPower === true) when.push(step('powerPercent', cmp('lt'), 100));
    if (s.requiresEnemy !== undefined) when.push(step('hasObjectCount', rosterId(s.requiresEnemy.slug, `step "${s.name}" requiresEnemy`), cmp('ge'), s.requiresEnemy.atLeast, { player: 'enemy' }));
    if (s.unlessEnemy !== undefined) when.push(step('hasObjectCount', rosterId(s.unlessEnemy.slug, `step "${s.name}" unlessEnemy`), cmp('lt'), s.unlessEnemy.atLeast, { player: 'enemy' }));
    if (s.excessPowerBelow !== undefined) when.push(step('excessPower', cmp('lt'), s.excessPowerBelow));
    // the gate: the escalation level or (stockBelow) the stock left in reach, whichever comes first. Each is one group of the script's `when` (the groups are alternatives); both carry the other conditions.
    const late: Rec[] = [];
    if (s.requiresUpgrade !== undefined) late.push(step('builtUpgrade', upgradeIdOf(s.requiresUpgrade)));
    if (s.creditsAtLeast !== undefined) late.push(step('credits', s.creditsAtLeast, cmp('le'))); // the number comes first: the condition reads "number <= money"
    const groups: Rec[][] = [];
    if (s.afterEscalation !== undefined || s.stockBelow === undefined) groups.push([...when, ...(s.afterEscalation !== undefined ? [step('counter', '_ESCALATION', cmp('ge'), s.afterEscalation)] : []), ...late]);
    if (s.stockBelow !== undefined) groups.push([...when, step('supplyStock', cmp('lt'), s.stockBelow), ...late]);

    scripts.push(script(s.name, { oneShot: s.supplyCenter === true, delaySeconds: s.delaySeconds ?? 2, when: groups, then: [s.supplyCenter === true ? step('buildSupplyCenter', e.id, 10000) : s.saveUp === true ? step('buildBuilding', e.id, 'save') : step('buildBuilding', e.id)] }));
  }
  const defenses = Array.isArray(order.defense) ? order.defense : [order.defense];
  const defense = entry(defenses[0]!.slug, 'defense');
  // a defence is a priority build at the head of the list: asked for before its prerequisite stands, it would block every build behind it for good, so it waits for the structure it needs
  defenses.forEach((d, i) => {
    const e = entry(d.slug, 'defense');
    const defenseWhen: Rec[] = [step('counter', '_ESCALATION', cmp('ge'), d.afterEscalation), step('credits', d.creditsAtMost, cmp('le'))];
    if (d.requires !== undefined) defenseWhen.push(step('builtByPlayer', entry(d.requires, 'defense requires').id));
    if (d.minExcessPower !== undefined) defenseWhen.push(step('excessPower', cmp('ge'), d.minExcessPower));
    if (d.requiresEnemyAir === true) defenseWhen.push(step('hasObjectCount', ENEMY_AIR, cmp('ge'), 1, { player: 'enemy' }));
    if (d.requiresEnemy !== undefined) defenseWhen.push(step('hasObjectCount', rosterId(d.requiresEnemy.slug, `defense "${d.slug}" requiresEnemy`), cmp('ge'), d.requiresEnemy.atLeast, { player: 'enemy' }));
    if (d.unlessEnemy !== undefined) defenseWhen.push(step('hasObjectCount', rosterId(d.unlessEnemy.slug, `defense "${d.slug}" unlessEnemy`), cmp('lt'), d.unlessEnemy.atLeast, { player: 'enemy' }));
    // the first is the side's own base defence; a later one is placed by template (the same placement, `buildStructureFront`)
    const place = Array.from({ length: d.count ?? 1 }, () => (i === 0 ? step('buildDefenseFront') : step('buildStructureFront', e.id)));
    scripts.push(script(i === 0 ? 'Build Defense' : `Build Defense ${i + 1}`, { oneShot: true, delaySeconds: 2, when: [defenseWhen], then: place }));
  });
  // walls: a few segments beside the front defences, off the base's paths (`buildWallSegment`, packages/sim/src/aiplayer/base/walls.ts)
  (order.walls ?? []).forEach((w, i) => {
    const e = entry(w.slug, 'walls');
    if (!(w.count >= 1)) throw new BuildOrderError(`${f.slug} build order, walls: "${w.slug}" needs a count of at least 1`);
    const wallWhen: Rec[] = [step('counter', '_ESCALATION', cmp('ge'), w.afterEscalation), step('credits', w.creditsAtLeast, cmp('le'))];
    if (w.requires !== undefined) wallWhen.push(step('builtByPlayer', entry(w.requires, 'walls requires').id));
    scripts.push(script(i === 0 ? 'Build Walls' : `Build Walls ${i + 1}`, { oneShot: true, delaySeconds: 2, when: [wallWhen], then: Array.from({ length: w.count }, () => step('buildWallSegment', e.id)) }));
  });
  // upgrades: researched at a structure that stands, once the money is there, in the order the build order lists them. Not one-shot: the order is ignored while the upgrade is owned,
  // queued or unaffordable, so the script simply asks again until it is owned and costs nothing after (a one-shot would be spent by the first refusal).
  for (const u of order.upgrades ?? []) {
    if (OPEN_MAP_UPGRADES.includes(u.name) && f.upgradeMap[u.name] === undefined) continue; // the open map's upgrade is not part of a fog-of-war build (lib/openMap.ts): no script, so that plan is what it was
    const id = upgradeIdOf(u.name);
    const base: Rec[] = [step('builtByPlayer', entry(u.structure, `upgrade "${u.name}"`).id), ...(u.saveUp === true ? [] : [step('credits', u.creditsAtLeast, cmp('le'))])];
    const tail: Rec[] = [];
    if (u.after !== undefined) tail.push(step('builtUpgrade', upgradeIdOf(u.after)));
    if (u.requiresUnit !== undefined) tail.push(step('hasObjectCount', entry(u.requiresUnit, `upgrade "${u.name}" requiresUnit`).id, cmp('ge'), 1));
    // the gate: the escalation level or (stockBelow) the stock left in reach, whichever comes first; each is one group of the script's `when` (the groups are alternatives), as for a build step
    const groups: Rec[][] = [];
    if (u.afterEscalation !== undefined || u.stockBelow === undefined) groups.push([...base, ...(u.afterEscalation !== undefined ? [step('counter', '_ESCALATION', cmp('ge'), u.afterEscalation)] : []), ...tail]);
    if (u.stockBelow !== undefined) groups.push([...base, step('supplyStock', cmp('lt'), u.stockBelow), ...tail]);
    if (u.requiresEnemyAny?.length === 0) throw new BuildOrderError(`${f.slug} build order, upgrade "${u.name}": requiresEnemyAny lists no alternative`);
    // `requiresEnemyAny`: every gate group is repeated once per alternative (the groups of a script's `when` are alternatives)
    const enemyGated = u.requiresEnemyAny === undefined ? groups : groups.flatMap((g) => u.requiresEnemyAny!.map((a) => [...g, step('hasObjectCount', rosterId(a.slug, `upgrade "${u.name}" requiresEnemyAny`), cmp('ge'), a.atLeast, { player: 'enemy' })]));
    if (u.requiresAnyUnit?.length === 0) throw new BuildOrderError(`${f.slug} build order, upgrade "${u.name}": requiresAnyUnit lists no alternative`);
    // `requiresAnyUnit`: the same, one group per unit the player may own
    const gated = u.requiresAnyUnit === undefined ? enemyGated : enemyGated.flatMap((g) => u.requiresAnyUnit!.map((slug) => [...g, step('hasObjectCount', entry(slug, `upgrade "${u.name}" requiresAnyUnit`).id, cmp('ge'), 1)]));
    scripts.push(script(`Upgrade ${u.name}`, { delaySeconds: 1, when: gated, then: [u.object === true ? step('buildObjectUpgrade', id, entry(u.structure, `upgrade "${u.name}"`).id) : u.saveUp === true ? step('buildUpgrade', id, 'save') : step('buildUpgrade', id)] }));
  }
  // special powers: asked for whenever a module of the power is ready (the condition also needs the science), fired at the spot where the enemy's worth is greatest
  // A player with no structure left is "the whole map" to the AI's target search, which then picks a corner: a delivered payload aimed at a map corner starts and ends on the same spot
  // (the carrier's heading is NaN and the sim stops), so the powers are only fired while the enemy still has a headquarters. One alternative per kind of headquarters.
  for (const name of order.powers ?? []) {
    const id = powerIdOf(name);
    const ready = [step('specialPowerReady', id), step('counter', '_ESCALATION', cmp('ge'), order.powersAfterEscalation ?? 12)];
    const when = hqs.length === 0 ? [ready] : hqs.map((hq) => [...ready, step('hasObjectCount', hq, cmp('ge'), 1, { player: 'enemy' })]);
    scripts.push(script(`Fire ${name}`, { delaySeconds: 3, when, then: [step('skirmishFireSpecialPowerAtMostCost', id)] }));
  }
  if (order.hack !== undefined) {
    const h = order.hack;
    const id = powerIdOf(h.power);
    const ready = [step('specialPowerReady', id), step('counter', '_ESCALATION', cmp('ge'), h.afterEscalation ?? 12)];
    const when = hqs.length === 0 ? [ready] : hqs.map((hq) => [...ready, step('hasObjectCount', hq, cmp('ge'), 1, { player: 'enemy' })]);
    scripts.push(script(`Fire ${h.power}`, { delaySeconds: 3, when, then: [step('skirmishFireHack', id, h.category, h.minHackers)] }));
  }
  if (order.blackout !== undefined) {
    const b = order.blackout;
    const id = powerIdOf(b.power);
    const ready = [step('specialPowerReady', id), step('counter', '_ESCALATION', cmp('ge'), b.afterEscalation ?? 12)];
    const when = hqs.length === 0 ? [ready] : hqs.map((hq) => [...ready, step('hasObjectCount', hq, cmp('ge'), 1, { player: 'enemy' })]);
    scripts.push(script(`Fire ${b.power}`, { delaySeconds: 3, when, then: [step('skirmishFireBlackout', id, b.minEngaged, b.reach)] }));
  }
  if (order.jetPack !== undefined) {
    const j = order.jetPack;
    const id = abilityIdOf(j.power);
    const ready = [step('specialPowerReady', id), step('counter', '_ESCALATION', cmp('ge'), j.afterEscalation ?? 12)];
    // no enemy-headquarters gate (the other powers have one): a Nomad kept home until his pack is ready is still wanted when the enemy's headquarters is already down, and `skirmishFireJetPack` finds its own targets
    const when = [ready];
    scripts.push(script(`Fire ${j.power}`, { delaySeconds: 3, when, then: [step('skirmishFireJetPack', id, j.maxDefence)] }));
  }
  // waves: the wave flag rises at an escalation level, the launch flag is raised every launch period and cleared a second later
  for (const d of ALL) {
    const D = `${d[0]!.toUpperCase()}${d.slice(1)}`;
    scripts.push(script(`Wave Set ${D}`, { difficulties: [d], oneShot: true, delaySeconds: 5, when: [[step('counter', '_ESCALATION', cmp('ge'), ai.waveAt[d])]], then: [step('setFlag', '_ATTACK_WAVE', true)] }));
  }
  for (const d of ALL) {
    const D = `${d[0]!.toUpperCase()}${d.slice(1)}`;
    const waveOn = step('flag', '_ATTACK_WAVE', true);
    const m = order.mass;
    // `mass.needs`: every launch group (the fallback too) also asks for that many of the listed units to stand (Colossus waits on its giants)
    const needs = m?.needs === undefined ? [] : [step('hasObjectCount', MASS_NEEDS, cmp('ge'), m.needs.atLeast)];
    const when = m === undefined ? [[waveOn]] : [[waveOn, step('stagedValue', cmp('ge'), m.value)], ...(m.enemyPercent === undefined ? [] : [[waveOn, step('stagedOverEnemy', cmp('ge'), m.enemyPercent)]]), ...(m.fallbackAfter === undefined ? [] : [[waveOn, step('counter', '_ESCALATION', cmp('ge'), m.fallbackAfter)]]), ...(m.stolenAtLeast === undefined ? [] : [[waveOn, step('stolenUnits', cmp('ge'), m.stolenAtLeast)]])].map((g) => [...g, ...needs]);
    scripts.push(script(`Wave Execute ${D}`, { difficulties: [d], delaySeconds: ai.launchSeconds[d], when, then: [step('setFlag', '_LAUNCH_ATTACK', true)] }));
  }
  // a global script, not a hook of each team: a second armed hook would count every sent team as still staged (`stagedValue`) and change the massed push from the first minute
  if (order.rearmAfterEscalation !== undefined) scripts.push(script('Rearm Waves', { delaySeconds: 1, when: [[step('counter', '_ESCALATION', cmp('ge'), order.rearmAfterEscalation)]], then: [step('skirmishRearmWave')] }));
  for (const r of order.recruitIdle ?? []) {
    const t = order.teams.find((x) => x.name === r.team);
    if (t === undefined) throw new BuildOrderError(`${f.slug} build order: recruitIdle names no team "${r.team}"`);
    scripts.push(script(`Recruit Idle ${t.name}`, { delaySeconds: r.everySeconds ?? 10, when: [[step('flag', '_ATTACK_WAVE', true), step('counter', '_ESCALATION', cmp('ge'), r.afterEscalation)]], then: [step('recruitTeam', { team: { named: `${f.id} ${t.name}` } }, 0)] }));
  }
  scripts.push(script('Launch Clear', { delaySeconds: 1, when: [[step('flag', '_LAUNCH_ATTACK', true)]], then: [step('setFlag', '_LAUNCH_ATTACK', false)] }));
  const attackSteps = [step('teamMoveToApproachPath', { team: 'this' }, 'Center', true), step('teamFollowPath', { team: 'this' }, 'Center', false, true), ...(targets.length === 0 ? [] : [step('teamApplyAttackPrioritySet', { team: 'this' }, ATTACK_SET)]), step('teamHunt', { team: 'this' })];
  const teams: Rec[] = [];
  const ownedMarks = new Set<string>();
  for (const t of order.teams) {
    const cond = `${t.name} Condition`;
    const when: Rec[] = [step('flag', '_ATTACK_WAVE', true)];
    if (t.requires !== undefined) when.push(step('hasObjectCount', entry(t.requires, `team "${t.name}" requires`).id, cmp('ge'), 1));
    if (t.requiresScience !== undefined) when.push(step('acquiredScience', scienceIdOf(t.requiresScience)));
    if (t.minExcessPower !== undefined) when.push(step('excessPower', cmp('ge'), t.minExcessPower));
    if (t.requiresUpgrade !== undefined) when.push(step('builtUpgrade', upgradeIdOf(t.requiresUpgrade)));
    if (t.afterEscalation !== undefined) when.push(step('counter', '_ESCALATION', cmp('ge'), t.afterEscalation));
    if (t.needsCredits !== undefined) when.push(step('credits', t.needsCredits, cmp('le')));
    if (t.requiresEnemyAir === true) when.push(step('hasObjectCount', ENEMY_AIR, cmp('ge'), 1, { player: 'enemy' }));
    if (t.requiresEnemy !== undefined) when.push(step('hasObjectCount', rosterId(t.requiresEnemy.slug, `team "${t.name}" requiresEnemy`), cmp('ge'), t.requiresEnemy.atLeast, { player: 'enemy' }));
    if (t.unlessEnemy !== undefined) when.push(step('hasObjectCount', rosterId(t.unlessEnemy.slug, `team "${t.name}" unlessEnemy`), cmp('lt'), t.unlessEnemy.atLeast, { player: 'enemy' }));
    if (t.lossBudget !== undefined) when.push(step('counter', lostCounter(t.name), cmp('lt'), t.lossBudget));
    if (t.requiresEnemyAny?.length === 0) throw new BuildOrderError(`${f.slug} build order, team "${t.name}": requiresEnemyAny lists no alternative`);
    // `requiresEnemyAny`: one group per alternative (the groups of a script's `when` are alternatives)
    let groups: Rec[][] = t.requiresEnemyAny === undefined ? [when] : t.requiresEnemyAny.map((a) => [...when, step('hasObjectCount', rosterId(a.slug, `team "${t.name}" requiresEnemyAny`), cmp('ge'), a.atLeast, { player: 'enemy' })]);
    if (t.savesFor !== undefined) {
      // each thing saved for is three options (it stands, the saving has not started, the money is there); the team waits behind all of them, so the options of several are multiplied
      for (const name of Array.isArray(t.savesFor) ? t.savesFor : [t.savesFor]) {
        const stepSaved = order.steps.find((x) => x.name === name);
        const teamSaved = order.teams.find((x) => x.name === name);
        const upgradeSaved = order.upgrades?.find((x) => x.name === name);
        const saved = stepSaved !== undefined ? { slug: stepSaved.slug, afterEscalation: stepSaved.afterEscalation, creditsAtLeast: stepSaved.creditsAtLeast } : teamSaved !== undefined ? { slug: teamSaved.units[0]!.slug, afterEscalation: teamSaved.afterEscalation, creditsAtLeast: teamSaved.creditsAtLeast } : upgradeSaved !== undefined ? { slug: null, afterEscalation: upgradeSaved.afterEscalation, creditsAtLeast: upgradeSaved.creditsAtLeast } : undefined;
        if (saved === undefined || saved.afterEscalation === undefined || saved.creditsAtLeast === undefined) throw new Error(`${f.id}: team "${t.name}" savesFor "${name}", which is not a step, an upgrade or a team with afterEscalation and creditsAtLeast`);
        // the first option is "it is done": the structure stands (a step or a team's unit) or the upgrade is owned
        const done = saved.slug === null ? step('builtUpgrade', upgradeIdOf(name)) : step('hasObjectCount', entry(saved.slug, `team "${t.name}" savesFor`).id, cmp('ge'), 1);
        const options: Rec[] = [done, step('counter', '_ESCALATION', cmp('lt'), saved.afterEscalation), step('credits', saved.creditsAtLeast, cmp('le'))];
        // a saved-for team that waits for an upgrade or stops after a loss budget is never bought for some players: the saving ends when the player lacks the upgrade, or the team's losses have used its budget (the plan has no "not built upgrade" condition, so a one-shot script raises a flag once the upgrade is owned and the option reads that flag false)
        if (teamSaved !== undefined && teamSaved.requiresUpgrade !== undefined) {
          const flag = ownedFlag(teamSaved.requiresUpgrade);
          if (!ownedMarks.has(flag)) {
            ownedMarks.add(flag);
            scripts.push(script(`Mark ${teamSaved.requiresUpgrade}`, { oneShot: true, delaySeconds: 1, when: [[step('builtUpgrade', upgradeIdOf(teamSaved.requiresUpgrade))]], then: [step('setFlag', flag, true)] }));
          }
          options.push(step('flag', flag, false));
        }
        if (teamSaved !== undefined && teamSaved.lossBudget !== undefined) options.push(step('counter', lostCounter(teamSaved.name), cmp('ge'), teamSaved.lossBudget));
        groups = groups.flatMap((g) => options.map((o) => [...g, o]));
      }
    }
    scripts.push(script(cond, { subroutine: true, when: groups, then: [] }));
    if (t.holdForJetPack === true) {
      if (order.jetPack === undefined) throw new Error(`${f.id}: team "${t.name}" holdForJetPack, but the build order has no jetPack`);
      // the same hook as 'Attack Hook' with one more condition: the pack is ready, so he is committed with the jump in hand; until then he waits with the home guard
      scripts.push(script(`Attack Hook ${t.name}`, { subroutine: true, oneShot: true, when: [[step('flag', '_LAUNCH_ATTACK', true), step('teamHasUnits', { team: 'this' }), step('specialPowerReady', abilityIdOf(order.jetPack.power))]], then: [step('teamExecuteSequentialScript', { team: 'this' }, 'Attack Sequence')] }));
    }
    if (t.loadFirst === true) {
      // the hook and the sequence of 'Attack Hook', with boarding as the first step
      scripts.push(script(`Attack Hook ${t.name}`, { subroutine: true, oneShot: true, when: [[step('flag', '_LAUNCH_ATTACK', true), step('teamHasUnits', { team: 'this' })]], then: [step('teamExecuteSequentialScript', { team: 'this' }, `Attack Sequence ${t.name}`)] }));
      scripts.push(script(`Attack Sequence ${t.name}`, { subroutine: true, when: [[step('always')]], then: [step('teamBoardTransports', { team: 'this' }), ...attackSteps] }));
    }
    if (t.lossBudget !== undefined) scripts.push(script(`Budget ${t.name}`, { subroutine: true, when: [[step('counter', lostCounter(t.name), cmp('lt'), t.lossBudget)]], then: [] }));
    if (t.lossBudget !== undefined) scripts.push(script(`Lost ${t.name}`, { subroutine: true, when: [[step('always')]], then: [step('incrementCounter', lostCounter(t.name), 1)] }));
    if (t.enterOwn !== undefined) scripts.push(script(`Enter ${t.name}`, { subroutine: true, when: [[step('always')]], then: [step('teamEnterOwnStructure', { team: 'this' }, entry(t.enterOwn, `team "${t.name}" enterOwn`).id)] }));
    teams.push({
      name: `${f.id} ${t.name}`, units: t.units.map((u) => ({ template: entry(u.slug, `team "${t.name}"`).id, min: u.min, max: u.max })), priority: t.priority, successIncrease: 1, failureDecrease: 1,
      maxInstances: t.maxInstances, productionCondition: cond, onCreate: t.enterOwn === undefined ? 'Guard Inner' : `Enter ${t.name}`, genericHooks: t.stayHome === true || t.enterOwn !== undefined ? [] : [t.holdForJetPack === true || t.loadFirst === true ? `Attack Hook ${t.name}` : 'Attack Hook'],
      initialIdleFrames: t.initialIdleFrames ?? (t.stayHome === true || t.enterOwn !== undefined ? 0 : WAVE_TEAM_BUILD_FRAMES), autoReinforce: t.autoReinforce ?? false,
      recruitable: t.holdForJetPack === true ? false : t.recruitable ?? true, executeActionsOnCreate: false, aggressiveness: 0,
      ...(t.lossBudget === undefined ? {} : { onUnitDestroyed: `Lost ${t.name}` }),
    });
  }
  scripts.push(
    script('Guard Inner', { subroutine: true, when: [[step('always')]], then: [step('teamGuardArea', { team: 'this' }, { area: 'myInner' })] }),
    script('Attack Hook', { subroutine: true, oneShot: true, when: [[step('flag', '_LAUNCH_ATTACK', true), step('teamHasUnits', { team: 'this' })]], then: [step('teamExecuteSequentialScript', { team: 'this' }, 'Attack Sequence')] }),
    script('Attack Sequence', { subroutine: true, when: [[step('always')]], then: attackSteps }),
  );
  // a launched wave hunts by this set (`teamApplyAttackPrioritySet` before the hunt): what ends the game first, the units it meets next, the cheap power structures last (FI-8 B3b; without `targets` no set is applied and the hunt takes the nearest enemy)
  const priorityEntries = targets.map((t) => ({ template: t.template, priority: t.priority }));
  return {
    id: f.id,
    sideInfo: { gatherers: ai.gatherers, baseDefense: defense.id, skillSets: skillSetsOf(order.sciences).map((names) => names.map(scienceIdOf)) },
    buildList: order.buildList.map((b) => ({ template: entry(b.slug, 'buildList').id, pos: { x: b.pos[0], y: b.pos[1] }, angleDeg: b.angleDeg, rebuilds: b.rebuilds ?? 0, initiallyBuilt: false, automatic: b.automatic ?? false })),
    teams,
    scripts,
    objectLists: [
      { name: 'Defenders', templates: unique(order.teams.flatMap((t) => t.units.map((u) => entry(u.slug, 'objectLists').id))) },
      ...(order.teams.some((t) => t.requiresEnemyAir === true) || (Array.isArray(order.defense) ? order.defense : [order.defense]).some((d) => d.requiresEnemyAir === true) ? [{ name: ENEMY_AIR, templates: [...airIds] }] : []),
      ...(order.mass?.needs === undefined ? [] : [{ name: MASS_NEEDS, templates: unique(order.mass.needs.slugs.map((slug) => entry(slug, 'mass.needs').id)) }]),
      ...kitLists(order.kits, f, airIds, rosterId),
    ],
    attackPrioritySets: [{ name: ATTACK_SET, defaultPriority: UNIT_PRIORITY, entries: priorityEntries }],
    unsupported: [],
    // the doctrine layer (docs/plans/2050-ai-roster.md, R3): no block (off) until B1 switches features on, so the pack and its content hash do not move before then
    ...(features.length === 0 ? {} : { doctrine: { features: [...features] } }),
    // FI-6: the first evaluation offsets come from the seed and the script's name, and the base centre is the pinned one, so an added step, team or entry moves nothing until it acts
    scriptOffsets: 'derived',
    center: { x: order.center[0], y: order.center[1] },
    radius: order.radius,
  };
}

/** The object lists of a build order's `kits` (`BuildOrderKits`): one `Kit <rank> <id>` per kit and rank, one `KitAnswer <id>` per answered kit, in a fixed order. */
function kitLists(kits: BuildOrderKits | undefined, f: FactionModel, airIds: readonly string[], rosterId: (slug: string, where: string) => string): { name: string; templates: string[] }[] {
  if (kits === undefined) return [];
  const kitId = (name: string, where: string): string => {
    if (f.upgradeMap[name] === undefined) throw new BuildOrderError(`${f.slug} build order, kits ${where}: "${name}" is not an upgrade of docs/skins/2050/${f.slug}.json`);
    return upgradeIdOf(name);
  };
  const byRank = new Map<string, string[]>();
  for (const d of kits.defaults) {
    const unit = f.bySlug.get(d.unit);
    if (unit === undefined) throw new BuildOrderError(`${f.slug} build order, kits: "${d.unit}" is not an entry of docs/skins/2050/${f.slug}.json`);
    d.kits.forEach((k, rank) => {
      const key = `Kit ${rank} ${kitId(k, `defaults of "${d.unit}"`)}`;
      byRank.set(key, [...(byRank.get(key) ?? []), unit.id]);
    });
  }
  const out = [...byRank.keys()].sort().map((name) => ({ name, templates: unique(byRank.get(name)!).sort() }));
  for (const a of kits.answers ?? []) {
    const templates = unique([...(a.enemyAir === true ? airIds : []), ...(a.enemy ?? []).map((s) => rosterId(s, `kits answer "${a.kit}"`))]).sort();
    if (a.enemyAir !== true && (a.enemy ?? []).length === 0) throw new BuildOrderError(`${f.slug} build order, kits: the answer for "${a.kit}" names no enemy (enemyAir or enemy)`);
    if (templates.length > 0) out.push({ name: `KitAnswer ${kitId(a.kit, 'answers')}`, templates }); // no aircraft in a roster handed in without them: no answer to write
  }
  return out;
}

/** The build order's `sciences` as skill sets: one list of names is one skill set, a list of lists is one skill set each. */
export function skillSetsOf(sciences: BuildOrder['sciences']): string[][] {
  if (sciences === undefined) return [];
  const nested = sciences.length > 0 && sciences.every((s) => Array.isArray(s));
  const lists = nested ? (sciences as string[][]) : [sciences as string[]];
  if (lists.length > 5) throw new BuildOrderError(`a build order may list at most five science lists (the AI draws among the first five), not ${lists.length}`);
  return lists;
}
export const scienceIdOf =(name: string): string => `${NS}.Science_${name}`;
export const powerIdOf = (name: string): string => `${NS}.Power_${name}`;
export const abilityIdOf = (name: string): string => `${NS}.Ability_${name}`;
const ENEMY_AIR = 'EnemyAir';
const MASS_NEEDS = 'MassNeeds';
const ATTACK_SET = 'Base';
/** The build time limit of a team that joins waves: 60 s at 30 frames a second (Zero Hour's ready timeout). Without it a queued team that cannot reach its count holds its slot all game and nothing launches (FI-8 C4s). */
const WAVE_TEAM_BUILD_FRAMES = 1800;
const ownedFlag = (upgrade: string): string => `_OWNS_${upgrade.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
const lostCounter = (team: string): string => `_LOST_${team.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
/** The attack priority of what a wave is not aiming at: the units and defences it meets, above the headquarters, supply centre and production below. The first set (3) sent hunters past the enemy army at the headquarters and lost the army on the way (the Null Directive mirror went from 11 to 17 unfinished games of 24); at 6 a wave fights what stands in its way first, as the nearest-enemy hunt does, and only the structures it picks among change: the cheap power structures come last. */
const UNIT_PRIORITY = 6;
/** The priority of what a Raider's wave burns first (`attackFirst`): above the units a wave meets (6). */
const RAID_PRIORITY = 7;
/** FI-8 B3b: the structures a wave aims at, with their priorities, over every faction (the enemy is any of them): headquarters and supply centre 5, production 4, power 1. */
export function attackTargets(models: readonly FactionModel[], first: readonly ('harvester' | 'supply')[] = [], raidPriority: number = RAID_PRIORITY): { template: string; priority: number }[] {
  const at = (roles: readonly ('hq' | 'supply' | 'infantry' | 'vehicles' | 'air' | 'power')[], priority: number): { template: string; priority: number }[] =>
    unique(models.flatMap((m) => roles.flatMap((r) => (m.roles[r] === undefined ? [] : [m.roles[r] as string])))).sort().map((template) => ({ template, priority }));
  const raid = [...(first.includes('supply') ? at(['supply'], raidPriority) : []), ...(first.includes('harvester') ? unique(models.flatMap((m) => (m.harvester === null ? [] : [m.harvester]))).sort().map((template) => ({ template, priority: raidPriority })) : [])];
  const raided = new Set(raid.map((t) => t.template));
  return [...raid, ...at(['hq', 'supply'], 5).filter((t) => !raided.has(t.template)), ...at(['infantry', 'vehicles', 'air'], 4), ...at(['power'], 1)];
}
/** The ids of the aircraft that can attack, of every faction (the plan's own included: the enemy in a mirror match flies them too): what an anti-air team waits to see (`requiresEnemyAir`). Harvesters, transports and drones are not threats. */
export function airOf(models: readonly FactionModel[]): string[] {
  return models.flatMap((m) => m.entries.filter((e) => /^(aircraft\.(jet|heli|bomber)|support\.aircraft\.)/.test(e.archetype)).map((e) => e.id)).sort();
}
/** Every roster slug with the ids it names across the factions (`requiresEnemy` / `unlessEnemy` resolve the enemy's slugs here). */
export function rosterIdsOf(models: readonly FactionModel[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const m of models) for (const [slug, e] of m.bySlug) out.set(slug, [...(out.get(slug) ?? []), e.id]);
  return out;
}
const unique = <T>(xs: T[]): T[] => [...new Set(xs)];

/**
 * The plans of each faction that has a build order file: the faction's own (Standard) and, for each general in the file's `generals`, one more entry of the same faction id that carries the general's player
 * upgrade (`general`), so a computer player that owns the upgrade plays that plan (`aiPlanKey`). A faction with no `generals` has the one plan, exactly as it was.
 */
export function buildPlans(repo: string, models: FactionModel[], lib: ArchetypeLibrary, factions: readonly string[] = models.map((m) => m.slug)): Rec[] {
  const hqs = [...new Set(models.flatMap((m) => (m.roles.hq === undefined ? [] : [m.roles.hq])))].sort();
  const plans: Rec[] = [];
  for (const m of models.filter((x) => factions.includes(x.slug))) {
    const order = loadBuildOrder(repo, m.slug);
    const make = (o: BuildOrder): Rec => buildPlan(m, o, lib, hqs, airOf(models), [], attackTargets(models, o.attackFirst, o.raidPriority), rosterIdsOf(models));
    plans.push(make(standardOrder(order)));
    // a model built without the generals file (a test's) has no general upgrades for a plan to name: it has the Standard plan only
    for (const key of m.generals.length === 0 ? [] : Object.keys(order.generals ?? {}).sort()) {
      if (!m.generals.some((g) => g.key === key)) throw new BuildOrderError(`${m.slug} build order: "generals" has "${key}", which is not a general of the faction in tools/content/generals.json`);
      const { id, ...rest } = make(resolveGeneral(order, key));
      plans.push({ id, general: upgradeIdOf(generalUpgradeName(key)), ...rest });
    }
  }
  return plans.sort((a, b) => (String(a['id']) < String(b['id']) ? -1 : String(a['id']) > String(b['id']) ? 1 : String(a['general'] ?? '') < String(b['general'] ?? '') ? -1 : 1));
}
