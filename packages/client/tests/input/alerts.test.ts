// The alert log behind the "last alert" key (2050 review step 6, K3): what counts as an alert, the five kept, the cycle, and the cooldown.
import { describe, expect, it } from 'vitest';
import { ALERT_COOLDOWN_TICKS, AlertLog } from '../../src/input/alerts';
import type { AlertPose } from '../../src/input/alerts';

const pose = (id: number, owner: number, health: number, over: Partial<AlertPose> = {}): [number, AlertPose] => [id, { owner, x: id * 10, y: id * 10 + 1, health, ...over }];
const snap = (...ps: [number, AlertPose][]): Map<number, AlertPose> => new Map(ps);

describe('the alert log', () => {
  it('logs a viewer object that lost health, where it now stands; not a rise, a stand-still, an enemy, a dead or a ghost one', () => {
    const log = new AlertLog();
    const before = snap(pose(1, 1, 1), pose(2, 1, 0.5), pose(3, 2, 1), pose(4, 1, 1, { dead: true }), pose(5, 1, 0.2, { ghost: true }));
    const after = snap(pose(1, 1, 0.8), pose(2, 1, 0.9), pose(3, 2, 0.1), pose(4, 1, 0, { dead: true }), pose(5, 1, 0, { ghost: true }));
    log.note(before, after, 1, 100);
    expect(log.list()).toEqual([{ id: 1, x: 10, y: 11, tick: 100 }]);
  });

  it('an object hit again inside the cooldown is one alert; after it, a new hit is a new alert', () => {
    const log = new AlertLog();
    const hit = (h0: number, h1: number, tick: number): void => log.note(snap(pose(7, 1, h0)), snap(pose(7, 1, h1)), 1, tick);
    hit(1, 0.9, 100);
    hit(0.9, 0.8, 100 + ALERT_COOLDOWN_TICKS - 1);
    expect(log.list().length).toBe(1);
    hit(0.8, 0.7, 100 + ALERT_COOLDOWN_TICKS);
    expect(log.list().length).toBe(2);
  });

  it('keeps the last five, and drops the oldest', () => {
    const log = new AlertLog();
    for (let id = 1; id <= 7; id++) log.note(snap(pose(id, 1, 1)), snap(pose(id, 1, 0.5)), 1, id);
    expect(log.list().map((a) => a.id)).toEqual([3, 4, 5, 6, 7]);
  });

  it('next goes to the newest, then one older each press, and wraps to the newest after the fifth', () => {
    const log = new AlertLog();
    expect(log.next()).toBeNull();
    for (let id = 1; id <= 5; id++) log.note(snap(pose(id, 1, 1)), snap(pose(id, 1, 0.5)), 1, id);
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) seen.push(log.next()?.id ?? -1);
    expect(seen).toEqual([5, 4, 3, 2, 1, 5]);
  });

  it('a new alert puts the cycle back on the newest', () => {
    const log = new AlertLog();
    log.note(snap(pose(1, 1, 1)), snap(pose(1, 1, 0.5)), 1, 1);
    log.note(snap(pose(2, 1, 1)), snap(pose(2, 1, 0.5)), 1, 2);
    expect(log.next()?.id).toBe(2);
    expect(log.next()?.id).toBe(1);
    log.note(snap(pose(3, 1, 1)), snap(pose(3, 1, 0.5)), 1, 3);
    expect(log.next()?.id).toBe(3);
  });
});
