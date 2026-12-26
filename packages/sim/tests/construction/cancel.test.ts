// Cancelling a construction and stopping the dozer (solar.io's bug 3: "I can't stop a building from being built; the stop button doesn't work").
// EA: selecting a structure under construction shows ONE button, Cancel Construction (`evaluateContextUI`, ControlBar.cpp:1863; the button is found by
// name, ControlBarUnderConstruction.cpp:82); it sends MSG_DOZER_CANCEL_CONSTRUCT (ControlBarCommandProcessing.cpp:374), which refunds the full cost
// (GameLogicDispatch.cpp:1455-1460) and kills the structure, so the dozer drops its own task. A dozer's Stop cancels its task (`aiDoCommand`,
// DozerAIUpdate.cpp:2409) and leaves the structure unfinished.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { commandButtons, compileContent, createSim, flat, realParts } from '../../src';
import { hasStatus } from '../../src/core/status';
import { baseRuleset } from '../fixtures/baseEngine';

function make() {
  const rs = baseRuleset();
  const cmds = (rs as unknown as { commands: Record<string, unknown>[] }).commands;
  cmds.push({ id: 'fx.CmdCancelConstruction', action: 'dozerConstructCancel', object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [] });
  const content = compileContent(rs);
  const map = flat(120, 80, 0);
  const parts = realParts(map, content);
  const world = createSim({
    seed: 7, content: parts.content ?? content, map,
    players: [{ index: 1, faction: 'fx.FactionUsa', color: 1, money: 10000, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'fx.FactionChina', color: 2 }],
    factories: parts.factories, services: parts.services, debugCommands: true,
  });
  parts.bind?.(world);
  const place = (t: string, x: number, y: number): SimObject => { const o = world.create(t, 1, { x, y, z: 0 }, 0); world.buildComplete(o); return o; };
  const run = (n: number): void => { for (let i = 0; i < n; i++) world.step(); };
  place('fx.PowerPlant', 100, 100);
  const dozer = place('fx.BDozer', 300, 300);
  world.enqueue({ type: 'build', player: 1, objects: [dozer.id], template: 'fx.Barracks', pos: { x: 420, y: 300 }, yaw: 0 });
  run(250);
  const site = world.objects().find((o) => o.template.id === 'fx.Barracks') as SimObject;
  return { world, dozer, site, run, money: () => world.players[1]?.money ?? 0 };
}

describe('Cancel Construction', () => {
  it('a structure under construction offers the cancel button, and only it (whatever its own command set says)', () => {
    const { world, site } = make();
    expect(site.constructionPercent).toBeGreaterThan(0);
    expect(site.constructionPercent).toBeLessThan(100);
    const buttons = commandButtons(world, 1, [site.id]);
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toMatchObject({ command: 'fx.CmdCancelConstruction', action: 'dozerConstructCancel', state: 'active' });
  });

  it('cancelling refunds the full cost, removes the structure and leaves the dozer idle', () => {
    const { world, dozer, site, run, money } = make();
    expect(money()).toBe(10000 - 600);
    expect(dozer.slots.dozer?.task()).toBe('build');
    world.enqueue({ type: 'cancelBuild', player: 1, objects: [site.id] });
    run(5);
    expect(money()).toBe(10000); // fx.Barracks costs 600; EA refunds all of it, not half
    const gone = world.get(site.id);
    expect(gone === undefined || hasStatus(gone.status, 'destroyed') || hasStatus(gone.status, 'dying')).toBe(true);
    expect(dozer.slots.dozer?.task()).toBe('none');
  });

  it('a second cancel is refused and refunds nothing more', () => {
    const { world, site, run, money } = make();
    world.enqueue({ type: 'cancelBuild', player: 1, objects: [site.id] });
    run(5);
    world.enqueue({ type: 'cancelBuild', player: 1, objects: [site.id] });
    run(5);
    expect(money()).toBe(10000);
  });
});

describe('Stop on a building dozer', () => {
  it('ends its build task, and the structure waits unfinished', () => {
    const { world, dozer, site, run } = make();
    const before = site.constructionPercent;
    expect(dozer.slots.dozer?.task()).toBe('build');
    world.enqueue({ type: 'stop', player: 1, objects: [dozer.id] });
    run(5);
    expect(dozer.slots.dozer?.task()).toBe('none');
    const kept = site.constructionPercent;
    run(150);
    expect(site.constructionPercent).toBe(kept); // nobody is building it
    expect(kept).toBeGreaterThanOrEqual(before);
    expect(kept).toBeLessThan(100);
  });
});
