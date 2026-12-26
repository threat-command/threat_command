// The Flint's rough field (FI-6b-7, docs/components/rough-field.md) on the real 2050 content, and the Hark's seismic detector's gate. The scenarios `flint-rough-field`,
// `flint-rough-field-airstrip` and `hark-seismic` pin the behaviour end to end; these tests pin what a scenario cannot reach: the gates (a jet without the config, a Zero Hour
// detector), the 4 times reload read off the controller, the rule's edges, a checkpoint mid-landing and mid-reload, and the RNG stream.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { JetControl, jetControlOf } from '../../src/ai/jet';
import { weaponsOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const ctl = (o: SimObject) => jetControlOf(o)!;
const KILN = 2;
const reloadTimes = (o: SimObject): { time: number; done: number } => {
  const c = ctl(o) as unknown as { reloadTime: number; reloadDone: number };
  return { time: c.reloadTime, done: c.reloadDone };
};
/** Orders the Flint onto the Hideout it was given and runs until the whole clip is spent (the Flint then sits with an empty clip, as a Flint that fired its pods does). */
const empty = (w: ReturnType<typeof u2050World>, o: SimObject): void => {
  const target = w.make('u2050.Hideout', 3, 700, 200);
  w.world.enqueue({ type: 'attackObject', player: KILN, objects: [o.id], target: target.id } as never);
  for (let i = 0; i < 600 && weaponsOf(o)!.ammoOf('primary').remaining > 0; i++) w.run(1);
  expect(weaponsOf(o)!.ammoOf('primary').remaining).toBe(0);
};
const clip = (o: SimObject): number => weaponsOf(o)!.ammoOf('primary').remaining;

const dropRoughField = (files: RulesFiles): void => {
  const objects = files['objects'] as unknown as { entries: { components: { type: string; config: Record<string, unknown> }[] }[] };
  for (const o of objects.entries) for (const c of o.components) if (c.type === 'ai.jet') delete c.config['roughField'];
};

/** A Flint high over (200, 200), out of ammo, with a Command Bunker to the east. */
const scene = (seed = 5, edit?: (f: RulesFiles) => void, airstrip?: [number, number]) => {
  const w = u2050World(seed, edit, 300);
  const hq = w.make('u2050.CommandBunker', KILN, 900, 200);
  if (airstrip !== undefined) w.make('u2050.Airstrip', KILN, airstrip[0], airstrip[1]);
  const flint = w.make('u2050.Flint', KILN, 200, 200, 100);
  flint.layer = 'air';
  ctl(flint).allowAir = true; // placed in the air, as if it had just taken off
  w.run(3);
  return { w, flint, hq };
};

describe('the rough field', () => {
  it('out of ammo with no Airstrip in reach: lands within 200 toward the HQ, reloads at 4 times the Airstrip time, then rises with a full clip', () => {
    const { w, flint } = scene(5, undefined, [2800, 2800]);
    expect(ctl(flint).cfg.roughField).toBe(true);
    const full = clip(flint);
    expect(full).toBe(4);
    const reloadTicks = weaponsOf(flint)!.clipReloadTicks('primary');
    empty(w, flint);
    w.run(3); // the controller looks at the empty clip
    const out = { x: flint.pos.x, y: flint.pos.y };
    expect(ctl(flint).isFieldLanding()).toBe(true);
    expect(w.until(() => ctl(flint).isFieldLanded(), 600)).toBe(true);
    w.run(2);
    expect(flint.layer).toBe('ground');
    const d = Math.hypot(flint.pos.x - out.x, flint.pos.y - out.y);
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThanOrEqual(200);
    expect(flint.pos.x).toBeGreaterThan(out.x); // toward the HQ in the east (the Flint flew east to its target, and the HQ lies further east)
    // the Airstrip reload of an empty clip is clipReloadTicks; here it is 4 times as long
    expect(reloadTimes(flint).time).toBe(reloadTicks * 4);
    expect(clip(flint)).toBeLessThan(full);
    expect(w.until(() => ctl(flint).isFieldRising(), reloadTicks * 4 + 50)).toBe(true);
    expect(clip(flint)).toBe(full);
    expect(w.until(() => !ctl(flint).isFieldRising(), 300)).toBe(true);
    expect(flint.layer).toBe('air');
  });

  it('with an Airstrip slot within 1500 the rule does not apply: it goes to the Airstrip and rearms there', () => {
    const { w, flint } = scene(5, undefined, [800, 400]);
    empty(w, flint);
    // The check is at +95 ticks, not +60: the Airstrip's footprint and approach changed (airfield layout from the cut-down models, 2026-12-14). Measured on main the Flint
    // is in 'landingAwait' from +54 and 'landing' from +55 (at (854, 257), height 96.6 at +60); on the new Airstrip it is 'returning' until +88, in 'landingAwait' from +89
    // and 'landing' from +90, at (1056, 424), height 96.2 at +95. The shift is +35 ticks. What is checked is the same: it is on the strip's own landing, not the field's.
    // Restated for pad flight (ParkingDef.padFlight): the Flint now comes down onto its own pad, closing on the column, climbing and turning there, then descending, so it is on
    // the ground and reloading on the pad at +132 (measured on the new engine: (790, 419.5), 22 from the slot), not still landing at +95.
    w.run(132);
    expect(ctl(flint).isFieldLanding()).toBe(false);
    expect(ctl(flint).isFieldLanded()).toBe(false);
    expect(ctl(flint).currentFlightState()).toBe('reload');
    expect(flint.layer).toBe('ground');
    // and it does land at the strip, not in the open: on the ground within 100 of the slot, in the airfield's own reload state
    expect(w.until(() => ctl(flint).currentFlightState() === 'reload', 400)).toBe(true);
    expect(flint.layer).toBe('ground');
    expect(Math.hypot(flint.pos.x - 800, flint.pos.y - 400)).toBeLessThan(100); // measured (825, 432)
    expect(ctl(flint).isFieldLanded()).toBe(false);
  });

  it('a Flint whose config has no roughField (any other jet) circles as before and never lands in the open', () => {
    const { w, flint } = scene(5, dropRoughField, [2800, 2800]);
    expect(ctl(flint).cfg.roughField).toBe(false);
    empty(w, flint);
    w.run(400);
    expect(ctl(flint).isFieldLanding()).toBe(false);
    expect(ctl(flint).isFieldLanded()).toBe(false);
    expect(flint.layer).toBe('air');
  });

  it('an order that arrives during the reload waits for it and runs when the Flint is up', () => {
    const { w, flint } = scene(5, undefined, [2800, 2800]);
    empty(w, flint);
    const target = w.make('u2050.Hideout', 3, 900, 500);
    w.until(() => ctl(flint).isFieldLanded(), 600);
    w.run(40);
    w.world.enqueue({ type: 'attackObject', player: KILN, objects: [flint.id], target: target.id } as never);
    w.run(5);
    expect(ctl(flint).isFieldLanded()).toBe(true);
    expect(flint.layer).toBe('ground');
    expect(w.until(() => weaponsOf(flint)!.lastShotTick() > 0 && ctl(flint).isFieldLanded() === false, 2000)).toBe(true);
    expect(flint.layer).toBe('air');
  });

  it('a disabled Flint does not rearm or take off: the reload clock stands still while it is off, and it rises only after the rest of the reload once it is back', () => {
    const { w, flint } = scene(5, undefined, [2800, 2800]);
    empty(w, flint);
    expect(w.until(() => ctl(flint).isFieldLanded(), 600)).toBe(true);
    const reloadTicks = weaponsOf(flint)!.clipReloadTicks('primary');
    w.run(reloadTicks * 2); // half of the 4-times reload: some rounds are back, not all
    const rounds = clip(flint);
    expect(rounds).toBeGreaterThan(0);
    expect(rounds).toBeLessThan(4);
    w.world.setDisabled(flint, 'emp', true);
    w.run(reloadTicks * 5); // longer than the whole reload
    expect(ctl(flint).isFieldRising()).toBe(false);
    expect(flint.layer).toBe('ground');
    expect(clip(flint)).toBe(rounds);
    w.world.setDisabled(flint, 'emp', false);
    w.run(10);
    expect(ctl(flint).isFieldRising()).toBe(false); // the old clock had run out while it was off: full clip and up at once
    expect(clip(flint)).toBeLessThan(4);
    expect(w.until(() => ctl(flint).isFieldRising(), reloadTicks * 4)).toBe(true);
    expect(clip(flint)).toBe(4);
    expect(w.until(() => flint.layer === 'air', 300)).toBe(true);
  });
});

describe('save and load', () => {
  const restored = (saved: unknown, seed: number) => {
    const b = u2050World(seed, undefined, 300);
    b.world.restore(saved as never);
    return b;
  };
  const sceneFar = (seed: number) => {
    const s = scene(seed, undefined, [2800, 2800]);
    empty(s.w, s.flint);
    return s;
  };
  const snapshot = (w: ReturnType<typeof u2050World>) => JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;

  it('mid-landing: the restored world has the same hash and finishes the whole rough field on the same ticks', () => {
    const { w, flint } = sceneFar(7);
    w.run(40);
    expect(ctl(flint).isFieldLanding()).toBe(true);
    expect(ctl(flint).isFieldLanded()).toBe(false);
    const b = restored(snapshot(w), 7);
    expect(b.world.hash()).toBe(w.world.hash());
    for (let i = 0; i < 700; i++) {
      w.run(1);
      b.run(1);
      expect(b.world.hash()).toBe(w.world.hash());
    }
    expect(clip(flint)).toBe(4);
  });

  it('mid-reload: the restored world has the same hash and rises on the same tick', () => {
    const { w, flint } = sceneFar(7);
    w.until(() => ctl(flint).isFieldLanded(), 600);
    w.run(60);
    const b = restored(snapshot(w), 7);
    expect(b.world.hash()).toBe(w.world.hash());
    for (let i = 0; i < 500; i++) {
      w.run(1);
      b.run(1);
      expect(b.world.hash()).toBe(w.world.hash());
    }
  });

  it('a save without the rough-field flag is refused at restore (the flag holds the order and starts the take-off)', () => {
    const { w, flint } = sceneFar(7);
    w.until(() => ctl(flint).isFieldLanded(), 600);
    w.run(60);
    const cp = JSON.parse(JSON.stringify(w.world.checkpoint({ omit: { match: (v: object) => v instanceof JetControl, field: 'roughActive' } }))) as ReturnType<typeof w.world.checkpoint>;
    const b = u2050World(7, undefined, 300);
    expect(() => b.world.restore(cp as never)).toThrow(/the restored world hashes/);
  });
});

describe('no logic RNG draw', () => {
  it('a Flint that lands in the open leaves the stream where a Flint that only flies leaves it', () => {
    const state = (rough: boolean): string => {
      const { w, flint } = scene(9, undefined, [2800, 2800]);
      if (rough) empty(w, flint);
      w.run(900);
      return JSON.stringify((w.world.checkpoint() as unknown as { rng?: unknown }).rng ?? null);
    };
    expect(state(true)).toBe(state(false));
  });
});
