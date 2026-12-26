// A player report (2026-12-13, "How do I know if the airplanes have reloaded?"): the panel and the pips over a selected aircraft read `inspect(...).ammo`.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { inspect } from '../../src/ui/query';
import { u2050World } from '../fixtures/u2050';

describe('what a selected aircraft says about its load', () => {
  it('full on the pad, emptying over the target, filling again on the ground, full when done', () => {
    const g = u2050World(1);
    g.make('u2050.FusionPlant', 2, 300, 300);
    g.make('u2050.SupplyYard', 2, 400, 300);
    const airfield = g.make('u2050.Airstrip', 2, 500, 500);
    const depot = g.make('u2050.Depot', 1, 900, 500);
    g.world.enqueue({ type: 'train', player: 2, objects: [airfield.id], template: 'u2050.Flint' });
    expect(g.until(() => g.events.some((e) => e.type === 'parked'), 900)).toBe(true);
    const jet = g.world.objects().find((o) => o.template.id === 'u2050.Flint') as SimObject;
    expect(inspect(g.world, jet.id)!.ammo).toEqual({ remaining: 4, clipSize: 4, rearming: false });

    g.world.enqueue({ type: 'attackObject', player: 2, objects: [jet.id], target: depot.id });
    expect(g.until(() => inspect(g.world, jet.id)!.ammo!.remaining === 0, 1200)).toBe(true);
    expect(inspect(g.world, jet.id)!.ammo).toEqual({ remaining: 0, clipSize: 4, rearming: false }); // still in the air
    expect(g.until(() => inspect(g.world, jet.id)!.ammo!.rearming, 2400)).toBe(true);
    expect(g.until(() => inspect(g.world, jet.id)!.ammo!.remaining === 4, 2400)).toBe(true);
    expect(inspect(g.world, jet.id)!.ammo!.rearming).toBe(false);
  });

  it('says nothing for a ground unit or a building', () => {
    const g = u2050World(1);
    expect(inspect(g.world, g.make('u2050.Depot', 1, 500, 500).id)!.ammo).toBeUndefined();
    expect(inspect(g.world, g.make('u2050.Dart', 1, 600, 500).id)!.ammo).toBeUndefined();
  });
});
