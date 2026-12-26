// A builder with no ground route to its site is set down. For a building that is just outside the footprint (nullPower.test.ts has why); a wall segment is too thin to shut anyone
// in, so the builder is carried onto the spot, which keeps mission 2.4's scripted win (apps/game/tests/campaign/turbine-hall.headless.test.ts).
import { describe, expect, it, vi } from 'vitest';
import type { Command, Vec2 } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { u2050World } from '../fixtures/u2050';
import { act, cmpOf, cond, def, script } from './harness';

const ME = 1;
const SITE = { x: 900, y: 900 };
/** `siteEdge` asks about points this far outside the footprint's bounding circle. */
const EDGE_GAP = 20;

/**
 * The set-down the AI orders when it builds `template` over the wreck of a Camp and its builder has no route to the middle of the spot or to any side of it. The pathfinder's answer is
 * what is staged: only the other points the placement's clear-path check asks about (beside the wreck) are reachable.
 */
function setDown(template: string): { to: Vec2 | undefined; site: Vec2 } {
  const w = u2050World(1, undefined, 1600, undefined, [
    { index: ME, faction: 'u2050.FactionFray', color: 1, money: 100000, type: 'computer', relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0, relations: [{ with: ME, relation: 'enemies' }] },
  ]);
  w.make('u2050.Hideout', ME, 1300, 300);
  const lost = w.make('u2050.Camp', ME, SITE.x, SITE.y);
  const { shape, majorRadius, minorRadius } = w.world.content.template(template)!.geometry;
  const edge = (shape === 'box' ? Math.hypot(majorRadius, minorRadius) : majorRadius) + EDGE_GAP;
  w.world.enqueue({ type: 'debug.damage', player: 2, objects: [lost.id], amount: 1e6 }, 'ai');
  w.run(150);
  w.make('u2050.Tinker', ME, 300, 900);
  const pf = w.world.services.pathfinder;
  const real = pf.reachable.bind(pf);
  vi.spyOn(pf, 'reachable').mockImplementation((a, b, surfaces) => {
    const d = Math.hypot(b.x - SITE.x, b.y - SITE.y);
    return d < 1 || Math.abs(d - edge) < 1 ? false : real(a, b, surfaces);
  });
  w.world.addController(new AiPlayer(ME, 'normal', def({
    faction: 'u2050.FactionFray',
    buildList: [{ template, pos: SITE, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: false }],
    scripts: [script('Build', { delayTicks: 30, when: [[cond('hasObjectCount', template, cmpOf('lt'), 1)]], then: [act('buildBuilding', template)] })],
  })));
  const commands = (): Command[] => w.world.commandLog().map((l) => ((l as { command?: Command }).command ?? l) as Command);
  expect(w.until(() => commands().some((c) => c.type === 'build'), 900), 'the structure is ordered').toBe(true);
  const carried = commands().find((c) => c.type === 'ai.teleport');
  const built = commands().find((c) => c.type === 'build');
  return { to: carried?.type === 'ai.teleport' ? carried.to : undefined, site: built!.type === 'build' ? built!.pos : SITE };
}

describe('a 2050 builder with no route to its site', () => {
  it('is carried onto the spot for a wall segment', () => {
    const { to, site } = setDown('u2050.TankTrap');
    expect(to).toEqual({ x: site.x, y: site.y });
  });
  it('is set down outside the footprint for a building', () => {
    const { to, site } = setDown('u2050.Camp');
    expect(to).toBeDefined();
    expect(Math.hypot(to!.x - site.x, to!.y - site.y)).toBeGreaterThan(20);
  });
});
