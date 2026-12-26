// Overlays edit every locomotor of a set (decision "Every locomotor is supported and edited"): an overlay that changes Colonel Burton's speed changes his ground AND his
// cliff locomotor in the sim, for a unit that exists already (live) and for one created after the overlay. The two documents are what the Forge bridge writes: both
// locomotors patched in place when every user is edited alike, and clones of both with the unit's list swapped when another unit holds them too.

import { describe, expect, it } from 'vitest';
import type { OverlayV1 } from '@threat-command/packs/sim';
import type { RulesetInput, SimObject } from '../../src';
import { compileContent, createSim, flat, overlayRuleset, realParts } from '../../src';
import type { LocomotionImpl } from '../../src/move/locomotion';
import { LIVE_PLAYERS, liveWorld, overlay } from '../fixtures/liveWorld';
import { miniRuleset } from '../fixtures/mini';

const BODY = { key: 'body', type: 'body.active', config: { maxHealth: 100, initialHealth: 100 } };
const burton = (id: string) => ({ id, kinds: ['selectable', 'infantry'], geometry: { shape: 'sphere' as const, majorRadius: 5, minorRadius: 5, height: 8 }, locomotorSets: [{ set: 'normal', refs: ['fx.BurtonGround', 'fx.BurtonCliff'] }], components: [BODY] });

// stock Burton: ground 30/s, cliff 20/s (the stock values), per tick 1 and 2/3
const ruleset = (): RulesetInput => {
  const base = miniRuleset();
  return {
    ...base,
    objects: [...base.objects, burton('fx.Burton'), burton('fx.BurtonTwin')] as never,
    locomotors: [
      ...(base.locomotors ?? []),
      { id: 'fx.BurtonGround', surfaces: ['ground', 'rubble'], speed: 30, acceleration: 100, braking: 100, turnRateDegPerSec: 500, appearance: 'twoLegs', zAxis: 'noZMotiveForce', stickToGround: true },
      { id: 'fx.BurtonCliff', surfaces: ['cliff'], speed: 20, acceleration: 100, braking: 100, turnRateDegPerSec: 360, appearance: 'climber', zAxis: 'noZMotiveForce', stickToGround: true },
    ] as never,
  };
};

const set = (kind: string, entry: string, path: string, value: unknown): OverlayV1['patches'][number] => ({ op: 'set', kind, entry, path, value } as never);
const clone = (kind: string, entry: string, from: string): OverlayV1['patches'][number] => ({ op: 'clone', kind, entry, from } as never);
/** The per-tick top speeds of the locomotors the object holds in its current set, in list order. */
const speeds = (o: SimObject): number[] => (o.slots.locomotion as LocomotionImpl).set.locomotors.map((l) => l.def.maxSpeed);

// Both edited alike and nobody else holds them: the bridge patches the shared locomotors once.
const inPlace = (): OverlayV1[] => [overlay('burton-fast', [set('locomotors', 'fx.BurtonGround', 'speed', 9000), set('locomotors', 'fx.BurtonCliff', 'speed', 9000)])];
// Only one Burton edited while a twin holds the same locomotors: clones of both, and his list points at them.
const cloned = (): OverlayV1[] => [overlay('burton-only', [
  clone('locomotors', 'ov.BurtonGround_MOD_Burton', 'fx.BurtonGround'), set('locomotors', 'ov.BurtonGround_MOD_Burton', 'speed', 9000),
  clone('locomotors', 'ov.BurtonCliff_MOD_Burton', 'fx.BurtonCliff'), set('locomotors', 'ov.BurtonCliff_MOD_Burton', 'speed', 9000),
  set('objects', 'fx.Burton', 'locomotorSets[set=normal].refs', ['ov.BurtonGround_MOD_Burton', 'ov.BurtonCliff_MOD_Burton']),
])];

describe('an overlay edits every locomotor of the set', () => {
  it('stock: ground 1 per tick, cliff 2/3', () => {
    const lw = liveWorld({ ruleset: ruleset() });
    expect(speeds(lw.spawn('fx.Burton', 1, 100, 100))).toEqual([1, 20 / 30]);
  });

  it('live, shared in place: a Burton that already exists is fast on the ground AND on the cliff', () => {
    const lw = liveWorld({ ruleset: ruleset() });
    const b = lw.spawn('fx.Burton', 1, 100, 100);
    const twin = lw.spawn('fx.BurtonTwin', 1, 120, 100);
    lw.apply(inPlace());
    expect(speeds(b)).toEqual([300, 300]);
    expect(speeds(twin)).toEqual([300, 300]); // in place means the twin that holds the same locomotors follows (the bridge only writes this when it was edited alike)
  });

  it('live, cloned: only the edited Burton changes, on both locomotors; his twin keeps the stock speeds', () => {
    const lw = liveWorld({ ruleset: ruleset() });
    const b = lw.spawn('fx.Burton', 1, 100, 100);
    const twin = lw.spawn('fx.BurtonTwin', 1, 120, 100);
    lw.apply(cloned());
    expect(speeds(b)).toEqual([300, 300]);
    expect(speeds(twin)).toEqual([1, 20 / 30]);
    // a Burton created after the overlay gets the same
    const later = lw.spawn('fx.Burton', 1, 140, 100);
    expect(speeds(later)).toEqual([300, 300]);
  });

  it('before the game: the same documents applied to the ruleset give the same locomotors', () => {
    for (const [stack, expected] of [[inPlace(), [300, 300]], [cloned(), [300, 300]]] as const) {
      const applied = overlayRuleset(ruleset(), stack);
      if (!applied.ok) throw new Error(JSON.stringify(applied.errors));
      const content = compileContent(applied.input);
      const map = flat(120, 80);
      const parts = realParts(map, content);
      const world = createSim({ seed: 1, content: parts.content ?? content, map, players: LIVE_PLAYERS, factories: parts.factories, services: parts.services });
      parts.bind?.(world);
      expect(speeds(world.create('fx.Burton', 1, { x: 100, y: 100, z: 0 }, 0))).toEqual(expected);
    }
  });

  it('the cliff locomotor really is the one in use on a cliff, at its new speed', () => {
    const lw = liveWorld({ ruleset: ruleset() });
    const b = lw.spawn('fx.Burton', 1, 100, 100);
    lw.apply(inPlace());
    const l = b.slots.locomotion as LocomotionImpl;
    const cliff = l.set.locomotors.find((x) => x.def.id === 'fx.BurtonCliff');
    expect(cliff?.maxSpeed('pristine')).toBe(300);
  });
});
