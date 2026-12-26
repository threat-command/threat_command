// What a docker shows while it works a supply source (docs/components/supply-visuals.md): the CARRYING condition (EA W3DModelDraw::updateDrawModuleSupplyStatus), the supply count the
// snapshot sends, the aircraft's descent to a low hover for the dock's actions and its climb back, and the gather cycle (a byte of mode and progress over each dock action interval).

import { describe, expect, it } from 'vitest';
import { hasCondition } from '../../src/core/status';
import { DOCK_HOVER_FRACTION, DOCK_ROOF_CLEARANCE, DOCK_SETTLE_TOLERANCE } from '../../src/ai/dock';
import { gatherByte, supplyCapacity, supplyCount, unpackGather } from '../../src/supply/gather';
import { bWorld } from '../fixtures/baseBWorld';

/** USA-style loop: a supply center, a 400-box warehouse 600 away, a Chinook already at its cruising height and sent to the warehouse. */
function chinookLoop() {
  const b = bWorld({ cells: [160, 80] });
  const center = b.place('fx.BUsaCenter', 1, 200, 400);
  const dock = b.place('fx.BDock', 1, 800, 400);
  const ch = b.place('fx.BChinook', 1, 260, 400);
  ch.pos.z = 100;
  b.world.enqueue({ type: 'dock', player: 1, objects: [ch.id], target: dock.id });
  return { b, center, dock, ch };
}

describe('the CARRYING condition (a loaded gatherer draws its loaded state)', () => {
  it('a truck has it from the first box it gains until the center takes the load', () => {
    const b = bWorld({ cells: [140, 80] });
    b.place('fx.BChinaCenter', 1, 200, 400);
    const dock = b.place('fx.BDock', 1, 600, 400);
    const truck = b.place('fx.BTruck', 1, 270, 400);
    b.world.enqueue({ type: 'dock', player: 1, objects: [truck.id], target: dock.id });
    expect(hasCondition(truck.conditions, 'carrying')).toBe(false);
    const seen: { boxes: number; carrying: boolean }[] = [];
    b.run(1400, () => {
      seen.push({ boxes: truck.slots.supplyTruck?.boxes() ?? 0, carrying: hasCondition(truck.conditions, 'carrying') });
    });
    // every tick: carrying exactly when it holds a box (never ahead of or behind the count) ...
    expect(seen.every((s) => s.carrying === s.boxes > 0)).toBe(true);
    // ... and the run covered both a load and a delivery
    expect(seen.some((s) => s.boxes > 0)).toBe(true);
    expect(b.of('supplyDelivered').length).toBeGreaterThanOrEqual(1);
    expect(seen.some((s, i) => i > 0 && s.boxes === 0 && (seen[i - 1] as { boxes: number }).boxes > 0)).toBe(true);
  });

  it('setBoxes (the scenario runner and the AI use it) sets and clears it too', () => {
    const b = bWorld({ cells: [140, 80] });
    const truck = b.place('fx.BTruck', 1, 270, 400);
    truck.slots.supplyTruck?.setBoxes(3);
    expect(hasCondition(truck.conditions, 'carrying')).toBe(true);
    truck.slots.supplyTruck?.setBoxes(0);
    expect(hasCondition(truck.conditions, 'carrying')).toBe(false);
  });
});

describe('the supply count the snapshot sends', () => {
  it('a carrier reports its boxes and capacity, a warehouse its stock and its starting stock, anything else 0', () => {
    const b = bWorld({ cells: [140, 80] });
    const truck = b.place('fx.BTruck', 1, 270, 400);
    const dock = b.place('fx.BDock', 1, 600, 400);
    const center = b.place('fx.BChinaCenter', 1, 200, 400);
    truck.slots.supplyTruck?.setBoxes(3);
    dock.slots.dock?.setBoxes?.(100);
    expect([supplyCount(truck), supplyCapacity(truck)]).toEqual([3, 4]);
    expect([supplyCount(dock), supplyCapacity(dock)]).toEqual([100, 400]);
    expect([supplyCount(center), supplyCapacity(center)]).toEqual([0, 0]);
  });
});

describe('an aircraft at a supply source', () => {
  it('comes down to its hover height before the dock starts counting, and the dock timers start from there', () => {
    const { b, ch } = chinookLoop();
    const hover = 100 * DOCK_HOVER_FRACTION;
    let activeAt = -1;
    let heightWhenActive = -1;
    b.run(600, () => {
      if (activeAt < 0 && hasCondition(ch.conditions, 'dockingActive')) {
        activeAt = b.world.tick;
        heightWhenActive = ch.pos.z;
      }
    });
    expect(activeAt).toBeGreaterThan(0);
    // dockingActive (the dock's own timer starts there) comes only once the aircraft is down at its hover height
    expect(heightWhenActive).toBeLessThanOrEqual(hover + DOCK_SETTLE_TOLERANCE + 1);
    expect(heightWhenActive).toBeGreaterThan(hover - 2);
  });

  it('works from the hover height, carries 8 boxes, then climbs back to its cruising height and leaves', () => {
    const { b, ch } = chinookLoop();
    const hover = 100 * DOCK_HOVER_FRACTION;
    let lowestWhileWorking = Infinity;
    let climbedAfter = false;
    let lastGainTick = -1;
    b.run(800, () => {
      if (hasCondition(ch.conditions, 'dockingActive')) lowestWhileWorking = Math.min(lowestWhileWorking, ch.pos.z);
      if (ch.slots.supplyTruck?.boxes() === 8 && lastGainTick < 0) lastGainTick = b.world.tick;
      if (lastGainTick > 0 && b.world.tick > lastGainTick + 150 && ch.pos.z > 90) climbedAfter = true;
    });
    expect(ch.slots.supplyTruck?.boxes()).toBe(8);
    expect(lowestWhileWorking).toBeLessThan(hover + DOCK_SETTLE_TOLERANCE + 1);
    expect(climbedAfter).toBe(true);
  });

  it('hovers over a tall dock instead of inside it: at a 60-high center it settles 10 above the roof, not at 30% of its cruise', () => {
    const b = bWorld({ cells: [160, 80] });
    const center = b.place('fx.BUsaCenter', 1, 400, 400);
    (center.geometry as { height: number }).height = 60; // a tall dock: 30% of the cruise height (30) would put the aircraft inside it
    const ch = b.place('fx.BChinook', 1, 600, 400);
    ch.pos.z = 100;
    ch.slots.supplyTruck?.setBoxes(8);
    b.world.enqueue({ type: 'dock', player: 1, objects: [ch.id], target: center.id });
    let atWork = -1;
    b.run(500, () => {
      if (atWork < 0 && hasCondition(ch.conditions, 'dockingActive')) atWork = ch.pos.z;
    });
    const roof = (center.geometry.height ?? 0) + DOCK_ROOF_CLEARANCE;
    expect(roof).toBe(70);
    expect(atWork).toBeGreaterThan(roof - 2);
    expect(atWork).toBeLessThanOrEqual(roof + DOCK_SETTLE_TOLERANCE + 1);
  });

  it('a ground truck is not lowered (it has no height to give up)', () => {
    const b = bWorld({ cells: [140, 80] });
    const dock = b.place('fx.BDock', 1, 600, 400);
    const truck = b.place('fx.BTruck', 1, 270, 400);
    b.world.enqueue({ type: 'dock', player: 1, objects: [truck.id], target: dock.id });
    let maxZ = 0;
    b.run(400, () => {
      maxZ = Math.max(maxZ, truck.pos.z);
    });
    expect(maxZ).toBeLessThan(5);
    expect(truck.slots.supplyTruck?.boxes()).toBe(4);
  });
});

describe('the gather cycle (what the client draws the line and bundle over)', () => {
  it('a warehouse: a gather cycle runs the 36 ticks to each box; progress rises through it and starts over with the next box; none after the last', () => {
    const { b, ch } = chinookLoop();
    const samples: { tick: number; mode: string | null; progress: number; boxes: number }[] = [];
    b.run(700, () => {
      const g = unpackGather(gatherByte(ch, b.world.tick));
      samples.push({ tick: b.world.tick, mode: g.mode, progress: g.progress, boxes: ch.slots.supplyTruck?.boxes() ?? 0 });
    });
    const gathering = samples.filter((s) => s.mode === 'gather');
    expect(gathering.length).toBeGreaterThan(8 * 30); // eight boxes of 36 ticks, less the odd edge tick
    expect(samples.every((s) => s.mode !== 'deliver')).toBe(true);
    // within one box the progress never falls; it falls (starts over) exactly when a box is gained
    let restarts = 0;
    for (let i = 1; i < gathering.length; i++) {
      const prev = gathering[i - 1] as (typeof gathering)[number];
      const cur = gathering[i] as (typeof gathering)[number];
      if (cur.progress < prev.progress) {
        restarts++;
        expect(cur.boxes).toBe(prev.boxes + 1);
      }
    }
    expect(restarts).toBe(7); // the 8th box ends the last cycle; a full unit starts no 9th
    // it reaches the end of an interval (the box arrives with the byte at full progress) and nothing is drawn once it is full
    expect(Math.max(...gathering.map((s) => s.progress))).toBeGreaterThan(0.95);
    expect(samples[samples.length - 1]?.mode).toBeNull();
  });

  it('a supply center: one deliver cycle the length of the center delay (87 ticks), whose last tick is the delivery', () => {
    const b = bWorld({ cells: [160, 80] });
    const center = b.place('fx.BUsaCenter', 1, 200, 400);
    const ch = b.place('fx.BChinook', 1, 400, 400);
    ch.pos.z = 100;
    ch.slots.supplyTruck?.setBoxes(8);
    b.world.enqueue({ type: 'dock', player: 1, objects: [ch.id], target: center.id });
    const seen: { tick: number; mode: string | null; progress: number }[] = [];
    let deliveredAt = -1;
    b.run(600, () => {
      const g = unpackGather(gatherByte(ch, b.world.tick));
      seen.push({ tick: b.world.tick, mode: g.mode, progress: g.progress });
      if (deliveredAt < 0 && b.of('supplyDelivered').length > 0) deliveredAt = b.world.tick;
    });
    const deliver = seen.filter((s) => s.mode === 'deliver');
    expect(deliver.length).toBeGreaterThanOrEqual(87);
    expect(deliver[0]?.progress).toBeLessThan(0.05);
    expect(deliver[deliver.length - 1]?.progress).toBeGreaterThan(0.95);
    // the cycle is still drawn on the tick before the center takes the load and gone the tick it does
    expect(deliver[deliver.length - 1]?.tick).toBe(deliveredAt - 1);
    // a unit that holds nothing at a center has nothing to lower
    expect(unpackGather(gatherByte(ch, b.world.tick)).mode).toBeNull();
  });

  it('the byte packs and unpacks (mode in the top two bits, progress in six)', () => {
    expect(unpackGather(0)).toEqual({ mode: null, progress: 0 });
    expect(unpackGather(0b01_000000)).toEqual({ mode: 'gather', progress: 0 });
    expect(unpackGather(0b10_111111)).toEqual({ mode: 'deliver', progress: 1 });
    expect(unpackGather(0b01_011111).progress).toBeCloseTo(31 / 63, 6);
  });
});
