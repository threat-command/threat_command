// UI queries (plan 5.7, decision M5-D1): the shapes WP-D codes against. Command buttons come from the same availability verdict
// the command handlers use (tests/commands/availability.test.ts proves the two agree).
import { describe, expect, it } from 'vitest';
import type { BuildAssistant, ProductionSlot, SimObject } from '../../src';
import { checkPlacement, commandButtons, compileContent, createSim, flat, inspect, queues, setCondition } from '../../src';
import { baseRuleset } from '../fixtures/base';
import { aWorld } from '../fixtures/baseA';

function world(over: { buildAssistant?: BuildAssistant } = {}) {
  const content = compileContent(baseRuleset());
  const w = createSim({
    seed: 1, content, map: flat(80, 60),
    players: [{ index: 1, faction: 'fx.FactionUsa', color: 1, money: 10000, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'fx.FactionChina', color: 2 }],
    ...(over.buildAssistant === undefined ? {} : { services: { buildAssistant: over.buildAssistant } }),
  });
  const at = (t: string, owner = 1): SimObject => w.create(t, owner, { x: 100, y: 100, z: 0 }, 0);
  return { w, at };
}

describe('commandButtons', () => {
  const live = (money = 10000) => {
    const a = aWorld({ money });
    const at = (t: string, owner = 1, x = 100): SimObject => a.world.create(t, owner, { x, y: 100, z: 0 }, 0);
    return { a, at };
  };

  it('lists the buttons of the first owned selected object\'s command set with the shared availability verdict', () => {
    const { a, at } = live();
    const cc = at('fx.CommandCenter');
    const buttons = commandButtons(a.world, 1, [cc.id]);
    expect(buttons.map((b) => [b.slot, b.command, b.action, b.state])).toEqual([
      [1, 'fx.CmdBuildDozer', 'unitBuild', 'active'], [2, 'fx.CmdUpgradeRadar', 'objectUpgrade', 'restricted'], [3, 'fx.CmdSupplyLines', 'playerUpgrade', 'active'],
      [13, 'fx.CmdRally', 'setRallyPoint', 'active'], [14, 'fx.CmdSell', 'sell', 'active'],
    ]);
    expect(buttons[1]?.reason).toBe('alreadyOwned'); // the USA command center grants its radar on creation
    expect(buttons[0]).not.toHaveProperty('reason');
  });

  it('a button the player cannot pay for is cantAfford with its reason; hidden buttons stay in their slots', () => {
    const { a, at } = live(500);
    const cc = at('fx.CommandCenter');
    expect(commandButtons(a.world, 1, [cc.id])[0]).toMatchObject({ slot: 1, state: 'cantAfford', reason: 'cannotAfford' });
    const f = at('fx.TestFactory', 1, 400);
    const hidden = commandButtons(a.world, 1, [f.id]).filter((b) => b.state === 'hidden');
    expect(hidden.map((b) => [b.slot, b.reason])).toEqual([[3, 'notBuildable'], [4, 'notBuildable']]);
  });

  it('shows how many of a unit are queued and the front entry\'s progress; a queued upgrade is queued with its progress', () => {
    const { a, at } = live();
    const f = at('fx.TestFactory');
    const plant = at('fx.PowerPlant', 1, 400);
    void plant;
    a.world.enqueue({ type: 'train', player: 1, objects: [f.id], template: 'fx.Plain', count: 2 });
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [f.id], upgrade: 'fx.UpgSci' });
    a.step(30);
    const buttons = commandButtons(a.world, 1, [f.id]);
    const plain = buttons.find((b) => b.command === 'fx.CmdPlain')!;
    expect(plain.count).toBe(2);
    expect(plain.progress).toBeCloseTo(Math.fround(Math.fround(30 / 60) * 100), 3); // 2 s = 60 frames at full power
    expect(buttons.find((b) => b.command === 'fx.CmdPair')).not.toHaveProperty('count');
    expect(buttons.find((b) => b.command === 'fx.CmdSciUpgrade')).toMatchObject({ state: 'restricted' }); // the science is missing: the command was refused
  });

  it('a researching upgrade button is queued and carries the percent when it is at the front', () => {
    const { a, at } = live();
    const cc = at('fx.ChinaCommandCenter');
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [cc.id], upgrade: 'fx.UpgradeRadar' });
    a.step(300);
    const radar = commandButtons(a.world, 1, [cc.id]).find((b) => b.command === 'fx.CmdUpgradeRadar')!;
    expect(radar).toMatchObject({ state: 'queued', reason: 'alreadyQueued', count: 1 });
    expect(radar.progress).toBeCloseTo(50, 3);
  });

  it('ignores objects of other players and objects without a command set', () => {
    const { a, at } = live();
    const theirs = at('fx.CommandCenter', 2);
    const tank = at('fx.Tank');
    expect(commandButtons(a.world, 1, [theirs.id])).toEqual([]);
    expect(commandButtons(a.world, 1, [tank.id])).toEqual([]);
    expect(commandButtons(a.world, 1, [theirs.id, at('fx.Dozer').id]).map((b) => b.command)).toEqual(['fx.CmdBuildPlant', 'fx.CmdBuildBarracks', 'fx.CmdBuildSupplyCenter', 'fx.CmdBuildWarFactory']);
  });

  it('a brown-out greys a powered building\'s buttons (underpowered) except the rally point and sell', () => {
    const { a, at } = live();
    const f = at('fx.TestFactory');
    a.world.setDisabled(f, 'underpowered', true);
    const buttons = commandButtons(a.world, 1, [f.id]);
    expect(buttons.find((b) => b.command === 'fx.CmdPlain')).toMatchObject({ state: 'restricted', reason: 'underpowered' });
    expect(buttons.find((b) => b.command === 'fx.CmdRally')?.state).toBe('active');
    expect(buttons.find((b) => b.command === 'fx.CmdSell')?.state).toBe('active');
  });
});

describe('queues and inspect', () => {
  it('queues reads the production slot and the rally point of the selected producers', () => {
    const { w, at } = world();
    const cc = at('fx.CommandCenter');
    const slot: ProductionSlot & { maxQueue: number } = {
      maxQueue: 7,
      queueUnit: () => ({ ok: true, entry: 1 }), queueUpgrade: () => ({ ok: true, entry: 2 }), cancel: () => true, cancelAll: () => {},
      entries: () => [{ id: 1, kind: 'unit', ref: 'fx.Dozer', percent: 40, quantity: 1, remaining: 1 }],
    };
    expect(queues(w, 1, [cc.id])).toEqual([]); // no production slot yet (the component is unported in phase 0)
    cc.slots.production = slot;
    cc.slots.exit = { reserveDoor: () => null, exitObject: () => {}, setRally: () => {}, rally: () => ({ x: 5, y: 6 }), naturalRally: () => ({ x: 0, y: 0 }) };
    expect(queues(w, 1, [cc.id])).toEqual([{ producer: cc.id, entries: slot.entries(), rally: { x: 5, y: 6 }, maxEntries: 7 }]);
    expect(queues(w, 2, [cc.id])).toEqual([]);
  });

  it('inspect reports construction, disabled flags and null for a missing object', () => {
    const { w, at } = world();
    const patriot = at('fx.Patriot');
    setCondition(patriot.conditions, 'damaged');
    w.setDisabled(patriot, 'underpowered', true);
    w.setDisabled(patriot, 'held', true);
    expect(inspect(w, patriot.id)).toEqual({ id: patriot.id, health: 0, maxHealth: 0, construction: -1, boxes: 0, passengers: [], rally: null, disabled: ['held', 'underpowered'], guardRadius: 360 });
    expect(inspect(w, 999)).toBeNull();
  });
});

describe('checkPlacement', () => {
  it('asks the build assistant with the dozer, the template, the position and yaw, and the standard checks', () => {
    const calls: unknown[] = [];
    const assistant: BuildAssistant = {
      isLegalToBuild: (builder, template, pos, yaw, flags) => (calls.push([builder?.id, template, pos, yaw, [...flags]]), 'notFlatEnough'),
      sell: () => false, cancelConstruction: () => false, footprint: () => [], step: () => {}, writeHash: () => {},
    };
    const { w, at } = world({ buildAssistant: assistant });
    const dozer = at('fx.Dozer');
    expect(checkPlacement(w, 1, dozer.id, 'fx.PowerPlant', { x: 10, y: 20 }, 0.5)).toBe('notFlatEnough');
    expect(calls).toEqual([[dozer.id, 'fx.PowerPlant', { x: 10, y: 20 }, 0.5, ['terrain', 'clearPath', 'noOverlap', 'shroud']]]);
    expect(checkPlacement(w, 2, dozer.id, 'fx.PowerPlant', { x: 10, y: 20 }, 0)).toBe('genericFailure'); // not the player's dozer
  });
});
