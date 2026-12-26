// Owner: 2050 (faction identity, docs/plans/2050-faction-identity.md section 4.1 and tasks FI-3 and FI-6a-3). `aura`: Argent's Mesh, the Hush's jam and the Sensor stake. Specs: docs/components/mesh.md, docs/components/aura.md.
//
// A node with an `aura` is joined when its config names no anchor (always), or while a live object of the template `anchor` (or one of `anchors`) of the same owner stands within `reach` of it
// (the Command Hub for the Mesh; an anchor itself always joins; a node that lists `via` also joins through a joined node of those templates, one hop and no more). Every `AURA_SWEEP_TICKS` a joined node sets the weapon bonus condition `condition` on each weapon object within `radius` of it
// that it works on (its owner's by default, its owner's enemies' with `side: enemy`, and with `affectKinds` only objects that carry every listed kind), and the sweep clears it on the rest.
// One sweep covers a condition for all players, so two sides' nodes of one condition cannot clear each other's flag. An unjoined node sets nothing. When a node dies its own sweep runs once more
// (`onDie`), so the condition is cleared at once when the last joined node goes; the other nodes keep it on for the objects they cover.
//
// `auraCovers` is the same test on a position, own-side nodes only: the Conductor's drones attack only where a joined node reaches them (drones/index.ts, `attackWithinAura`).
// The sweep is a pure function of the world at that tick: nothing is saved, and the flags it sets are the weapons component's own (saved with it). It visits objects in id order and draws nothing from the RNG.
// The arithmetic is + - * and comparisons of squared distances, no transcendental function, so a game replays.
// A status aura (FI-6b-6, the Static's Faraday field: `status` in place of `condition`) sets an object status bit instead, in the same sweep: on for each object (of the listed kinds) the joined nodes
// reach, off for the rest. `World.setDisabled` reads the `faraday` status and sets no hacked, emp, paralyzed or subdued on an object that has it. `statusAuraCovers` asks the same reach of a place,
// for the structures the field protects from new Taps. The flag trails the object by at most one sweep (5 ticks).
// Only 2050 content configures `aura` (parts/u2050.ts), so no Zero Hour object is touched.
// A node with the `silenced` status (the Hush's pulse, combat/silence.ts) projects nothing: its sweep, `auraCovers` and `statusAuraCovers` skip it, and the silence's end sweeps again.
//
// Two named player factors (`playerFactor`, player/factors.ts; 1 for a player whose upgrades name neither) tilt the Mesh itself, the weapon bonus condition `mesh`: `mesh.reach` multiplies a Mesh
// node's distance to its anchor and the radius it covers (a Netrunner's Mesh reaches further), and `mesh.bonus` multiplies what the condition gives (`meshBonusBoost`, applied where a weapon's
// bonus is computed). Both are read from the node's owner, at the moment of the sweep or the shot. A node may also opt into a second factor of its own (`reachFactor`, optional in AuraConfig,
// read only by a Mesh condition aura and multiplied on top of `mesh.reach`): so one card can widen one node (the Stratos's Overwatch) without widening every Mesh node its owner has.
//
// Total Network (docs/components/total-network.md): while a player's `totalNetworkUntil` has not passed, every weapon object of the player counts as inside the Mesh wherever it stands (the `mesh`
// sweep sets the flag on it whether or not a joined node reaches it) and `auraCovers` answers yes for the player's drones. The power's start and the tick it ends run the `mesh` sweep once.

import type { AuraConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, PlayerIndex, SimObject, Sleep, UpdateContext, Vec3, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus, setStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { networkLinked, playerFactor } from '../player/factors';
import { isBonusField } from './data';
import type { BonusEntry, WeaponBonus } from './data';
import { moduleKey, weaponsOf } from './slots';

/** Ticks between a node's sweeps (the Mesh reacts within a fifth of a second). */
export const AURA_SWEEP_TICKS = 5;

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');

/** A node that projects nothing: gone, or disabled (EMP, Blackout, Contagion, Trojan, no power). Only a node or an anchor is tested with it; an object the aura works on keeps what it has while it is disabled. */
const inert = (o: SimObject): boolean => gone(o) || (o.disabled[0] ?? 0) !== 0;

/** A node the Hush's pulse silenced (combat/silence.ts): it projects nothing, as a disabled one does. Only a node is tested with it; an anchor is not (a silenced Command Hub still anchors). */
const silenced = (o: SimObject): boolean => hasStatus(o.status, 'silenced');

const STATUS_KEY = 'status:';

/** The weapon bonus condition the Mesh sets: the one the `mesh.reach` and `mesh.bonus` factors work on. */
export const MESH_CONDITION = 'mesh';

/**
 * `mesh.reach` for a node of `owner`, times the node's own optional `reachFactor`: 1 unless the node's aura is the Mesh (a weapon condition aura with the `mesh` condition). A node with no
 * `reachFactor` reads only `mesh.reach`, exactly as before the field existed.
 */
function reachScale(world: World, owner: PlayerIndex, cfg: AuraConfig): number {
  if (!(cfg.status === undefined && cfg.condition === MESH_CONDITION)) return 1;
  const base = playerFactor(world, owner, 'mesh.reach');
  return cfg.reachFactor === undefined ? base : base * playerFactor(world, owner, cfg.reachFactor);
}

/**
 * `mesh.bonus`: adds to `bonus` the share of the Mesh's own entries (`mesh` rows of the global table and of the weapon's) that the factor asks for, so a factor of 1.5 gives half as much again as
 * the bonus does. `bonus` was computed with the condition on; a player with no such factor, or flags without the Mesh, leaves it as it was. Returns `bonus`.
 */
export function meshBonusBoost(world: World, owner: PlayerIndex, bonus: WeaponBonus, tables: readonly (readonly BonusEntry[])[], active: ReadonlySet<string>): WeaponBonus {
  if (!active.has(MESH_CONDITION)) return bonus;
  const factor = playerFactor(world, owner, 'mesh.bonus');
  if (factor === 1) return bonus;
  for (const table of tables) {
    for (const e of table) if (e.condition === MESH_CONDITION && isBonusField(e.field)) bonus[e.field] += (e.multiplier - 1) * (factor - 1);
  }
  return bonus;
}

/** What a node sets, and so which sweep it belongs to: its weapon bonus condition, or `status:<name>` for a status aura (FI-6b-6). */
export function auraKey(cfg: AuraConfig): string {
  return cfg.status !== undefined ? STATUS_KEY + cfg.status : (cfg.condition as string);
}

/** The aura component of an object, or undefined. */
function auraOf(o: SimObject): AuraBody | undefined {
  return o.components.find((c): c is AuraBody => c.type === 'aura');
}

function sq2(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** The templates a node joins through: `anchor` and `anchors` together; none means the node is always joined. */
function anchorsOf(cfg: AuraConfig): readonly string[] {
  return [...(cfg.anchor === undefined ? [] : [cfg.anchor]), ...(cfg.anchors ?? [])];
}

/**
 * Whether the node stands in its owner's network: a live anchor of the owner within `reach` of it (an anchor is always within reach of itself). A node with no anchor is always joined.
 * A node that also lists `via` (the Kite) joins one hop further: while a live, joined, fixed node of one of those templates (the Relay Pylon) of the owner stands within `reach` of it. The node it
 * joins through must itself be joined through an anchor (`chain` off for it), so the Mesh moves forward exactly one hop: a Kite does not join through a Kite, nor through a node that is only
 * joined through some other node.
 */
function joined(world: World, node: SimObject, cfg: AuraConfig, chain = true): boolean {
  const anchors = anchorsOf(cfg);
  if (anchors.length === 0) return true;
  const reach = (cfg.reach ?? 0) * reachScale(world, node.owner, cfg);
  const r2 = reach * reach;
  // the anchors are few: the objects of their templates, not the whole world (a yes-or-no answer, so the order does not matter)
  for (const id of anchors) {
    for (const o of world.objectsOfTemplate(id)) {
      if (o.owner !== node.owner || inert(o)) continue;
      if (sq2(o.pos, node.pos) <= r2) return true;
    }
  }
  if (!chain || cfg.via === undefined) return false;
  for (const id of cfg.via) {
    for (const o of world.objectsOfTemplate(id)) {
      if (o.owner !== node.owner || o === node || inert(o) || sq2(o.pos, node.pos) > r2) continue;
      const a = auraOf(o);
      if (a !== undefined && joined(world, o, a.cfg, false)) return true;
    }
  }
  return false;
}

interface Reach { pos: Vec3; r2: number; owner: PlayerIndex; enemy: boolean; kinds: readonly string[] | undefined }

/** Whether the object is one the node's reach sets the condition on: the right side and, when the node lists kinds, every one of them. */
function affects(world: World, r: Reach, o: SimObject): boolean {
  if (r.enemy ? world.relationship(o.owner, r.owner) !== 'enemies' : o.owner !== r.owner) return false;
  if (r.kinds !== undefined) for (const k of r.kinds) if (!o.template.kinds.includes(k)) return false;
  return sq2(o.pos, r.pos) <= r.r2;
}

/**
 * Brings the weapon condition `condition` in step with the joined nodes of every player: on for each weapon object a joined node of that condition reaches (its own side's objects, or its enemies' when
 * `side` is `enemy`, filtered by `affectKinds`), off for the rest. One sweep per condition across all players, so two sides' nodes cannot clear each other's flag. Every node runs it for its own
 * condition, so the result does not depend on which one runs first. A scan visits objects in ascending id order and draws nothing from the RNG.
 */
export function sweepAura(world: World, condition: string): void {
  const reaches: Reach[] = [];
  // a status key names the status itself, so the sweep still clears it when the last node is gone
  const status = condition.startsWith(STATUS_KEY) ? condition.slice(STATUS_KEY.length) : undefined;
  for (const o of world.objectsWith('aura')) {
    if (inert(o) || silenced(o)) continue;
    const a = auraOf(o);
    if (a === undefined || auraKey(a.cfg) !== condition) continue;
    if (!joined(world, o, a.cfg)) continue;
    const radius = a.cfg.radius * reachScale(world, o.owner, a.cfg);
    reaches.push({ pos: o.pos, r2: radius * radius, owner: o.owner, enemy: a.cfg.side === 'enemy', kinds: a.cfg.affectKinds });
  }
  if (status !== undefined) {
    // a status aura (the Faraday field): on for every object a joined node reaches and off for the rest, armed or not. An object that is gone (dead, under construction) keeps what it had.
    for (const o of world.objects()) {
      if (gone(o)) continue;
      let on = false;
      for (const r of reaches) {
        if (affects(world, r, o)) {
          on = true;
          break;
        }
      }
      if (hasStatus(o.status, status as 'faraday') !== on) setStatus(o.status, status as 'faraday', on);
    }
    return;
  }
  // the objects that carry a weapons component are exactly the ones `weaponsOf` answers for, and the loop sets or clears the flag on each, so this is the old loop without the walk of the rest
  for (const o of world.objectsWith('weapons')) {
    if (gone(o)) continue;
    const w = weaponsOf(o);
    if (w === undefined) continue;
    let on = condition === MESH_CONDITION && networkLinked(world, o.owner);
    for (const r of reaches) {
      if (on) break;
      if (affects(world, r, o)) {
        on = true;
        break;
      }
    }
    w.setBonusCondition(condition, on);
  }
}

/**
 * Sweeps every condition some aura node of the world sets, once each: what an owner change needs, since the node (or a weapon object the nodes reach) now stands on the other side. One sweep covers
 * both owners, so flags the old owner's nodes set on the new owner's objects, and the reverse, are brought right on the tick of the change instead of at the next node's own sweep.
 */
export function sweepAllAuras(world: World): void {
  const seen = new Set<string>();
  for (const o of world.objectsWith('aura')) {
    if (gone(o)) continue;
    const a = auraOf(o);
    if (a === undefined) continue;
    const key = auraKey(a.cfg);
    if (seen.has(key)) continue;
    seen.add(key);
    sweepAura(world, key);
  }
}

/** Whether a joined node of `owner` reaches `pos` (2D). Own-side nodes only: the Conductor's drones ask it. */
export function auraCovers(world: World, owner: PlayerIndex, pos: Vec3): boolean {
  if (networkLinked(world, owner)) return true;
  for (const o of world.objectsWith('aura')) {
    if (o.owner !== owner || inert(o) || silenced(o)) continue;
    const a = auraOf(o);
    if (a === undefined || a.cfg.side === 'enemy' || a.cfg.status !== undefined) continue;
    const radius = a.cfg.radius * reachScale(world, owner, a.cfg);
    if (sq2(pos, o.pos) <= radius * radius && joined(world, o, a.cfg)) return true;
  }
  return false;
}

/**
 * Whether a joined status node of `status` working on `owner`'s side reaches `pos` (2D): the sweep's reach test asked of a place instead of an object. The Tap asks it of a structure (solar.io, 2026-11-14:
 * buildings inside the Faraday field are safe from new Taps), which the field's own status, set on vehicles only, does not cover.
 */
export function statusAuraCovers(world: World, owner: PlayerIndex, status: string, pos: Vec3): boolean {
  for (const o of world.objectsWith('aura')) {
    if (inert(o) || silenced(o)) continue;
    const a = auraOf(o);
    if (a === undefined || a.cfg.status !== status || a.cfg.side === 'enemy' || o.owner !== owner) continue;
    if (sq2(pos, o.pos) <= a.cfg.radius * a.cfg.radius && joined(world, o, a.cfg)) return true;
  }
  return false;
}

/** Whether `obj` stands in its owner's Faraday field (FI-6b-6): it carries the `faraday` status (set on vehicles) or a joined field reaches its place (which covers structures too). */
export function inFaradayField(world: World, obj: SimObject): boolean {
  return hasStatus(obj.status, 'faraday') || statusAuraCovers(world, obj.owner, 'faraday', obj.pos);
}

export class AuraBody implements Component {
  readonly type = 'aura';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: AuraConfig, private readonly world: World) {}

  update(_ctx: UpdateContext): Sleep {
    if (gone(this.obj)) return SLEEP_FOREVER;
    sweepAura(this.world, auraKey(this.cfg));
    return AURA_SWEEP_TICKS;
  }

  onDie(_ctx: Ctx, _info: DeathInfo): void {
    sweepAura(this.world, auraKey(this.cfg));
  }

  /** A disabled node's own update is skipped, so nothing would clear what it set: sweep on the edge, both ways. */
  onDisabledEdge(_ctx: Ctx, _becomingDisabled: boolean): void {
    sweepAura(this.world, auraKey(this.cfg));
  }

  writeHash(_h: HashWriter): void { /* stateless: the network and the flags are read from the world on each sweep */ }
}

export const auraFactory: ComponentFactory = {
  type: 'aura',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new AuraBody(moduleKey(obj, ctx, 'aura'), obj, config as AuraConfig, ctx.world);
  },
};

export const auraFactories: readonly ComponentFactory[] = [auraFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). It holds no state of its own.
persistClasses(AuraBody);
