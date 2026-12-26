// `__game.debug` (apps/game/src/debug/qaDebug.ts): reads money and health from the client's snapshot store and sends `debug.damage` as an ordinary command.
import { describe, expect, it } from 'vitest';
import { QA_DEBUG_MARKER, debugHooks } from '../src/debug/qaDebug';
import type { App } from '../src/app';

function fakeApp(extra: Record<string, unknown> = {}) {
  const sent: unknown[] = [];
  const cur = new Map([
    [7, { id: 7, owner: 2, template: 'u2050.Reactor', health: 640, dead: false, x: 0, y: 0 }],
    [9, { id: 9, owner: 1, template: 'u2050.Stalker', health: 90, dead: false, x: 0, y: 0 }],
  ]);
  const app = { client: { store: { cur, players: [{ money: 0 }, { money: 2500 }, { money: 1800 }] }, command: (c: unknown) => { sent.push(c); }, ui: null }, ...extra } as unknown as App;
  return { hooks: debugHooks(app), sent };
}

describe('__game.debug', () => {
  it('reads each player\'s money, by player index', () => {
    const { hooks } = fakeApp();
    expect(hooks.money()).toEqual({ 0: 0, 1: 2500, 2: 1800 });
    expect(hooks.moneyOf(2)).toBe(1800);
    expect(hooks.moneyOf(5)).toBeNull();
  });

  it('reads health, owner and template of every object or of one', () => {
    const { hooks } = fakeApp();
    expect(hooks.health()).toEqual([
      { id: 7, owner: 2, template: 'u2050.Reactor', health: 640, dead: false, maxHealth: null, hp: null },
      { id: 9, owner: 1, template: 'u2050.Stalker', health: 90, dead: false, maxHealth: null, hp: null },
    ]);
    expect(hooks.health(9)).toEqual([{ id: 9, owner: 1, template: 'u2050.Stalker', health: 90, dead: false, maxHealth: null, hp: null }]);
    expect(hooks.health(404)).toEqual([]);
  });

  it('health also gives hit points: maxHealth from the ruleset body, or exact from the inspected object, and hp = health x maxHealth', () => {
    const cur = new Map([
      [7, { id: 7, owner: 2, template: 'u2050.Reactor', health: 0.5, dead: false }],
      [9, { id: 9, owner: 1, template: 'u2050.Stalker', health: 0.25, dead: false }],
    ]);
    const rulesFiles = { objects: { entries: [{ id: 'u2050.Reactor', components: [{ key: 'plant' }, { key: 'body', config: { maxHealth: 700 } }] }, { id: 'u2050.Stalker', components: [{ key: 'body', config: { maxHealth: 200 } }] }] } };
    const ui = { inspect: [{ id: 9, health: 60, maxHealth: 240 }] };
    const app = { rulesFiles, client: { store: { cur, players: [] }, command: () => undefined, ui } } as unknown as App;
    const rows = debugHooks(app).health();
    expect(rows.map((r) => [r.id, r.maxHealth, r.hp])).toEqual([[7, 700, 350], [9, 240, 60]]); // 9 is inspected: the sim's 240 wins over the ruleset's 200
  });

  it('giveMoney sends debug.giveMoney to that player; damage can name a damage type', () => {
    const { hooks, sent } = fakeApp();
    hooks.giveMoney(1, 5000);
    hooks.damage(7, 100, 2, 'armorPiercing');
    expect(sent).toEqual([{ type: 'debug.giveMoney', player: 1, to: 1, amount: 5000 }, { type: 'debug.damage', player: 2, objects: [7], amount: 100, damageType: 'armorPiercing' }]);
  });

  it('damage sends one debug.damage command through the client', () => {
    const { hooks, sent } = fakeApp();
    hooks.damage(7, 300);
    expect(sent).toEqual([{ type: 'debug.damage', player: 1, objects: [7], amount: 300 }]);
    expect(hooks.marker).toBe(QA_DEBUG_MARKER);
    expect(QA_DEBUG_MARKER).toBe('gen-qa-debug-surface');
  });
});
