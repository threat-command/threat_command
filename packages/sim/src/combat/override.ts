// Owner: 2050 (FI-6a-7, docs/components/blink-override.md). Override: an object changes to another player for a while and then changes back. Two parts:
//
//   - the ledger (`OverrideLedger`, one per game, held on the combat runtime so it outlives whoever cast the power): `{ target, original, by, until }` for each object that is turned now.
//     `startOverride` records and switches (`World.changeOwner`, reason `override`); at `until` the combat step ends it: the object goes back to `original` (reason `revert`), or is destroyed
//     when `original` has been defeated meanwhile, or is left alone when it is gone or someone else owns it by then (a capture, a second change). The ledger is saved with the runtime and is
//     hashed only while it holds a record, so a world that never overrides hashes as before. The Fray Jack (FI-6c-3) uses the same two functions, with `requireKinds: ['machine']` in its `override` config.
//   - the `override` component (the Wraith's power): a special power with an object target. Its verdict (`targetVerdict`, which `powerTargetVerdict` asks for the control bar, the sim and the AI
//     alike) takes a visible, finished enemy object of the right kinds within `range` that is not turned already. A turned structure's garrison is put out first (its occupants fought for the
//     old owner), its production is cancelled and refunded to its owner of the moment, and the Mesh is swept at once, so both owners' flags are right on the tick of the change.
//
// A real owner change: the object runs on its new owner's power, counts for its new owner's victory and upkeep, and its weapons fire on the old owner's units. No random draw: records are kept in
// end-tick order (insertion order within a tick) and every other scan runs in the world's ascending id order.

import type { OverrideConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, PlayerIndex, PowerSlot, PowerTarget, SimObject, Sleep, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { playerFactor, playerFactorNamed } from '../player/factors';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { inFaradayField, sweepAllAuras } from './aura';
import { moduleKey } from './slots';
import { noteHostileAct } from './wreckGuise';

interface Entry { target: ObjectId; original: PlayerIndex; by: PlayerIndex; until: number }

/** `until` of a record that never ends: an object taken under the theft switch stays turned until it dies (campaign act 2, P1). */
const KEPT = 0xffffffff;

/**
 * The mission-only theft switch (campaign act 2, P1 for Five Fingers): while set, `power` also takes enemy objects of any of `kinds` (a Jack takes a Kiln Hauler, Ram or Thresher), and every
 * object that power turns stays turned with no revert. The switch is set by a mission at its start, before the first press; `null` switches it off. With no switch set, nothing here changes.
 */
export interface OverrideTheft { readonly power: string; readonly kinds: readonly string[] }

const KILL: DeathInfo = {
  damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null },
  killer: null,
};

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

/** Puts out every occupant that does not belong to `owner` (they fought for the other side), then cancels and refunds the object's production. */
export function clearForNewOwner(obj: SimObject, owner: PlayerIndex, world: World): void {
  const contain = obj.slots.contain;
  if (contain !== undefined) {
    for (const id of [...contain.passengers()]) {
      const rider = world.get(id);
      if (rider !== undefined && rider.owner !== owner) contain.remove(rider);
    }
  }
  obj.slots.production?.cancelAll(true);
}

export class OverrideLedger {
  /** Ascending by end tick, start order within a tick. */
  private records: Entry[] = [];
  /** The mission's theft switch, or null (the skirmish rule). Saved with the ledger; hashed only while set. */
  private theftSwitch: OverrideTheft | null = null;

  get size(): number {
    return this.records.length;
  }

  get theft(): OverrideTheft | null {
    return this.theftSwitch;
  }

  setTheft(theft: OverrideTheft | null): void {
    this.theftSwitch = theft === null ? null : { power: theft.power, kinds: [...theft.kinds] };
  }

  /** Whether `target` is turned now. */
  has(target: ObjectId): boolean {
    return this.records.some((r) => r.target === target);
  }

  /** The record of `target`, if it is turned. */
  of(target: ObjectId): { readonly original: PlayerIndex; readonly by: PlayerIndex; readonly until: number } | undefined {
    return this.records.find((r) => r.target === target);
  }

  add(target: ObjectId, original: PlayerIndex, by: PlayerIndex, until: number): void {
    let i = this.records.length;
    while (i > 0 && (this.records[i - 1] as Entry).until > until) i--;
    this.records.splice(i, 0, { target, original, by, until });
  }

  /** Ends every record whose time has come (the combat step, scheduler step 6). */
  step(world: World): void {
    let n = 0;
    while (n < this.records.length && (this.records[n] as Entry).until <= world.tick) n++;
    if (n === 0) return;
    for (const r of this.records.splice(0, n)) end(world, r);
  }

  /** The object `from` was replaced by `to` (pack and unpack, docs/components/pack-unpack.md): the record follows it, owner, original and end tick unchanged. Returns whether there was one. */
  follow(from: ObjectId, to: ObjectId): boolean {
    let moved = false;
    for (const r of this.records) {
      if (r.target !== from) continue;
      r.target = to;
      moved = true;
    }
    return moved;
  }

  /** The record of an object that was destroyed or changed hands some other way is dropped without a change. */
  drop(target: ObjectId): void {
    this.records = this.records.filter((r) => r.target !== target);
  }

  writeHash(h: HashWriter): void {
    if (this.records.length === 0 && this.theftSwitch === null) return;
    h.u32(this.records.length);
    for (const r of this.records) {
      h.u32(r.target);
      h.u8(r.original);
      h.u8(r.by);
      h.u32(r.until);
    }
    if (this.theftSwitch !== null) {
      h.str(this.theftSwitch.power);
      h.u32(this.theftSwitch.kinds.length);
      for (const k of this.theftSwitch.kinds) h.str(k);
    }
  }
}

/**
 * Sets (or with `null` clears) the mission's theft switch on the world's ledger (see `OverrideTheft`). False when the world has no ledger. A mission sets it at its start; nothing else
 * does, so a skirmish never has it.
 */
export function setOverrideTheft(world: World, theft: OverrideTheft | null): boolean {
  const ledger = overridesOf(world);
  if (ledger === undefined) return false;
  ledger.setTheft(theft);
  return true;
}

/** The ledger of the world's combat service, or undefined when the world has a stand-in combat service without one. */
export function overridesOf(world: World): OverrideLedger | undefined {
  return (world.services.combat as { runtime?: { overrides?: OverrideLedger } }).runtime?.overrides;
}

/** The end of one record: back to the original owner, destroyed when that owner was defeated, or left alone when it is gone or someone else owns it by now. */
function end(world: World, r: Entry): void {
  const obj = world.get(r.target);
  if (obj === undefined || dead(obj) || obj.owner !== r.by) return;
  if (world.victory.isDefeated(r.original)) {
    world.kill(obj.id, KILL);
    return;
  }
  clearForNewOwner(obj, r.original, world);
  world.changeOwner(obj, r.original, 'revert');
  sweepAllAuras(world);
}

/**
 * Turns `target` to `to` for `ticks` ticks (the shared piece the Wraith and the Jack use). False when it cannot be done: the target is gone, already turned, already `to`'s, or the world has no
 * ledger. The caller has judged the target; this only does the change and the record.
 */
export function startOverride(world: World, target: SimObject, to: PlayerIndex, ticks: number, kept = false): boolean {
  const ledger = overridesOf(world);
  if (ledger === undefined || dead(target) || ledger.has(target.id) || target.owner === to) return false;
  if (inFaradayField(world, target)) return false; // inside its owner's Faraday field (FI-6b-6): the Jack's turn is refused too
  const original = target.owner;
  clearForNewOwner(target, to, world);
  if (!world.changeOwner(target, to, 'override')) return false;
  ledger.add(target.id, original, to, kept ? KEPT : world.tick + Math.max(1, ticks));
  sweepAllAuras(world);
  return true;
}

/**
 * Hot-wired (`steal.veteran`, docs/plans/2050-generals-fray-build.md 1.2 and 1.4): an object that has just switched to `player` is raised to Veteran when that player owns an upgrade naming the factor. Never
 * lowers a level, and does nothing without the factor or for an object with no experience. Override calls it after its owner change; Turncoat (F7) calls it after its own. Assumption A1: an overridden
 * machine keeps the level when it reverts (veterancy belongs to the object).
 */
export function hotWire(world: World, obj: SimObject, player: PlayerIndex): void {
  if (playerFactorNamed(world, player, 'steal.veteran') === undefined) return;
  const xp = obj.slots.experience;
  if (xp !== undefined && xp.level === 'regular') xp.setLevel('veteran');
}

/** The override component of an object, or undefined. */
export function overrideOf(o: SimObject): OverrideBody | undefined {
  return o.components.find((c): c is OverrideBody => c.type === 'override');
}

export class OverrideBody implements Component, SpecialPowerUpdate {
  readonly type = 'override';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: OverrideConfig, private readonly world: World) {}

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** Whether the caster may press at all now: alive, free and finished. */
  private ready(): boolean {
    const o = this.obj;
    return o.containedBy === null && !dead(o) && !hasStatus(o.status, 'underConstruction');
  }

  /** The verdict the sim, the control bar and the AI share for this power's object target: null when `target` may be turned now. */
  targetVerdict(power: string, target: PowerTarget): 'invalidTarget' | null {
    const { world, obj, cfg } = this;
    if (!this.ready() || target.obj === undefined) return 'invalidTarget';
    const t = world.get(target.obj);
    if (t === undefined || dead(t) || t.id === obj.id) return 'invalidTarget';
    if (hasStatus(t.status, 'underConstruction') || t.constructionPercent !== -1) return 'invalidTarget';
    if (inFaradayField(world, t)) return 'invalidTarget'; // inside its owner's Faraday field (FI-6b-6)
    if (t.owner === 0 || world.relationship(obj.owner, t.owner) !== 'enemies') return 'invalidTarget';
    const kinds = t.template.kinds;
    // the theft switch (`OverrideTheft`) lets this power take an enemy of its switched kinds in place of the configured ones
    const theft = overridesOf(world)?.theft;
    const stolen = theft !== null && theft !== undefined && theft.power === power && theft.kinds.some((k) => kinds.includes(k));
    if (!stolen) for (const k of cfg.requireKinds) if (!kinds.includes(k)) return 'invalidTarget';
    for (const k of cfg.excludeKinds) if (kinds.includes(k)) return 'invalidTarget';
    const dx = t.pos.x - obj.pos.x;
    const dy = t.pos.y - obj.pos.y;
    if (dx * dx + dy * dy > cfg.range * cfg.range) return 'invalidTarget';
    if (!world.vision.isVisible(obj.owner, t)) return 'invalidTarget';
    if (overridesOf(world)?.has(t.id) !== false) return 'invalidTarget';
    return null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    const { world, obj, cfg } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    const t = world.get(target.obj as ObjectId) as SimObject;
    const kept = overridesOf(world)?.theft?.power === power; // what the switched power takes stays taken
    if (!startOverride(world, t, obj.owner, Math.round(cfg.seconds * TICKS_PER_SECOND), kept)) return false;
    noteHostileAct(obj, world.tick); // turning an enemy's machine ends a Mirage cover as a shot does
    const slot = world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power);
    slot?.markTriggered();
    // `hijack.speed`: Override has no channel to speed up, so the reload is divided by the factor. Called only when the factor is not 1.
    const speed = playerFactor(world, obj.owner, 'hijack.speed');
    if (slot !== undefined && speed !== 1) slot.setReadyTick(world.tick + Math.round(slot.def.reloadTicks / speed));
    hotWire(world, t, obj.owner);
    return true;
  }

  update(): Sleep { return SLEEP_FOREVER; }

  onDie(_ctx: Ctx, _info: DeathInfo): void { /* the turned object stays turned: the ledger outlives its caster */ }

  writeHash(_h: HashWriter): void { /* stateless: the ledger is the combat runtime's */ }
}

export const overrideFactory: ComponentFactory = {
  type: 'override',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const body = new OverrideBody(moduleKey(obj, ctx, 'override'), obj, config as OverrideConfig, ctx.world);
    addSpecialPowerUpdate(obj, body);
    return body;
  },
};

export const overrideFactories: readonly ComponentFactory[] = [overrideFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts). The ledger's records are its own state and are saved; the component holds none.
persistClasses(OverrideLedger, OverrideBody);
