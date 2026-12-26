// Containers (plan 6.10; docs/components/contain.md; OpenContain.cpp, TransportContain.cpp, AIStates.cpp AIEnterState / AIExitState).
// Numbers typed by hand from the fixture (tests/fixtures/baseC.ts): a Truck holds 3 slots of infantry, exits one rider per 100 ms
// (3 ticks) along a path from (20, 0) to (60, 0) in its own frame, and its door stays open 100 ms.
import { describe, expect, it } from 'vitest';
import type { AiBehaviour, OpenContainSlot, SimEvent, SimObject } from '../../src';
import { hasCondition, hasStatus } from '../../src';
import { chinookFlight } from '../../src/supply/chinook';
import { makeCWorld } from '../fixtures/baseC';
import type { CWorld } from '../fixtures/baseC';

const slot = (o: SimObject): OpenContainSlot => o.slots.contain as OpenContainSlot;
const held = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;
const kill = (w: CWorld, o: SimObject, deathType = 'normal'): void =>
  w.world.kill(o.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType, amount: 0, weapon: null }, killer: null });
const released = (events: readonly SimEvent[]): Extract<SimEvent, { type: 'released' }>[] => events.filter((e): e is Extract<SimEvent, { type: 'released' }> => e.type === 'released');

describe('who can ride (isValidContainerFor)', () => {
  it('slots: 3 riders fill a 3 slot truck, a 2 slot rider and a 1 slot rider fit, a second 2 slot rider does not (GEN-C-C1)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.Truck');
    expect([slot(truck).capacity(), slot(truck).used()]).toEqual([3, 0]);
    for (let i = 0; i < 3; i++) {
      const r = w.make('fx.C.Rider');
      expect(slot(truck).canContain(r)).toBe(true);
      expect(slot(truck).add(r)).toBe(true);
    }
    expect(slot(truck).used()).toBe(3);
    expect(slot(truck).canContain(w.make('fx.C.Rider'))).toBe(false);
    expect(slot(truck).add(w.make('fx.C.Rider'))).toBe(false);
    const t2 = w.make('fx.C.Truck');
    const heavy = w.make('fx.C.Heavy');
    expect(slot(t2).add(heavy)).toBe(true);
    expect(slot(t2).used()).toBe(2); // one passenger, two slots
    expect(slot(t2).canContain(w.make('fx.C.Heavy'))).toBe(false);
    expect(slot(t2).canContain(w.make('fx.C.Rider'))).toBe(true);
    expect(slot(t2).passengers()).toEqual([heavy.id]);
  });

  it('the kind lists: a vehicle is not infantry, and a unit with no transport slots cannot ride (GEN-C-C2)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.Truck');
    expect(slot(truck).canContain(w.make('fx.C.Jeep'))).toBe(false); // a vehicle that has a slot to give: only the kind list refuses it
    expect(slot(truck).canContain(w.make('fx.C.Truck'))).toBe(false); // and one that has none
    expect(slot(truck).canContain(w.make('fx.Ranger'))).toBe(false); // infantry, but transportSlots 0
    expect(slot(truck).canContain(w.make('fx.C.Rider'))).toBe(true);
  });

  it('a transport carries only its own units, and the relationship flags apply on top (GEN-C-C3)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.Truck', 1);
    expect(slot(truck).canContain(w.make('fx.C.Rider', 2))).toBe(false); // an enemy
    const strict = w.make('fx.C.NoAllies', 1);
    expect(slot(strict).canContain(w.make('fx.C.Rider', 1))).toBe(false); // AllowAlliesInside = No, and own units are allies
  });

  it('a dead rider, a rider already inside something and the container itself are refused', () => {
    const w = makeCWorld();
    const a = w.make('fx.C.Truck');
    const b = w.make('fx.C.Truck');
    const r = w.make('fx.C.Rider');
    slot(a).add(r);
    expect(slot(b).canContain(r)).toBe(false);
    expect(slot(b).canContain(b)).toBe(false);
    const dying = w.make('fx.C.Rider');
    kill(w, dying);
    expect(slot(b).canContain(dying)).toBe(false);
  });
});

describe('what being inside does', () => {
  it('the rider is held, leaves the partition, follows the container and the container shows the loaded condition (GEN-C-C4)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.Truck', 1, 400, 400);
    const r = w.make('fx.C.Rider', 1, 405, 400);
    expect(w.world.services.partition.inRange({ x: 405, y: 400, z: 0 }, 2, 'center2d').map((o) => o.id)).toContain(r.id);
    slot(truck).add(r);
    expect(r.containedBy).toBe(truck.id);
    expect(held(r)).toBe(true);
    expect(w.world.services.partition.inRange({ x: 400, y: 400, z: 0 }, 50, 'center2d').map((o) => o.id)).not.toContain(r.id);
    expect(hasCondition(truck.conditions, 'loaded')).toBe(true);
    truck.pos.x = 500;
    truck.pos.y = 450;
    w.run(1);
    expect([r.pos.x, r.pos.y]).toEqual([500, 450]);
    const events = w.world.step().events;
    expect(events.filter((e) => e.type === 'contained')).toEqual([]); // reported once, at the add
  });

  it('adding reports contained and removing reports released, and removal clears held and the loaded condition (GEN-C-C5)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.Truck');
    const r = w.make('fx.C.Rider');
    slot(truck).add(r);
    expect(w.world.step().events.filter((e) => e.type === 'contained')).toEqual([{ type: 'contained', tick: 0, container: truck.id, passenger: r.id }]);
    slot(truck).remove(r);
    expect(r.containedBy).toBeNull();
    expect(held(r)).toBe(false);
    expect(hasCondition(truck.conditions, 'loaded')).toBe(false);
    expect(w.world.services.partition.inRange(truck.pos, 5, 'center2d').map((o) => o.id)).toContain(r.id);
    expect(released(w.world.step().events).map((e) => e.passenger)).toEqual([r.id]);
  });

  it('remove(rider, exitPos) puts the rider at that point', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.Truck', 1, 400, 400);
    const r = w.make('fx.C.Rider');
    slot(truck).add(r);
    slot(truck).remove(r, { x: 450, y: 380 });
    expect([r.pos.x, r.pos.y]).toEqual([450, 380]);
  });

  it('exit delay: after a rider leaves, the container is busy for exactly ExitDelay (3 ticks) (GEN-C-C6)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.Truck');
    const r = w.make('fx.C.Rider');
    slot(truck).add(r);
    expect(slot(truck).isExitBusy()).toBe(false);
    slot(truck).remove(r);
    expect(slot(truck).isExitBusy()).toBe(true);
    w.run(2);
    expect(slot(truck).isExitBusy()).toBe(true);
    w.run(1);
    expect(slot(truck).isExitBusy()).toBe(false);
  });

  it('a transport with HealthRegen%PerSec heals its riders: 30 percent per second of 100 HP is 1 HP per tick (GEN-C-C7)', () => {
    const w = makeCWorld();
    const medic = w.make('fx.C.Medic');
    const r = w.make('fx.C.Rider');
    r.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 60, weapon: null });
    slot(medic).add(r);
    w.run(10);
    expect(r.slots.body!.health).toBeCloseTo(50, 6);
    w.run(100);
    expect(r.slots.body!.health).toBe(100);
  });

  it('InitialPayload: three riders of the truck owner are inside once it is complete (GEN-C-C8)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.TruckFull', 2);
    const ids = slot(truck).passengers();
    expect(ids).toHaveLength(3);
    for (const id of ids) {
      const o = w.world.get(id) as SimObject;
      expect([o.template.id, o.owner, o.containedBy]).toEqual(['fx.C.Rider', 2, truck.id]);
    }
    expect(slot(truck).used()).toBe(3);
  });
});

describe('evacuate and exit', () => {
  it('evacuate lets the riders out in ascending id order, 3 ticks apart (GEN-C-C9)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.TruckFull', 1, 400, 400);
    const ids = [...slot(truck).passengers()];
    w.world.step(); // let the riders settle
    w.world.enqueue({ type: 'evacuate', player: 1, objects: [truck.id] });
    const out: { tick: number; id: number }[] = [];
    for (let i = 0; i < 20; i++) {
      const r = w.world.step();
      for (const e of released(r.events)) out.push({ tick: r.tick, id: e.passenger });
    }
    expect(out.map((o) => o.id)).toEqual([...ids].sort((a, b) => a - b));
    expect(out).toHaveLength(3);
    expect((out[1] as { tick: number }).tick - (out[0] as { tick: number }).tick).toBe(3);
    expect((out[2] as { tick: number }).tick - (out[1] as { tick: number }).tick).toBe(3);
    expect(slot(truck).used()).toBe(0);
  });

  it('a rider comes out at the start of the exit path and walks to its end (GEN-C-C10)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.Truck', 1, 400, 400);
    const r = w.make('fx.C.Rider', 1, 400, 400);
    truck.yaw = Math.PI / 2; // the path (20, 0) -> (60, 0) in the truck frame points north
    slot(truck).add(r);
    w.world.step();
    w.world.enqueue({ type: 'exit', player: 1, objects: [truck.id], passenger: r.id });
    let outAt = 0;
    for (let i = 0; i < 5 && outAt === 0; i++) {
      const res = w.world.step();
      if (released(res.events).length > 0) outAt = res.tick;
    }
    expect(outAt).toBeGreaterThan(0);
    expect(r.pos.x).toBeCloseTo(400, 6); // start (20, 0) turned a quarter circle is (0, 20)
    expect(r.pos.y).toBeCloseTo(420, 6);
    expect(r.yaw).toBe(truck.yaw);
    expect(r.slots.ai?.stateName()).toBe('behaviour.followPath');
    w.run(120);
    expect(Math.abs(r.pos.x - 400)).toBeLessThan(3);
    expect(Math.abs(r.pos.y - 460)).toBeLessThan(5); // the end (60, 0) turned is (0, 60)
    expect(r.slots.ai?.stateName()).toBe('idle');
  });

  it('with two exit paths the riders take them in turn: 1, 2, 1 (GEN-C-C11)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.TwoLane', 1, 400, 400);
    const riders = [w.make('fx.C.Rider'), w.make('fx.C.Rider'), w.make('fx.C.Rider')];
    for (const r of riders) slot(truck).add(r);
    const starts: number[][] = [];
    for (const r of riders) {
      slot(truck).exitObjectViaDoor(r);
      starts.push([r.pos.x, r.pos.y]);
    }
    expect(starts).toEqual([[420, 400], [400, 420], [420, 400]]);
  });

  it('the exit door shows door1Opening, then door1Closing after DoorOpenTime (3 ticks)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.Truck');
    const r = w.make('fx.C.Rider');
    slot(truck).add(r);
    slot(truck).exitObjectViaDoor(r);
    expect([hasCondition(truck.conditions, 'door1Opening'), hasCondition(truck.conditions, 'door1Closing')]).toEqual([true, false]);
    w.run(3);
    expect([hasCondition(truck.conditions, 'door1Opening'), hasCondition(truck.conditions, 'door1Closing')]).toEqual([false, true]);
  });

  it('selling a container tells everyone to leave (onSold)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.TruckFull', 1);
    w.world.step();
    for (const c of truck.components) c.onSold?.({ tick: w.world.tick, world: w.world, self: truck });
    w.run(12);
    expect(slot(truck).used()).toBe(0);
  });

  it('the Chinook rule: a real Chinook (WP-B ai.chinook registers `land`) lands before its riders leave, and takes off after (GEN-C-C12)', () => {
    const w = makeCWorld();
    expect(w.world.aiBehaviour('land')).toBeDefined(); // registered by the supply package
    const heli = w.make('fx.C.Chinook', 1, 400, 400, 100);
    const riders = [w.make('fx.C.Rider', 1, 400, 400, 100), w.make('fx.C.Rider', 1, 400, 400, 100)];
    for (const r of riders) slot(heli).add(r);
    w.world.step();
    expect(chinookFlight(heli)).toBe('flying');
    w.world.enqueue({ type: 'evacuate', player: 1, objects: [heli.id] });
    let firstOut = 0;
    let heightAtFirst = Infinity;
    let sawLanding = false;
    for (let i = 0; i < 400 && firstOut === 0; i++) {
      const res = w.world.step();
      if (chinookFlight(heli) === 'landing') sawLanding = true;
      if (released(res.events).length > 0) {
        firstOut = res.tick;
        heightAtFirst = heli.pos.z;
      }
    }
    expect(sawLanding).toBe(true);
    expect(firstOut).toBeGreaterThan(20); // the descent from 100 takes time; nobody leaves in the air
    expect(heightAtFirst).toBeLessThan(2);
    expect(chinookFlight(heli)).toBe('landed');
    w.run(400);
    expect(slot(heli).used()).toBe(0);
    expect(chinookFlight(heli)).toBe('flying'); // nobody waits any more: it took off by itself
    expect(heli.pos.z).toBeGreaterThan(80);
  });

  it('a container that is not a Chinook lets its riders out in the air at once, even with a landing behaviour registered', () => {
    const w = makeCWorld();
    w.world.registerAiBehaviour('land', (): AiBehaviour => { throw new Error('a non-Chinook container must not ask for a landing'); });
    const heli = w.make('fx.C.Heli', 1, 400, 400, 100);
    slot(heli).add(w.make('fx.C.Rider', 1, 400, 400, 100));
    w.world.step();
    w.world.enqueue({ type: 'evacuate', player: 1, objects: [heli.id] });
    let out = 0;
    for (let i = 0; i < 20 && out === 0; i++) out = released(w.world.step().events).length;
    expect(out).toBe(1);
  });

  it('without a landing behaviour a flying container lets its riders out at once', () => {
    const w = makeCWorld();
    const heli = w.make('fx.C.Heli', 1, 400, 400, 100);
    const r = w.make('fx.C.Rider', 1, 400, 400, 100);
    slot(heli).add(r);
    w.world.step();
    w.world.enqueue({ type: 'evacuate', player: 1, objects: [heli.id] });
    w.run(3);
    expect(r.containedBy).toBeNull();
  });
});

describe('when the container dies', () => {
  it('DamagePercentToUnits 50 (percent): each rider takes half its max health as burned damage, then is put out beside the wreck (GEN-C-C13)', () => {
    const w = makeCWorld();
    const doomed = w.make('fx.C.Doomed', 1, 400, 400);
    const riders = [w.make('fx.C.Rider'), w.make('fx.C.Rider')];
    for (const r of riders) slot(doomed).add(r);
    kill(w, doomed);
    for (const r of riders) {
      expect(r.slots.body!.health).toBe(50);
      expect(r.containedBy).toBeNull();
      // scatter: a rider with AI starts at the wreck and is sent to a point between the bounding circle radius
      // (sqrt(15^2 + 10^2) = 18.03) and half as much again
      const goal = r.slots.ai!.goal();
      expect(goal.kind).toBe('move');
      const to = (goal as { to: { x: number; y: number } }).to;
      const d = Math.sqrt((to.x - 400) * (to.x - 400) + (to.y - 400) * (to.y - 400));
      expect(d).toBeGreaterThanOrEqual(18.027);
      expect(d).toBeLessThanOrEqual(27.042);
      expect([r.pos.x, r.pos.y]).toEqual([400, 400]);
    }
  });

  it('DamagePercentToUnits 100 (percent) kills every rider with the burned death type (GEN-C-C14)', () => {
    const w = makeCWorld();
    const bomb = w.make('fx.C.Bomb', 1, 400, 400);
    const riders = [w.make('fx.C.Rider'), w.make('fx.C.Rider')];
    for (const r of riders) slot(bomb).add(r);
    kill(w, bomb);
    const events = w.world.step().events;
    expect(riders.every((r) => hasStatus(r.status, 'dying'))).toBe(true);
    const deaths = events.filter((e): e is Extract<SimEvent, { type: 'objectDied' }> => e.type === 'objectDied' && e.victim !== bomb.id);
    expect(deaths).toHaveLength(2);
    expect(deaths.every((e) => e.deathType === 'burned')).toBe(true);
  });

  it('a container with no damage setting puts its riders out whole', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.Truck', 1, 400, 400);
    const r = w.make('fx.C.Rider');
    slot(truck).add(r);
    kill(w, truck);
    expect([r.containedBy, r.slots.body!.health]).toEqual([null, 100]);
    expect(held(r)).toBe(false);
  });
});

describe('firing from inside (GEN-C-C15)', () => {
  const fire = (template: string): number => {
    const w = makeCWorld();
    const car = w.make(template, 1, 400, 400);
    const r = w.make('fx.C.Rider', 1, 400, 400);
    slot(car).add(r);
    w.make('fx.C.Truck', 2, 450, 400); // an enemy in range 100 of the rifle
    let shots = 0;
    for (let i = 0; i < 60; i++) shots += w.world.step().events.filter((e) => e.type === 'weaponFired' && e.source === r.id).length;
    return shots;
  };

  it('a rider fires from a gunship and holds fire in a truck', () => {
    expect(fire('fx.C.Gunship')).toBeGreaterThanOrEqual(2); // rifle: one shot per 15 ticks once it has spotted the enemy
    expect(fire('fx.C.Truck')).toBe(0);
  });

  it('chooseFor answers per container, and setPassengersAllowedToFire (the upgrade) flips it', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.Truck', 1, 400, 400);
    const r = w.make('fx.C.Rider', 1, 400, 400);
    const enemy = w.make('fx.C.Truck', 2, 450, 400);
    slot(truck).add(r);
    expect(r.slots.weapons?.chooseFor({ kind: 'object', id: enemy.id })).toBeNull();
    slot(truck).setPassengersAllowedToFire(true);
    expect(slot(truck).passengersAllowedToFire()).toBe(true);
    expect(r.slots.weapons?.chooseFor({ kind: 'object', id: enemy.id })).toBe('primary');
    slot(truck).remove(r);
    slot(truck).setPassengersAllowedToFire(false);
    expect(r.slots.weapons?.chooseFor({ kind: 'object', id: enemy.id })).toBe('primary'); // outside, it fires as ever
  });
});

describe('the seams with WP-A', () => {
  it('upgrade.passengersFire (WP-A) turns the real container\'s passenger fire on: the rider can fire after the object upgrade (M5 seam)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.TruckUp', 1, 400, 400);
    const r = w.make('fx.C.Rider', 1, 400, 400);
    const enemy = w.make('fx.C.Truck', 2, 450, 400);
    slot(truck).add(r);
    expect(slot(truck).passengersAllowedToFire()).toBe(false);
    expect(r.slots.weapons?.chooseFor({ kind: 'object', id: enemy.id })).toBeNull();
    w.world.giveObjectUpgrade(truck, 'fx.C.UpFire');
    expect(slot(truck).passengersAllowedToFire()).toBe(true);
    expect(r.slots.weapons?.chooseFor({ kind: 'object', id: enemy.id })).toBe('primary');
  });

  it('evacuate and exit are WP-A\'s handlers, gated by buttonStatus: an empty container is rejected invalidTarget, not silently accepted (decision M5-D1)', () => {
    const w = makeCWorld();
    const empty = w.make('fx.C.Truck', 1, 400, 400);
    const stranger = w.make('fx.C.Rider', 1, 500, 400);
    w.world.enqueue({ type: 'evacuate', player: 1, objects: [empty.id] });
    w.world.enqueue({ type: 'exit', player: 1, objects: [empty.id], passenger: stranger.id });
    const events = w.world.step().events.filter((e) => e.type === 'commandRejected');
    expect(events.map((e) => (e as { reason: string }).reason)).toEqual(['invalidTarget', 'invalidTarget']);
  });
});

describe('the enter command (AIEnterState)', () => {
  it('a rider walks to the container, the collision loads it, and it stops asking to enter (GEN-C-C16)', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.Truck', 1, 400, 400);
    const r = w.make('fx.C.Rider', 1, 300, 400);
    w.world.enqueue({ type: 'enter', player: 1, objects: [r.id], target: truck.id });
    w.world.step();
    expect(r.slots.ai?.stateName()).toBe('behaviour.enter');
    expect(slot(truck).hasObjectsWaiting()).toBe(true);
    let at = 0;
    for (let i = 0; i < 400 && at === 0; i++) {
      const res = w.world.step();
      if (res.events.some((e) => e.type === 'contained')) at = res.tick;
    }
    expect(at).toBeGreaterThan(30); // 100 units at 1 unit per tick takes a while
    expect(at).toBeLessThan(400);
    expect(r.containedBy).toBe(truck.id);
    w.run(2);
    expect(slot(truck).hasObjectsWaiting()).toBe(false);
    expect(r.slots.ai?.stateName()).toBe('idle');
  });

  it('a full container, an enemy container and a non-container refuse at once and the rider stays idle outside', () => {
    const w = makeCWorld();
    const full = w.make('fx.C.TruckFull', 1, 400, 400);
    const enemyTruck = w.make('fx.C.Truck', 2, 600, 400);
    const r = w.make('fx.C.Rider', 1, 300, 400);
    for (const target of [full, enemyTruck, w.make('fx.C.Rider', 1, 350, 350)]) {
      w.world.enqueue({ type: 'enter', player: 1, objects: [r.id], target: target.id });
      w.run(2);
      expect(r.slots.ai?.stateName()).toBe('idle');
      expect(r.containedBy).toBeNull();
    }
    expect(slot(full).used()).toBe(3);
  });

  it('units of one player are loaded in the order they arrive until the container is full; the last stays out', () => {
    const w = makeCWorld();
    const truck = w.make('fx.C.Truck', 1, 400, 400);
    const riders = [350, 340, 330, 320].map((x) => w.make('fx.C.Rider', 1, x, 400));
    w.world.enqueue({ type: 'enter', player: 1, objects: riders.map((r) => r.id), target: truck.id });
    w.run(300);
    expect(riders.filter((r) => r.containedBy === truck.id)).toHaveLength(3);
    expect(slot(truck).used()).toBe(3);
    expect(riders[3]?.containedBy).toBeNull(); // the farthest one arrives last, to a full truck
  });
});
