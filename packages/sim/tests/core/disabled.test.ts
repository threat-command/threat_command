// Disabled flags and the scheduler rule (Milestone 5 phase 0; docs/components/disabled.md; mutation 1 of plan 11.1).
// A module of a disabled object runs only when the object's flags intersect the module's processable set.
import { describe, expect, it } from 'vitest';
import { DISABLED_NAMES, disabledBit, disabledMask } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, DisabledType, HashWriter } from '../../src';
import { mayUpdateWhileDisabled, processableMask } from '../../src';
import { makeWorld } from '../fixtures/core';

interface Counts { [type: string]: number }

/** A component that counts its updates and records disabled edges; `process` is what its factory lets it update under. */
function counting(type: string, process: ComponentFactory['disabledTypesToProcess'], counts: Counts, edges: string[]): ComponentFactory {
  return {
    type,
    phase: 'normal',
    status: 'ported',
    ...(process === undefined ? {} : { disabledTypesToProcess: process }),
    create(obj): Component {
      return {
        type,
        key: type,
        update: () => {
          counts[type] = (counts[type] ?? 0) + 1;
          return 1;
        },
        onDisabledEdge: (_ctx, becoming) => void edges.push(`${type}:${obj.id}:${becoming}`),
        writeHash: (h: HashWriter) => h.u32(counts[type] ?? 0),
      };
    },
  };
}

function setup() {
  const counts: Counts = {};
  const edges: string[] = [];
  const w = makeWorld({
    templates: [{ id: 't', components: [{ type: 'test.none', key: 'a', config: {} }, { type: 'test.held', key: 'b', config: {} }, { type: 'test.all', key: 'c', config: {} }] }],
    factories: [counting('test.none', undefined, counts, edges), counting('test.held', ['held'], counts, edges), counting('test.all', 'all', counts, edges)],
  });
  const o = w.create('t', 1, { x: 10, y: 10, z: 0 }, 0);
  return { w, o, counts, edges };
}

describe('disabled names', () => {
  it('are the 13 types of EA DisabledTypes.cpp in order, then the GLA milestone sabotaged', () => {
    expect(DISABLED_NAMES).toEqual(['default', 'hacked', 'emp', 'held', 'paralyzed', 'unmanned', 'underpowered', 'freefall', 'awestruck', 'brainwashed', 'subdued', 'scriptDisabled', 'scriptUnderpowered', 'sabotaged']);
    expect(disabledBit('held')).toBe(3);
    expect(disabledBit('underpowered')).toBe(6);
    expect(disabledMask(['held', 'underpowered'])).toBe((1 << 3) | (1 << 6));
    expect(() => disabledBit('nope')).toThrow(/unknown disabled type/);
  });

  it('the scheduler rule: an enabled object always runs, a disabled one only on an intersecting flag', () => {
    expect(mayUpdateWhileDisabled(0, 0)).toBe(true);
    expect(mayUpdateWhileDisabled(0b1000000, 0)).toBe(false);
    expect(mayUpdateWhileDisabled(0b1000000, 0b0001000)).toBe(false);
    expect(mayUpdateWhileDisabled(0b1001000, 0b0001000)).toBe(true);
    expect(processableMask({})).toBe(0);
    expect(processableMask({ disabledTypesToProcess: 'all' })).toBe(0xffffffff);
    expect(processableMask({ disabledTypesToProcess: ['held', 'emp'] })).toBe((1 << 3) | (1 << 2));
  });
});

describe('World.setDisabled and the scheduler', () => {
  it('an enabled object runs every module every tick', () => {
    const { w, counts } = setup();
    w.step();
    w.step();
    expect(counts).toEqual({ 'test.none': 2, 'test.held': 2, 'test.all': 2 });
  });

  it('a disabled object runs only the modules that process one of its flags', () => {
    const { w, o, counts } = setup();
    w.step();
    w.setDisabled(o, 'underpowered', true);
    w.step();
    w.step();
    // only `all` kept running; `none` and `held` (which processes `held`, not `underpowered`) slept
    expect(counts).toEqual({ 'test.none': 1, 'test.held': 1, 'test.all': 3 });
    w.setDisabled(o, 'held', true);
    w.step();
    expect(counts).toEqual({ 'test.none': 1, 'test.held': 2, 'test.all': 4 }); // `held` now intersects
  });

  it('a module skipped while disabled runs on the first tick after the object is enabled again', () => {
    const { w, o, counts } = setup();
    w.step();
    w.setDisabled(o, 'underpowered', true);
    w.step();
    w.setDisabled(o, 'underpowered', false);
    w.step();
    expect(counts['test.none']).toBe(2);
    expect(counts['test.held']).toBe(2);
  });

  it('R3: a module disabled earlier in the same tick does not run (the check is repeated before each update)', () => {
    const counts: Counts = {};
    const disabler: ComponentFactory = {
      type: 'test.disabler',
      phase: 'initial',
      status: 'ported',
      create(obj, _config, ctx): Component {
        return { type: 'test.disabler', key: 'd', update: () => (ctx.world.setDisabled(obj, 'emp', true), Number.POSITIVE_INFINITY), writeHash: () => {} };
      },
    };
    const w = makeWorld({
      templates: [{ id: 't', components: [{ type: 'test.disabler', key: 'd', config: {} }, { type: 'test.none', key: 'a', config: {} }] }],
      factories: [disabler, counting('test.none', undefined, counts, [])],
    });
    w.create('t', 1, { x: 0, y: 0, z: 0 }, 0);
    w.step(); // `initial` runs first and disables the object; the `normal` module was already collected as due
    expect(counts['test.none'] ?? 0).toBe(0);
  });

  it('calls onDisabledEdge once when the first flag is set and once when the last is cleared', () => {
    const { w, o, edges } = setup();
    w.setDisabled(o, 'underpowered', true);
    w.setDisabled(o, 'held', true); // already disabled: no edge
    w.setDisabled(o, 'underpowered', false); // still disabled by `held`: no edge
    expect(edges.filter((e) => e.startsWith('test.none'))).toEqual([`test.none:${o.id}:true`]);
    w.setDisabled(o, 'held', false);
    expect(edges.filter((e) => e.startsWith('test.none'))).toEqual([`test.none:${o.id}:true`, `test.none:${o.id}:false`]);
    w.setDisabled(o, 'held', false); // idempotent
    expect(edges.filter((e) => e.startsWith('test.none'))).toHaveLength(2);
  });

  it('every disabled type has its own bit, and the flags are part of the state hash', () => {
    const { w, o } = setup();
    const base = w.hash();
    const seen = new Set<number>();
    for (const name of DISABLED_NAMES) {
      w.setDisabled(o, name as DisabledType, true);
      seen.add(o.disabled[0] as number);
      expect(w.hash()).not.toBe(base);
      w.setDisabled(o, name as DisabledType, false);
    }
    expect(seen.size).toBe(14);
    expect(o.disabled[0]).toBe(0);
    expect(w.hash()).toBe(base);
  });
});
