// Milestone 5 phase 0 kernel hooks other than scheduling: wakeIn, creation under construction, completeConstruction,
// buildComplete, energy accounting on the world hooks, and the debug commands (plan 5.1, 5.2, 5.5, 3.4 row 2).
import { describe, expect, it } from 'vitest';
import type { Component, ComponentFactory, SimEvent } from '../../src';
import { CONSTRUCTION_COMPLETE, hasCondition, hasStatus, setCondition } from '../../src';
import { makeRankedContent, makeWorld } from '../fixtures/core';

const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const P = { x: 0, y: 0, z: 0 };

/** Logs `build`, `edge` and update ticks of `test.hooks`. */
function hooks(log: string[]): ComponentFactory {
  return {
    type: 'test.hooks',
    phase: 'normal',
    status: 'ported',
    create(obj): Component {
      return {
        type: 'test.hooks',
        key: 'h',
        update: (ctx) => (log.push(`update@${ctx.tick}`), Number.POSITIVE_INFINITY),
        onBuildComplete: () => void log.push(`build:${obj.id}`),
        writeHash: () => {},
      };
    },
  };
}

describe('World.wakeIn', () => {
  it('wakes a sleeping component N ticks from now, never later than it was due, and rejects N < 1', () => {
    const log: string[] = [];
    const w = makeWorld({ templates: [{ id: 't', components: [{ type: 'test.hooks', key: 'h', config: {} }] }], factories: [hooks(log)] });
    const o = w.create('t', 1, P, 0);
    w.step(); // runs once at tick 1 and sleeps forever
    expect(log).toEqual(['update@1']);
    w.wakeIn(o, o.components[0] as Component, 3); // called after tick 1, so due on tick 4
    for (let i = 0; i < 4; i++) w.step(); // ticks 2..5
    expect(log).toEqual(['update@1', 'update@4']);
    w.wakeIn(o, o.components[0] as Component, 5); // due tick 10
    w.wakeIn(o, o.components[0] as Component, 2); // sooner wins: tick 7
    w.wakeIn(o, o.components[0] as Component, 9); // later never delays it
    for (let i = 0; i < 6; i++) w.step(); // ticks 6..11
    expect(log).toEqual(['update@1', 'update@4', 'update@7']);
    expect(() => w.wakeIn(o, o.components[0] as Component, 0)).toThrow(/integer >= 1/);
  });
});

describe('creation, construction and buildComplete', () => {
  it('an object created under construction is at 0 percent, has the status, and does not count for power or run upgrades', () => {
    const w = makeWorld({ templates: [{ id: 'plant', components: [], energy: { production: 5, bonus: 0 } }] });
    const o = w.create('plant', 1, P, 0, { underConstruction: true });
    expect(hasStatus(o.status, 'underConstruction')).toBe(true);
    expect(o.constructionPercent).toBe(0);
    expect(w.players[1]?.energyProduction).toBe(0);
    const done = w.create('plant', 1, P, 0);
    expect(done.constructionPercent).toBe(CONSTRUCTION_COMPLETE);
    expect(w.players[1]?.energyProduction).toBe(5);
  });

  it('completeConstruction clears the status and conditions, counts the energy, runs onBuildComplete once and emits the event', () => {
    const log: string[] = [];
    const w = makeWorld({
      templates: [{ id: 'plant', components: [{ type: 'test.hooks', key: 'h', config: {} }], energy: { production: 5, bonus: 0 } }],
      factories: [hooks(log)],
    });
    const o = w.create('plant', 1, P, 0, { underConstruction: true });
    o.constructionPercent = 60;
    setCondition(o.conditions, 'awaitingConstruction');
    setCondition(o.conditions, 'partiallyConstructed');
    w.step();
    w.completeConstruction(o, null);
    w.completeConstruction(o, null); // idempotent
    expect(hasStatus(o.status, 'underConstruction')).toBe(false);
    expect(o.constructionPercent).toBe(CONSTRUCTION_COMPLETE);
    expect(hasCondition(o.conditions, 'awaitingConstruction')).toBe(false);
    expect(hasCondition(o.conditions, 'partiallyConstructed')).toBe(false);
    expect(w.players[1]?.energyProduction).toBe(5);
    expect(log.filter((l) => l.startsWith('build'))).toEqual([`build:${o.id}`]);
    expect(ofType(w.step().events, 'constructionCompleted')).toEqual([{ type: 'constructionCompleted', tick: 1, builder: null, id: o.id }]); // emitted between ticks 1 and 2, so stamped 1
  });

  it('buildComplete is idempotent and is not run by create', () => {
    const log: string[] = [];
    const w = makeWorld({ templates: [{ id: 't', components: [{ type: 'test.hooks', key: 'h', config: {} }] }], factories: [hooks(log)] });
    const o = w.create('t', 1, P, 0);
    expect(log).toEqual([]);
    w.buildComplete(o);
    w.buildComplete(o);
    expect(log).toEqual([`build:${o.id}`]);
  });

  it('records the producer and the object-level fields in the hash', () => {
    const w = makeWorld({ templates: [{ id: 't', components: [] }] });
    const a = w.create('t', 1, P, 0);
    const base = w.hash();
    a.producer = 7;
    expect(w.hash()).not.toBe(base);
    a.producer = null;
    a.builder = 7;
    expect(w.hash()).not.toBe(base);
    a.builder = null;
    a.containedBy = 7;
    expect(w.hash()).not.toBe(base);
    a.containedBy = null;
    a.constructionPercent = 50;
    expect(w.hash()).not.toBe(base);
    a.constructionPercent = CONSTRUCTION_COMPLETE;
    a.commandSet = 'cs';
    expect(w.hash()).not.toBe(base);
    a.commandSet = null;
    expect(w.hash()).toBe(base);
  });
});

describe('energy accounting on the world hooks', () => {
  const templates = [
    { id: 'plant', components: [], energy: { production: 5, bonus: 3 } },
    { id: 'factory', components: [], energy: { production: -2, bonus: 0 } },
    { id: 'tower', components: [], kinds: ['structure', 'powered'], energy: { production: -3, bonus: 0 } },
  ];

  it('producers and consumers join on create and leave on destroy', () => {
    const w = makeWorld({ templates });
    const plant = w.create('plant', 1, P, 0);
    w.create('factory', 1, P, 0);
    expect([w.players[1]?.energyProduction, w.players[1]?.energyConsumption]).toEqual([5, 2]);
    expect(w.players[2]?.energyProduction).toBe(0);
    w.destroy(plant.id);
    expect(w.players[1]?.energyProduction).toBe(0);
    w.destroy(plant.id); // idempotent
    expect(w.players[1]?.energyProduction).toBe(0);
  });

  it('the control-rods bonus adds to and removes from the production', () => {
    const w = makeWorld({ templates });
    const plant = w.create('plant', 1, P, 0);
    w.services.economy.addPowerBonus(plant, true);
    expect(w.players[1]?.energyProduction).toBe(8);
    w.services.economy.addPowerBonus(plant, false);
    expect(w.players[1]?.energyProduction).toBe(5);
  });

  it('a brown-out disables powered objects (and only those), and ends when production catches up', () => {
    const w = makeWorld({ templates });
    const tower = w.create('tower', 1, P, 0);
    const factory = w.create('factory', 1, P, 0);
    const other = w.create('tower', 2, P, 0);
    expect(w.players[1]?.brownOut).toBe(true);
    expect(tower.disabled[0]).toBe(1 << 6); // underpowered
    expect(factory.disabled[0]).toBe(0); // consumers that are not `powered` keep working
    expect(other.disabled[0]).toBe(1 << 6); // player 2 has its own consumption 3 against 0
    const plant = w.create('plant', 1, P, 0);
    expect(w.players[1]?.brownOut).toBe(false);
    expect(tower.disabled[0]).toBe(0);
    expect(other.disabled[0]).toBe(1 << 6); // another player's plant does not help
    w.destroy(plant.id);
    expect(w.players[1]?.brownOut).toBe(true);
    expect(tower.disabled[0]).toBe(1 << 6);
  });

  it('a powered object created during a brown-out is disabled at once', () => {
    const w = makeWorld({ templates });
    w.create('factory', 1, P, 0);
    const late = w.create('tower', 1, P, 0);
    expect(late.disabled[0]).toBe(1 << 6);
  });

  it('a disabled producer stops counting and counts again when enabled (Object.cpp:3796)', () => {
    const w = makeWorld({ templates });
    const plant = w.create('plant', 1, P, 0);
    w.setDisabled(plant, 'emp', true);
    expect(w.players[1]?.energyProduction).toBe(0);
    w.setDisabled(plant, 'hacked', true); // a second flag: no change
    w.setDisabled(plant, 'emp', false);
    expect(w.players[1]?.energyProduction).toBe(0);
    w.setDisabled(plant, 'hacked', false);
    expect(w.players[1]?.energyProduction).toBe(5);
    w.setDisabled(plant, 'emp', true);
    w.destroy(plant.id); // a disabled producer leaving does not subtract again
    expect(w.players[1]?.energyProduction).toBe(0);
  });

  it('an energy change emits powerChanged with the totals and the brown-out flag', () => {
    const w = makeWorld({ templates });
    w.create('factory', 1, P, 0);
    w.create('plant', 1, P, 0);
    const events = ofType(w.step().events, 'powerChanged').filter((e) => e.player === 1);
    expect(events.map((e) => [e.production, e.consumption, e.brownOut])).toEqual([[0, 2, true], [5, 2, false]]);
  });
});

describe('debug commands', () => {
  const w0 = () => makeWorld({ templates: [{ id: 't', components: [], energy: { production: 4, bonus: 0 } }], debugCommands: true });

  it('giveMoney deposits (or withdraws, floored at 0) and emits moneyChanged', () => {
    const w = w0();
    w.enqueue({ type: 'debug.giveMoney', player: 1, to: 2, amount: 300 });
    const first = w.step();
    expect(w.players[2]?.money).toBe(300);
    expect(ofType(first.events, 'moneyChanged')).toEqual([{ type: 'moneyChanged', tick: 1, player: 2, delta: 300, balance: 300, reason: 'debug' }]);
    w.enqueue({ type: 'debug.giveMoney', player: 1, to: 2, amount: -1000 });
    w.step();
    expect(w.players[2]?.money).toBe(0);
  });

  it('addSkillPoints raises the rank at the ruleset\'s thresholds', () => {
    const w = makeWorld({ content: makeRankedContent([{ id: 't', components: [], energy: { production: 4, bonus: 0 } }]), debugCommands: true });
    w.enqueue({ type: 'debug.addSkillPoints', player: 1, to: 1, amount: 799 });
    w.step();
    expect(w.players[1]?.rankLevel).toBe(1);
    w.enqueue({ type: 'debug.addSkillPoints', player: 1, to: 1, amount: 1 });
    const r = w.step();
    expect(w.players[1]?.rankLevel).toBe(2);
    expect(ofType(r.events, 'rankChanged')).toEqual([{ type: 'rankChanged', tick: 2, player: 1, level: 2 }]);
  });

  it('complete finishes a structure under construction', () => {
    const w = w0();
    const o = w.create('t', 1, P, 0, { underConstruction: true });
    w.enqueue({ type: 'debug.complete', player: 1, objects: [o.id] });
    w.step();
    expect(o.constructionPercent).toBe(CONSTRUCTION_COMPLETE);
    expect(w.players[1]?.energyProduction).toBe(4);
  });

  it('debug commands are refused unless the world accepts them', () => {
    const w = makeWorld({ templates: [{ id: 't', components: [] }] });
    w.enqueue({ type: 'debug.giveMoney', player: 1, to: 1, amount: 5 });
    expect(ofType(w.step().events, 'commandRejected').map((e) => e.reason)).toEqual(['debugDisabled']);
    expect(w.players[1]?.money).toBe(0);
  });
});
