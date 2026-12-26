// Faithful stand-ins for the WP-B (`Locomotion`) and WP-C (`Combat`, bodies, weapons, turrets) contracts, used to
// prove the WP-A AI against the contracts before the real code is merged (the plan's proof on real B and C code
// happens at integration). "Faithful" means they honour the contract surface the AI relies on:
//   - locomotion: goal states idle/moving/arrived, arrival tolerance, straight-line movement with a turn-rate limit,
//     heading-error slowdown, Z behaviour (surfaceRelativeHeight vs absoluteHeight), `moving` model condition;
//   - weapons: boundary-to-boundary 2D range (plan 3.5), delay in [min, max] ticks from the logic RNG, clip and
//     reload, instant or flight-time-delayed damage, `weaponFired` events;
//   - bodies: armour multiplier then health, death through `world.kill`, destruction at end of tick;
//   - combat service: targeting by (distance^2, id) over the partition, pending delayed damage in the state hash.
// Nothing here is shipped: it lives under tests/ and is imported by tests and by the CLI for `fixture:` rulesets.

import type {
  BodySlot, Combat, Component, ComponentFactory, DamageInfo, DamageState, HashWriter, Locomotion, LocomotionGoal, LocomotionState,
  MapSource, ObjectId, SimObject, Target, Terrain, TurretsSlot, Vec2, Vec3, WeaponSlot, WeaponsSlot, World,
} from '../../src';
import { WEAPON_SLOTS } from '../../src';
import { cos, sin } from '../../src/math/dmath';
import { angleDiff, turnToward, yawTo } from '../../src/math/angles';
import { setCondition, hasStatus } from '../../src/core/status';
import { distanceSquared } from '../../src/spatial/distance';
import { withState } from '../../src/persist/registry';

// ---------------------------------------------------------------------------------------------------------
// Terrain

/** Nearest-sample height lookup, enough for ridge crossing tests. */
export function fakeTerrain(map: MapSource): Terrain {
  const at = (x: number, y: number): number => {
    const i = Math.min(map.samples.x - 1, Math.max(0, Math.round(x / 10)));
    const j = Math.min(map.samples.y - 1, Math.max(0, Math.round(y / 10)));
    return map.height(i, j);
  };
  return { heightAt: at, normalAt: () => ({ x: 0, y: 0, z: 1 }), isUnderWater: () => false };
}

// ---------------------------------------------------------------------------------------------------------
// Bodies

function damageStateOf(world: World, health: number, max: number): DamageState {
  if (health <= 0) return 'rubble';
  const f = health / max;
  if (f <= world.gameData.unitReallyDamagedThreshold) return 'reallyDamaged';
  if (f <= world.gameData.unitDamagedThreshold) return 'damaged';
  return 'pristine';
}

export const fakeBodyFactory: ComponentFactory = {
  type: 'body.active',
  phase: 'normal',
  status: 'partial',
  create(obj, config, ctx): Component {
    const cfg = config as { maxHealth?: number; initialHealth?: number };
    const world = ctx.world;
    const max = cfg.maxHealth ?? 100;
    const body: BodySlot = {
      health: cfg.initialHealth ?? max,
      maxHealth: max,
      damageState: () => damageStateOf(world, body.health, body.maxHealth),
      attemptDamage(info: DamageInfo): void {
        if (hasStatus(obj.status, 'dying') || hasStatus(obj.status, 'destroyed')) return;
        const armor = obj.template.armorSets?.[0]?.armor ?? null;
        const mult = info.damageType === 'unresistable' ? 1 : armor === null ? 1 : (world.content.armors?.get(armor)?.multiplier[info.damageType] ?? 1);
        const amount = info.amount * mult;
        const before = body.damageState();
        body.health = Math.max(0, body.health - amount);
        world.emit({ type: 'damaged', victim: obj.id, source: info.source, amount, damageType: info.damageType });
        world.notifyDamage(obj, info);
        const after = body.damageState();
        if (after !== before) world.notifyDamageState(obj, before, after);
        if (body.health <= 0) world.kill(obj.id, { damage: info, killer: info.source });
      },
      kill(source = null): void {
        body.attemptDamage({ source, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: body.health, weapon: null });
      },
      heal(amount: number): void {
        body.health = Math.min(body.maxHealth, body.health + amount);
      },
    };
    obj.slots.body = body;
    return {
      type: 'body.active',
      key: 'body',
      onDie: (c) => c.world.destroy(c.self.id), // destruction at once (death.destroy)
      writeHash: (h) => h.f64(body.health),
    };
  },
};

// ---------------------------------------------------------------------------------------------------------
// Locomotion (and physics, which the AI never calls but objects carry)

export const FAKE_AIM_SLOWDOWN = Math.PI / 4;

export const fakeLocomotionFactory: ComponentFactory = {
  type: 'physics',
  phase: 'physics',
  status: 'partial',
  create(obj, _config, ctx): Component {
    const world = ctx.world;
    const def = (() => {
      const ref = obj.template.locomotorSets?.find((s) => s.set === 'normal')?.refs[0];
      return ref === undefined ? undefined : world.content.locomotors?.get(ref);
    })();
    const speed = def?.speed ?? 3;
    const turn = def?.turnRate ?? 0.2;
    const st = {
      goal: null as LocomotionGoal | null,
      state: 'idle' as LocomotionState,
      faceYaw: null as number | null,
      steps: 0,
    };
    const velocity: Vec3 = { x: 0, y: 0, z: 0 };

    const loco: Locomotion = {
      setGoal(g: LocomotionGoal): void {
        st.goal = { ...g, pos: { ...g.pos } };
        st.state = 'moving';
      },
      clearGoal(): void {
        st.goal = null;
        st.state = 'idle';
        setCondition(obj.conditions, 'moving', false);
      },
      state: () => st.state,
      faceTowards(yaw: number): void {
        st.faceYaw = yaw;
      },
      path: () => (st.goal === null ? [] : [{ x: obj.pos.x, y: obj.pos.y, z: obj.pos.z }, { x: st.goal.pos.x, y: st.goal.pos.y, z: obj.pos.z }]),
    };
    obj.slots.locomotion = loco;
    obj.slots.physics = {
      velocity,
      mass: 1,
      isAirborne: () => obj.layer === 'air',
      applyForce: () => {},
      scrub: () => {
        velocity.x = 0;
        velocity.y = 0;
        velocity.z = 0;
      },
    };

    const settleZ = (): void => {
      const terrain = world.services.terrain.heightAt(obj.pos.x, obj.pos.y);
      const z = def?.zAxis ?? 'noZMotiveForce';
      if (z === 'surfaceRelativeHeight') obj.pos.z = terrain + (def?.preferredHeight ?? 0);
      else if (z === 'absoluteHeight') obj.pos.z = def?.preferredHeight ?? 0;
      else if (obj.layer === 'ground') obj.pos.z = terrain;
    };

    return withState({
      type: 'physics',
      key: 'loco',
      update(): number {
        st.steps++;
        let moving = false;
        if (st.goal !== null && st.state !== 'arrived') {
          const dx = st.goal.pos.x - obj.pos.x;
          const dy = st.goal.pos.y - obj.pos.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= st.goal.arriveWithin) {
            st.state = 'arrived';
          } else {
            const want = yawTo(obj.pos.x, obj.pos.y, st.goal.pos.x, st.goal.pos.y);
            obj.yaw = turnToward(obj.yaw, want, turn);
            const err = Math.abs(angleDiff(obj.yaw, want));
            const factor = Math.max(0, 1 - err / FAKE_AIM_SLOWDOWN);
            const cap = st.goal.desiredSpeed === undefined ? speed : Math.min(speed, st.goal.desiredSpeed);
            const step = Math.min(cap * factor, dist);
            if (step > 0) {
              obj.pos.x += cos(obj.yaw) * step;
              obj.pos.y += sin(obj.yaw) * step;
              moving = true;
            }
          }
        } else if (st.faceYaw !== null) {
          obj.yaw = turnToward(obj.yaw, st.faceYaw, turn);
          if (obj.yaw === st.faceYaw) st.faceYaw = null;
        }
        st.faceYaw = st.goal === null ? st.faceYaw : null;
        setCondition(obj.conditions, 'moving', moving);
        settleZ();
        return 1;
      },
      writeHash(h: HashWriter): void {
        h.u8(['idle', 'waitingForPath', 'moving', 'arrived', 'blocked', 'unreachable'].indexOf(st.state));
        h.bool(st.goal !== null);
        if (st.goal !== null) {
          h.f64(st.goal.pos.x);
          h.f64(st.goal.pos.y);
          h.f64(st.goal.arriveWithin);
        }
        h.f64(st.faceYaw ?? 99);
        h.u32(st.steps);
      },
    }, st);
  },
};

// ---------------------------------------------------------------------------------------------------------
// Combat service: targeting and delayed damage

interface PendingDamage { due: number; victim: ObjectId; info: DamageInfo }

export interface FakeEngine {
  readonly combat: Combat;
  /** Late binding: the combat service needs the world's partition, which exists only after the world. */
  bind(world: World): void;
  schedule(due: number, victim: ObjectId, info: DamageInfo): void;
}

export function makeFakeCombat(): FakeEngine {
  const mem = {
    world: null as World | null,
    pending: [] as PendingDamage[],
  };
  const w = (): World => {
    if (mem.world === null) throw new Error('fake combat used before bind()');
    return mem.world;
  };
  const combat: Combat = {
    targeting: {
      findRanked(obj: SimObject, range: number, query): SimObject | null {
        return combat.targeting.find(obj, range, query);
      },
      find(obj: SimObject, range: number, query): SimObject | null {
        const weapons = obj.slots.weapons;
        if (weapons === undefined) return null;
        return w().services.partition.closest(
          { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z },
          range,
          'boundingCircle2d',
          (o) =>
            o.id !== obj.id &&
            w().relationship(obj.owner, o.owner) === 'enemies' &&
            !hasStatus(o.status, 'dying') &&
            !hasStatus(o.status, 'destroyed') &&
            weapons.chooseFor({ kind: 'object', id: o.id }) !== null &&
            (query?.filter === undefined || query.filter(o)),
        );
      },
    },
    step(): void {
      const now = w().tick;
      const due = mem.pending.filter((p) => p.due <= now);
      if (due.length === 0) return;
      for (const p of due) mem.pending.splice(mem.pending.indexOf(p), 1);
      due.sort((a, b) => a.due - b.due || a.victim - b.victim);
      for (const p of due) w().damage(p.victim, p.info);
    },
    transferAttackers: () => 0,
    writeHash(h: HashWriter): void {
      h.u32(mem.pending.length);
      for (const p of mem.pending) {
        h.u32(p.due);
        h.u32(p.victim);
        h.f64(p.info.amount);
      }
    },
  };
  return withState({
    combat,
    bind: (world_) => {
      mem.world = world_;
    },
    schedule: (due, victim, info) => void mem.pending.push({ due, victim, info }),
  }, mem);
}

// ---------------------------------------------------------------------------------------------------------
// Weapons and turrets

// persist: derived - the fake combat engine, reachable as services.combat
export function fakeWeaponsFactory(engine: FakeEngine): ComponentFactory {
  return {
    type: 'fixture.weapons',
    phase: 'normal',
    status: 'partial',
    create(obj, _config, ctx): Component {
      const world = ctx.world;
      const set = obj.template.weaponSets?.[0];
      const rec = {
        defs: new Map<WeaponSlot, NonNullable<ReturnType<NonNullable<typeof world.content.weapons>['get']>>>(),
        nextReady: { primary: 0, secondary: 0, tertiary: 0 } as Record<WeaponSlot, number>,
        clipLeft: undefined as unknown as Record<WeaponSlot, number>,
      };
      for (const w of set?.weapons ?? []) {
        const d = world.content.weapons?.get(w.ref);
        if (d !== undefined) rec.defs.set(w.slot, d);
      }
      rec.clipLeft = { primary: rec.defs.get('primary')?.clipSize ?? 0, secondary: rec.defs.get('secondary')?.clipSize ?? 0, tertiary: rec.defs.get('tertiary')?.clipSize ?? 0 };
      const targetObj = (t: Target): SimObject | undefined => (t.kind === 'object' ? world.get(t.id) : undefined);
      const rangeDist = (t: Target): number | null => {
        if (t.kind === 'position') return Math.sqrt(distanceSquared(obj.pos, obj.geometry, t.pos, null, 'boundingCircle2d'));
        const o = world.get(t.id);
        return o === undefined ? null : world.services.partition.distance(obj, o, 'boundingCircle2d');
      };
      const weapons: WeaponsSlot & { status(slot: WeaponSlot): string; preFire(): boolean } = withState({
        status: (slot) => (world.tick >= rec.nextReady[slot] ? 'ready' : 'betweenShots'),
        preFire: () => false,
        chooseFor(t: Target): WeaponSlot | null {
          const o = targetObj(t);
          if (t.kind === 'object' && o === undefined) return null;
          for (const slot of WEAPON_SLOTS) {
            const d = rec.defs.get(slot);
            if (d === undefined) continue;
            const airborne = o?.layer === 'air';
            if (airborne ? d.targets.some((x) => x.startsWith('airborne')) : d.targets.includes('ground')) return slot;
          }
          return null;
        },
        inRange(slot, t): boolean {
          const d = rec.defs.get(slot);
          const dist = rangeDist(t);
          return d !== undefined && dist !== null && dist <= d.range && dist >= d.minRange;
        },
        ready: (slot) => rec.defs.has(slot) && world.tick >= rec.nextReady[slot],
        fire(slot, t): boolean {
          const d = rec.defs.get(slot);
          if (d === undefined || world.tick < rec.nextReady[slot]) return false;
          const dist = rangeDist(t);
          if (dist === null) return false;
          const delay = world.rng.int(d.delayMinTicks, d.delayMaxTicks);
          if (d.clipSize > 0 && --rec.clipLeft[slot] <= 0) {
            rec.clipLeft[slot] = d.clipSize;
            rec.nextReady[slot] = world.tick + d.clipReloadTicks;
          } else {
            rec.nextReady[slot] = world.tick + Math.max(1, delay);
          }
          world.emit({ type: 'weaponFired', source: obj.id, slot, weapon: d.id, barrel: 0, target: t });
          if (t.kind === 'object') {
            const info: DamageInfo = { source: obj.id, sourcePlayer: obj.owner, damageType: d.damageType, deathType: d.deathType, amount: d.primaryDamage, weapon: d.id };
            const flight = Math.ceil(dist / d.projectileSpeed);
            if (flight < 1) world.damage(t.id, info);
            else engine.schedule(world.tick + flight, t.id, info);
          }
          return true;
        },
        maxRange: () => Math.max(0, ...[...rec.defs.values()].map((d) => d.range)),
        rangeOf: (slot) => rec.defs.get(slot)?.range ?? 0,
      }, rec);
      obj.slots.weapons = weapons;
      return {
        type: 'fixture.weapons',
        key: 'weapons',
        writeHash(h: HashWriter): void {
          for (const s of WEAPON_SLOTS) {
            h.f64(rec.nextReady[s]);
            h.u32(rec.clipLeft[s]);
          }
        },
      };
    },
  };
}

/** A one-turret stand-in: turns at `ratePerTick` toward the target and reports aligned within 0.02 rad. */
export function fakeTurretFactory(ratePerTick = 0.15): ComponentFactory {
  return {
    type: 'fixture.turret',
    phase: 'normal',
    status: 'partial',
    create(obj, _config, ctx): Component {
      const world = ctx.world;
      const yaw: [number, number] = [0, 0];
      const pitch: [number, number] = [0, 0];
      const turrets: TurretsSlot & { controls(): boolean; aimFor(slot: WeaponSlot, t: Target): boolean } = {
        controls: () => true,
        aimFor: (_slot, t) => turrets.aim(t),
        yaw,
        pitch,
        aim(t: Target): boolean {
          const p: Vec2 | null = t.kind === 'position' ? t.pos : (world.get(t.id)?.pos ?? null);
          if (p === null) return false;
          const want = angleDiff(obj.yaw, yawTo(obj.pos.x, obj.pos.y, p.x, p.y));
          yaw[0] = turnToward(yaw[0], want, ratePerTick);
          return Math.abs(angleDiff(yaw[0], want)) <= 0.02;
        },
      };
      obj.slots.turrets = turrets;
      return { type: 'fixture.turret', key: 'turret', writeHash: (h) => h.f64(yaw[0]) };
    },
  };
}

/** Everything a world needs to run the AI against these stand-ins. */
export function fakeParts(map: MapSource) {
  const engine = makeFakeCombat();
  return {
    engine,
    factories: [fakeBodyFactory, fakeLocomotionFactory, fakeWeaponsFactory(engine)] as ComponentFactory[],
    services: { combat: engine.combat, terrain: fakeTerrain(map) },
  };
}
