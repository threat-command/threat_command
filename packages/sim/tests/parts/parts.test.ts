// The Milestone 5 parts wiring (phase 0 step 5): fragments A..D compose into `realParts`, which the CLI, the browser worker
// and the tests all build their worlds through.
import { describe, expect, it } from 'vitest';
import type { Component, ComponentFactory, PartsFragmentProvider, Services, SimContent } from '../../src';
import { M5_FRAGMENTS, compileContent, createSim, flat, m5Parts, realParts } from '../../src';

const factory = (type: string): ComponentFactory => ({ type, phase: 'normal', status: 'ported', create: (): Component => ({ type, key: type, writeHash: () => {} }) });
const content = (): SimContent => compileContent({ objects: [] });

describe('m5Parts', () => {
  it('has the four work-package fragments in order A, B, C, D; WP-A contributes its factories and no service', () => {
    expect(M5_FRAGMENTS).toHaveLength(4);
    const merged = m5Parts(content());
    expect(merged.factories.map((f) => f.type)).toEqual(expect.arrayContaining(['production', 'productionExit.default', 'productionExit.queue', 'productionExit.supplyCenter', 'powerPlant', 'overcharge', 'radar', 'upgrade.maxHealth', 'onCreate.grantUpgrade', 'death.removeUpgrade']));
    // WP-C: the OCL-driven components, the three containers, the crate pair of modules and the two healers, in that order
    const types = merged.factories.map((f) => f.type);
    const c = ['death.spawn', 'spawn', 'container.transport', 'container.overlord', 'container.helix', 'death.dropCrate', 'crate.money', 'crate.veterancy', 'crate.unit', 'autoHeal', 'baseRegenerate'];
    expect(types.filter((t) => c.includes(t))).toEqual(c);
    expect(merged.services).toEqual({});
    expect(() => merged.bind(createSim({ seed: 1, content: content(), map: flat(20, 20), players: [] }))).not.toThrow();
  });

  it('concatenates factories in fragment order, lets later services win, and binds every fragment once, in order', () => {
    const order: string[] = [];
    const svc = (name: string): Partial<Services> => ({ ocl: { run: () => (order.push(`ocl:${name}`), []) } });
    const mk = (name: string, withService: boolean): PartsFragmentProvider => () => ({
      factories: [factory(`t.${name}`)],
      ...(withService ? { services: svc(name) } : {}),
      bind: () => void order.push(`bind:${name}`),
    });
    const merged = m5Parts(content(), [mk('a', true), mk('b', false), mk('c', true)]);
    expect(merged.factories.map((f) => f.type)).toEqual(['t.a', 't.b', 't.c']);
    const world = createSim({ seed: 1, content: content(), map: flat(20, 20), players: [], services: merged.services });
    merged.bind(world);
    world.services.ocl.run('x', { source: null, pos: { x: 0, y: 0, z: 0 }, yaw: 0, owner: 0 });
    expect(order).toEqual(['bind:a', 'bind:b', 'bind:c', 'ocl:c']);
  });
});

describe('realParts', () => {
  it('adds the M5 factories and services behind the M4 ones, and binds both', () => {
    const map = flat(40, 40);
    const c = content();
    const parts = realParts(map, c);
    expect(parts.services.terrain).toBeDefined();
    expect(parts.services.pathfinder).toBeDefined();
    expect(parts.services.combat).toBeDefined();
    expect(parts.factories.some((f) => f.type === 'physics')).toBe(true);
    const world = createSim({ seed: 1, content: parts.content ?? c, map, players: [], factories: parts.factories, services: parts.services });
    expect(() => parts.bind?.(world)).not.toThrow();
  });

  it('a world without M5 services still has working defaults for them (economy real, the rest stubs)', () => {
    const world = createSim({ seed: 1, content: content(), map: flat(20, 20), players: [{ index: 1, faction: 'a', color: 1, money: 100 }] });
    expect(world.services.economy.canAfford(1, 100)).toBe(true);
    expect(world.services.ocl.run('o', { source: null, pos: { x: 0, y: 0, z: 0 }, yaw: 0, owner: 1 })).toEqual([]);
    expect(world.services.buildAssistant.isLegalToBuild(null, 't', { x: 0, y: 0 }, 0, [])).toBe('genericFailure');
    expect(world.services.buildAssistant.footprint('t', { x: 0, y: 0 }, 0)).toEqual([]);
    expect(world.services.resources.bestWarehouse({} as never)).toBeNull();
  });
});
