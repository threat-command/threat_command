// Calder Ford's drone towers were moved into the town after it was dressed, onto houses: no ground within a Warden's capture range was free, so the order was dropped and neither tower
// could ever be taken. Both towers, with the ordinary Warden capture, from each side of the town.
import { describe, expect, it } from 'vitest';
import { compile } from '../../../packages/mapkit/src';
import { readCoreFolder } from '../../../packages/mapkit/cli/coreMaps';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Content, u2050Parts } from '../../../packages/mapkit/cli/u2050Host';
import { createPathProbe, createSim, fromMapPack, spawnMapObjects } from '../../../packages/sim/src';

describe('calder-ford drone towers in the town', () => {
  // from the clear ground 300 out on the side of each start
  it.each([[1325, 1200, 0], [1325, 1200, 1], [1875, 2000, 0], [1875, 2000, 1]])('a Warden takes the tower at (%d, %d), sent from the side of start %d', async (x, y, start) => {
    const folder = await readCoreFolder('calder-ford');
    const src = fromMapPack((await compile(folder, { palette: loadPalette('u2050') })).mapInput());
    const content = u2050Content();
    const parts = u2050Parts(src, content);
    const world = createSim({ seed: 1, content: parts.content ?? content, map: src, players: [{ index: 1, faction: 'u2050.FactionArgent', color: 1, money: 0, relations: [] }], factories: parts.factories, services: parts.services, debugCommands: true });
    parts.bind?.(world);
    spawnMapObjects(world, src);
    const towers = world.objects().filter((o) => o.template.id === 'u2050.obj.DroneTower');
    const tower = towers.find((o) => Math.abs(o.pos.x - x) < 5 && Math.abs(o.pos.y - y) < 5)!;
    for (const o of towers) if (o.id !== tower.id) world.destroy(o.id);
    world.step();
    const probe = createPathProbe(src);
    let spot: { x: number; y: number } | undefined;
    const [sx, sy] = folder.doc.players[start]!.start;
    const toward = Math.atan2(sy - tower.pos.y, sx - tower.pos.x);
    for (let r = 300; r <= 460 && !spot; r += 20) {
      for (let i = 0; i < 24 && !spot; i++) {
        const a = toward + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 12);
        const q = { x: tower.pos.x + r * Math.cos(a), y: tower.pos.y + r * Math.sin(a) };
        if (probe.isClear(q.x, q.y)) spot = q;
      }
    }
    const warden = world.create('u2050.Warden', 1, { x: spot!.x, y: spot!.y, z: world.services.terrain.heightAt(spot!.x, spot!.y) }, 0);
    world.buildComplete(warden);
    for (let i = 0; i < 200; i++) world.step(); // the ability's own reload
    world.enqueue({ type: 'specialPower', player: 1, objects: [warden.id], power: 'u2050.Ability_WardenCapture', target: tower.id } as never);
    for (let i = 0; i < 1800 && tower.owner !== 1; i++) {
      if (warden.slots.body) warden.slots.body.health = 1e9; // fixture: the unheld tower kills a lone Warden; this run is about the walk
      world.step();
    }
    expect(tower.owner).toBe(1);
  }, 120000);
});
