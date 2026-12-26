// The "built and used" gate for a 2050 faction's FI-6 items (docs/plans/2050-faction-identity.md FI-6; .scratch/fi6-ai-architect.md section 3; docs/plans/fi-6c-ai.md section 3 A0). One shared
// harness; a faction's spec file (packages/mapkit/tests/aiArgent.test.ts, aiFray.test.ts, then Kiln) holds only its item list, its exemptions, its rows, its situations and its KNOWN_OPEN set.
//
// What it asserts, for each item pooled over the spec's rows: the unit was BUILT at least once, and USED at least once. Used is read from the evidence the item names:
//   power     a `specialPowerFired` of that power by the side (the tracker's `use.powers`: the sim accepted the press)
//   rule      an `aiRule` event: a doctrine rule that is not a power issued its order (the Shrike's trip to the Mesh)
//   hurt      the unit dealt damage to an enemy object of a victim kind (a `damaged` event of more than 0 it sourced, the victim's template carries the kind): where the use is WHAT it hurts (the Mire's spray on machines and structures, card B4)
//   fought    the unit damaged an enemy object (a `damaged` event it sourced): for engine behaviours the AI does not decide (Aegis, pierce, chain, the Hush jam)
//   created   an object of a template appeared for the side (a Shade's loitering munition)
//   delivered a `supplyDelivered` by a truck of that template (the Ferry)
//   cash      a `cashReceived` from a building of that template (the Drop Pad's Exchange)
//   jammed    an enemy defence that carries the weapon bonus condition a unit of that template's enemy-side aura gives (the Hush has no weapon; its effect is the jam), sampled every half second
//   upgrade   an `upgradeCompleted` of that upgrade for the side
//   latched   half-second samples in which an own unit of that template holds a vehicle in its latch (the Tick)
//   pinned    half-second samples in which an enemy vehicle is pinned by an own tether of that template (the Snare Post)
//   thrown    riders a destroyed carrier of that template put out alive in the step it died (the Ark: Field Manual "Riders are thrown clear when it is destroyed"); `thrownFrom` counts the carriers
//   shot      a `weaponFired` of that weapon (ruleset id without the prefix, e.g. `Weapon_SlingBunkerBuster`) by an own object
//   science   a `sciencePurchased` of that science for the side (a 2050 promotion card, FI-7)
//   intercepted  a point-defence shot (`Weapon_InterceptorShot`, `Weapon_LumenShot`, `Weapon_PacketShot`) fired by a unit of that template of the side: it shot down a shell, rocket or missile
//   kit       a scrap kit (a refit, `fitKit`) fitted on an own object: the sim emits no event for it, so the harness sees the kit's upgrade on the object, once; `kitPlaces` counts where it was fitted (a Chop Shop, War Rig or Tinker of the side within 150, else `none`)
// The counting reuses the balance recorder (`MatchRecorder`: built, damage, `UseTracker` powers); only events it does not count are counted here.
//
// Also: the invariants on every match and side, the completeness check (no match played), the situations (the trigger of a rule, counted per half second and per row: what the row can
// create), and `KNOWN_OPEN`, an exact set: the gate fails if the set of failing items differs from it in either direction, so a newly broken item and a newly fixed one nobody removed are both red.
import { aiControllerOf, createReadonlyView, HushForwardPass, latchOf, MOVE_GAP, tethersOf } from '@threat-command/sim';
import type { PowerHost, RosterIndex, RosterRules, SimEvent, SimObject, TetherLedger, World } from '@threat-command/sim';
import type { U2050FactionName } from '../u2050Host';
import type { AiDifficulty } from '../mapAi';
import { matchId, playMatch } from './match';
import type { MapRef, MatchSpec } from './match';

type AiController = NonNullable<ReturnType<typeof aiControllerOf>>;

export const TICKS_PER_SECOND = 30;
/** A mission's own timeout is 4500 ticks, then up to 1800 to walk home; this is that plus a margin. */
export const MISSION_LIMIT = 4500 + 1800 + 900;
export const STRANDED_TICKS = 60 * TICKS_PER_SECOND;
/** A Caravan is packed while it exists (a packed form, `pack.ts`), so one that lives longer than this is an AI Caravan packed too long (invariant 4). */
export const CARAVAN_LIMIT = 120 * TICKS_PER_SECOND;
/** Outside its base: further than this from every structure of its own. */
export const BASE_RADIUS = 500;
export const DOCTRINE_COMMANDS: ReadonlySet<string> = new Set(['specialPower', 'enterAndCollide', 'commandButtonHunt', 'towWreck', 'releaseWreck', 'fireWeapon', 'enter']);
/** The CI threshold (pooled, per item) and the merge criterion (printed: anything below is marked LOW). */
export const CI_MIN = 1;
export const HEADROOM = 5;

export type Signal =
  | { kind: 'power'; id: string }
  | { kind: 'rule'; id: string }
  | { kind: 'fought'; unit: string }
  | { kind: 'hurt'; unit: string; victim: string }
  | { kind: 'created'; template: string }
  | { kind: 'delivered'; unit: string }
  | { kind: 'cash'; unit: string }
  | { kind: 'jammed'; unit: string }
  | { kind: 'upgrade'; id: string }
  | { kind: 'latched'; unit: string }
  | { kind: 'pinned'; unit: string }
  | { kind: 'thrown'; unit: string }
  | { kind: 'shot'; weapon: string }
  | { kind: 'science'; id: string }
  | { kind: 'kit'; id: string }
  | { kind: 'intercepted'; unit: string };


/** The weapons of the sim's point-defence shots that cost a unit something to fire (the Interceptor's missile, the Lumen's and Packet's second job): a `weaponFired` of one is an interception. */
const POINT_SHOTS: ReadonlySet<string> = new Set(['u2050.Weapon_InterceptorShot', 'u2050.Weapon_LumenShot', 'u2050.Weapon_PacketShot']);

/** One thing the AI must build and use. Names are ruleset ids without the `u2050.` prefix. */
export interface UseItem {
  id: string;
  /** The unit or structure the AI must build (counts `created`). Empty: nothing to build (a promotion card, a power with no host of its own yet), so only its use counts. */
  unit: string;
  /** Other roster objects this item stands for (for the completeness check). */
  alsoCovers?: readonly string[];
  /** The special powers this item stands for (for the completeness check). */
  powers?: readonly string[];
  /** Any one of these counts as used. */
  used: readonly Signal[];
  note?: string;
}

/** What a situation sees: the sample's side, its own and enemy objects, its scrap, the tether ledger and the content (to read a wreck's dead template). */
export interface SituationView {
  readonly player: number;
  readonly mine: readonly SimObject[];
  readonly foes: readonly SimObject[];
  readonly all: ReadonlyMap<number, SimObject>;
  readonly scrap: number;
  readonly ledger: TetherLedger | undefined;
  readonly content: World['content'];
}
/**
 * A situation: the trigger of an item's rule, as a read-only check on the world. Counted per half second for each side, so a row shows whether it can create the situation at all
 * (the opportunity). `why` says what the check reads, and where it is an approximation.
 */
export interface Situation { item: string; why: string; holds(v: SituationView): boolean }

export interface MatchDef {
  opponent: U2050FactionName;
  seed: number;
  /**
   * The player number the faction under test starts on (1 or 2). Absent: the seed decides, as before (odd seeds player 1, even player 2), so both start positions are played over the usual
   * seeds. A row that fixes both starts of one sim seed names the start per match.
   */
  start?: 1 | 2;
}
/** A setting a player can choose: opponent, minutes, difficulty, cash, map. Never a scripted layout. */
export interface Row {
  id: string;
  why: string;
  minutes: number;
  matches: readonly MatchDef[];
  /** The difficulty of the faction under test and of its opponent. Absent: normal against normal. */
  difficulties?: { faction: AiDifficulty; opponent: AiDifficulty };
  /** The map. Absent: the generated small map of seed 1. */
  map?: MapRef;
  /** The game setup's "No rush" window in minutes (a setting a player can choose): the AIs start no aggression before it. Absent: none. */
  noRushMinutes?: number;
  /** The starting credits of both players (a lobby setting). Absent: the game's default. */
  cash?: number;
  /**
   * The promotion card a player takes at each level, per faction, in level order (the `Science_` id without its prefix): a setting a player can choose. The harness presses the purchase
   * the first tick the sim's verdict allows it, ahead of the AI's own pass, so the card the AI would not pick by default is the one held. Absent: the AI chooses.
   */
  cards?: Readonly<Partial<Record<U2050FactionName, readonly string[]>>>;
  /**
   * The general each faction plays (a key of `content/games/2050.json` `setup.generals`: `skyward`), a setting a player can choose in the lobby. The faction takes the general's upgrade from tick 0 and no mode, and its computer
   * player plays the general's plan. Absent: Standard (and the modes the harness grants, as before).
   */
  generals?: Readonly<Partial<Record<U2050FactionName, string>>>;
  /**
   * The skirmish mode each faction plays (`aggressive`, `defensive`), a setting a player can choose in the lobby; a faction with a general never has one. Absent: a side without a general plays
   * Aggressive, as the harness always granted, so every row and caller that names no modes keeps its matches.
   */
  modes?: Readonly<Partial<Record<U2050FactionName, string>>>;
  /**
   * A scripted raid, the one scripted event a row may hold: the first time the named faction owns the named science and its power is ready (and `afterTicks` have passed since), the other player's `count` units of `template`
   * appear beside the faction's packable structures (`debug.spawn`, the opponent's side) after a first blow of 5% damage to one of them, so that a situational power (Pack Up under siege) meets its situation in a fraction of the matches that a
   * natural game gives it. The raiders are real, controlled by the opponent's AI; the faction's own AI decides what to do about them. Absent: no raid.
   */
  raid?: { faction: U2050FactionName; science: string; power: string; template: string; count: number; afterTicks: number };
}

export interface FactionSpec {
  /** The faction under test; its sides are the ones counted. In a mirror both sides count. */
  name: U2050FactionName;
  rows: readonly Row[];
  items: readonly UseItem[];
  /** Roster objects (`Name`) and powers (`Ability_Name`) that need no item, each with its reason. */
  exempt: Readonly<Record<string, string>>;
  /** The exact set of item ids expected to fail the gate today. */
  knownOpen: readonly string[];
  /** The rule triggers, counted per row (`situationTable`). Optional: a spec without them prints no table. */
  situations?: readonly Situation[];
}

const P = (id: string): string => (id.startsWith('u2050.') ? id : `u2050.${id}`);
const short = (id: string): string => id.replace(/^u2050\./, '');

// ---- one match ---------------------------------------------------------------------------------------------------------------------------------------------------

export interface SideRun {
  player: number;
  faction: string;
  refused: number;
  missions: number;
  longest: number;
  /** The longest an own Caravan has lived, in ticks (invariant 4: it exists only packed). */
  caravanLongest: number;
  stranded: string[];
  created: Record<string, number>;
  damage: Record<string, number>;
  /** Damage events of more than 0 by an own unit of a template to an enemy of a kind, keyed `Template>kind` (the `hurt` evidence). */
  hurt: Record<string, number>;
  powers: Record<string, number>;
  rules: Record<string, number>;
  delivered: Record<string, number>;
  cash: Record<string, number>;
  /** The money of those `cashReceived` events, by template of the source (the Chop Shop's Sell Scrap pays 3 for each 10 scrap). */
  cashMoney: Record<string, number>;
  /** Half-second samples in which an enemy structure within the aura of a unit of this template carried the aura's condition. */
  jammed: Record<string, number>;
  upgrades: Record<string, number>;
  latched: Record<string, number>;
  pinned: Record<string, number>;
  /** Riders put out alive by a carrier that was destroyed in that step, by the carrier's template; `thrownFrom` counts those carriers. */
  thrown: Record<string, number>;
  thrownFrom: Record<string, number>;
  /** Shots fired by the side's objects, by weapon. */
  shots: Record<string, number>;
  /** Sciences bought, by id. */
  sciences: Record<string, number>;
  /** Interceptions: point-defence shots (`POINT_SHOTS`), by the template of the unit that fired. */
  intercepted: Record<string, number>;
  /** Scrap kits fitted, by kit id; `kitPlaces` by `kit@place` (place: ChopShop, WarRig, Tinker or none). */
  kits: Record<string, number>;
  kitPlaces: Record<string, number>;
  /** Half-second samples in which each situation held, by item. */
  situations: Record<string, number>;
}
export interface MatchRun {
  row: string;
  /** The recipe as the balance harness names it (`matchId`), so a row's matches can be pinned exactly. */
  id: string;
  opponent: U2050FactionName;
  seed: number;
  ticks: number;
  winner: 1 | 2 | null;
  sides: SideRun[];
  hash: string;
}

const isTapper = (o: SimObject): boolean => o.template.components.some((c) => c.type === 'tap');
const alive = (o: SimObject | undefined): o is SimObject => o !== undefined && o.slots.body !== undefined && o.slots.body.health > 0;
const bump = (m: Record<string, number>, k: string): void => { m[k] = (m[k] ?? 0) + 1; };

/**
 * Whether a held Hush stands where `hushForward` wants it: the pass's latest scan gave it a place (`wantedPlace`) and it is less than `MOVE_GAP` from it, the distance inside which the pass leaves it
 * alone. It escorts an army that may fight from one spot for minutes, so idle there is its job. With no current place (no army out, or an old one), or with another pass holding it too, it is not.
 */
function atHushStation(ai: AiController, h: SimObject, tick: number): boolean {
  const holding = ai.doctrine.abilities.passes.filter((x) => x.holds(h.id));
  const pass = holding[0];
  if (holding.length !== 1 || !(pass instanceof HushForwardPass)) return false;
  const at = pass.wantedPlace(h.id, tick);
  return at !== null && Math.hypot(h.pos.x - at.x, h.pos.y - at.y) < MOVE_GAP;
}

/**
 * One sample of the stranded invariant for player `p`: the reserved units (a hacker, or a unit a doctrine pass holds) that have now been idle outside the base for `STRANDED_TICKS`, except a Hush at
 * its station (`atHushStation`). `idleSince` keeps each unit's clock between samples; `tick` is the world's tick (the age of a Hush's place), `t` the sample's.
 */
export function strandedScan(ai: AiController, all: readonly SimObject[], p: number, idleSince: Map<number, number>, tick: number, t: number): string[] {
  const out: string[] = [];
  const taps = ai.doctrine.abilities.missions;
  const structures = all.filter((o) => o.owner === p && o.template.kinds.includes('structure'));
  for (const h of all.filter((o) => o.owner === p)) {
    // a unit that is not reserved right now starts its minute again: a Tick held for two separate Razor and latch passes is not one minute idle (before, the clock of the first hold ran on through the gap)
    if (!(isTapper(h) || ai.doctrine.abilities.passHolds(h.id))) { idleSince.delete(h.id); continue; }
    const tap = h.components.find((c) => c.type === 'tap') as unknown as { building: number } | undefined;
    const free = alive(h) && h.containedBy === null && (isTapper(h) ? tap?.building === 0 && !taps.has(h.id) : true);
    const outside = free && structures.every((s) => Math.hypot(s.pos.x - h.pos.x, s.pos.y - h.pos.y) > BASE_RADIUS);
    const idle = h.slots.ai === undefined || h.slots.ai.isIdle();
    if (!outside || !idle || atHushStation(ai, h, tick)) { idleSince.delete(h.id); continue; }
    const since = idleSince.get(h.id) ?? t;
    idleSince.set(h.id, since);
    if (t - since === STRANDED_TICKS) out.push(`#${h.id} ${short(h.template.id)} idle at (${Math.round(h.pos.x)}, ${Math.round(h.pos.y)}) from tick ${since}`);
  }
  return out;
}
/** The scrap kits (Fray refits, card C3) and the places a kit is fitted beside (`fitKits`: a Chop Shop, War Rig or Tinker of the owner's within 150). */
const SCRAP_KITS = ['u2050.Upgrade_FlakPod', 'u2050.Upgrade_Plow', 'u2050.Upgrade_WeldRig'] as const;
const FIT_PLACES = ['u2050.ChopShop', 'u2050.WarRig', 'u2050.Tinker'];

/** The carriers destroyed in one step that put riders out, and how many of those riders were not themselves destroyed in the step (the Ark throws them clear; any other transport kills them). */
export function thrownClearIn(events: readonly SimEvent[], objs: ReadonlyMap<number, { template: string; owner: number }>): { owner: number; template: string; riders: number }[] {
  const out = new Map<number, number[]>();
  const died = new Set<number>();
  for (const e of events) {
    if (e.type === 'released') out.set(e.container, [...(out.get(e.container) ?? []), e.passenger]);
    else if (e.type === 'objectDied') died.add(e.victim);
  }
  const result: { owner: number; template: string; riders: number }[] = [];
  for (const [carrier, riders] of out) {
    const c = died.has(carrier) ? objs.get(carrier) : undefined;
    const alive = riders.filter((r) => !died.has(r)).length;
    if (c !== undefined && alive > 0) result.push({ owner: c.owner, template: c.template, riders: alive });
  }
  return result;
}

/** The faction's side is player 1 on the odd seeds and player 2 on the even ones, so both start positions are played; a match that names `start` plays that side instead. */
export function playersOf(name: U2050FactionName, def: MatchDef): [U2050FactionName, U2050FactionName] {
  const start = def.start ?? (def.seed % 2 === 0 ? 2 : 1);
  return start === 2 ? [def.opponent, name] : [name, def.opponent];
}

export async function playOne(name: U2050FactionName, row: Row, def: MatchDef, over: { minutes?: number; cash?: number; noRushMinutes?: number } = {}, situations: readonly Situation[] = []): Promise<MatchRun> {
  const factions = playersOf(name, def);
  const diff = (f: U2050FactionName): AiDifficulty => (row.difficulties === undefined ? 'normal' : f === name ? row.difficulties.faction : row.difficulties.opponent);
  const general = (f: U2050FactionName): string => row.generals?.[f] ?? '';
  // a side has a general or a mode, never both; a row's explicit mode wins, and every row that names none keeps the old default (Aggressive on a side without a general)
  const mode = (f: U2050FactionName): string => row.modes?.[f] ?? (general(f) === '' ? 'Aggressive' : '');
  const spec: MatchSpec = {
    factions, difficulties: [diff(factions[0]), diff(factions[1])], map: row.map ?? { kind: 'gen', seed: 1, size: 'S' }, simSeed: def.seed, minutes: over.minutes ?? row.minutes, noRushMinutes: over.noRushMinutes ?? row.noRushMinutes ?? 0,
    ...((over.cash ?? row.cash) === undefined ? {} : { cash: over.cash ?? row.cash }), modes: [mode(factions[0]), mode(factions[1])],
  };
  if (row.generals !== undefined) spec.generals = [general(factions[0]), general(factions[1])];
  const sides = new Map<number, SideRun>();
  const side = (p: number): SideRun => {
    let s = sides.get(p);
    if (s === undefined) {
      s = {
        player: p, faction: factions[p - 1] as string, refused: 0, missions: 0, longest: 0, caravanLongest: 0, stranded: [], created: {}, damage: {}, hurt: {}, powers: {}, rules: {}, delivered: {}, cash: {}, cashMoney: {}, jammed: {},
        upgrades: {}, latched: {}, pinned: {}, thrown: {}, thrownFrom: {}, shots: {}, sciences: {}, kits: {}, kitPlaces: {}, intercepted: {}, situations: {},
      };
      sides.set(p, s);
    }
    return s;
  };
  side(1); side(2);
  const objs = new Map<number, { template: string; owner: number }>();
  /** The match's content, taken from the first tick: the victim kinds of the `hurt` evidence. */
  let content: World['content'] | null = null;
  const open = new Set<string>();
  const idleSince = new Map<number, number>();
  const caravanSince = new Map<number, number>();
  let cardView: ReturnType<typeof createReadonlyView> | undefined;
  const raided = new Set<number>();
  const kitSeen = new Set<string>();
  const raidSince = new Map<number, number>();
  const result = await playMatch(spec, {
    onEvents: (events: readonly SimEvent[]) => {
      for (const e of events) {
        if (e.type === 'commandRejected' && DOCTRINE_COMMANDS.has(e.commandType)) side(e.player).refused++;
        else if (e.type === 'aiRule') bump(side(e.player).rules, e.rule);
        else if (e.type === 'objectCreated') { objs.set(e.id, { template: e.template, owner: e.owner }); bump(side(e.owner).created, short(e.template)); }
        else if (e.type === 'supplyDelivered') { const t = objs.get(e.truck); if (t !== undefined) bump(side(t.owner).delivered, short(t.template)); }
        else if (e.type === 'cashReceived') { const s = objs.get(e.source); if (s !== undefined) { bump(side(s.owner).cash, short(s.template)); const m = side(s.owner).cashMoney; m[short(s.template)] = (m[short(s.template)] ?? 0) + e.amount; } }
        else if (e.type === 'weaponFired') {
          const src = objs.get(e.source);
          if (src !== undefined) {
            const fired = side(src.owner);
            bump(fired.shots, short(e.weapon));
            if (POINT_SHOTS.has(e.weapon)) bump(fired.intercepted, short(src.template));
          }
        }
        else if (e.type === 'upgradeCompleted') bump(side(e.player).upgrades, short(e.upgrade));
        else if (e.type === 'sciencePurchased') bump(side(e.player).sciences, short(e.science));
        else if (e.type === 'damaged' && e.source !== null) {
          const src = objs.get(e.source);
          const vic = objs.get(e.victim);
          if (src !== undefined && vic !== undefined && src.owner !== vic.owner) {
            bump(side(src.owner).damage, short(src.template));
            if (e.amount > 0) for (const k of content?.template(vic.template)?.kinds ?? []) bump(side(src.owner).hurt, `${short(src.template)}>${k}`);
          }
        }
      }
      for (const t of thrownClearIn(events, objs)) {
        bump(side(t.owner).thrownFrom, short(t.template));
        side(t.owner).thrown[short(t.template)] = (side(t.owner).thrown[short(t.template)] ?? 0) + t.riders;
      }
    },
    onTick: (world: World, t) => {
      content ??= world.content;
      // a scrap kit is an object upgrade with no event (fitKit gives it at once): each kit an own object holds is counted once, with the place it stands at
      for (const o of world.objects()) {
        if (o.owner === 0) continue;
        for (const kit of SCRAP_KITS) {
          if (!o.upgrades.has(kit) || kitSeen.has(`${o.id}:${kit}`)) continue;
          kitSeen.add(`${o.id}:${kit}`);
          const near = [...world.objects()].find((s) => s.owner === o.owner && FIT_PLACES.includes(s.template.id) && (s.pos.x - o.pos.x) ** 2 + (s.pos.y - o.pos.y) ** 2 <= 150 * 150);
          bump(side(o.owner).kits, short(kit));
          bump(side(o.owner).kitPlaces, `${short(kit)}@${near === undefined ? 'none' : short(near.template.id)}`);
        }
      }
      if (row.raid !== undefined && t % 15 === 0) {
        const r = row.raid;
        for (const p of [1, 2]) {
          if (factions[p - 1] !== r.faction || raided.has(p)) continue;
          if (world.players[p]?.sciences.has(`u2050.Science_${r.science}`) !== true) continue;
          cardView ??= createReadonlyView(world);
          if (!cardView.powers.viewOf(p).some((v) => v.power === r.power && v.percent >= 100 && !v.paused && !v.unpowered)) continue;
          const since = raidSince.get(p) ?? t;
          raidSince.set(p, since);
          if (t - since < r.afterTicks) continue;
          const packable = [...world.objects()].filter((o) => o.owner === p && alive(o) && o.template.kinds.includes('structure') && o.template.components.some((c) => c.type === 'pack' && (c.config as { specialPower?: string | null }).specialPower != null));
          if (packable.length === 0) continue;
          raided.add(p);
          const foe = 3 - p;
          const cx = packable.reduce((a, o) => a + o.pos.x, 0) / packable.length;
          const cy = packable.reduce((a, o) => a + o.pos.y, 0) / packable.length;
          // the raid's first blow: a scratch of 5% of one structure's health, so the raiders are already hitting when the faction's AI first looks
          const first = packable[0]!;
          world.enqueue({ type: 'debug.damage', player: foe, objects: [first.id], amount: (first.slots.body?.maxHealth ?? 0) * 0.05 } as never);
          for (let i = 0; i < r.count; i++) world.enqueue({ type: 'debug.spawn', player: foe, template: r.template, owner: foe, pos: { x: cx + 120, y: cy + (i - (r.count - 1) / 2) * 50, z: 0 }, yaw: 0 } as never);
        }
      }
      // the row's cards: press each as soon as the sim allows it (every tick, so the AI's once-a-second pass does not take the rival first)
      if (row.cards !== undefined) {
        cardView ??= createReadonlyView(world);
        for (const p of [1, 2]) {
          const want = row.cards[factions[p - 1] as U2050FactionName];
          if (want === undefined) continue;
          // the plan's own skill set would buy its card in the same second and win the race: this match's player takes the row's cards instead (a copy of the definition, so no other match sees it)
          const ctl = aiControllerOf(cardView, p);
          if (ctl !== undefined && ctl.def.sideInfo.skillSets.length > 0) (ctl as { def: typeof ctl.def }).def = { ...ctl.def, sideInfo: { ...ctl.def.sideInfo, skillSets: [] } };
          for (const card of want) {
            const id = `u2050.Science_${card}`;
            if (world.players[p]?.sciences.has(id) === true) continue;
            if (cardView.queries.canPurchaseScience(p, id) === null) world.enqueue({ type: 'purchaseScience', player: p, science: id });
          }
        }
      }
      if (t % 15 !== 0) return;
      const view = createReadonlyView(world);
      const all = [...world.objects()];
      const byId = new Map(all.map((o) => [o.id, o] as const));
      const ledger = tethersOf(world);
      for (const p of [1, 2]) {
        const ai = aiControllerOf(view, p);
        if (ai === undefined) continue;
        const taps = ai.doctrine.abilities.missions;
        const seen = new Set<string>();
        for (const m of ai.doctrine.abilities.openMissions()) {
          const key = `${p}:${m.pass}:${m.unit}`;
          seen.add(key);
          if (!open.has(key)) { open.add(key); side(p).missions++; }
          side(p).longest = Math.max(side(p).longest, t - m.start);
        }
        for (const key of [...open]) if (key.startsWith(`${p}:`) && !seen.has(key)) open.delete(key);
        const own = all.filter((o) => o.owner === p && alive(o));
        const foes = all.filter((o) => o.owner !== p && o.owner !== 0 && alive(o));
        for (const j of own) {
          const aura = j.template.components.find((c) => c.type === 'aura' && (c.config as { side?: string }).side === 'enemy')?.config as { condition?: string; radius?: number } | undefined;
          if (aura?.condition === undefined || !(aura.radius !== undefined && aura.radius > 0)) continue;
          for (const e of all) {
            if (e.owner === p || e.owner === 0 || !e.template.kinds.includes('structure') || Math.hypot(e.pos.x - j.pos.x, e.pos.y - j.pos.y) > aura.radius) continue;
            const w = e.slots.weapons as unknown as { bonusConditions?(): readonly string[] } | undefined;
            if (w?.bonusConditions?.().includes(aura.condition) === true) bump(side(p).jammed, short(j.template.id));
          }
        }
        for (const j of own) if ((latchOf(j)?.vehicle ?? 0) !== 0) bump(side(p).latched, short(j.template.id));
        if (ledger !== undefined) {
          for (const e of foes) {
            const l = ledger.of(e.id);
            if (l === undefined || l.mode !== 'pin' || !e.template.kinds.includes('vehicle')) continue;
            const src = byId.get(l.source);
            if (src !== undefined && src.owner === p) bump(side(p).pinned, short(src.template.id));
          }
        }
        for (const c of own) {
          if (c.template.id !== 'u2050.Caravan') continue;
          const since = caravanSince.get(c.id) ?? t;
          caravanSince.set(c.id, since);
          side(p).caravanLongest = Math.max(side(p).caravanLongest, t - since);
        }
        const sv: SituationView = { player: p, mine: own, foes, all: byId, scrap: world.players[p]?.scrap ?? 0, ledger, content: world.content };
        for (const s of situations) if (s.holds(sv)) bump(side(p).situations, s.item);
        side(p).stranded.push(...strandedScan(ai, all, p, idleSince, world.tick, t));
      }
    },
  });
  // the balance tracker (UseTracker, through the recorder) is the source for power presses; the own counters above cover what it does not count
  for (const rs of result.recording.sides) for (const [pw, u] of Object.entries(rs.use.powers)) side(rs.player).powers[pw] = u.fired;
  return { row: row.id, id: matchId(spec), opponent: def.opponent, seed: def.seed, ticks: result.ticks, winner: result.outcome.winner, sides: [side(1), side(2)], hash: result.stateHash };
}

// ---- a whole spec ------------------------------------------------------------------------------------------------------------------------------------------------

export interface SpecRun { name: U2050FactionName; matches: MatchRun[] }
const memo = new Map<string, Promise<SpecRun>>();
/** Plays every match of every row once; the same spec object gives the same promise. */
export function playSpec(spec: FactionSpec): Promise<SpecRun> {
  const key = spec.name + JSON.stringify(spec.rows) + JSON.stringify((spec.situations ?? []).map((s) => s.item));
  let p = memo.get(key);
  if (p === undefined) {
    p = (async () => {
      const matches: MatchRun[] = [];
      for (const row of spec.rows) for (const def of row.matches) matches.push(await playOne(spec.name, row, def, {}, spec.situations ?? []));
      return { name: spec.name, matches };
    })();
    memo.set(key, p);
  }
  return p;
}

/** The faction's own sides of a match (both of them in a mirror). */
export const ownSides = (name: U2050FactionName, m: MatchRun): SideRun[] => m.sides.filter((s) => s.faction === name);

export interface ItemResult { id: string; unit: string; built: number; used: number; byRow: Record<string, { built: number; used: number }>; failing: boolean; low: boolean }

function usedOf(s: SideRun, sig: Signal): number {
  switch (sig.kind) {
    case 'power': return s.powers[P(sig.id)] ?? 0;
    case 'rule': return s.rules[sig.id] ?? 0;
    case 'fought': return s.damage[short(sig.unit)] ?? 0;
    case 'hurt': return s.hurt[`${short(sig.unit)}>${sig.victim}`] ?? 0;
    case 'created': return s.created[short(sig.template)] ?? 0;
    case 'delivered': return s.delivered[short(sig.unit)] ?? 0;
    case 'cash': return s.cash[short(sig.unit)] ?? 0;
    case 'jammed': return s.jammed[short(sig.unit)] ?? 0;
    case 'upgrade': return s.upgrades[short(sig.id)] ?? 0;
    case 'latched': return s.latched[short(sig.unit)] ?? 0;
    case 'pinned': return s.pinned[short(sig.unit)] ?? 0;
    case 'thrown': return s.thrown[short(sig.unit)] ?? 0;
    case 'shot': return s.shots[short(sig.weapon)] ?? 0;
    case 'science': return s.sciences[short(sig.id)] ?? 0;
    case 'intercepted': return s.intercepted[short(sig.unit)] ?? 0;
    case 'kit': return s.kits[short(sig.id)] ?? 0;
  }
}

/** Pools built and used per item over every row. */
export function tally(spec: FactionSpec, run: SpecRun): ItemResult[] {
  return spec.items.map((it) => {
    const byRow: Record<string, { built: number; used: number }> = {};
    let built = 0;
    let used = 0;
    for (const m of run.matches) {
      for (const s of ownSides(spec.name, m)) {
        const b = it.unit === '' ? CI_MIN : s.created[short(it.unit)] ?? 0; // nothing to build: the build half is met
        const u = it.used.reduce((n, sig) => n + usedOf(s, sig), 0);
        const r = (byRow[m.row] ??= { built: 0, used: 0 });
        r.built += b; r.used += u; built += b; used += u;
      }
    }
    return { id: it.id, unit: it.unit, built, used, byRow, failing: built < CI_MIN || used < CI_MIN, low: built < HEADROOM || used < HEADROOM };
  });
}

export interface GateVerdict { failing: string[]; newlyBroken: string[]; newlyFixed: string[]; ok: boolean }
/** The failing set must equal `knownOpen` exactly. */
export function gateCheck(results: readonly Pick<ItemResult, 'id' | 'failing'>[], knownOpen: readonly string[]): GateVerdict {
  const failing = results.filter((r) => r.failing).map((r) => r.id).sort();
  const known = new Set(knownOpen);
  const ids = new Set(results.map((r) => r.id));
  const newlyBroken = failing.filter((id) => !known.has(id));
  const newlyFixed = [...known].filter((id) => !failing.includes(id)).sort();
  const unknownOpen = [...known].filter((id) => !ids.has(id));
  return { failing, newlyBroken, newlyFixed: [...newlyFixed, ...unknownOpen.map((id) => `${id} (not an item)`)], ok: newlyBroken.length === 0 && newlyFixed.length === 0 && unknownOpen.length === 0 };
}

/** The table `npm run balance` and the spec print: per item, pooled and by row, with LOW under the headroom. */
export function tableOf(spec: FactionSpec, results: readonly ItemResult[]): string {
  const rows = spec.rows.map((r) => r.id);
  const head = `${'item'.padEnd(14)}${'unit'.padEnd(12)}${'built'.padStart(6)}${'used'.padStart(6)}  ${rows.map((r) => `${r}(b/u)`.padStart(14)).join('')}  flag`;
  const lines = results.map((r) => {
    const flag = r.failing ? (spec.knownOpen.includes(r.id) ? 'OPEN' : 'FAIL') : r.low ? 'LOW' : '';
    return `${r.id.padEnd(14)}${r.unit.padEnd(12)}${String(r.built).padStart(6)}${String(r.used).padStart(6)}  ${rows.map((id) => `${r.byRow[id]?.built ?? 0}/${r.byRow[id]?.used ?? 0}`.padStart(14)).join('')}  ${flag}`;
  });
  return [head, ...lines].join('\n');
}

/**
 * The opportunity table: per situation, the matches of each row in which it held for an own side at least once (of the row's own sides), and the half-second samples pooled.
 * A row with fewer than 5 matches in which a rule's situation arises cannot show the rule, so the slice that owns the rule proposes a row (fi-6c-ai.md, A0).
 */
export function situationTable(spec: FactionSpec, run: SpecRun): string {
  const rows = spec.rows.map((r) => r.id);
  const items = spec.situations ?? [];
  const head = `${'situation'.padEnd(14)}${'samples'.padStart(9)}  ${rows.map((r) => `${r}(m/s)`.padStart(12)).join('')}  why`;
  const lines = items.map((sit) => {
    let samples = 0;
    const byRow: Record<string, { m: number; s: number }> = {};
    for (const m of run.matches) {
      const r = (byRow[m.row] ??= { m: 0, s: 0 });
      for (const s of ownSides(spec.name, m)) {
        const n = s.situations[sit.item] ?? 0;
        samples += n;
        if (n > 0) { r.m++; }
        r.s += n;
      }
    }
    return `${sit.item.padEnd(14)}${String(samples).padStart(9)}  ${rows.map((id) => `${byRow[id]?.m ?? 0}/${byRow[id]?.s ?? 0}`.padStart(12)).join('')}  ${sit.why}`;
  });
  return [head, ...lines].join('\n');
}

// ---- invariants --------------------------------------------------------------------------------------------------------------------------------------------------

/**
 * On every match and every side: at most 2 refused doctrine orders, every mission ends within its timeout, no reserved unit (a hacker, or a unit a doctrine pass holds) idle outside its
 * base for a minute (a Hush standing where `hushForward` currently wants it is not idle for this: `strandedScan`), and no own Caravan lives past the packed limit.
 */
export function invariantFailures(run: SpecRun): string[] {
  const out: string[] = [];
  for (const m of run.matches) {
    for (const s of m.sides) {
      const who = `${s.faction} (player ${s.player}) in ${m.row} v ${m.opponent} seed ${m.seed}`;
      if (s.refused > 2) out.push(`${who}: ${s.refused} refused doctrine orders`);
      if (s.longest > MISSION_LIMIT) out.push(`${who}: a mission ran ${s.longest} ticks`);
      if (s.caravanLongest > CARAVAN_LIMIT) out.push(`${who}: a Caravan was packed ${s.caravanLongest} ticks`);
      for (const x of s.stranded) out.push(`${who}: stranded unit ${x}`);
    }
  }
  return out;
}

// ---- completeness (no match played) -----------------------------------------------------------------------------------------------------------------------------

export interface Completeness { missing: string[]; unknown: string[] }
/**
 * Every object of the faction, and every power one of them hosts, must be covered by an item (its `unit`, `alsoCovers` or `powers`) or named in `exempt` with a reason; an item or
 * exemption that names nothing in the faction is also an error, so a typo cannot cover for a gap. The objects are the buildable ones of the roster index, plus the faction's
 * objects that host a power and are not buildable (the HQ, a packed form: `hosts`, from `powerHostsOf`; a spec that passes none, as Argent's does, reads only the buildable ones).
 * A new ability cannot be left off the list unnoticed.
 */
export function completeness(spec: FactionSpec, index: RosterIndex, hosts: readonly PowerHost[] = []): Completeness {
  const faction = `u2050.Faction${spec.name}`;
  const objects = [
    ...index.objects.filter((o) => o.faction === faction).map((o) => ({ id: o.id, powers: o.powers })),
    ...hosts.filter((h) => h.faction === faction && !h.buildable).map((h) => ({ id: h.id, powers: h.powers })),
  ];
  const ids = new Set(objects.map((o) => short(o.id)));
  const powers = new Set(objects.flatMap((o) => o.powers.map(short)));
  const coveredObjects = new Set<string>([...spec.items.flatMap((i) => [i.unit, ...(i.alsoCovers ?? [])]), ...Object.keys(spec.exempt)]);
  const coveredPowers = new Set<string>([...spec.items.flatMap((i) => i.powers ?? []), ...Object.keys(spec.exempt)]);
  const missing = [
    ...[...ids].filter((id) => !coveredObjects.has(id)).map((id) => `unit ${id}`),
    ...[...powers].filter((p) => !coveredPowers.has(p)).map((p) => `power ${p}`),
  ].sort();
  const named = [
    ...spec.items.flatMap((i) => [i.unit, ...(i.alsoCovers ?? [])].filter((x) => x !== '' && !ids.has(x)).map((x) => `item ${i.id}: no roster object ${x}`)),
    ...spec.items.flatMap((i) => (i.powers ?? []).filter((x) => !powers.has(x)).map((x) => `item ${i.id}: no hosted power ${x}`)),
    ...Object.keys(spec.exempt).filter((x) => !ids.has(x) && !powers.has(x)).map((x) => `exempt ${x}: not in the roster`),
  ].sort();
  return { missing, unknown: named };
}

