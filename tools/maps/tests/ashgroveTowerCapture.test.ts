// The drone towers of Ashgrove stand between the two carriageways of an underpass. A capturer's stand point under a deck was read as a point ON the deck, so from most sides the unit
// climbed the overpass, stood above the tower and never took it. Both towers, approached from both ends of their underpass, with the ordinary Warden capture and the Kiln Levy's claim.
import { describe, expect, it } from 'vitest';
import { compile } from '../../../packages/mapkit/src';
import { readCoreFolder } from '../../../packages/mapkit/cli/coreMaps';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Content, u2050Parts } from '../../../packages/mapkit/cli/u2050Host';
import { createSim, fromMapPack, spawnMapObjects } from '../../../packages/sim/src';

describe('ashgrove drone towers in the underpasses', () => {
  it.each(['Warden', 'Levy'].flatMap((u) => [[u, 928, 2100], [u, 928, 2700], [u, 3872, 2100], [u, 3872, 2700]] as const))('a %s sent from (%d, %d) takes the tower', async (unit, x, y) => {
    const src = fromMapPack((await compile(await readCoreFolder('ashgrove'), { palette: loadPalette('u2050') })).mapInput());
    const content = u2050Content();
    const parts = u2050Parts(src, content);
    const world = createSim({ seed: 1, content: parts.content ?? content, map: src, players: [{ index: 1, faction: 'u2050.FactionArgent', color: 1, money: 0, relations: [] }], factories: parts.factories, services: parts.services, debugCommands: true });
    parts.bind?.(world);
    spawnMapObjects(world, src);
    const tower = world.objects().find((o) => o.template.id === 'u2050.obj.DroneTower' && Math.abs(o.pos.x - x) < 5)!;
    expect(tower.owner).toBe(0);
    world.step();
    const warden = world.create(`u2050.${unit}`, 1, { x, y, z: world.services.terrain.heightAt(x, y) }, 0);
    world.buildComplete(warden);
    for (let i = 0; i < 200; i++) world.step(); // the ability's own reload
    world.enqueue({ type: 'specialPower', player: 1, objects: [warden.id], power: `u2050.Ability_${unit}Capture`, target: tower.id } as never);
    for (let i = 0; i < 2400 && tower.owner !== 1; i++) {
      if (warden.slots.body) warden.slots.body.health = 1e9; // fixture: the unheld tower kills a lone Warden; this run is about the walk
      world.step();
    }
    expect(tower.owner).toBe(1);
  }, 120000);
});
