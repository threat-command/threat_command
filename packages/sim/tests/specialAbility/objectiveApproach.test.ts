// The walk an infantry capture makes to a 2050 target (docs/components/special-ability.md, docs/components/objective.md):
// a target it cannot reach must not hold the unit for ever, a player order must still release an active walk, and a
// healthy capture - objective or not - must keep working. Only `infantryCaptureBuilding` against a structure carrying the
// real `objective` component uses the safe stand point; every 2050 infantry capture, the Depot runs included, releases a
// walk whose stand point no route reaches.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { cliffWall } from '../../src/map/synthetic';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const WARDEN_CAPTURE = 'u2050.Ability_WardenCapture';
/** The capture power's 6 s reload; a Warden made at tick 0 can press at 180. */
const READY = 190;

const ended = (events: readonly SimEvent[]): SimEvent[] => events.filter((e) => e.type === 'specialAbilityEnded');

interface AbilityFields { active?: boolean; approaching?: boolean; captureApproach?: string; watchArmed?: boolean; watchSince?: number }
const abilityOf = (u: SimObject): AbilityFields | undefined =>
  u.components.find((c) => c.type === 'specialAbility') as AbilityFields | undefined;

const ready = (w: U2050World, unit: SimObject): boolean =>
  w.world.powers.slotsOf(unit).find((s) => s.def.id === WARDEN_CAPTURE)?.isReady() ?? false;

/** A flat map with a solar tower behind a sealed north-south cliff wall: no ground route to any stand point in range. */
function walledWorld(): U2050World {
  return u2050World(3, undefined, 100, undefined, undefined, () => cliffWall({ cells: [100, 100], height: 30, x: 300, gapFrom: -20, gapTo: -10 }));
}

/** The flat world of the Depot runs; the Depot itself is player 0 (neutral), the ordinary capture's neutral target. */
function depotWorld(): U2050World {
  return u2050World(3);
}

/** A Depot east of the sealed wall: an ordinary (non-objective) 2050 infantry capture with no ground route. */
function blockedDepotWorld(fresh = false): { w: U2050World; depot: SimObject; unit: SimObject } {
  const w = walledWorld();
  const depot = w.make('u2050.Depot', 0, 700, 500);
  const unit = w.make('u2050.Warden', 1, 100, 500);
  if (!fresh) w.run(READY);
  return { w, depot, unit };
}

/** A Solar Tower beyond one 60-unit cliff gap: the stock radial walk starts healthy and can be cut off later. */
function gappedObjectiveWorld(): { w: U2050World; tower: SimObject; unit: SimObject } {
  const w = u2050World(3, undefined, 100, undefined, undefined, () => cliffWall({ cells: [100, 100], height: 30, x: 300, gapFrom: 470, gapTo: 530 }));
  const tower = w.make('u2050.obj.SolarTower', 0, 700, 500);
  const unit = w.make('u2050.Warden', 1, 100, 500);
  w.run(READY);
  return { w, tower, unit };
}

/** The parent's repro: a 40-unit gap in the sealed wall, open ground on both sides when no unit stands in it. */
function narrowGapWorld(): U2050World {
  return u2050World(3, undefined, 100, undefined, undefined, () => cliffWall({ cells: [100, 100], height: 30, x: 300, gapFrom: 480, gapTo: 520 }));
}

/** The stock radial walk through the 40-unit gap, with a disabled Mason put in the gap at tick 202, in its way. */
function obstructedWalk(): { w: U2050World; tower: SimObject; unit: SimObject; mason: SimObject } {
  const w = narrowGapWorld();
  const tower = w.make('u2050.obj.SolarTower', 0, 700, 500);
  const unit = w.make('u2050.Warden', 1, 100, 500);
  w.run(READY);
  w.world.enqueue({ type: 'specialPower', player: 1, objects: [unit.id], power: WARDEN_CAPTURE, target: tower.id });
  expect(w.run(12).filter((e) => e.type === 'commandRejected'), 'the capture order is accepted').toEqual([]);
  expect(abilityOf(unit)?.captureApproach, 'the open 40-unit gap accepts the stock radial walk').toBe('radial');
  const mason = w.make('u2050.Mason', 1, 300, 500);
  w.world.setDisabled(mason, 'paralyzed', true);
  return { w, tower, unit, mason };
}

/** The parent's repro: the Mason is removed with a real `debug.kill` at tick 422, leaving the static route open. */
function killGapMason(w: U2050World, mason: SimObject): void {
  if (w.world.tick < 422) w.run(422 - w.world.tick);
  expect(w.world.tick, 'the obstruction is removed at the repro tick').toBe(422);
  w.world.enqueue({ type: 'debug.kill', player: 1, objects: [mason.id] });
  w.run(1);
}

/** A fresh world with the repro's tower, Warden and Mason; a restore drops these and rebuilds the checkpoint's objects. */
function freshGapWorld(): U2050World {
  const w = narrowGapWorld();
  w.make('u2050.obj.SolarTower', 0, 700, 500);
  w.make('u2050.Warden', 1, 100, 500);
  w.make('u2050.Mason', 1, 300, 500);
  return w;
}

describe('the approach to a 2050 objective', () => {
  it('a target the unit cannot reach does not hold it: the capture ends once, taking nothing and starting no recharge', () => {
    const w = walledWorld();
    const tower = w.make('u2050.obj.SolarTower', 0, 700, 500);
    const unit = w.make('u2050.Warden', 1, 100, 500);
    w.run(READY);
    const events: SimEvent[] = [];
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [unit.id], power: WARDEN_CAPTURE, target: tower.id });
    for (let i = 0; i < 600; i++) events.push(...w.run(1));
    const ends = ended(events);
    expect(ends.length, 'the ability ends, exactly once').toBe(1);
    expect(ends[0]).toMatchObject({ type: 'specialAbilityEnded', player: 1, power: WARDEN_CAPTURE, source: unit.id });
    expect(events.filter((e) => e.type === 'ownerChanged'), 'nothing changes hands').toEqual([]);
    expect(tower.owner, 'the tower stays unheld').toBe(0);
    expect(Math.hypot(unit.pos.x - 100, unit.pos.y - 500), 'the unit stays where it was').toBeLessThan(1);
    expect(unit.slots.ai?.isIdle(), 'the unit is idle again').toBe(true);
    const slot = w.world.powers.slotsOf(unit).find((s) => s.def.id === WARDEN_CAPTURE);
    expect(slot?.isReady(), 'the uncompleted approach does not start the power\'s recharge').toBe(true);
  });

  it('a direct player Move during a proven active walk releases the capture and moves the unit (an ordinary Depot)', () => {
    const w = depotWorld();
    const depot = w.make('u2050.Depot', 0, 800, 800);
    const unit = w.make('u2050.Warden', 1, 700, 800);
    w.run(READY);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [unit.id], power: WARDEN_CAPTURE, target: depot.id });
    let moving = false;
    const before: SimEvent[] = [];
    for (let i = 0; i < 120 && !moving; i++) {
      before.push(...w.run(1));
      moving = unit.slots.locomotion?.state() === 'moving' || unit.slots.locomotion?.state() === 'waitingForPath';
    }
    expect(moving, 'the capture walk is under way').toBe(true);
    expect(ended(before), 'the ability is still running').toEqual([]);
    const at = { x: unit.pos.x, y: unit.pos.y };

    w.world.enqueue({ type: 'move', player: 1, objects: [unit.id], to: { x: 600, y: 800 } });
    const after: SimEvent[] = [];
    for (let i = 0; i < 300; i++) after.push(...w.run(1));
    expect(unit.pos.x, 'the move order displaces the unit').toBeLessThan(at.x - 20);
    expect(depot.owner, 'the abandoned capture takes nothing').toBe(0);
    expect(ended(after).length, 'the capture ends once').toBe(1);
  });

  it('a healthy capture of an ordinary Depot still completes', () => {
    const w = depotWorld();
    const depot = w.make('u2050.Depot', 0, 800, 800);
    const unit = w.make('u2050.Warden', 1, 700, 800);
    w.run(READY);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [unit.id], power: WARDEN_CAPTURE, target: depot.id });
    const events: SimEvent[] = [];
    for (let i = 0; i < 1500 && depot.owner === 0; i++) events.push(...w.run(1));
    expect(depot.owner, 'the Depot turns the Warden\'s').toBe(1);
    expect(events.filter((e) => e.type === 'ownerChanged' && e.id === depot.id).length, 'one owner change').toBe(1);
  });

  it('a healthy capture of an objective on open ground still completes', () => {
    const w = u2050World(3);
    const tower = w.make('u2050.obj.SolarTower', 0, 800, 800);
    const unit = w.make('u2050.Warden', 1, 700, 800);
    w.run(READY);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [unit.id], power: WARDEN_CAPTURE, target: tower.id });
    for (let i = 0; i < 1500 && tower.owner === 0; i++) w.run(1);
    expect(tower.owner, 'the Solar Tower turns the Warden\'s').toBe(1);
  });

  it('an ordinary Depot behind a sealed cliff gives the capture up by itself, once, and the unit then moves', () => {
    const { w, depot, unit } = blockedDepotWorld();
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [unit.id], power: WARDEN_CAPTURE, target: depot.id });
    const events: SimEvent[] = [];
    for (let i = 0; i < 600; i++) events.push(...w.run(1));
    const ends = ended(events);
    expect(ends.length, 'the blocked walk ends by itself, exactly once').toBe(1);
    expect(ends[0]).toMatchObject({ type: 'specialAbilityEnded', player: 1, power: WARDEN_CAPTURE, source: unit.id });
    expect(events.filter((e) => e.type === 'ownerChanged'), 'nothing changes hands').toEqual([]);
    expect(depot.owner, 'the Depot stays unheld').toBe(0);
    expect(Math.hypot(unit.pos.x - 100, unit.pos.y - 500), 'the unit never left its start').toBeLessThan(1);
    expect(unit.slots.ai?.isIdle(), 'the unit is idle again').toBe(true);
    expect(abilityOf(unit)?.active, 'the ability is over').toBe(false);
    expect(ready(w, unit), 'the abandoned capture starts no recharge').toBe(true);

    const before = { x: unit.pos.x, y: unit.pos.y };
    w.world.enqueue({ type: 'move', player: 1, objects: [unit.id], to: { x: 100, y: 900 } });
    w.run(400);
    expect(Math.hypot(unit.pos.x - before.x, unit.pos.y - before.y), 'a normal move is accepted afterwards').toBeGreaterThan(100);
    expect(ended(w.events).length, 'the move ends no second ability').toBe(1);
  });

  it('an accepted objective walk cut off after it started ends by itself, once, and the unit then moves', () => {
    const { w, tower, unit } = gappedObjectiveWorld();
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [unit.id], power: WARDEN_CAPTURE, target: tower.id });
    w.run(4);
    expect(abilityOf(unit)?.captureApproach, 'the open gap lets the stock radial walk start').toBe('radial');
    expect(abilityOf(unit)?.approaching, 'the walk is under way').toBe(true);
    // A permanent neutral structure fills the only gap after the stand point was accepted.
    w.make('u2050.obj.WarFactory', 0, 300, 500);
    let endTick = -1;
    for (let i = 0; i < 600 && endTick < 0; i++) {
      if (ended(w.run(1)).length > 0) endTick = w.world.tick;
    }
    expect(endTick, 'the obstructed walk ends without a player order').toBeGreaterThan(195);
    expect(ended(w.events).length, 'it ends exactly once').toBe(1);
    expect(w.events.filter((e) => e.type === 'ownerChanged'), 'nothing changes hands').toEqual([]);
    expect(tower.owner, 'the tower stays unheld').toBe(0);
    expect(ready(w, unit), 'the abandoned capture starts no recharge').toBe(true);

    const before = { x: unit.pos.x, y: unit.pos.y };
    w.world.enqueue({ type: 'move', player: 1, objects: [unit.id], to: { x: 100, y: 900 } });
    w.run(400);
    expect(Math.hypot(unit.pos.x - before.x, unit.pos.y - before.y), 'a normal move is accepted afterwards').toBeGreaterThan(100);
    expect(ended(w.events).length, 'the move ends no second ability').toBe(1);
  });

  it('a unit that blocks an accepted objective walk and is then removed ends the capture by itself, once, and a move follows', () => {
    const { w, tower, unit, mason } = obstructedWalk();
    killGapMason(w, mason);
    let endTick = -1;
    for (let i = 0; i < 600 && endTick < 0; i++) if (ended(w.run(1)).length > 0) endTick = w.world.tick;
    expect(endTick, 'the dynamically blocked walk ends without a player order').toBeGreaterThan(422);
    expect(ended(w.events).length, 'it ends exactly once').toBe(1);
    expect(w.events.filter((e) => e.type === 'ownerChanged'), 'nothing changes hands').toEqual([]);
    expect(tower.owner, 'the tower stays unheld').toBe(0);
    expect(unit.slots.ai?.isIdle(), 'the unit is idle again').toBe(true);
    expect(abilityOf(unit)?.active, 'the ability is over').toBe(false);
    expect(ready(w, unit), 'the abandoned capture starts no recharge').toBe(true);

    const before = { x: unit.pos.x, y: unit.pos.y };
    w.world.enqueue({ type: 'move', player: 1, objects: [unit.id], to: { x: 100, y: 900 } });
    w.run(400);
    expect(Math.hypot(unit.pos.x - before.x, unit.pos.y - before.y), 'an ordinary later move is accepted').toBeGreaterThan(100);
    expect(ended(w.events).length, 'the move ends no second ability').toBe(1);
  });

  it('a player Move while the dynamic watch runs wins before the release: the capture ends once and the unit moves', () => {
    const { w, tower, unit, mason } = obstructedWalk();
    killGapMason(w, mason);
    expect(w.until(() => abilityOf(unit)?.watchArmed === true, 120), 'the dynamically stopped walk is on its no-progress watch').toBe(true);
    expect(abilityOf(unit)?.active, 'the capture is still running before the order').toBe(true);

    const before = { x: unit.pos.x, y: unit.pos.y };
    w.world.enqueue({ type: 'move', player: 1, objects: [unit.id], to: { x: 100, y: 900 } });
    expect(ended(w.run(1)).length, 'the player order releases the capture at once').toBe(1);
    w.run(400);
    expect(Math.hypot(unit.pos.x - before.x, unit.pos.y - before.y), 'the move is not overridden').toBeGreaterThan(100);
    expect(tower.owner, 'the abandoned capture takes nothing').toBe(0);
    expect(ended(w.events).length, 'the ability ends only once').toBe(1);
  });

  it('a checkpoint taken on the dynamic watch restores exactly and releases on the same tick; omitting the tick is refused', () => {
    const a = obstructedWalk();
    killGapMason(a.w, a.mason);
    expect(a.w.until(() => abilityOf(a.unit)?.watchArmed === true, 120), 'the dynamic stop arms the watch').toBe(true);
    const cp = a.w.world.checkpoint();
    const cpOmit = a.w.world.checkpoint({ omit: { field: 'watchSince', match: (v: object) => v.constructor?.name === 'SpecialAbility' } });

    const b = freshGapWorld();
    b.world.restore(JSON.parse(JSON.stringify(cp)));
    expect(b.world.hash(), 'the dynamic-watch checkpoint restores to the same hash').toBe(a.w.world.hash());

    let endA = -1;
    let endB = -1;
    let firstDiff = -1;
    for (let i = 0; i < 300; i++) {
      const ea = ended(a.w.run(1));
      const eb = ended(b.run(1));
      if (endA < 0 && ea.length > 0) endA = a.w.world.tick;
      if (endB < 0 && eb.length > 0) endB = b.world.tick;
      if (firstDiff < 0 && a.w.world.hash() !== b.world.hash()) firstDiff = i + 1;
    }
    expect(firstDiff, 'the two worlds stay in step through the release').toBe(-1);
    expect(endA, 'the original releases on the watchdog').toBeGreaterThan(422);
    expect(endB, 'the restored world releases on the same tick').toBe(endA);
    expect(ended(a.w.events).length, 'the original ends once').toBe(1);
    expect(ended(b.events).length, 'the restored world ends once').toBe(1);

    let refused = '';
    try {
      const c = freshGapWorld();
      c.world.restore(JSON.parse(JSON.stringify(cpOmit)));
    } catch (e) {
      refused = `${(e as Error).name}: ${(e as Error).message}`;
    }
    expect(refused, 'a checkpoint with the dynamic watch tick omitted is refused by its hash').toContain('CheckpointRefused');
  });

  it('the 40-unit gap keeps its old capture times with no blocker and with a stationary Mason', () => {
    for (const [blocker, captureTick] of [['none', 906], ['stationary', 1152]] as const) {
      const w = narrowGapWorld();
      const tower = w.make('u2050.obj.SolarTower', 0, 700, 500);
      const unit = w.make('u2050.Warden', 1, 100, 500);
      w.run(READY);
      w.world.enqueue({ type: 'specialPower', player: 1, objects: [unit.id], power: WARDEN_CAPTURE, target: tower.id });
      expect(w.run(12).filter((e) => e.type === 'commandRejected'), `${blocker}: the order is accepted`).toEqual([]);
      if (blocker === 'stationary') {
        const mason = w.make('u2050.Mason', 1, 300, 500);
        w.world.setDisabled(mason, 'paralyzed', true);
      }
      let firstCapture = -1;
      for (let i = 0; i < 1400 && firstCapture < 0; i++) {
        w.run(1);
        if (tower.owner === 1) firstCapture = w.world.tick;
      }
      for (let i = 0; i < 120 && ended(w.events).length === 0; i++) w.run(1);
      expect(firstCapture, `${blocker}: the capture completes at its old tick`).toBe(captureTick);
      expect(ended(w.events).length, `${blocker}: the capture ends once`).toBe(1);
      expect(w.events.filter((e) => e.type === 'ownerChanged').map((e) => e.id), `${blocker}: only the tower changes hands`).toEqual([tower.id]);
    }
  });

  it('a player Move while the no-progress watch runs wins: the capture ends once and the unit moves', () => {
    const { w, depot, unit } = blockedDepotWorld();
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [unit.id], power: WARDEN_CAPTURE, target: depot.id });
    w.run(40);
    expect(abilityOf(unit)?.watchArmed, 'the blocked walk is on its no-progress watch').toBe(true);
    expect(abilityOf(unit)?.active, 'the capture is still running before the order').toBe(true);

    const before = { x: unit.pos.x, y: unit.pos.y };
    w.world.enqueue({ type: 'move', player: 1, objects: [unit.id], to: { x: 100, y: 900 } });
    expect(ended(w.run(1)).length, 'the player order releases the capture at once').toBe(1);
    w.run(400);
    expect(Math.hypot(unit.pos.x - before.x, unit.pos.y - before.y), 'the move is not overridden').toBeGreaterThan(100);
    expect(depot.owner, 'the abandoned capture takes nothing').toBe(0);
    expect(ended(w.events).length, 'the ability ends only once').toBe(1);
  });

  it('a checkpoint during the no-progress watch restores exactly and continues to the same release', () => {
    const a = blockedDepotWorld();
    a.w.world.enqueue({ type: 'specialPower', player: 1, objects: [a.unit.id], power: WARDEN_CAPTURE, target: a.depot.id });
    a.w.run(40);
    expect(abilityOf(a.unit)?.watchArmed, 'the watch is armed when the checkpoint is taken').toBe(true);
    const cp = a.w.world.checkpoint();
    const cpOmit = a.w.world.checkpoint({ omit: { field: 'watchSince', match: (v: object) => v.constructor?.name === 'SpecialAbility' } });

    const b = blockedDepotWorld(true);
    b.w.world.restore(JSON.parse(JSON.stringify(cp)));
    expect(b.w.world.hash(), 'the checkpoint (watch and all) restores to the same hash').toBe(a.w.world.hash());

    let endA = -1;
    let endB = -1;
    let firstDiff = -1;
    for (let i = 0; i < 300; i++) {
      const ea = ended(a.w.run(1));
      const eb = ended(b.w.run(1));
      if (endA < 0 && ea.length > 0) endA = a.w.world.tick;
      if (endB < 0 && eb.length > 0) endB = b.w.world.tick;
      if (firstDiff < 0 && a.w.world.hash() !== b.w.world.hash()) firstDiff = i + 1;
    }
    expect(firstDiff, 'the two worlds stay in step through the release').toBe(-1);
    expect(endA, 'the original releases on the watchdog').toBeGreaterThan(0);
    expect(endB, 'the restored world releases on the same tick').toBe(endA);
    expect(ended(a.w.events).length, 'the original ends once').toBe(1);
    expect(ended(b.w.events).length, 'the restored world ends once').toBe(1);

    let refused = '';
    try {
      const c = blockedDepotWorld(true);
      c.w.world.restore(JSON.parse(JSON.stringify(cpOmit)));
    } catch (e) {
      refused = `${(e as Error).name}: ${(e as Error).message}`;
    }
    expect(refused, 'a checkpoint with the watch tick omitted is refused by its hash').toContain('CheckpointRefused');
  });
});
