// The mission-only theft switch (campaign act 2, P1 for Five Fingers, docs/components/blink-override.md "The Jack's Override"): with `setOverrideTheft` set for the Jack's power, the Override also
// takes enemy vehicles, and every object it takes under the switch stays turned (no revert). With the switch off the Jack is the skirmish Jack: machines only, back after 30 seconds.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { heatOf } from '../../src/combat/heat';
import { overridesOf, setOverrideTheft } from '../../src/combat/override';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const KILN = 2;
const FRAY = 3;
const JACK = 'u2050.Ability_JackJackOverride';
const THEFT = { power: JACK, kinds: ['vehicle'] };
/** The Jack's reload is 45 s (1350 ticks); the first press is after it. */
const READY = 1400;
const TICKS_PER_SECOND = 30;
const rejects = (w: U2050World): number => w.events.filter((e) => e.type === 'commandRejected').length;

/** A Fray Jack at (500, 500) and one Kiln object at (600, 500), the Jack's power charged. The switch is set when `theft` is true. */
function setup(target: string, theft: boolean): { w: U2050World; jack: SimObject; prey: SimObject } {
  const w = u2050World(5);
  if (theft) expect(setOverrideTheft(w.world, THEFT)).toBe(true);
  const jack = w.make('u2050.Jack', FRAY, 500, 500);
  const prey = w.make(target, KILN, 600, 500);
  w.run(READY);
  return { w, jack, prey };
}

/** One press of the Jack's power on `target`; true when the command was accepted. */
function press(w: U2050World, jack: SimObject, target: SimObject): boolean {
  const before = rejects(w);
  w.world.enqueue({ type: 'specialPower', player: FRAY, objects: [jack.id], power: JACK, target: target.id } as never);
  w.run(2);
  return rejects(w) === before;
}

describe('the theft switch off: the Jack is the skirmish Jack', () => {
  it('refuses a Kiln Hauler: no record, and the Hauler stays Kiln\'s', () => {
    const { w, jack, prey } = setup('u2050.Hauler', false);
    expect(press(w, jack, prey)).toBe(false);
    expect(prey.owner).toBe(KILN);
    expect(overridesOf(w.world)?.size).toBe(0);
  });
});

describe('the theft switch on: the Jack takes Kiln vehicles', () => {
  it.each(['u2050.Hauler', 'u2050.Ram', 'u2050.Thresher'])('takes a Kiln %s at once', (template) => {
    const { w, jack, prey } = setup(template, true);
    expect(press(w, jack, prey)).toBe(true);
    expect(prey.owner).toBe(FRAY);
  });

  it('does not take a Kiln structure (a wall is no vehicle): refused, Kiln\'s', () => {
    const { w, jack, prey } = setup('u2050.KilnWall', true);
    expect(press(w, jack, prey)).toBe(false);
    expect(prey.owner).toBe(KILN);
  });

  it('keeps a taken Hauler Fray\'s for five game minutes, and it counts in objectsOf(Fray)', () => {
    const { w, jack, prey } = setup('u2050.Hauler', true);
    expect(press(w, jack, prey)).toBe(true);
    const taken = w.world.tick;
    w.run(5 * 60 * TICKS_PER_SECOND);
    expect(w.world.tick - taken).toBeGreaterThanOrEqual(5 * 60 * TICKS_PER_SECOND);
    expect(prey.owner).toBe(FRAY);
    expect(w.world.objectsOf(FRAY).map((o) => o.id)).toContain(prey.id);
  });

  it('a taken Ram is commandable: Fray orders it to attack a Kiln Hauler and the Hauler takes damage', () => {
    const w = u2050World(5);
    expect(setOverrideTheft(w.world, THEFT)).toBe(true);
    const jack = w.make('u2050.Jack', FRAY, 500, 500);
    const ram = w.make('u2050.Ram', KILN, 600, 500);
    const hauler = w.make('u2050.Hauler', KILN, 640, 560);
    w.run(READY);
    expect(press(w, jack, ram)).toBe(true);
    const before = hauler.slots.body!.health;
    w.world.enqueue({ type: 'attackObject', player: FRAY, objects: [ram.id], target: hauler.id } as never);
    w.run(600);
    expect(hauler.owner).toBe(KILN);
    expect(hauler.slots.body!.health).toBeLessThan(before);
    expect(rejects(w)).toBe(0);
  });

  it('a taken vehicle that dies is replaced: the Jack presses again after its reload and takes the next Hauler', () => {
    const w = u2050World(5);
    expect(setOverrideTheft(w.world, THEFT)).toBe(true);
    const jack = w.make('u2050.Jack', FRAY, 500, 500);
    const first = w.make('u2050.Hauler', KILN, 600, 500);
    const second = w.make('u2050.Hauler', KILN, 620, 520);
    w.run(READY);
    expect(press(w, jack, first)).toBe(true);
    w.world.enqueue({ type: 'debug.kill', player: FRAY, objects: [first.id] } as never);
    w.run(2);
    expect(first.owner).toBe(FRAY);
    w.run(1400);
    expect(press(w, jack, second)).toBe(true);
    expect(second.owner).toBe(FRAY);
    expect(rejects(w)).toBe(0);
  });

  it('a taken Ram keeps Kiln\'s heat rule (Kaiya, 2026-12-21: "my second Ram came back overheated"): at its heat cap it overheats and burns itself under Fray too', () => {
    const w = u2050World(5);
    expect(setOverrideTheft(w.world, THEFT)).toBe(true);
    const jack = w.make('u2050.Jack', FRAY, 500, 500);
    const ram = w.make('u2050.Ram', KILN, 600, 500);
    w.run(READY);
    expect(press(w, jack, ram)).toBe(true);
    const heat = heatOf(ram)!;
    expect(heat).toBeDefined();
    const before = ram.slots.body!.health;
    (heat as unknown as { setHeat(v: number): void; cap(): number }).setHeat((heat as unknown as { cap(): number }).cap()); // as if it had fired a long burst
    w.run(30);
    expect(heat.overheated).toBe(true);
    w.run(150);
    expect(ram.slots.body!.health).toBeLessThan(before); // the burn is the Kiln rule, not the theft
    expect(ram.owner).toBe(FRAY);
  });

  it('an overheated Kiln Ram is still a legal target: the verdict does not read heat', () => {
    const w = u2050World(5);
    expect(setOverrideTheft(w.world, THEFT)).toBe(true);
    const jack = w.make('u2050.Jack', FRAY, 500, 500);
    const ram = w.make('u2050.Ram', KILN, 600, 500);
    w.run(READY);
    const heat = heatOf(ram) as unknown as { setHeat(v: number): void; cap(): number; overheated: boolean };
    heat.setHeat(heat.cap());
    w.run(2);
    expect(heat.overheated).toBe(true);
    expect(press(w, jack, ram)).toBe(true);
    expect(ram.owner).toBe(FRAY);
  });
});
