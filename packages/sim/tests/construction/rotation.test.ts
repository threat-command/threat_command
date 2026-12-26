// Placing a structure at an angle (solar.io's bug 2: "if I keep holding down the building should rotate when I move the mouse").
// EA: the press anchors the ghost, dragging turns it about the anchor, the release places it at that angle (PlaceEventTranslator.cpp:76-153, 156-323;
// InGameUI.cpp:1419-1441). The angle goes to `MSG_DOZER_CONSTRUCT` (:275-277) and the legality test is asked with it (:225). Our `build` command
// already carries `yaw`; these tests pin that the sim honours it: the rotated footprint decides legality and the structure stands at the angle.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { checkPlacement, compileContent, createSim, flat, realParts } from '../../src';
import { baseRuleset } from '../fixtures/baseEngine';

function make() {
  const rs = baseRuleset() as unknown as { objects: Record<string, unknown>[]; commands: Record<string, unknown>[]; commandSets: { id: string; slots: { slot: number; command: string }[] }[] };
  const plant = rs.objects.find((o) => o.id === 'fx.PowerPlant')!;
  rs.objects.push({ ...plant, id: 'fx.LongHut', geometry: { shape: 'box', majorRadius: 40, minorRadius: 10, height: 20 }, isPrerequisite: false });
  rs.commands.push({ id: 'fx.CmdBuildLongHut', action: 'dozerConstruct', object: 'fx.LongHut', upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [] });
  rs.commandSets.find((s) => s.id === 'fx.BDozerSet')!.slots.push({ slot: 7, command: 'fx.CmdBuildLongHut' });
  const content = compileContent(rs as never);
  const map = flat(120, 80, 0);
  const parts = realParts(map, content);
  const world = createSim({
    seed: 7, content: parts.content ?? content, map,
    players: [{ index: 1, faction: 'fx.FactionUsa', color: 1, money: 10000, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'fx.FactionChina', color: 2 }],
    factories: parts.factories, services: parts.services, debugCommands: true,
  });
  parts.bind?.(world);
  world.vision.revealAll(1, true);
  const place = (t: string, x: number, y: number): SimObject => { const o = world.create(t, 1, { x, y, z: 0 }, 0); world.buildComplete(o); return o; };
  place('fx.PowerPlant', 100, 100);
  const dozer = place('fx.BDozer', 300, 300);
  place('fx.PowerPlant', 500, 555); // a 50 x 50 neighbour: y from 530 to 580
  const events: { type: string; reason?: string }[] = [];
  return { world, dozer, events, run: (n: number) => { for (let i = 0; i < n; i++) events.push(...(world.step().events as { type: string; reason?: string }[])); } };
}

const rejections = (events: { type: string; reason?: string }[]): (string | undefined)[] => events.filter((e) => e.type === 'commandRejected').map((e) => e.reason);

describe('a structure placed at an angle', () => {
  it('the rotated footprint decides legality: a 80 x 20 hut fits beside a neighbour lengthways and not turned across it', () => {
    const { world, dozer } = make();
    const at = { x: 500, y: 500 };
    expect(checkPlacement(world, 1, dozer.id, 'fx.LongHut', at, 0)).toBe('ok'); // y from 490 to 510
    expect(checkPlacement(world, 1, dozer.id, 'fx.LongHut', at, Math.PI / 2)).toBe('objectsInTheWay'); // turned: y from 460 to 540, into the neighbour
    expect(checkPlacement(world, 1, dozer.id, 'fx.LongHut', at, Math.PI)).toBe('ok'); // half a turn is the same box
  });

  it('a build command with an angle makes a structure that stands at that angle', () => {
    const ctx = make();
    const { world, dozer, run } = ctx;
    world.enqueue({ type: 'build', player: 1, objects: [dozer.id], template: 'fx.LongHut', pos: { x: 500, y: 450 }, yaw: Math.PI / 2 });
    run(300);
    const site = world.objects().find((o) => o.template.id === 'fx.LongHut') as SimObject;
    expect(rejections(ctx.events)).toEqual([]);
    expect(site).toBeDefined();
    expect(site.yaw).toBeCloseTo(Math.PI / 2, 5);
  });

  it('a build command whose angle turns the footprint into a neighbour is refused', () => {
    const ctx = make();
    const { world, dozer, run } = ctx;
    world.enqueue({ type: 'build', player: 1, objects: [dozer.id], template: 'fx.LongHut', pos: { x: 500, y: 500 }, yaw: Math.PI / 2 });
    run(300);
    expect(rejections(ctx.events)).toEqual(['illegalLocation']);
    expect(world.objects().some((o) => o.template.id === 'fx.LongHut')).toBe(false);
  });
});
