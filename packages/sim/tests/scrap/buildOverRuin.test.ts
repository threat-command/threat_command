// A player report (2026-12-13, "Units cannot clear their own destroyed buildings"): a ruin kept its ground, so nothing could be built where a building had stood until it rotted away.
// A wreck is now cleared by building on it, as Zero Hour clears the rubble.
import { describe, expect, it } from 'vitest';
import { isLegalToBuild } from '../../src/construction/placement';
import { u2050World } from '../fixtures/u2050';

describe('building on a ruin', () => {
  it('a builder ordered to build where its building died builds there, and the wreck is gone', () => {
    const g = u2050World(1);
    g.make('u2050.FusionPlant', 1, 200, 200);
    g.make('u2050.CommandHub', 1, 200, 500);
    const mason = g.make('u2050.Mason', 1, 400, 500);
    const doomed = g.make('u2050.Depot', 1, 500, 500);
    g.run(2);
    doomed.slots.body?.kill();
    g.run(2);
    const wrecks = () => g.world.objects().filter((o) => o.template.id === 'u2050.Wreck');
    expect(wrecks()).toHaveLength(1);
    expect(isLegalToBuild(g.world, mason, 'u2050.Depot', { x: 500, y: 500 }, 0, ['terrain', 'clearPath', 'noOverlap'])).toBe('ok');
    g.world.enqueue({ type: 'build', player: 1, objects: [mason.id], template: 'u2050.Depot', pos: { x: 500, y: 500 }, yaw: 0 });
    expect(g.until(() => g.world.objects().some((o) => o.template.id === 'u2050.Depot'), 900)).toBe(true);
    expect(wrecks()).toHaveLength(0);
  });
});
