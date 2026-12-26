// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1): events and snapshot changes to FX (plan 5.1 "Dispatch" table); mutations A-5, A-6, A-7.
// Filled by WP-A. The sim says what happened and never which effect plays (L-D4); this maps the effect events of a frame (`LookFrame.eventsOfTick`: the viewer's sim events, then the events derived
// from the snapshot bits) and the poses to FX through the skin's object bindings (`zh-skin/fx/objects.json`):
//   weaponFired            FireFX or VeterancyFireFX at the WeaponFireFXBone of the shooter
//   projectileLaunched     ProjectileExhaust (or the veteran one) attached to the projectile; the shot's fire list is then drawn at the projectile as it flies, not as a tracer (munitions.ts)
//   weaponDetonated        ProjectileDetonationFX (or the veteran one) where the blast landed, for weapons that fly a projectile
//                          (the capturable cannon's shell, `siegeShell.ts`, flies a timed tracer from its `weaponFired` that this event lands)
//   objectDied             every FXListDie whose die mux matches; the phases of the death modules (SlowDeathBehavior and its kin)
//   objectDestroyed        the FINAL phase of a slow death
//   look.conditionChanged  TransitionDamageFX: the FX lists of a worse damage state once, its particle systems while it lasts
//   poses                  ParticleSysBone systems of the condition state a model draw shows, started and stopped as the state changes
//   damaged                DamageFX by damage type and amount, throttled per object
import { MODEL_CONDITIONS } from '@threat-command/packs/sim';
import type { DamageFxRowV0, DamageFxV0Template, FxByVeterancyV0, FxDieModuleV0, FxObjectBindingV0, FxParticleDrawV0, FxSlowDeathV0, FxVeterancyV0, FxWeaponBindingV0 } from '@threat-command/packs';
import type { LookEvent, LookPose, LookSnapshot } from '../look/contracts';
import type { FxPlayAt, FxPlayer } from './fxList';
import type { FxManager } from './manager';
import { rotZ } from './manager';
import { createFxRng, fxSeed } from './rng';
import { SIEGE_WEAPONS, siegeFlightTicks } from './siegeShell';
import type { FxContext, FxDocs } from './types';

/**
 * Where a shot leaves a model that has no fire bone AND whose locator cannot work a muzzle out of its geometry (an infantryman with no art loaded, a test locator): this far ahead of its origin
 * and this high (world units; a cell is 10). A locator that can (the unit layer: `BonePoint.derived`) gives the barrel's or turret's far end instead.
 */
const FIRE_FRONT = 5;
const FIRE_UP = 6;
/** A shot at an object is aimed this high above its origin. */
const AIM_RISE = 6;

const norm = (s: string): string => s.replace(/_/g, '').toLowerCase();
/**
 * Kinds that pick a default object binding (`kind:<kind>` rows of `objects.json`, the engine-generic FX set), most specific first. A template with a row of its own never reaches these.
 * The `*` weapon and object rows are the last default. A skin without such rows (the Zero Hour import) behaves as before: an unbound object or weapon plays nothing.
 */
const DEFAULT_KINDS = ['projectile', 'structure', 'aircraft', 'vehicle', 'infantry'] as const;
const WILDCARD = '*';
const DAMAGE_STATES = ['pristine', 'damaged', 'reallyDamaged', 'rubble'] as const;
type DamageState = (typeof DAMAGE_STATES)[number];
const SLOT_NAMES = ['primary', 'secondary', 'tertiary'] as const;
const GONE_AFTER_TICKS = 300;

const vetOf = (v: string | undefined): FxVeterancyV0 => (v === 'veteran' || v === 'elite' || v === 'heroic' ? v : v === 'hero' ? 'heroic' : 'regular');
const pickVet = (m: FxByVeterancyV0, v: FxVeterancyV0): string | null => m[v];

const BIT: ReadonlyMap<string, number> = new Map(MODEL_CONDITIONS.map((n, i) => [n, i]));
function maskOf(names: readonly string[]): { words: Uint32Array; unknown: number } {
  const words = new Uint32Array(8);
  let unknown = 0;
  for (const n of names) {
    const i = BIT.get(n);
    if (i === undefined) { unknown++; continue; }
    words[i >> 5] = ((words[i >> 5] as number) | (1 << (i & 31))) >>> 0;
  }
  return { words, unknown };
}
const pop = (x: number): number => { let v = x >>> 0; v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };

/** EA's SparseMatchFinder::findBestInfoSlow over a model draw module's condition states: the most required bits set wins, the fewest required bits unset breaks a tie; states in order, alternatives last to first. */
class StateMatcher {
  private readonly alts: { state: number; yes: Uint32Array; unknown: number }[] = [];
  private readonly ignore: Uint32Array;
  constructor(private readonly draw: FxParticleDrawV0) {
    draw.states.forEach((st, state) => {
      for (let i = st.conditions.length - 1; i >= 0; i--) {
        const m = maskOf(st.conditions[i] as string[]);
        this.alts.push({ state, yes: m.words, unknown: m.unknown });
      }
    });
    this.ignore = maskOf(draw.ignoreConditions).words;
  }

  choose(flags: ArrayLike<number>): number {
    let best = -1;
    let bestYes = 0;
    let bestExtra = 999;
    for (const alt of this.alts) {
      let yes = 0;
      let extra = alt.unknown;
      for (let w = 0; w < 8; w++) {
        const bits = ((flags[w] ?? 0) & ~(this.ignore[w] as number)) >>> 0;
        const y = alt.yes[w] as number;
        yes += pop(bits & y);
        extra += pop(~bits & y);
      }
      if (yes > bestYes || (yes >= bestYes && extra < bestExtra)) { best = alt.state; bestYes = yes; bestExtra = extra; }
    }
    return best >= 0 ? best : Math.min(this.draw.defaultState, this.draw.states.length - 1);
  }
}

/** What the dispatcher remembers of an object it has seen. */
interface Seen {
  id: number; template: string; owner: number;
  x: number; y: number; z: number; yaw: number;
  vet: FxVeterancyV0; aflame: boolean; construction: number; contained: boolean; ghost: boolean; masked: boolean; dead: boolean;
  lastSeen: number;
  /** In `cur` of the latest snapshot. */
  present: boolean;
  /** Died or was destroyed: its systems end. */
  gone: boolean;
  bind: FxObjectBindingV0 | null;
  damage: number;
  /** The words of the last condition bits the draw states were chosen for. */
  words: Uint32Array;
  chosen: number[];
  drawGroups: number[];
  transGroup: number;
  lastDamageType: string | null; lastDamageTick: number;
  nextDamageFxTick: number; lastDamageFxType: string | null;
  slow: { mod: FxSlowDeathV0; midTick: number; midDone: boolean; finalDone: boolean } | null;
  deathTick: number;
}

export interface FxDispatchFrame {
  tick: number;
  snapshot: LookSnapshot;
  events: readonly LookEvent[];
}

export interface FxDispatcher {
  /** One render frame: the events first, then the poses (persistent systems), then the pending phases of slow deaths. */
  frame(f: FxDispatchFrame): void;
  /** One event on its own (tests). `frame` must have run at least once for the poses. */
  handle(e: LookEvent, tick: number): void;
  objectState(id: number): 'live' | 'hidden' | 'gone';
  readonly stats: { events: number; played: number; objects: number; persistent: number };
  clear(): void;
}

export interface FxDispatchOptions {
  /** `?look=-scorch` and friends are read by the caller; this switches the persistent bone systems (`ParticleSysBone`) for probes. */
  boneSystems?: boolean;
}

export function createFxDispatcher(docs: FxDocs, player: FxPlayer, manager: FxManager, ctx: FxContext, opts: FxDispatchOptions = {}): FxDispatcher {
  const weapons = new Map<string, FxWeaponBindingV0>();
  for (const w of docs.objects?.weapons ?? []) weapons.set(w.weapon.toLowerCase(), w);
  const objects = new Map<string, FxObjectBindingV0>();
  for (const o of docs.objects?.objects ?? []) objects.set(o.object.toLowerCase(), o);
  /** The kind list of a template, from the latest snapshot (empty before the first frame, and in tests that call `handle` alone). */
  let kindsOf: (template: string) => readonly string[] = () => [];
  const bindingCache = new Map<string, FxObjectBindingV0 | null>();
  const weaponOf = (id: string): FxWeaponBindingV0 | undefined => weapons.get(id.toLowerCase()) ?? weapons.get(WILDCARD);
  /** The object's own row, else the `kind:` row of its most specific kind, else the `*` row. */
  function bindingOf(template: string): FxObjectBindingV0 | null {
    const key = template.toLowerCase();
    const own = objects.get(key);
    if (own !== undefined) return own;
    const hit = bindingCache.get(key);
    if (hit !== undefined) return hit;
    const kinds = new Set(kindsOf(template).map(norm));
    let found: FxObjectBindingV0 | null = null;
    for (const k of DEFAULT_KINDS) if (kinds.has(k)) { found = objects.get(`kind:${k}`) ?? null; if (found !== null) break; }
    found ??= objects.get(WILDCARD) ?? null;
    // a template whose kinds are not known yet (no snapshot) is not cached: the answer may change
    if (kinds.size > 0) bindingCache.set(key, found);
    return found;
  }
  const damage = new Map<string, DamageFxV0Template>();
  for (const t of docs.damage?.templates ?? []) damage.set(t.id.toLowerCase(), t);
  const matchers = new WeakMap<FxParticleDrawV0, StateMatcher>();
  const known = new Map<number, Seen>();
  const stats = { events: 0, played: 0, objects: 0, persistent: 0 };
  let tick = 0;
  let ordinalTick = -1;
  let ordinal = 0;
  let nextGroup = 1;
  const cellCache = new Map<string, { amount: number | null; major: string | null; minor: string | null; throttle: number | null }>();
  const boneSystems = opts.boneSystems !== false;
  /**
   * Projectiles launched that no `weaponFired` has claimed yet. The sim emits a shot's `projectileLaunched` just before its `weaponFired` (weaponSet.ts `fireAt`): the fire event takes the launch
   * of the same source, weapon and tick, and its fire list draws its look at that projectile. A launch left over at the end of a frame had no shot (a power's creation list fired the weapon).
   */
  const launches: { source: number; weapon: string; projectile: number; tick: number }[] = [];

  const nextOrdinal = (): number => { if (tick !== ordinalTick) { ordinalTick = tick; ordinal = 0; } return ++ordinal; };

  function seenOf(id: number): Seen | undefined { return known.get(id); }

  function refresh(p: LookPose, t: number): Seen {
    let s = known.get(p.id);
    if (s === undefined) {
      s = {
        id: p.id, template: p.template, owner: p.owner, x: p.x, y: p.y, z: p.z, yaw: p.yaw, vet: vetOf(p.veterancy), aflame: p.aflame, construction: p.construction, contained: p.contained, ghost: p.ghost,
        masked: p.masked, dead: p.dead, lastSeen: t, present: true, gone: false, bind: bindingOf(p.template), damage: -1, words: new Uint32Array(8), chosen: [], drawGroups: [],
        transGroup: 0, lastDamageType: null, lastDamageTick: -1000, nextDamageFxTick: 0, lastDamageFxType: null, slow: null, deathTick: -1,
      };
      known.set(p.id, s);
      stats.objects = known.size;
      return s;
    }
    s.template = p.template; s.owner = p.owner; s.x = p.x; s.y = p.y; s.z = p.z; s.yaw = p.yaw; s.vet = vetOf(p.veterancy); s.aflame = p.aflame; s.construction = p.construction;
    s.contained = p.contained; s.ghost = p.ghost; s.masked = p.masked; s.dead = p.dead; s.lastSeen = t; s.present = true;
    return s;
  }

  function stateOfBits(words: ArrayLike<number>): number {
    const has = (name: string): boolean => { const i = BIT.get(name); return i !== undefined && (((words[i >> 5] ?? 0) >>> (i & 31)) & 1) === 1; };
    return has('rubble') ? 3 : has('reallyDamaged') ? 2 : has('damaged') ? 1 : 0;
  }

  // ---- the helpers every trigger uses -------------------------------------------------------------------------------------------------------------------------------

  function at(x: number, y: number, z: number, sourceId: number, extra: Partial<FxPlayAt> = {}): FxPlayAt {
    return { x, y, z, tick, sourceId, ordinal: nextOrdinal(), ...extra };
  }

  function playFor(name: string | null, s: Seen, secondary?: { x: number; y: number; z: number }, extra: Partial<FxPlayAt> = {}): void {
    if (name === null) return;
    stats.played++;
    player.play(name, at(s.x, s.y, s.z, s.id, { yaw: s.yaw, objectId: s.id, ...(secondary !== undefined ? { secondary } : {}), ...extra }));
  }

  function targetPos(t: { kind: 'object'; id: number } | { kind: 'position'; pos: { x: number; y: number; z: number } }): { x: number; y: number; z: number } | undefined {
    if (t.kind === 'position') return t.pos;
    const k = known.get(t.id);
    return k === undefined ? undefined : { x: k.x, y: k.y, z: k.z + AIM_RISE };
  }

  const tmpBone = { x: 0, y: 0, z: 0, yaw: 0 };

  // ---- the events ----------------------------------------------------------------------------------------------------------------------------------------------------

  /** The projectile this shot launched, if it launched one: taken off the list. */
  function launchOf(e: Extract<LookEvent, { type: 'weaponFired' }>): number | undefined {
    const weapon = e.weapon.toLowerCase();
    const i = launches.findIndex((l) => l.source === e.source && l.weapon === weapon && l.tick === tick);
    if (i < 0) return undefined;
    const [l] = launches.splice(i, 1);
    return l?.projectile;
  }

  function onFired(e: Extract<LookEvent, { type: 'weaponFired' }>): void {
    const s = seenOf(e.source);
    const w = weaponOf(e.weapon);
    if (s === undefined || w === undefined || s.ghost || s.masked) return;
    const name = pickVet(w.fireFx, s.vet);
    if (name === null) return;
    const slot = SLOT_NAMES.indexOf(e.slot as (typeof SLOT_NAMES)[number]);
    const base = s.bind?.fireBones.find((b) => b.slot === e.slot)?.bone ?? null;
    // a barrel after the first has its own numbered bone (W3DModelDraw names them "Muzzle01", "Muzzle02", ...)
    const numbered = base === null ? null : e.barrel > 0 ? `${base}${String(e.barrel + 1).padStart(2, '0')}` : base;
    const target = targetPos(e.target);
    // the way the weapon points, for a model that has to have its muzzle worked out: the bearing to the target
    const aim = target === undefined ? undefined : Math.atan2(target.y - s.y, target.x - s.x);
    let pt = ctx.bones.locate(s.id, numbered, tmpBone, aim);
    // a model with fewer muzzles than the sim has barrels fires from its first
    if (pt !== null && pt.found === false && base !== null && numbered !== base) pt = ctx.bones.locate(s.id, base, tmpBone, aim);
    if (pt === null) return;
    // a model with no such bone at all: the locator's own answer (the far end of its barrel or turret, else its front at turret height); with no such answer, a fixed step ahead of the origin
    if (pt.found === false && pt.derived === undefined) { pt.x += Math.cos(pt.yaw) * FIRE_FRONT; pt.y += Math.sin(pt.yaw) * FIRE_FRONT; pt.z += FIRE_UP; }
    void slot;
    stats.played++;
    // taken only now: a shot that is not played (no muzzle to fire from) leaves its launch for `flushLaunches`, which still draws the projectile
    const projectile = launchOf(e);
    // the capturable cannon's shell flies for the sim's time, from the cannon to the victim where it stood (or the ground target), and lands on the victim as drawn (`siegeShell.ts`)
    const flight = target === undefined || !SIEGE_WEAPONS.has(e.weapon) ? undefined : {
      ticks: siegeFlightTicks(s, e.target.kind === 'position' ? e.target.pos : { x: target.x, y: target.y, z: target.z - AIM_RISE }),
      follow: e.target.kind === 'object' ? e.target.id : null,
      rise: e.target.kind === 'object' ? AIM_RISE : 0,
    };
    player.play(name, at(pt.x, pt.y, pt.z, s.id, {
      yaw: pt.yaw, objectId: s.id, speed: w.weaponSpeed, damageRadius: w.damageRadius, ...(target !== undefined ? { secondary: target } : {}), ...(projectile !== undefined ? { projectile } : {}),
      ...(flight !== undefined ? { flight } : {}),
    }));
  }

  /** Launches no shot claimed by the end of the frame: the projectile still gets its weapon's look, drawn from where it is. */
  function flushLaunches(): void {
    for (const l of launches) {
      const w = weaponOf(l.weapon);
      if (w === undefined) continue;
      const name = pickVet(w.fireFx, seenOf(l.source)?.vet ?? 'regular');
      if (name !== null) player.bindMunition(name, l.projectile, l.tick, l.source);
    }
    launches.length = 0;
  }

  function onLaunched(e: Extract<LookEvent, { type: 'projectileLaunched' }>): void {
    launches.push({ source: e.source, weapon: e.weapon.toLowerCase(), projectile: e.projectile, tick });
    const s = seenOf(e.source);
    const w = weaponOf(e.weapon);
    if (w === undefined) return;
    const name = pickVet(w.projectileExhaust, s?.vet ?? 'regular');
    if (name === null) return;
    // the projectile may not be in a snapshot yet: it is known from now on, hidden until it is drawn
    if (!known.has(e.projectile)) known.set(e.projectile, blank(e.projectile, e.weapon, tick));
    const group = nextGroup++;
    stats.played++;
    manager.spawnSystem(name, { tick, seedParts: [tick, e.projectile, manager.templateIndex(name), nextOrdinal()], at: { x: 0, y: 0, z: 0 }, attach: { objectId: e.projectile, bone: null }, group });
  }

  function blank(id: number, template: string, t: number): Seen {
    return {
      id, template, owner: 0, x: 0, y: 0, z: 0, yaw: 0, vet: 'regular', aflame: false, construction: 1, contained: false, ghost: false, masked: false, dead: false, lastSeen: t, present: false, gone: false,
      bind: null, damage: 0, words: new Uint32Array(8), chosen: [], drawGroups: [], transGroup: 0, lastDamageType: null, lastDamageTick: -1000, nextDamageFxTick: 0, lastDamageFxType: null, slow: null, deathTick: -1,
    };
  }

  function onDetonated(e: Extract<LookEvent, { type: 'weaponDetonated' }>): void {
    // the cannon's shell ends where its blast is (a blast with no shell in the air, its shot unseen, plays on its own)
    if (e.source !== null && SIEGE_WEAPONS.has(e.weapon)) player.land(e.source, tick);
    const w = weaponOf(e.weapon);
    if (w === undefined || !w.projectile) return;
    const src = e.source === null ? undefined : seenOf(e.source);
    const name = pickVet(w.projectileDetonationFx, src?.vet ?? (e.veteran ? 'veteran' : 'regular'));
    if (name === null) return;
    // the projectile's own heading is not on the event: face away from the shooter, as the shell was flying
    const yaw = src === undefined ? 0 : Math.atan2(e.pos.y - src.y, e.pos.x - src.x);
    stats.played++;
    player.play(name, at(e.pos.x, e.pos.y, e.pos.z, e.source ?? 0, { yaw, speed: w.weaponSpeed, damageRadius: w.damageRadius, ...(src !== undefined ? { secondary: { x: src.x, y: src.y, z: src.z } } : {}) }));
  }

  const STATUS_OF: Readonly<Record<string, (s: Seen) => boolean>> = {
    aflame: (s) => s.aflame, underConstruction: (s) => s.construction >= 0 && s.construction < 1, masked: (s) => s.masked,
  };
  function statusOk(s: Seen, exempt: readonly string[], required: readonly string[]): boolean {
    // statuses the snapshot does not carry cannot be known: an exempt one is taken as absent, a required one as absent too
    for (const x of exempt) if (STATUS_OF[x]?.(s) === true) return false;
    for (const r of required) if (STATUS_OF[r]?.(s) !== true) return false;
    return true;
  }
  const deathOk = (m: { deathTypes: readonly string[]; veterancyLevels: readonly FxVeterancyV0[] }, deathType: string, vet: FxVeterancyV0): boolean =>
    (m.deathTypes.length === 0 || m.deathTypes.some((d) => norm(d) === norm(deathType))) && m.veterancyLevels.includes(vet);

  function onDied(e: Extract<LookEvent, { type: 'objectDied' }>): void {
    const s = seenOf(e.victim);
    if (s === undefined || s.bind === null) { if (s !== undefined) s.deathTick = tick; return; }
    s.deathTick = tick;
    const killer = e.killer === null ? undefined : seenOf(e.killer);
    // FXListDie: every module whose mux matches plays (DieModule::isDieApplicable)
    for (const m of s.bind.die) {
      if (!deathOk(m, e.deathType, s.vet) || !statusOk(s, m.exemptStatus, m.requiredStatus)) continue;
      playDie(m, s, killer);
    }
    // the death modules with phases: the sim picks one by weight; so does the client
    const cands = s.bind.slowDeath.filter((m) => deathOk(m, e.deathType, s.vet) && statusOk(s, m.exemptStatus, m.requiredStatus));
    if (cands.length > 0) {
      const rng = createFxRng(fxSeed(tick, s.id, 0xdead, 1));
      let total = 0;
      for (const m of cands) total += m.probability;
      let roll = rng.int(1, total);
      let chosen = cands[0] as FxSlowDeathV0;
      for (const m of cands) { roll -= m.probability; if (roll <= 0) { chosen = m; break; } }
      const delay = chosen.destructionDelayTicks + (chosen.destructionDelayVarianceTicks > 0 ? rng.int(0, chosen.destructionDelayVarianceTicks) : 0);
      const lo = Math.trunc(0.35 * delay);
      const hi = Math.trunc(0.65 * delay);
      s.slow = { mod: chosen, midTick: tick + (hi > lo ? rng.int(lo, hi) : lo), midDone: false, finalDone: false };
      playPhase(s, chosen.initial, 1);
    }
  }

  function playDie(m: FxDieModuleV0, s: Seen, killer: Seen | undefined): void {
    stats.played++;
    if (m.orientToObject) player.play(m.fx, at(s.x, s.y, s.z, s.id, { yaw: s.yaw, objectId: s.id, ...(killer !== undefined ? { secondary: { x: killer.x, y: killer.y, z: killer.z } } : {}) }));
    else player.play(m.fx, at(s.x, s.y, s.z, s.id));
  }

  /** One FX list of a phase, picked at random (`runPhase` draws one per list; the client has its own stream). */
  function playPhase(s: Seen, names: readonly string[], salt: number): void {
    if (names.length === 0) return;
    const rng = createFxRng(fxSeed(tick, s.id, 0xfa5e + salt, 2));
    const name = names[rng.int(0, names.length - 1)] as string;
    stats.played++;
    player.play(name, at(s.x, s.y, s.z, s.id, { yaw: s.yaw, objectId: s.id }));
  }

  function onDestroyed(id: number): void {
    const s = seenOf(id);
    if (s === undefined) return;
    if (s.slow !== null && !s.slow.finalDone) { s.slow.finalDone = true; playPhase(s, s.slow.mod.final, 3); }
    s.gone = true;
    endPersistent(s);
  }

  function onDamaged(e: Extract<LookEvent, { type: 'damaged' }>): void {
    const s = seenOf(e.victim);
    if (s === undefined) return;
    s.lastDamageType = e.damageType; s.lastDamageTick = tick;
    if (s.bind === null || e.amount === 0 || s.ghost || s.masked) return;
    const src = e.source === null ? undefined : seenOf(e.source);
    const sets = s.bind.damageFx;
    if (sets.length === 0) return;
    const flags = new Set<string>();
    if (s.vet === 'veteran') flags.add('veteran'); else if (s.vet === 'elite') flags.add('elite'); else if (s.vet === 'heroic') flags.add('hero');
    let best = sets[0] as (typeof sets)[number];
    let bestN = -1;
    for (const a of sets) {
      if (!a.conditions.every((c) => flags.has(c))) continue;
      if (a.conditions.length > bestN) { best = a; bestN = a.conditions.length; }
    }
    const tmpl = damage.get(best.template.toLowerCase());
    if (tmpl === undefined) return;
    const dt = norm(e.damageType);
    // ActiveBody::doDamageFX: the same damage type again before the throttle time is up does nothing
    if (s.lastDamageFxType === dt && s.nextDamageFxTick > tick) return;
    const attackerVet: FxVeterancyV0 = src?.vet ?? 'regular';
    const cell = resolveCell(tmpl, attackerVet, dt);
    s.lastDamageFxType = dt;
    s.nextDamageFxTick = tick + (cell.throttle ?? 0);
    const name = e.amount >= (cell.amount ?? 0) ? cell.major : cell.minor;
    if (name === null || /^none$/i.test(name)) return;
    stats.played++;
    player.play(name, at(s.x, s.y, s.z, s.id, { yaw: s.yaw, objectId: s.id, ...(src !== undefined ? { secondary: { x: src.x, y: src.y, z: src.z } } : {}) }));
  }

  /** The (veterancy, damage type) cell of a DamageFX template: the rows replayed in file order, the last write to each field wins (DamageFX::parse*). */
  function resolveCell(t: DamageFxV0Template, vet: FxVeterancyV0, dt: string): { amount: number | null; major: string | null; minor: string | null; throttle: number | null } {
    const key = `${t.id}|${vet}|${dt}`;
    const hit = cellCache.get(key);
    if (hit !== undefined) return hit;
    const cell = { amount: null as number | null, major: null as string | null, minor: null as string | null, throttle: null as number | null };
    for (const r of t.rows as readonly DamageFxRowV0[]) {
      if (r.veterancy !== 'all' && r.veterancy !== vet) continue;
      if (r.damageType !== 'default' && norm(r.damageType) !== dt) continue;
      if (r.amountForMajor !== null) cell.amount = r.amountForMajor;
      if (r.majorFx !== null) cell.major = r.majorFx;
      if (r.minorFx !== null) cell.minor = r.minorFx;
      if (r.throttleTicks !== null) cell.throttle = r.throttleTicks;
    }
    cellCache.set(key, cell);
    return cell;
  }

  // ---- persistent systems: damage states and condition states ------------------------------------------------------------------------------------------------------

  function endPersistent(s: Seen): void {
    for (const g of s.drawGroups) if (g !== 0) manager.destroyGroup(g);
    if (s.transGroup !== 0) manager.destroyGroup(s.transGroup);
    s.drawGroups = []; s.chosen = []; s.transGroup = 0;
  }

  function startState(s: Seen, newState: number, announce: boolean): void {
    const b = s.bind;
    if (b === null) return;
    if (s.transGroup !== 0) { manager.destroyGroup(s.transGroup); s.transGroup = 0; }
    if (newState === 0) return;
    const st = DAMAGE_STATES[newState] as DamageState;
    const group = nextGroup++;
    s.transGroup = group;
    const lastType = tick - s.lastDamageTick <= 2 ? norm(s.lastDamageType ?? '') : null;
    const allowed = (mask: { all: boolean; include: readonly string[]; exclude: readonly string[] }): boolean =>
      lastType === null || lastType === '' || (mask.all ? !mask.exclude.some((x) => norm(x) === lastType) : mask.include.some((x) => norm(x) === lastType));
    const rng = createFxRng(fxSeed(tick, s.id, 0x7ea1, newState));
    for (const t of b.transitions) {
      for (const ef of t.effects) {
        if (ef.state !== st) continue;
        // the position: a bone (one of the numbered ones when random) or an offset, in the object's frame
        let bone: string | null = null;
        let off: [number, number, number] = [0, 0, 0];
        if (ef.at.bone !== null) bone = ef.at.randomBone ? `${ef.at.bone}${String(rng.int(1, 4)).padStart(2, '0')}` : ef.at.bone;
        else if (ef.at.loc !== null) off = [ef.at.loc[0], ef.at.loc[1], ef.at.loc[2]];
        if (ef.kind === 'particles') {
          if (!allowed(t.damageParticleTypes)) continue;
          stats.played++;
          manager.spawnSystem(ef.name, { tick, seedParts: [tick, s.id, manager.templateIndex(ef.name), nextOrdinal()], at: { x: off[0], y: off[1], z: off[2] }, attach: { objectId: s.id, bone }, group });
          continue;
        }
        if (!announce) continue;
        let px = s.x; let py = s.y; let pz = s.z; let yaw = s.yaw;
        if (bone !== null) { const pt = ctx.bones.locate(s.id, bone, tmpBone); if (pt === null) continue; px = pt.x; py = pt.y; pz = pt.z; yaw = pt.yaw; }
        else { const r = rotZ(s.yaw); px += (r[0] as number) * off[0] + (r[1] as number) * off[1]; py += (r[3] as number) * off[0] + (r[4] as number) * off[1]; pz += off[2]; }
        if (ef.kind === 'fx') {
          if (!allowed(t.damageFxTypes)) continue;
          stats.played++;
          player.play(ef.name, at(px, py, pz, s.id, { yaw }));
        } else ctx.ocl?.(ef.name, { x: px, y: py, z: pz }, s.id);
      }
    }
  }

  function syncPose(s: Seen, p: LookPose): void {
    const b = s.bind;
    if (b === null || s.gone || p.dead && s.deathTick >= 0) return;
    // damage state, from the condition bits
    const state = stateOfBits(p.conditions);
    if (state !== s.damage) {
      const worse = s.damage >= 0 && state > s.damage;
      s.damage = state;
      if (b.transitions.length > 0) startState(s, state, worse);
    }
    // the condition state a model draw shows, and the particle systems that state names
    if (!boneSystems || b.particleDraws.length === 0) return;
    let changed = false;
    for (let w = 0; w < 8; w++) { const v = p.conditions[w] ?? 0; if (s.words[w] !== v) { s.words[w] = v; changed = true; } }
    if (!changed && s.chosen.length === b.particleDraws.length) return;
    b.particleDraws.forEach((d, mi) => {
      let m = matchers.get(d);
      if (m === undefined) { m = new StateMatcher(d); matchers.set(d, m); }
      const idx = m.choose(p.conditions);
      if (s.chosen[mi] === idx) return;
      s.chosen[mi] = idx;
      const old = s.drawGroups[mi];
      if (old !== undefined && old !== 0) manager.destroyGroup(old);
      s.drawGroups[mi] = 0;
      const bones = d.states[idx]?.bones ?? [];
      if (bones.length === 0) return;
      const group = nextGroup++;
      s.drawGroups[mi] = group;
      stats.persistent++;
      for (const bn of bones) {
        manager.spawnSystem(bn.system, { tick, seedParts: [tick, s.id, manager.templateIndex(bn.system), mi * 64 + 1], at: { x: 0, y: 0, z: 0 }, attach: { objectId: s.id, bone: bn.bone }, group });
      }
    });
  }

  // ---- the frame -----------------------------------------------------------------------------------------------------------------------------------------------------

  function handle(e: LookEvent, t: number): void {
    tick = t;
    stats.events++;
    switch (e.type) {
      case 'weaponFired': onFired(e); break;
      case 'projectileLaunched': onLaunched(e); break;
      case 'weaponDetonated': onDetonated(e); break;
      case 'objectDied': onDied(e); break;
      case 'objectDestroyed': onDestroyed(e.id); break;
      case 'damaged': onDamaged(e); break;
      default: break;
    }
  }

  return {
    stats,
    objectState(id) {
      const s = known.get(id);
      if (s === undefined || s.gone) return 'gone';
      if (s.present) return s.ghost || s.masked || s.contained ? 'hidden' : 'live';
      return tick - s.lastSeen > GONE_AFTER_TICKS ? 'gone' : 'hidden';
    },
    handle,
    frame(f) {
      tick = f.tick;
      kindsOf = (t) => f.snapshot.kindsOf(t);
      // the poses first: the events of this frame may talk about objects that are in it for the first time
      for (const s of known.values()) s.present = false;
      for (const p of f.snapshot.cur.values()) refresh(p, f.tick);
      for (const e of f.events) handle(e, 'tick' in e ? (e.tick as number) : f.tick);
      flushLaunches();
      tick = f.tick;
      for (const p of f.snapshot.cur.values()) {
        const s = known.get(p.id);
        if (s === undefined || p.ghost) continue;
        syncPose(s, p);
      }
      for (const s of known.values()) {
        if (s.slow !== null && !s.slow.midDone && tick >= s.slow.midTick) { s.slow.midDone = true; if (!s.gone) playPhase(s, s.slow.mod.midpoint, 2); }
        // an object that left without a destroy event after being gone for good ends its persistent systems
        if (!s.present && !s.gone && tick - s.lastSeen > GONE_AFTER_TICKS) { s.gone = true; endPersistent(s); }
      }
      // forget the long gone
      if (f.tick % 120 === 0) for (const [id, s] of known) if (s.gone && !s.present && f.tick - s.lastSeen > 600) known.delete(id);
    },
    clear() {
      known.clear();
      launches.length = 0;
      cellCache.clear();
      bindingCache.clear();
      tick = 0; ordinal = 0; ordinalTick = -1;
    },
  };
}

