// The derrick's pay schedule: 200 every 12,000 ms = 360 ticks from its creation (AutoDepositUpdate.cpp:105-216), nothing between.
import { describe, expect, it } from 'vitest';
import { m6bWorld } from '../fixtures/m6bWorld';

describe('derrick schedule', () => {
  it.each([[100, 0], [359, 0], [361, 1], [719, 1], [721, 2], [1079, 2], [1081, 3], [1441, 4]] as const)('at tick %i it has paid %i times', (tick, times) => {
    const w = m6bWorld({ money: 5000 });
    w.spawn('fx.B.OilDerrick', 1, 300, 300);
    w.step(tick);
    expect(w.world.players[1]?.money).toBe(5000 + 200 * times);
  });
  it('the other player is never paid', () => {
    const w = m6bWorld({ money: 5000 });
    w.spawn('fx.B.OilDerrick', 1, 300, 300);
    w.step(800);
    expect(w.world.players[2]?.money).toBe(5000);
  });
});
