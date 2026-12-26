// Ctrl + right-click on a civilian building (mission 3.4's array blocks) attacks the building. It used to fire at the ground under the pointer, and a flame tank's splash hurts enemies only, so ten
// tanks sat at a block and never scratched it, with nothing said. A plain right-click still only moves, and says how to fire.
import { describe, expect, it } from 'vitest';
import type { Command } from '@threat-command/sim';
import { App } from '../src/app';
import { startMission } from './campaign/missionHost';
import type { Run } from './campaign/missionHost';
import { blocksOf } from './campaign/firebreakDriver';

/** The App with only what `rightClick` reads: one selected tank, and `target` under the pointer, its drawn roof well north of the ground point the click also means. */
function appOver(run: Run, targetId: number, armed = true): { click(ctrl: boolean): void; sent: Command[]; said: string[] } {
  const o = run.world.get(targetId)!;
  const tank = run.world.objects().find((t) => t.owner === 1 && t.template.id === 'u2050.Brand')!;
  const sent: Command[] = [];
  const said: string[] = [];
  const pose = { id: o.id, owner: o.owner, x: o.pos.x, y: o.pos.y, template: o.template.id, health: 1, construction: -1, garrison: 0 };
  const pickable = { id: o.id, owner: o.owner, template: o.template.id, sx: 100, sy: 100, structure: true };
  const app = Object.assign(Object.create(App.prototype) as object, {
    targeting: null, placement: null, rallyArmed: false, armedGuard: null, armedZone: false, armedAttackMove: false, armedPatrol: null,
    skirmishLive: true, selected: new Set([tank.id]), mods: { ctrl: false, alt: false, shift: false }, lastGround: null,
    settings: { doubleClickGuard: false, alternateMouse: true },
    gs: { groundAt: () => ({ x: o.pos.x, y: o.pos.y + 50 }) },
    client: { catalog: { get: () => ({ kinds: [...o.template.kinds], garrisonMax: 0, geometry: { shape: 'box', majorRadius: 35, minorRadius: 23 } }) }, store: { cur: new Map([[o.id, pose], [tank.id, { ...pose, id: tank.id, owner: 1, x: tank.pos.x, y: tank.pos.y, template: tank.template.id }]]) }, commands: (c: Command[]) => sent.push(...c), command: (c: Command) => sent.push(c) },
    hud: { say: (t: string) => said.push(t) },
    pickables: () => [pickable],
    wreckAt: () => null,
    contextUnits: () => [{ id: tank.id, x: tank.pos.x, y: tank.pos.y, owner: 1, kinds: [...tank.template.kinds], health: 1, construction: -1, armed }],
    contextEnv: () => ({ player: 1, relation: (a: number, b: number) => (a === b ? 'allies' : 'neutrals'), canRally: false }),
    relation: (a: number, b: number) => (a === b ? 'allies' : 'neutrals'),
    queueing: () => false, clickMarks: { add: () => undefined }, sound: () => undefined,
  }) as unknown as { rightClick(x: number, y: number, ctrl: boolean): void };
  return { click: (ctrl) => app.rightClick(100, 100, ctrl), sent, said };
}

describe('mission 3.4: firing on an array block', () => {
  it('Ctrl + right-click attacks the block, and flame tanks alone burn it down', async () => {
    const run = await startMission('firebreak', { difficulty: 'normal' });
    const block = blocksOf(run).get(1)!;
    const app = appOver(run, block.id);
    app.click(true);
    expect(app.sent).toHaveLength(1);
    expect(app.sent[0]).toMatchObject({ type: 'attackObject', target: block.id });
    const brands = run.world.objects().filter((t) => t.owner === 1 && t.template.id === 'u2050.Brand').map((t) => t.id);
    expect(brands).toHaveLength(6);
    run.world.enqueue({ ...(app.sent[0] as Extract<Command, { type: 'attackObject' }>), objects: brands });
    for (let i = 0; i < 3600 && blocksOf(run).has(1); i++) run.world.step();
    expect(blocksOf(run).has(1)).toBe(false);
  }, 240_000);

  it('a plain right-click only moves, and says to hold Ctrl; unarmed units get no such line', async () => {
    const run = await startMission('firebreak', { difficulty: 'normal' });
    const block = blocksOf(run).get(1)!;
    const app = appOver(run, block.id);
    app.click(false);
    expect(app.sent.map((c) => c.type)).toEqual(['move']);
    expect(app.said).toEqual(['A civilian building: hold Ctrl and right-click to fire on it.']);
    const unarmed = appOver(run, block.id, false);
    unarmed.click(false);
    expect(unarmed.said).toEqual([]);
  }, 240_000);
});
