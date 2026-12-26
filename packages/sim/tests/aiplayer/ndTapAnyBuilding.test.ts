// The Null Directive AI on the shipped plan sends a Mite to tap any building (B3, docs/components/tap.md): a power plant when the enemy has one, else whatever structure there is (the Fray have no power plants).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, PlayerSetup, SimEvent } from '../../src';
import { createReadonlyView } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ND = 1;
const ENEMY = 2;
const SECOND = 30;

function game(enemyFaction: string) {
  const players: PlayerSetup[] = [
    { index: ND, faction: 'u2050.FactionNullDirective', color: 1, money: 100000, relations: [{ with: ENEMY, relation: 'enemies' }] },
    { index: ENEMY, faction: enemyFaction, color: 2, money: 100000 },
  ];
  const w = u2050World(1, undefined, 2400, undefined, players);
  const view = createReadonlyView(w.world);
  const plan = w.world.content.skirmishAi.get('u2050.FactionNullDirective');
  if (plan === undefined) throw new Error('the pack has no Null Directive plan');
  const ai = new AiPlayer(ND, 'normal', plan);
  const all: SimEvent[] = [];
  let events: SimEvent[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c: Command) => { w.world.enqueue(c, 'ai'); }, emit: () => {}, events });
  ai.ctx = ctx();
  ai.w = view;
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max; i++) {
      if (done()) return true;
      events = w.run(1);
      all.push(...events);
      ai.update(ctx());
    }
    return done();
  };
  return { ...w, all, until };
}

const placed = (all: SimEvent[]): Extract<SimEvent, { type: 'tapPlaced' }> | undefined => all.find((e): e is Extract<SimEvent, { type: 'tapPlaced' }> => e.type === 'tapPlaced' && e.by === ND);

describe('the shipped Null Directive plan taps', () => {
  it('a Fray base with no power plant: a Mite taps a Camp', () => {
    const g = game('u2050.FactionFray');
    g.make('u2050.Core', ND, 300, 1200);
    g.make('u2050.Reactor', ND, 300, 1000);
    g.make('u2050.Fabricator', ND, 300, 1100);
    g.make('u2050.Mite', ND, 500, 1200);
    const camp = g.make('u2050.Camp', ENEMY, 1000, 1200);
    expect(g.until(() => placed(g.all) !== undefined, 400 * SECOND)).toBe(true);
    expect(placed(g.all)?.building).toBe(camp.id);
  });

  it('a Kiln base: the Mite goes past the nearer Assembly Plant to the Fusion Furnace', () => {
    const g = game('u2050.FactionKiln');
    g.make('u2050.Core', ND, 300, 1200);
    g.make('u2050.Reactor', ND, 300, 1000);
    g.make('u2050.Fabricator', ND, 300, 1100);
    g.make('u2050.Mite', ND, 500, 1200);
    g.make('u2050.AssemblyPlant', ENEMY, 800, 1200);
    const furnace = g.make('u2050.FusionFurnace', ENEMY, 1200, 1200);
    expect(g.until(() => placed(g.all) !== undefined, 400 * SECOND)).toBe(true);
    expect(placed(g.all)?.building).toBe(furnace.id);
  });
});
