// The end-of-game numbers from an event log (Milestone 6 plan 7.4 item 5).
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import { StatsTracker, classOf, gameClock, outcomeFor } from '../../src/ui/endStats';

const kinds = (t: string): readonly string[] =>
  t === 'tank' ? ['vehicle'] : t === 'grunt' ? ['infantry'] : t === 'hq' ? ['structure', 'mpCountForVictory'] : t === 'shell' ? ['projectile'] : t === 'jet' ? ['aircraft'] : [];
const created = (id: number, template: string, owner: number): SimEvent => ({ type: 'objectCreated', tick: 1, id, template, owner });
const died = (victim: number, killer: number | null): SimEvent => ({ type: 'objectDied', tick: 9, victim, killer, deathType: 'normal' });

describe('classOf', () => {
  it('infantry, vehicles, aircraft, heroes and boats are units; structures are structures; projectiles, crates and the rest are nothing', () => {
    expect(classOf(['infantry'])).toBe('unit');
    expect(classOf(['aircraft', 'canAttack'])).toBe('unit');
    expect(classOf(['structure', 'immobile'])).toBe('structure');
    expect(classOf(['projectile'])).toBe('other');
    expect(classOf(['crate'])).toBe('other');
    expect(classOf([])).toBe('other');
    expect(classOf(['structure', 'inert'])).toBe('other');
  });
});

describe('StatsTracker', () => {
  it('counts units built from unitProduced and structures built from a finished construction with a builder', () => {
    const t = new StatsTracker(kinds);
    t.ingest([
      created(1, 'hq', 1), created(2, 'tank', 1), created(3, 'hq', 1), created(4, 'grunt', 2),
      { type: 'unitProduced', tick: 5, producer: 1, id: 2, template: 'tank' },
      { type: 'unitProduced', tick: 6, producer: 9, id: 4, template: 'grunt' },
      { type: 'constructionCompleted', tick: 7, builder: 8, id: 3 },
      { type: 'constructionCompleted', tick: 7, builder: null, id: 1 }, // a start building completed by the setup: not built
    ]);
    expect(t.statsOf(1)).toMatchObject({ unitsBuilt: 1, structuresBuilt: 1 });
    expect(t.statsOf(2)).toMatchObject({ unitsBuilt: 1, structuresBuilt: 0 });
  });

  it('counts losses for the victim\'s owner and kills for the killer\'s, units and structures apart', () => {
    const t = new StatsTracker(kinds);
    t.ingest([created(1, 'tank', 1), created(2, 'hq', 1), created(3, 'tank', 2), created(4, 'grunt', 2), died(1, 3), died(2, 3), died(4, 1), died(3, null)]);
    expect(t.statsOf(1)).toMatchObject({ unitsLost: 1, structuresLost: 1, unitsKilled: 1, structuresKilled: 0 });
    expect(t.statsOf(2)).toMatchObject({ unitsLost: 2, structuresLost: 0, unitsKilled: 1, structuresKilled: 1 });
  });

  it('a friendly kill, a self kill and a kill by an unseen object count as a loss only', () => {
    const t = new StatsTracker(kinds, (a, b) => (a === b ? 'allies' : a + b === 3 ? 'enemies' : 'allies'));
    t.ingest([created(1, 'tank', 1), created(2, 'tank', 1), created(3, 'tank', 3), died(2, 1), died(1, 3), died(3, 99)]);
    expect(t.statsOf(1)).toMatchObject({ unitsLost: 2, unitsKilled: 0 });
    expect(t.statsOf(3)).toMatchObject({ unitsLost: 1, unitsKilled: 0 });
  });

  it('projectiles and unknown objects count for nothing', () => {
    const t = new StatsTracker(kinds);
    t.ingest([created(1, 'shell', 1), died(1, null), died(77, null)]);
    expect(t.result()).toEqual([]);
  });

  it('money earned is supply and crate income, not refunds, cheats or spending', () => {
    const t = new StatsTracker(kinds);
    const m = (delta: number, reason: 'supply' | 'crate' | 'refund' | 'ai' | 'build' | 'sell'): SimEvent => ({ type: 'moneyChanged', tick: 1, player: 1, delta, balance: 0, reason });
    t.ingest([m(500, 'supply'), m(250, 'crate'), m(300, 'refund'), m(2200, 'ai'), m(-600, 'build'), m(150, 'sell')]);
    expect(t.statsOf(1).moneyEarned).toBe(750);
  });

  it('result lists every player that appeared, ascending, as copies', () => {
    const t = new StatsTracker(kinds);
    t.ingest([created(1, 'tank', 3), died(1, null), created(2, 'tank', 1), died(2, null)]);
    const r = t.result();
    expect(r.map((x) => x.player)).toEqual([1, 3]);
    r[0]!.stats.unitsLost = 99;
    expect(t.statsOf(1).unitsLost).toBe(1);
  });
});

describe('clock and outcome', () => {
  it('game time at 30 ticks a second, m:ss and h:mm:ss', () => {
    expect(gameClock(0)).toBe('0:00');
    expect(gameClock(29)).toBe('0:00');
    expect(gameClock(30 * 65)).toBe('1:05');
    expect(gameClock(30 * 3600 + 30 * 61)).toBe('1:01:01');
  });

  it('the local player won when it is among the winners, otherwise lost (also in a draw)', () => {
    expect(outcomeFor(1, [1, 3])).toBe('victory');
    expect(outcomeFor(2, [1, 3])).toBe('defeat');
    expect(outcomeFor(1, [])).toBe('defeat');
  });
});


describe('individual credits', () => {
  const tracker = () => new StatsTracker(kinds, (a, b) => a === b || b === 3 ? 'allies' : 'enemies', new Map([['tank', 'Sabre'], ['jet', 'Comet']]));

  it('counts only enemy units, not allies, neutrals, structures, projectiles or uncredited deaths', () => {
    const t = tracker();
    t.ingest([created(1, 'tank', 1), created(2, 'grunt', 1), created(3, 'grunt', 3), created(4, 'grunt', 0),
      created(5, 'hq', 2), created(6, 'shell', 2), created(7, 'grunt', 2), created(8, 'shell', 1), created(9, 'grunt', 2),
      died(2, 1), died(3, 1), died(4, 1), died(5, 1), died(6, 1), died(7, null), died(9, 8)]);
    expect(t.unitKills(1, 1)).toBe(0);
    expect(t.unitKills(2, 5)).toBeUndefined();
    expect(t.statsOf(1)).toMatchObject({ unitsKilled: 0, structuresKilled: 1 });
    expect(t.result().some((r) => r.stats.mvp)).toBe(false);
  });

  it('keeps each owner’s credits, including posthumous kills, through a checkpoint', () => {
    const t = tracker();
    t.ingest([created(1, 'tank', 1), created(2, 'grunt', 2), died(2, 1),
      { type: 'ownerChanged', id: 1, tick: 10, from: 1, to: 2, reason: 'capture' }]);
    const loaded = tracker();
    loaded.restore(JSON.parse(JSON.stringify(t.snapshot())));
    expect(loaded.unitKills(2, 1)).toBe(0);
    loaded.ingest([created(3, 'jet', 1), created(4, 'grunt', 1), died(1, 3), died(3, 1), died(4, 1)]);
    expect(loaded.result().map((r) => r.stats.mvp)).toEqual([
      { id: 1, template: 'tank', name: 'Sabre', units: 1, structures: 0 },
      { id: 1, template: 'tank', name: 'Sabre', units: 2, structures: 0 },
    ]);
  });

  it('ranks kills, structures, then lower id; never pools units with the same template', () => {
    const t = tracker();
    t.ingest([created(9, 'tank', 1), created(2, 'tank', 1), created(3, 'grunt', 2), created(4, 'grunt', 2),
      created(5, 'hq', 2), created(6, 'hq', 2), created(7, 'grunt', 2), died(3, 9), died(4, 2), died(5, 9)]);
    expect(t.result()[0]?.stats.mvp).toMatchObject({ id: 9, units: 1, structures: 1 });
    t.ingest([died(6, 2)]);
    expect(t.result()[0]?.stats.mvp?.id).toBe(2);
    t.ingest([died(7, 9), died(9, null)]);
    expect(t.result()[0]?.stats.mvp).toMatchObject({ id: 9, units: 2 });
  });
});
