// A real capture and retake on the committed core maps with the committed 2050 rules (docs/components/objective.md; docs/components/hold-to-claim.md): a Kiln Levy is sent from clear
// ground ~300 out, its hold-to-claim walks it in and fills only after it arrives, the factory turns Kiln's and releases Kiln's group; an Argent Warden then walks in and takes it back,
// and the factory releases Argent's group. Both transitions are the units' ordinary capture abilities; nothing here calls `changeOwner`.
//
// Fixture conditions, not normal match play: the map's unheld cannon and drone towers are stood down (destroyed) so the run is about the factory path and not the guns, and the first
// release group is removed once it has been observed so the retake is the Warden's alone. The first Levy is also given an ordinary retreat to Kiln's start before the Warden comes:
// left at its capture point it keeps shooting the Warden on Ironvale and kills it with 37 ticks of capture preparation left (the matched control), so the retake could never be the
// factory's. With the retreat the Levy is home, alive, long before the Warden arrives, and both maps retake.
import { describe, expect, it } from 'vitest';
import { compile } from '../../../packages/mapkit/src';
import { readCoreFolder } from '../../../packages/mapkit/cli/coreMaps';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Content, u2050Parts } from '../../../packages/mapkit/cli/u2050Host';
import { claimsOf } from '../../../packages/sim/src/combat/claims';
import { TICKS_PER_SECOND, createPathProbe, createSim, fromMapPack, spawnMapObjects } from '../../../packages/sim/src';
import type { PlayerSetup, SimObject, World } from '../../../packages/sim/src';

const FACTION = ['u2050.FactionArgent', 'u2050.FactionKiln', 'u2050.FactionFray', 'u2050.FactionNullDirective'] as const;
const LEVY_CLAIM = 'u2050.Ability_LevyCapture';
const WARDEN_CAPTURE = 'u2050.Ability_WardenCapture';
/** The factory's group period in the committed rules: 60 s. */
const PERIOD = 60 * TICKS_PER_SECOND;
/** The capture abilities' 6 s reload with a margin, so the press cannot land on a recharging button. */
const READY = 200;
/** The same wait on every map between the first Levy's retreat and the Warden, so both runs are the same fixture. */
const WITHDRAW = 720;

/** Clear ground `radius` out from (cx, cy), searched in rings: the Levy and the Warden are both put here. */
function clearSpot(probe: ReturnType<typeof createPathProbe>, cx: number, cy: number, radius: number): { x: number; y: number } {
  for (let r = radius; r <= radius + 160; r += 20) {
    for (let a = 0; a < 24; a++) {
      const q = { x: cx + r * Math.cos((a * Math.PI) / 12), y: cy + r * Math.sin((a * Math.PI) / 12) };
      if (probe.isClear(q.x, q.y)) return q;
    }
  }
  throw new Error(`no clear ground near ${cx},${cy}`);
}

describe.each(['calder-ford', 'ironvale'] as const)('%s factory capture and retake', (slug) => {
  it('a Kiln Levy takes the neutral factory and it releases 4 Levies and a Breaker; an Argent Warden takes it back and it releases 2 Wardens and a Dart', async () => {
    const folder = await readCoreFolder(slug);
    const compiled = await compile(folder, { palette: loadPalette('u2050') });
    const src = fromMapPack(compiled.mapInput());
    const probe = createPathProbe(src);
    const content = u2050Content();
    const parts = u2050Parts(src, content);
    const n = folder.doc.players.length;
    // every player is every other player's enemy: Kiln may claim the neutral factory, and the Warden may take it back from Kiln
    const players: PlayerSetup[] = Array.from({ length: n }, (_, i) => ({
      index: i + 1,
      faction: FACTION[i % FACTION.length]!,
      color: i + 1,
      money: 0,
      relations: Array.from({ length: n }, (_, j) => j + 1).filter((j) => j !== i + 1).map((j) => ({ with: j, relation: 'enemies' as const })),
    }));
    const world: World = createSim({ seed: 1, content: parts.content ?? content, map: src, players, factories: parts.factories, services: parts.services, debugCommands: true });
    parts.bind?.(world);
    spawnMapObjects(world, src);
    // fixture condition: the unheld cannon and drone towers shoot everyone in reach; this run is the factory path, not the guns
    for (const o of world.objects()) if (/^u2050\.obj\.(MisfireCannon|DroneTower)$/.test(o.template.id)) world.destroy(o.id);
    world.step();

    const factory = world.objects().find((o) => o.template.id === 'u2050.obj.WarFactory');
    if (factory === undefined) throw new Error(`${slug}: no war factory`);
    expect(factory.owner, 'the factory starts neutral').toBe(0);

    const zAt = (x: number, y: number): number => world.services.terrain.heightAt(x, y);
    const make = (template: string, owner: number, at: { x: number; y: number }): SimObject => {
      const o = world.create(template, owner, { x: at.x, y: at.y, z: zAt(at.x, at.y) }, 0);
      world.buildComplete(o);
      return o;
    };
    const spawn = clearSpot(probe, factory.pos.x, factory.pos.y, 300);
    const levy = make('u2050.Levy', 2, spawn);
    for (let i = 0; i < READY; i++) world.step(); // the ability is ready 6 s after the Levy exists

    // the capture is the ordinary Levy ability: the press is accepted and the power's own walk-in takes it to the stand point
    expect(Math.hypot(levy.pos.x - factory.pos.x, levy.pos.y - factory.pos.y), 'the Levy is sent from far out').toBeGreaterThan(250);
    world.enqueue({ type: 'specialPower', player: 2, objects: [levy.id], power: LEVY_CLAIM, target: factory.id } as never);
    expect(world.step().events.filter((e) => e.type === 'commandRejected'), 'the claim press is accepted').toEqual([]);

    let arrivedTick: number | null = null;
    let firstProgressTick: number | null = null;
    let progressWhileWalking = -1;
    let maxProgress = 0;
    let ownerTick: number | null = null;
    const pressTick = world.tick;
    for (let t = 0; t < 1500 && ownerTick === null; t++) {
      world.step();
      const claim = claimsOf(world)?.of(factory.id);
      if (claim !== undefined) {
        maxProgress = Math.max(maxProgress, claim.progress);
        if (claim.arrived && arrivedTick === null) arrivedTick = world.tick - pressTick;
        if (claim.progress > 0 && firstProgressTick === null) firstProgressTick = world.tick - pressTick;
        if (t === 30) progressWhileWalking = claim.progress;
      }
      if (factory.owner === 2 && ownerTick === null) ownerTick = world.tick;
    }
    expect(progressWhileWalking, 'the hold does not run while the Levy is still walking in').toBe(0);
    expect(arrivedTick, 'the Levy walked to the factory').not.toBeNull();
    expect(arrivedTick!).toBeGreaterThan(30);
    expect(firstProgressTick, 'the hold starts only once it has arrived').toBe(arrivedTick);
    expect(ownerTick, 'the factory turns Kiln\'s within the claim time').not.toBeNull();
    expect(factory.owner).toBe(2);
    expect(maxProgress).toBeGreaterThan(0);

    // the factory's first held period: the holder's own group
    const before = new Set(world.objects().map((o) => o.id));
    for (let i = 0; i < PERIOD + 1; i++) world.step();
    const kilnGroup = world.objects().filter((o) => o.id > 0 && !before.has(o.id) && o.producer === factory.id);
    expect(kilnGroup.map((o) => o.template.id), 'the factory releases four Levies and a Breaker for Kiln').toEqual(['u2050.Levy', 'u2050.Levy', 'u2050.Levy', 'u2050.Levy', 'u2050.Breaker']);
    expect(kilnGroup.every((o) => o.owner === 2), 'and they are Kiln\'s').toBe(true);

    // fixture condition: the release has been witnessed; clear it so the retake is the Warden's alone
    for (const o of kilnGroup) world.destroy(o.id);

    // the first claimer withdraws: an ordinary move order to Kiln's own start, and the same wait on both maps
    const [homeX, homeY] = folder.doc.players[1]!.start;
    world.enqueue({ type: 'move', player: 2, objects: [levy.id], to: { x: homeX, y: homeY } });
    for (let i = 0; i < WITHDRAW; i++) world.step();
    expect(world.get(levy.id), 'the first claimer is alive after its retreat').toBeDefined();
    expect(levy.slots.body?.health ?? 0, 'the first claimer is alive after its retreat').toBeGreaterThan(0);
    expect(Math.hypot(levy.pos.x - factory.pos.x, levy.pos.y - factory.pos.y), 'the first claimer has left the factory').toBeGreaterThan(500);

    // the Warden is sent from the same clear ground the Levy came from
    const warden = make('u2050.Warden', 1, spawn);
    expect(Math.hypot(warden.pos.x - factory.pos.x, warden.pos.y - factory.pos.y), 'the Warden is sent from far out').toBeGreaterThan(250);
    for (let i = 0; i < READY; i++) world.step(); // its own 6 s reload

    world.enqueue({ type: 'specialPower', player: 1, objects: [warden.id], power: WARDEN_CAPTURE, target: factory.id } as never);
    expect(world.step().events.filter((e) => e.type === 'commandRejected'), 'the retake press is accepted').toEqual([]);
    let retakeTick: number | null = null;
    let closestGap = Infinity;
    const retakePress = world.tick;
    for (let t = 0; t < 1800 && retakeTick === null; t++) {
      world.step();
      closestGap = Math.min(closestGap, Math.hypot(warden.pos.x - factory.pos.x, warden.pos.y - factory.pos.y));
      if (factory.owner === 1) retakeTick = world.tick;
    }
    expect(closestGap, 'the Warden walked in to the factory').toBeLessThan(100);
    expect(retakeTick, 'the factory turns Argent\'s within the capture time').not.toBeNull();
    expect(retakeTick! - retakePress, 'the retake is the ability\'s walk and preparation, not an instant flip').toBeGreaterThan(60);
    expect(factory.owner).toBe(1);

    // the factory's first held period under its new holder
    const beforeArgent = new Set(world.objects().map((o) => o.id));
    for (let i = 0; i < PERIOD + 1; i++) world.step();
    const argentGroup = world.objects().filter((o) => !beforeArgent.has(o.id) && o.producer === factory.id);
    expect(argentGroup.filter((o) => o.template.id === 'u2050.Warden').length, 'the factory releases two Wardens for Argent').toBe(2);
    expect(argentGroup.filter((o) => o.template.id === 'u2050.Dart').length, 'and a Dart').toBe(1);
    expect(argentGroup.length).toBe(3);
    expect(argentGroup.every((o) => o.owner === 1), 'the group is Argent\'s').toBe(true);

    // the first claimer survived its retreat and is home, and the map's factory is Argent's at the end
    expect(world.get(levy.id), 'the first claimer is alive at the end').toBeDefined();
    expect(Math.hypot(levy.pos.x - homeX, levy.pos.y - homeY), 'the first claimer is home at Kiln\'s start').toBeLessThan(100);
    expect(factory.owner).toBe(1);
  });
});
