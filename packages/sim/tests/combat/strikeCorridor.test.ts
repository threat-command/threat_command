// The Skyward capstone Strike Corridor (docs/components/strike-corridor.md) on the real 2050 content: where the three aircraft come from, where the bombs fall, and which lines are refused.
// The scenario `generals/strike-corridor` pins the damage along the line, the cover until the first bomb and the recharge; these tests pin the geometry the scenario cannot.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject, Vec2 } from '../../src';
import { u2050World } from '../fixtures/u2050';

const POWER = 'u2050.Power_StrikeCorridor';
const BOMB = 'u2050.Weapon_StrikeCorridorBomb';

const scene = () => {
  const w = u2050World(5, undefined, 150);
  const hub = w.make('u2050.CommandHub', 1, 100, 800);
  w.world.services.economy.addScience(1, 'u2050.Science_StrikeCorridor');
  w.run(2);
  return { w, hub };
};
const press = (w: ReturnType<typeof u2050World>, hub: SimObject, pos: Vec2, to: Vec2): void => {
  w.world.enqueue({ type: 'specialPower', player: 1, objects: [hub.id], power: POWER, pos, to } as never);
};
const strikers = (w: ReturnType<typeof u2050World>): SimObject[] => [...w.world.objects()].filter((o) => o.template.id === 'u2050.StrikeCorridorStriker');
const rejected = (ev: readonly SimEvent[]) => ev.filter((e) => e.type === 'commandRejected') as unknown as { reason: string }[];
const bombs = (ev: readonly SimEvent[]) => ev.filter((e) => e.type === 'weaponDetonated' && (e as { weapon: string }).weapon === BOMB) as unknown as { pos: Vec2; source: number }[];

describe('the press', () => {
  it('makes three aircraft where the line back from A leaves the map, one every 24 ticks', () => {
    const { w, hub } = scene();
    press(w, hub, { x: 400, y: 400 }, { x: 760, y: 880 }); // direction (0.6, 0.8): back from A it leaves the map at y = 0, at x = 100
    const born: { id: number; tick: number; x: number; y: number }[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < 70; i++) {
      w.run(1);
      for (const o of strikers(w)) if (!seen.has(o.id)) { seen.add(o.id); born.push({ id: o.id, tick: w.world.tick, x: o.pos.x, y: o.pos.y }); }
    }
    expect(born.length).toBe(3);
    expect(born[1]!.tick - born[0]!.tick).toBe(24);
    expect(born[2]!.tick - born[1]!.tick).toBe(24);
    for (const b of born) expect(Math.hypot(b.x - 100, b.y - 0)).toBeLessThan(15); // made on the edge point, aimed at the line
  });

  it('drops 16 bombs 40 apart from A to B, the three aircraft taking every third point', () => {
    const { w, hub } = scene();
    press(w, hub, { x: 300, y: 300 }, { x: 900, y: 300 });
    const ev = w.run(330);
    const hits = bombs(ev);
    expect(hits.length).toBe(16);
    const byAircraft = new Map<number, number[]>();
    for (const h of hits) byAircraft.set(h.source, [...(byAircraft.get(h.source) ?? []), Math.round(h.pos.x)]);
    expect([...byAircraft.values()].map((xs) => xs.sort((a, b) => a - b))).toEqual([
      [300, 420, 540, 660, 780, 900],
      [340, 460, 580, 700, 820],
      [380, 500, 620, 740, 860],
    ]);
    for (const h of hits) expect(h.pos.y).toBeCloseTo(300, 0);
    expect(strikers(w).length).toBe(0); // each aircraft leaves at the far edge
  });
});

describe('the lines it refuses', () => {
  const refused = (pos: Vec2, to: Vec2): string[] => {
    const { w, hub } = scene();
    press(w, hub, pos, to);
    const ev = w.run(5);
    expect(strikers(w).length).toBe(0);
    return rejected(ev).map((r) => r.reason);
  };
  it('a line under 120 long is refused invalidTarget', () => expect(refused({ x: 300, y: 300 }, { x: 400, y: 300 })).toEqual(['invalidTarget']));
  it('a line over 600 long is refused invalidTarget, not shortened', () => expect(refused({ x: 300, y: 300 }, { x: 901, y: 300 })).toEqual(['invalidTarget']));
  it('a line with an end off the map is refused invalidTarget', () => expect(refused({ x: 300, y: 300 }, { x: 300, y: -50 })).toEqual(['invalidTarget']));
  it('a line of exactly 600 and one of exactly 120 are accepted', () => {
    for (const to of [{ x: 900, y: 300 }, { x: 420, y: 300 }]) {
      const { w, hub } = scene();
      press(w, hub, { x: 300, y: 300 }, to);
      expect(rejected(w.run(5))).toEqual([]);
      expect(strikers(w).length).toBe(1);
    }
  });
});
