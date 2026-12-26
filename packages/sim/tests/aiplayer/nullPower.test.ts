// The Null Directive AI's grid (real 2050 rules). Two causes of a brown-out it could not get out of or walked into:
// (i)  A lost Reactor leaves a wreck on its spot, so the builder had no route to the middle of the rebuild and was set down there: the finished Reactor walled it in and nothing was built again.
// (ii) Units were trained up to the last point of spare power while a structure that draws power was going up, and the grid browned out when it finished.
import { describe, expect, it } from 'vitest';
import { hasStatus } from '../../src';
import type { Command, SimObject, SkirmishAiDef } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { u2050World } from '../fixtures/u2050';
import { act, cmpOf, cond, def, script } from './harness';

const ND = 1;
const REACTOR = 'u2050.Reactor';
const SITE = { x: 700, y: 700 };
const NEXT = { x: 900, y: 900 };

function setup(over: Partial<SkirmishAiDef> = {}) {
  const w = u2050World(1, undefined, 1600, undefined, [
    { index: ND, faction: 'u2050.FactionNullDirective', color: 1, money: 100000, type: 'computer', relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0, relations: [{ with: ND, relation: 'enemies' }] },
  ]);
  w.make('u2050.Core', ND, 400, 400);
  const ai = new AiPlayer(ND, 'normal', def({ faction: 'u2050.FactionNullDirective', ...over }));
  const standing = (template: string): SimObject[] => [...w.world.objects()].filter((o) => o.template.id === template && !hasStatus(o.status, 'underConstruction') && !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying'));
  const spare = (): number => (w.world.players[ND]?.energyProduction ?? 0) - (w.world.players[ND]?.energyConsumption ?? 0);
  return { w, ai, standing, spare };
}

describe('a Null Directive Reactor rebuilt over its own wreck', () => {
  it('does not set the builder down in the middle of the site, where the finished Reactor shuts it in', () => {
    const entry = (pos: { x: number; y: number }) => ({ template: REACTOR, pos, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: false });
    const { w, ai, standing } = setup({ buildList: [entry(SITE), entry(NEXT)], scripts: [script('Build Power', { delayTicks: 30, when: [[cond('hasObjectCount', REACTOR, cmpOf('lt'), 2)]], then: [act('buildBuilding', REACTOR)] })] });
    const lost = w.make(REACTOR, ND, SITE.x, SITE.y);
    w.world.enqueue({ type: 'debug.damage', player: 2, objects: [lost.id], amount: 1e6 }, 'ai');
    w.run(150);
    expect([...w.world.objects()].some((o) => o.template.kinds.includes('wreck')), 'the wreck lies on the spot').toBe(true);
    w.make('u2050.Assembler', ND, 450, 1100);
    w.world.addController(ai);
    expect(w.until(() => standing(REACTOR).length === 2, 3000), 'the lost Reactor and the next one').toBe(true);
    const log = w.world.commandLog().map((l) => ((l as { command?: Command }).command ?? l) as Command);
    const sites = log.flatMap((c) => (c.type === 'build' ? [c.pos] : []));
    expect(sites).toHaveLength(2);
    // the wreck leaves open ground all round the spot: the builder walks
    expect(log.filter((c) => c.type === 'ai.teleport')).toEqual([]);
  });
});

describe('a Null Directive unit order while a structure that draws power is going up', () => {
  /** Core 4 and a Reactor 6, less a Fabricator, an Intake and a Stalker and two Totes (the Intake.s): a spare of 2, one Stalker exactly. */
  function grid() {
    const s = setup();
    s.w.make(REACTOR, ND, 700, 400);
    s.w.make('u2050.Fabricator', ND, 400, 700);
    s.w.make('u2050.Intake', ND, 400, 1000);
    for (let i = 0; i < 1; i++) s.w.make('u2050.Stalker', ND, 1000 + 40 * i, 400);
    const builder = s.w.make('u2050.Assembler', ND, 800, 1100);
    s.w.run(2);
    expect(s.spare()).toBe(2);
    s.w.world.addController(s.ai);
    s.w.run(2);
    const order = (): boolean => s.ai.econ.startTraining({ template: 'u2050.Stalker', factory: 0, completed: 0, required: 1, isRequired: true }, false);
    return { ...s, builder, order };
  }

  it('is taken while the spare power carries it', () => {
    expect(grid().order()).toBe(true);
  });

  it('waits when the structure will take that power on completion', () => {
    const { w, builder, order, spare } = grid();
    w.world.enqueue({ type: 'build', player: ND, objects: [builder.id], template: 'u2050.Fabricator', pos: { x: 1100, y: 1100 }, yaw: 0 }, 'ai');
    w.run(2);
    expect([...w.world.objects()].some((o) => hasStatus(o.status, 'underConstruction'))).toBe(true);
    expect(spare(), 'not drawing yet').toBe(2);
    expect(order()).toBe(false);
  });
});
