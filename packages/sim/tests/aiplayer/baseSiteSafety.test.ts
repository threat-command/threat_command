import { describe, expect, it } from 'vitest';
import { AiPlayer } from '../../src/aiplayer';
import { u2050World } from '../fixtures/u2050';
import { def } from './harness';

const CAMP = 'u2050.Camp';
const SITE = { x: 1200, y: 1200 };

function setup(blocker?: { template: string; owner: number }) {
  const w = u2050World(1, undefined, 240, undefined, [
    { index: 1, faction: 'u2050.FactionFray', color: 1, money: 100000, type: 'computer', relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000 },
    { index: 3, faction: 'u2050.FactionArgent', color: 3, money: 100000 },
  ]);
  const tinker = w.make('u2050.Tinker', 1, 1200, 1650);
  for (const dx of [-50, 0, 50]) w.make('u2050.SmokeLineSegment', 2, SITE.x + dx, SITE.y);
  // Outside the footprint but inside the planner's safety radius.
  if (blocker !== undefined) w.make(blocker.template, blocker.owner, SITE.x, SITE.y - 150);

  const ai = new AiPlayer(1, 'normal', def({
    faction: 'u2050.FactionFray',
    buildList: [{ template: CAMP, pos: SITE, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: true }],
  }));
  w.world.addController(ai);
  w.run(1);
  const plan = ai.tpl(CAMP)!;
  const builder = ai.w.get(tinker.id)!;
  const q = ai.w.queries;
  expect(q.canStartBuild(builder, plan)).toBeNull(); // ample cash, real builder and prerequisites
  expect(q.isLegalToBuild(builder, CAMP, SITE, 0, ['noEnemyOverlap'])).toBe('ok');
  expect(q.isLegalToBuild(builder, CAMP, SITE, 0, ['clearPath', 'terrain', 'noOverlap'])).toBe('ok');
  return { w, safe: () => ai.base.isLocationSafe(SITE, plan), campsPlaced: () => w.events.filter((e) => e.type === 'constructionPlaced' && e.template === CAMP) };
}

describe('2050 build-site safety in enemy smoke', () => {
  it('builds on the planned site through three enemy Smoke Line segments', () => {
    const { w, safe, campsPlaced } = setup();
    expect(safe(), 'smoke alone is not a hostile blocker').toBe(true);
    w.run(60);
    expect(campsPlaced()).toHaveLength(1);
    expect(w.world.objects().find((o) => o.template.id === CAMP)?.pos).toMatchObject(SITE);
  });

  it.each([
    { template: 'u2050.HardlineWall', owner: 3 },
    { template: 'u2050.Ram', owner: 2 },
    { template: 'u2050.Field_TrojanPulseField', owner: 2 },
  ])('still rejects the site near an enemy $template', (blocker) => {
    const { w, safe, campsPlaced } = setup(blocker);
    expect(safe()).toBe(false);
    w.run(60);
    expect(campsPlaced()).toEqual([]);
  });
});
