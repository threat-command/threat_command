// The Skitter's Hop rule (aiplayer/doctrine/hop.ts, FI-6c-AI R6, docs/components/jet-pack.md). The AI is the real Fray controller with the `abilities` doctrine (player 1), the map a sealed cliff wall
// at x 300 (no gap), the units and the Hop the 2050 rules. Every press the AI makes must be one the sim accepts (no `commandRejected`).
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { cliffWall } from '../../src/map/synthetic';
import { diffGraphs } from '../../src/persist/diff';
import { loadU2050Files } from '../fixtures/u2050';

const ME = 1; // Fray: the AI
/** A new Skitter's first Hop is ready 20 s after it appears (tick 600). */
const READY = 600;
const WALL_X = 300;

interface Game { world: World; events: SimEvent[]; make(template: string, owner: number, x: number, y: number): SimObject; run(n: number): void }

function game(walled: boolean): Game {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const map = walled ? cliffWall({ cells: [100, 60], height: 100, x: WALL_X, gapFrom: -20, gapTo: -10 }) : flat(100, 60, 0);
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionFray', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000 },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(ME, { difficulty: 'normal', doctrine: ['abilities'] }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  const events: SimEvent[] = [];
  return {
    world,
    events,
    make(template, owner, x, y) {
      const o = world.create(template, owner, { x, y, z: 0 }, 0);
      world.buildComplete(o);
      return o;
    },
    run(n) {
      for (let i = 0; i < n; i++) events.push(...world.step().events);
    },
  };
}

const hops = (g: Game): SimEvent[] => g.events.filter((e) => e.type === 'aiRule' && (e as { rule?: string }).rule === 'skitterHop');
const rejected = (g: Game): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const sendTo = (g: Game, s: SimObject, x: number, y: number): void => g.world.enqueue({ type: 'move', player: ME, objects: [s.id], to: { x, y } }, 'player');
const held = (g: Game, id: number): boolean => aiControllerOf(createReadonlyView(g.world), ME)?.doctrine.abilities.passes.some((p) => p.holds(id)) === true;

describe('the Skitter rule: Hop where the ground path is blocked', () => {
  it('with the goal behind a sealed wall and a landing point beyond it within 250, it hops and ends on the far side', () => {
    const g = game(true);
    const s = g.make('u2050.Skitter', ME, 200, 300);
    g.run(READY + 5);
    sendTo(g, s, 340, 300);
    g.run(200);
    expect(hops(g), 'the rule chose a Hop').toHaveLength(1);
    expect(s.pos.x, 'the Skitter stands on the far side of the wall').toBeGreaterThan(WALL_X + 10);
    expect(rejected(g)).toEqual([]);
  });

  it('on open ground, with the same goal, it does not hop', () => {
    const g = game(false);
    const s = g.make('u2050.Skitter', ME, 200, 300);
    g.run(READY + 5);
    sendTo(g, s, 340, 300);
    g.run(200);
    expect(hops(g)).toHaveLength(0);
    expect(rejected(g)).toEqual([]);
  });

  it('with the goal beyond 250 of any landing point that has it in reach, it does not hop', () => {
    const g = game(true);
    const s = g.make('u2050.Skitter', ME, 30, 300); // 270 short of the wall: no point within 250 is on the far side
    g.run(READY + 5);
    sendTo(g, s, 500, 300);
    g.run(200);
    expect(hops(g)).toHaveLength(0);
    expect(rejected(g)).toEqual([]);
  });

  it('a Skitter with no order and no victim hops nowhere and holds nothing', () => {
    const g = game(true);
    const s = g.make('u2050.Skitter', ME, 200, 300);
    g.run(READY + 100);
    expect(held(g, s.id)).toBe(false);
    expect(hops(g)).toHaveLength(0);
  });
});

describe('save and reload while the Skitter is in the air', () => {
  const build = (): { g: Game; s: SimObject } => {
    const g = game(true);
    return { g, s: g.make('u2050.Skitter', ME, 200, 300) };
  };

  it('the restored game agrees tick for tick, and the hold is part of the checkpoint', () => {
    const a = build();
    a.g.run(READY + 5);
    sendTo(a.g, a.s, 340, 300);
    let n = 0;
    while (!held(a.g, a.s.id) && n++ < 100) a.g.run(1);
    expect(held(a.g, a.s.id), 'the Skitter is held after its press').toBe(true);
    const cp = a.g.world.checkpoint();
    const t = build();
    t.g.world.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
    expect(held(t.g, a.s.id), 'the restored game holds it too').toBe(true);
    const hex = (x: number): string => (x >>> 0).toString(16);
    expect(hex(t.g.world.hash())).toBe(hex(a.g.world.hash()));
    expect(hex(t.g.world.controllersHash())).toBe(hex(a.g.world.controllersHash()));
    for (let i = 0; i < 200; i++) {
      a.g.run(1);
      t.g.run(1);
      expect(hex(t.g.world.hash()), `world hash ${i + 1} ticks on`).toBe(hex(a.g.world.hash()));
      expect(hex(t.g.world.controllersHash()), `controllers hash ${i + 1} ticks on`).toBe(hex(a.g.world.controllersHash()));
    }
    const ca = a.g.world.checkpoint();
    const cb = t.g.world.checkpoint();
    expect(diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals)).toBeNull();
  });
  it('a disabled Skitter does not hop; it hops once the disable ends', () => {
    const g = game(true);
    const s = g.make('u2050.Skitter', ME, 200, 300);
    g.run(READY + 5);
    g.world.setDisabled(s, 'held', true);
    sendTo(g, s, 340, 300);
    g.run(200);
    expect(hops(g), 'the Skitter is disabled: no Hop').toEqual([]);
    g.world.setDisabled(s, 'held', false);
    sendTo(g, s, 340, 300);
    g.run(200);
    expect(hops(g), 'hops once the disable ends').toHaveLength(1);
    expect(rejected(g)).toEqual([]);
  });
});
