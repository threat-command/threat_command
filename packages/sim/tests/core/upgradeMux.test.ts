// The upgrade mux and the object-upgrade hooks (Milestone 5 phase 0; plan 3.6; docs/components/upgrade-mux.md).
import { describe, expect, it } from 'vitest';
import type { Component, ComponentFactory, UpgradeModuleHandle } from '../../src';
import { wouldUpgrade } from '../../src';
import { makeWorld } from '../fixtures/core';

interface MuxConfig { triggeredBy: string[]; conflictsWith?: string[]; requiresAll?: boolean; removes?: string[] }

/** `test.upgrade` is an upgrade module: it logs `apply:<key>` / `reset:<key>` and exposes the mux handle. */
function upgradeFactory(log: string[]): ComponentFactory {
  return {
    type: 'test.upgrade',
    phase: 'normal',
    status: 'ported',
    create(_obj, config): Component {
      const c = config as MuxConfig & { key: string };
      const handle: UpgradeModuleHandle = {
        triggeredBy: c.triggeredBy,
        conflictsWith: c.conflictsWith ?? [],
        requiresAll: c.requiresAll ?? false,
        removes: c.removes ?? [],
        executed: false,
        apply: () => void log.push(`apply:${c.key}`),
        reset: () => void log.push(`reset:${c.key}`),
      };
      return { type: 'test.upgrade', key: c.key, upgrade: handle, writeHash: (h) => h.bool(handle.executed) };
    },
  };
}

const mod = (key: string, c: MuxConfig) => ({ type: 'test.upgrade', key, config: { key, ...c } });

function setup(modules: ReturnType<typeof mod>[], opts: { underConstruction?: boolean } = {}) {
  const log: string[] = [];
  const w = makeWorld({ templates: [{ id: 't', components: modules }], factories: [upgradeFactory(log)], debugCommands: true });
  const o = w.create('t', 1, { x: 0, y: 0, z: 0 }, 0, opts.underConstruction ? { underConstruction: true } : undefined);
  return { w, o, log };
}

describe('wouldUpgrade (the pure rule)', () => {
  const h = (over: Partial<UpgradeModuleHandle>): UpgradeModuleHandle => ({ triggeredBy: ['a'], conflictsWith: [], requiresAll: false, removes: [], executed: false, apply: () => {}, ...over });
  it('any trigger fires an `any` module, every trigger a `requiresAll` one', () => {
    expect(wouldUpgrade(h({ triggeredBy: ['a', 'b'] }), new Set(['b']))).toBe(true);
    expect(wouldUpgrade(h({ triggeredBy: ['a', 'b'], requiresAll: true }), new Set(['b']))).toBe(false);
    expect(wouldUpgrade(h({ triggeredBy: ['a', 'b'], requiresAll: true }), new Set(['a', 'b']))).toBe(true);
  });
  it('a conflict blocks, an executed module does not fire again, and no triggers means always', () => {
    expect(wouldUpgrade(h({ conflictsWith: ['x'] }), new Set(['a', 'x']))).toBe(false);
    expect(wouldUpgrade(h({ executed: true }), new Set(['a']))).toBe(false);
    expect(wouldUpgrade(h({ triggeredBy: [] }), new Set())).toBe(true);
    expect(wouldUpgrade(h({}), new Set())).toBe(false);
  });
});

describe('World.updateUpgradeModules and the object-upgrade hooks', () => {
  it('a module fires once, when its trigger arrives, and not again', () => {
    const { w, o, log } = setup([mod('m', { triggeredBy: ['u1'] })]);
    expect(log).toEqual([]);
    w.giveObjectUpgrade(o, 'u1');
    w.giveObjectUpgrade(o, 'u1');
    w.updateUpgradeModules(o);
    expect(log).toEqual(['apply:m']);
    expect(o.upgrades.has('u1')).toBe(true);
  });

  it('a module with no triggers fires when the object is created', () => {
    const { log } = setup([mod('m', { triggeredBy: [] })]);
    expect(log).toEqual(['apply:m']);
  });

  it('requiresAllTriggers waits for every trigger', () => {
    const { w, o, log } = setup([mod('m', { triggeredBy: ['a', 'b'], requiresAll: true })]);
    w.giveObjectUpgrade(o, 'a');
    expect(log).toEqual([]);
    w.giveObjectUpgrade(o, 'b');
    expect(log).toEqual(['apply:m']);
  });

  it('conflictsWith blocks a module whose conflicting upgrade is owned (mutation 10: the second rider is not applied)', () => {
    const { w, o, log } = setup([mod('first', { triggeredBy: ['a'], conflictsWith: ['b'] }), mod('second', { triggeredBy: ['b'], conflictsWith: ['a'] })]);
    w.giveObjectUpgrade(o, 'a');
    w.giveObjectUpgrade(o, 'b');
    expect(log).toEqual(['apply:first']); // `second` conflicts with the owned `a`
  });

  it('removesUpgrades run before the effect and reset the modules the removed upgrade had triggered', () => {
    const { w, o, log } = setup([mod('basic', { triggeredBy: ['old'] }), mod('better', { triggeredBy: ['new'], removes: ['old'] })]);
    w.giveObjectUpgrade(o, 'old');
    w.giveObjectUpgrade(o, 'new');
    expect(log).toEqual(['apply:basic', 'reset:basic', 'apply:better']);
    expect(o.upgrades.has('old')).toBe(false);
  });

  it('removeObjectUpgrade resets an executed module so it can fire again', () => {
    const { w, o, log } = setup([mod('m', { triggeredBy: ['u'] })]);
    w.giveObjectUpgrade(o, 'u');
    w.removeObjectUpgrade(o, 'u');
    w.removeObjectUpgrade(o, 'u'); // not owned: nothing
    w.giveObjectUpgrade(o, 'u');
    expect(log).toEqual(['apply:m', 'reset:m', 'apply:m']);
  });

  it('a player upgrade reaches every object of the player through the economy, and not other players', () => {
    const log: string[] = [];
    const w = makeWorld({ templates: [{ id: 't', components: [mod('m', { triggeredBy: ['pu'] })] }], factories: [upgradeFactory(log)] });
    const mine = w.create('t', 1, { x: 0, y: 0, z: 0 }, 0);
    const theirs = w.create('t', 2, { x: 0, y: 0, z: 0 }, 0);
    w.services.economy.addPlayerUpgrade(1, 'pu');
    expect(log).toEqual(['apply:m']);
    expect(mine.components[0]?.upgrade?.executed).toBe(true);
    expect(theirs.components[0]?.upgrade?.executed).toBe(false);
    expect(w.players[1]?.upgrades.has('pu')).toBe(true);
  });

  it('nothing fires while the object is under construction; completing it runs the modules', () => {
    const { w, o, log } = setup([mod('m', { triggeredBy: ['u'] })], { underConstruction: true });
    w.giveObjectUpgrade(o, 'u');
    expect(log).toEqual([]);
    w.completeConstruction(o, null);
    expect(log).toEqual(['apply:m']);
  });

  it('debug.setUpgrade gives or removes an object upgrade, and a player upgrade by the ruleset type', () => {
    const { w, o, log } = setup([mod('m', { triggeredBy: ['u'] })]);
    w.enqueue({ type: 'debug.setUpgrade', player: 1, objects: [o.id], upgrade: 'u', on: true });
    w.step();
    expect(log).toEqual(['apply:m']);
    w.enqueue({ type: 'debug.setUpgrade', player: 1, objects: [o.id], upgrade: 'u', on: false });
    w.step();
    expect(log).toEqual(['apply:m', 'reset:m']);
  });
});

describe('executed flags are hashed through the module', () => {
  it('firing a module changes the world hash', () => {
    const { w, o } = setup([mod('m', { triggeredBy: ['u'] })]);
    const before = w.hash();
    w.giveObjectUpgrade(o, 'u');
    expect(w.hash()).not.toBe(before);
  });
});
