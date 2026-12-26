// The launch of a decoy power names the spot its decoys stand on (docs/components/vision.md "Events"): only the caster's own side is told, on the real 2050 rules.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../src';
import { eventVisibleTo } from '../../src';
import { u2050World } from '../fixtures/u2050';

const sim = u2050World(1, undefined, 100, undefined, [
  { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 0, relations: [{ with: 2, relation: 'allies' }, { with: 3, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionFray', color: 2, money: 0, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 3, faction: 'u2050.FactionKiln', color: 3, money: 0 },
]);
const { world } = sim;
const launch = (power: string): SimEvent => ({ type: 'specialPowerFired', tick: 1, player: 1, power, source: 1, pos: { x: 500, y: 500 } });
const told = (power: string): number[] => [1, 2, 3].filter((viewer) => eventVisibleTo(world, viewer, launch(power)));

describe('who is told of a launch', () => {
  it('every power whose object list makes a Ghost is told to the caster and its ally, never to an enemy', () => {
    const ghostLists = new Set([...world.content.ocls].filter(([, l]) => JSON.stringify(l).includes('"u2050.Ghost"')).map(([id]) => id));
    const decoys = new Set<string>();
    for (const t of world.content.templates) for (const c of t.components) {
      const text = JSON.stringify(c);
      if (![...ghostLists].some((id) => text.includes(`"${id}"`))) continue;
      for (const id of world.content.specialPowers.keys()) if (text.includes(`"${id}"`)) decoys.add(id);
    }
    expect([...decoys].sort()).toEqual(['u2050.Power_GhostArmy', 'u2050.Power_Project']);
    for (const id of decoys) expect(told(id), id).toEqual([1, 2]);
  });

  it('any other launch is still public', () => {
    expect(told('u2050.Power_ScrapRain')).toEqual([1, 2, 3]);
    expect(told('u2050.Power_DroneCloud')).toEqual([1, 2, 3]);
  });

  it('the object list a real Ghost Army runs is not told to an enemy that sees the building that cast it (this world has no fog)', () => {
    const hideout = sim.make('u2050.Hideout', 1, 300, 300);
    sim.make('u2050.CommandBunker', 3, 420, 300);
    sim.run(5);
    expect(world.vision.sightOf(3, hideout)).toBe('visible');
    const events: SimEvent[] = [];
    const emit = world.emit.bind(world);
    world.emit = ((e: SimEvent) => { events.push(e); emit(e); }) as typeof world.emit;
    const spot = { x: 850, y: 850, z: 0 };
    world.services.ocl.run('u2050.OCL_GhostArmy', { source: hideout, owner: 1, pos: spot, yaw: 0 });
    world.services.ocl.run('u2050.OCL_ScrapRain', { source: hideout, owner: 1, pos: spot, yaw: 0 });
    const requests = events.filter((e) => e.type === 'oclRequested');
    expect(requests.map((e) => [1, 2, 3].filter((v) => eventVisibleTo(world, v, e)))).toEqual([[1, 2], [1, 2, 3]]);
    expect(world.objects().filter((o) => o.template.id === 'u2050.Ghost')).toHaveLength(10); // the list really ran
  });
});
