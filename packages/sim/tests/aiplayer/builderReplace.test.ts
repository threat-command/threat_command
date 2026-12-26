// FI-6: a 2050 faction that loses its only builder orders another at once, not when the build pass next wants a structure. Argent's Mason died at 507 s in a real match and was ordered at 586 s (built in
// 8 s), because EA asks for a dozer only from the build pass (`findDozer` finds none) and that pass has nothing to do while the planner waits on money or a condition: every priority build step
// (the Drop Pad among them) failed with `noDozer` meanwhile. Fixed layout on the real 2050 rules (tapGame.ts): an Argent base whose whole build list is standing, one Mason, money in hand.
import { describe, expect, it } from 'vitest';
import type { SkirmishAiDef } from '../../src';
import { ARGENT, game, type G } from './tapGame';

const plan: Partial<SkirmishAiDef> = {
  buildList: [{ template: 'u2050.CommandHub', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true }],
};

function base(): { g: G; mason: ReturnType<G['make']> } {
  const g = game(ARGENT, plan);
  g.make('u2050.CommandHub', ARGENT, 1200, 1200);
  g.make('u2050.FusionPlant', ARGENT, 1200, 1000);
  const mason = g.make('u2050.Mason', ARGENT, 1250, 1250);
  g.world.players[ARGENT]!.money = 5000;
  g.tick(5);
  return { g, mason };
}
const masonOrders = (g: G): number => g.issued.filter((c) => c.type === 'train' && c.template === 'u2050.Mason').length;

describe('a lost builder is replaced at once (2050)', () => {
  it('with the Mason standing no Mason is ordered in 900 ticks', () => {
    const { g } = base();
    g.tick(900);
    expect(masonOrders(g)).toBe(0);
  });

  it('with the only Mason dead, one Mason is ordered within 60 ticks and not again while it trains', () => {
    const { g, mason } = base();
    mason.slots.body?.kill();
    g.tick(60);
    expect(masonOrders(g)).toBe(1);
    g.tick(120);
    expect(masonOrders(g)).toBe(1);
  });
});
