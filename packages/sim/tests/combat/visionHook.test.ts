// The 2050 vision hook (FI-7 slice V, docs/components/vision-hook.md): the Blind sight cut and the Smoke Line no-clear band, on the committed 2050 rules with the fog of war switched on (the committed
// rules play on an open map, where only a base shield hides ground; the hook is read by the same grid in either mode). Hard-coded expected values (the partition cell is 40).
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { bodyOf } from '../../src/combat/slots';
import { hasStatus, setStatus } from '../../src/core/status';
import { registerVisionHook, unregisterVisionHook, visionHooksOf } from '../../src/vision/hook2050';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

/** The committed rules with the fog of war on (no `mode: open`), so the grid shows what is looked at. */
const fog = (files: RulesFiles): void => {
  const gd = (files.gameData!.entries as { vision: { mode?: string; holeScale?: number } }[])[0]!;
  delete gd.vision.mode;
  delete gd.vision.holeScale;
};

const SEGMENT = 'u2050.SmokeLineSegment';
const SIGHT = 'u2050.BlindSight';

/** Argent (player 1) looks with an Assembler-free object: a Command Hub (shroud range 250). */
const scene = () => {
  const w = u2050World(5, fog, 300);
  return { w, world: w.world };
};

const cell = (world: ReturnType<typeof scene>['world'], p: number, x: number, y: number): string => world.vision.cell(p, Math.floor(x / 40), Math.floor(y / 40));

describe('Blind: the sight cut', () => {
  it('a blinded object looks with a quarter of its range while a Blind sight helper stands, and with all of it before and after', () => {
    const { w, world } = scene();
    const hub = w.make('u2050.CommandHub', 1, 1000, 1000); // shroud-clearing range 250: 7 cells
    w.run(1);
    expect(cell(world, 1, 1000 + 200, 1000), 'before: 200 away is clear').toBe('clear');
    setStatus(hub.status, 'blinded', true);
    w.run(1);
    // no helper stands: the status alone changes nothing (the hook is not active)
    expect(cell(world, 1, 1000 + 200, 1000), 'blinded but no hook registered: unchanged').toBe('clear');
    const helper = w.make(SIGHT, 2, 1000, 1100); // an enemy Blind helper 100 away: its aura (radius 200) holds the `blinded` status on the hub from now on
    w.run(1);
    expect(visionHooksOf(world).entries.size, 'the Blind helper registered itself').toBe(1);
    // 250 x 0.25 = 62.5 -> 2 cells around the hub's own cell
    w.run(200); // past the 150-tick persistence of the ground it looked at
    expect(cell(world, 1, 1000 + 200, 1000), 'blinded with the hook: 200 away is no longer clear').toBe('fogged');
    expect(cell(world, 1, 1000 + 40, 1000), 'but 40 away still is').toBe('clear');
    bodyOf(helper)!.kill(null); // what the helper's lifetime does at its end
    w.run(2);
    expect(hasStatus(hub.status, 'blinded'), 'the helper\'s death took the status off').toBe(false);
    expect(visionHooksOf(world).entries.size, 'the helper took itself out').toBe(0);
    expect(cell(world, 1, 1000 + 200, 1000), 'after: 200 away is clear again').toBe('clear');
  });
});

describe('Smoke Line: the no-clear band', () => {
  /** A band of three segments along y = 1000 (x = 1000, 1050, 1100), a Fray Rattler on it and one 150 off it, an Argent Command Hub (sight 250) that looks at both. */
  const smoke = () => {
    const s = scene();
    const hub = s.w.make('u2050.CommandHub', 1, 1000, 850);
    const inside = s.w.make('u2050.Rattler', 3, 1050, 1000);
    const outside = s.w.make('u2050.Rattler', 3, 1200, 850);
    const segs = [1000, 1050, 1100].map((x) => s.w.make(SEGMENT, 2, x, 1000));
    s.w.run(3);
    return { ...s, hub, inside, outside, segs };
  };

  it('hides what is inside from every other player, whatever looks at it, and does not hide what is outside', () => {
    const { world, inside, outside } = smoke();
    expect(world.vision.sightOf(1, inside), 'hidden in smoke').toBe('hidden');
    expect(world.vision.isVisible(1, inside)).toBe(false);
    expect(world.vision.sightOf(1, outside), 'the control off the band is seen').toBe('visible');
    expect(cell(world, 1, 1050, 1000), 'the band ground is not clear for Argent').not.toBe('clear');
    expect(cell(world, 1, 1200, 850), 'the ground off the band is').toBe('clear');
  });

  it('a unit inside the band still sees out: the ground around it outside the band is clear for its owner', () => {
    const { w, world } = smoke();
    const eye = w.make('u2050.CommandHub', 2, 1050, 1000); // a Kiln structure standing in the smoke, shroud range 250
    w.run(2);
    expect(cell(world, 2, 1050, 1000 + 160), 'outside the band, within its sight').toBe('clear');
    expect(cell(world, 2, 1050, 1000), 'the band cell itself is not clear even for the unit in it').not.toBe('clear');
    expect(world.vision.sightOf(2, eye), 'its own owner always sees it').toBe('visible');
  });

  it('visible again: the band ends with its last segment, and with the object removed the ground is clear', () => {
    const { w, world, inside, segs } = smoke();
    expect(world.vision.sightOf(1, inside)).toBe('hidden');
    bodyOf(segs[0]!)!.kill(null); // what a segment's lifetime does at its end
    bodyOf(segs[2]!)!.kill(null);
    w.run(2);
    expect(world.vision.sightOf(1, inside), 'the middle segment still covers the Rattler').not.toBe('visible');
    world.destroy(segs[1]!.id); // a removal that does not go through a death takes the band away too
    w.run(2);
    expect(world.vision.sightOf(1, inside), 'visible again').toBe('visible');
  });
});

describe('the hook does not leak between worlds', () => {
  it('a band in one world hides nothing in another, and a world with nothing registered keeps the grid it always had', () => {
    const a = scene();
    const b = scene();
    for (const s of [a, b]) { s.w.make('u2050.CommandHub', 1, 1000, 850); s.w.make('u2050.Rattler', 3, 1050, 1000); }
    a.w.make(SEGMENT, 2, 1050, 1000);
    a.w.run(3);
    b.w.run(3);
    const rattler = (s: typeof a): SimObject => s.world.objects().find((o) => o.template.id === 'u2050.Rattler')!;
    expect(a.world.vision.sightOf(1, rattler(a)), 'the world with the band').toBe('hidden');
    expect(b.world.vision.sightOf(1, rattler(b)), 'the world without').toBe('visible');
    expect(visionHooksOf(b.world).entries.size).toBe(0);
    expect(visionHooksOf(a.world).entries.size).toBe(1);
  });

  it('registering and removing keeps its own list: removing an object that never registered does nothing', () => {
    const { w, world } = scene();
    const o = w.make('u2050.CommandHub', 1, 500, 500);
    unregisterVisionHook(world, o);
    expect(visionHooksOf(world).dirty).toBe(false);
    registerVisionHook(world, { obj: o, blind: null, band: 40 });
    expect(visionHooksOf(world).dirty).toBe(true);
  });
});
