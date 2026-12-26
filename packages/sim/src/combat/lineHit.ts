// Owner: 2050 (FI-6a-4, docs/components/pierce-chain.md). `pierce` and `chain`: a shooter whose shot goes on to more victims after the primary hit.
//
//   pierce  the Needle's rail and the Rail Battery's round: past the victim the shot runs on in a straight line (the shooter-to-victim direction) for `length`, and every enemy of the matching
//           kinds whose centre is within `width / 2` (plus its own radius) of that line takes the same damage. `count` is the total number of victims, the primary one included.
//   chain   the Lumen's beam: from the object it hit, the beam jumps to the nearest enemy aircraft within `radius` of the last one hit, never to one it already hit, up to `count` victims in all,
//           and each hit does `1 - falloff * (links so far)` of the damage (100, 75, 50 percent for a falloff of 0.25).
//
// Both are components on the SHOOTER and apply to every health-damage shot it fires; they live in the damage path (`dealWeaponDamage`, combat/radiusDamage.ts), which asks only in a world where some
// object carries one of them (`lineHitActive`), so a Zero Hour ruleset (it registers neither factory, parts/u2050.ts) pays for nothing and changes nothing. No state, no random draw: the victims are
// ordered by distance along the line (or from the last hit) and then by object id, and distances are compared squared.

import type { ChainConfig, PierceConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { isNonHealthDamage, makeDamageInfo } from './damage';
import { braceActive, braceBlocks } from './brace';
import type { DamageEvent } from './radiusDamage';
import { boundingCircleRadius } from './geom';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || (o.slots.body?.health ?? 0) <= 0;
const airborne = (o: SimObject): boolean => o.layer === 'air' || hasStatus(o.status, 'airborneTarget');

// persist: derived - the worlds that hold a piercing or chaining shooter, marked by each component's `onCreate` (a load runs it again on every rebuilt object)
const active = new WeakSet<World>();

class Pierce implements Component {
  readonly type = 'pierce';
  constructor(readonly key: string, readonly obj: SimObject, readonly cfg: PierceConfig, private readonly world: World) {}
  onCreate(_ctx: Ctx): void { active.add(this.world); }
  writeHash(_h: HashWriter): void { /* stateless: the line is read from the positions at the moment of the shot */ }
}

class Chain implements Component {
  readonly type = 'chain';
  constructor(readonly key: string, readonly obj: SimObject, readonly cfg: ChainConfig, private readonly world: World) {}
  onCreate(_ctx: Ctx): void { active.add(this.world); }
  writeHash(_h: HashWriter): void { /* stateless */ }
}

export const pierceFactory: ComponentFactory = {
  type: 'pierce',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component { return new Pierce(moduleKey(obj, ctx, 'pierce'), obj, config as PierceConfig, ctx.world); },
};

export const chainFactory: ComponentFactory = {
  type: 'chain',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component { return new Chain(moduleKey(obj, ctx, 'chain'), obj, config as ChainConfig, ctx.world); },
};

/** True when some object of this world carries `pierce` or `chain`. */
export function lineHitActive(world: World): boolean {
  return active.has(world);
}

/**
 * Runs after a weapon's own damage: the shot goes on through `pierce` victims, or jumps along `chain` victims. Only a direct shot at an object does either (a ground shot has no victim), and only
 * damage that hurts health (subdual, status, kill-garrisoned and the like are one-target effects).
 */
export function lineHitAfter(world: World, ev: DamageEvent, primary: SimObject | undefined): void {
  if (primary === undefined || ev.sourceId === null) return;
  if (isNonHealthDamage(ev.weapon.damageType) || ev.weapon.damageType === 'killGarrisoned') return;
  const source = world.get(ev.sourceId);
  if (source === undefined) return;
  const pierce = source.components.find((c): c is Pierce => c instanceof Pierce);
  const chain = source.components.find((c): c is Chain => c instanceof Chain);
  if (pierce !== undefined) pierceThrough(world, ev, source, primary, pierce.cfg);
  if (chain !== undefined && airborne(primary)) chainOn(world, ev, source, primary, chain.cfg);
}

function hit(world: World, ev: DamageEvent, victim: SimObject, amount: number): void {
  // a braced victim stops the shot that reaches it from its front (docs/components/brace-aegis.md)
  if (braceActive(world) && braceBlocks(world, ev.weapon, ev.bonus, ev.sourceId === null ? undefined : world.get(ev.sourceId), victim)) return;
  world.damage(victim.id, makeDamageInfo({
    source: ev.sourceId, sourcePlayer: ev.sourcePlayer, damageType: ev.weapon.damageType, deathType: ev.weapon.deathType, amount, weapon: ev.weapon.id,
  }));
}

function enemyOf(world: World, ev: DamageEvent, o: SimObject): boolean {
  return ev.sourcePlayer !== null && world.relationship(o.owner, ev.sourcePlayer) === 'enemies';
}

function pierceThrough(world: World, ev: DamageEvent, source: SimObject, primary: SimObject, cfg: PierceConfig): void {
  const dx = primary.pos.x - source.pos.x;
  const dy = primary.pos.y - source.pos.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len === 0 || cfg.count <= 1) return;
  const ux = dx / len;
  const uy = dy / len;
  const amount = ev.weapon.primaryDamage * ev.bonus.damage;
  const mid = { x: primary.pos.x + ux * (cfg.length / 2), y: primary.pos.y + uy * (cfg.length / 2), z: primary.pos.z };
  // reach of the sweep: half the line, plus the widest an object can stand off it (its own radius is added below, so take a generous bound)
  const found: { o: SimObject; t: number }[] = [];
  for (const o of world.services.partition.inRange(mid, cfg.length / 2 + cfg.width / 2 + 40, 'boundingCircle2d')) {
    if (o === primary || o === source || gone(o) || airborne(o) || !enemyOf(world, ev, o)) continue;
    if (!cfg.kinds.some((k) => o.template.kinds.includes(k))) continue;
    const rx = o.pos.x - primary.pos.x;
    const ry = o.pos.y - primary.pos.y;
    const t = rx * ux + ry * uy; // along the line, from the victim
    if (t < 0 || t > cfg.length) continue;
    const lateral = Math.abs(rx * uy - ry * ux);
    if (lateral > cfg.width / 2 + boundingCircleRadius(o.geometry)) continue;
    found.push({ o, t });
  }
  found.sort((a, b) => a.t - b.t || a.o.id - b.o.id);
  for (const f of found.slice(0, cfg.count - 1)) hit(world, ev, f.o, amount);
}

function chainOn(world: World, ev: DamageEvent, source: SimObject, primary: SimObject, cfg: ChainConfig): void {
  const done = new Set<number>([primary.id]);
  let last = primary;
  for (let link = 1; link < cfg.count; link++) {
    let best: SimObject | undefined;
    let bestD = 0;
    for (const o of world.services.partition.inRange(last.pos, cfg.radius, 'boundingSphere3d')) {
      if (done.has(o.id) || o === source || gone(o) || !airborne(o) || !enemyOf(world, ev, o)) continue;
      const d = (o.pos.x - last.pos.x) * (o.pos.x - last.pos.x) + (o.pos.y - last.pos.y) * (o.pos.y - last.pos.y) + (o.pos.z - last.pos.z) * (o.pos.z - last.pos.z);
      if (d > cfg.radius * cfg.radius) continue;
      if (best === undefined || d < bestD || (d === bestD && o.id < best.id)) { best = o; bestD = d; }
    }
    if (best === undefined) return;
    const share = 1 - cfg.falloff * link;
    if (share <= 0) return;
    hit(world, ev, best, ev.weapon.primaryDamage * ev.bonus.damage * share);
    done.add(best.id);
    last = best;
  }
}

export const lineHitFactories: readonly ComponentFactory[] = [pierceFactory, chainFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts). Neither component has state of its own; a load runs `onCreate` again, which marks the rebuilt world.
persistClasses(Pierce, Chain);
