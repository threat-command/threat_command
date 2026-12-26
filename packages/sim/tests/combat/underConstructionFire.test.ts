// A structure that is still being built must not fire; the finished one does (solar.io's report: "Rail gun fires before it has been built").
// 2050 only: Zero Hour's recorded computer-player matches replay with a defence that fires from its construction pad, so a non-2050 template keeps doing that.
import { describe, expect, it } from 'vitest';
import { bodyOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;

const NOT_2050 = 'zh.RailBattery'; // the Rail Battery's rules under an id outside the 2050 game (the gate reads the template id, as `is2050` does everywhere else)

function setup(underConstruction: boolean, template = 'u2050.RailBattery') {
  const w = u2050World(3, (files) => {
    const objects = files.objects!.entries as { id: string }[];
    objects.push({ ...structuredClone(objects.find((e) => e.id === 'u2050.RailBattery')!), id: NOT_2050 });
  });
  w.make('u2050.FusionPlant', ARGENT, 40, 40); // the Rail Battery is powered
  const gun = w.world.create(template, ARGENT, { x: 100, y: 150, z: 0 }, 0, underConstruction ? { underConstruction: true } : undefined);
  const ram = w.make('u2050.Ram', KILN, 300, 150);
  return { w, gun, ram };
}

describe('structures do not fire while under construction', () => {
  it('an under-construction Rail Battery never damages an enemy in range, on its own or when ordered', () => {
    const { w, gun, ram } = setup(true);
    const full = bodyOf(ram)!.health;
    w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [gun.id], target: ram.id });
    w.run(400);
    expect(bodyOf(ram)!.health).toBe(full);
    expect(w.events.filter((e) => e.type === 'weaponFired' && 'source' in e && (e as { source?: number }).source === gun.id)).toEqual([]);
  });

  it('an under-construction Rail Battery does not pick a target by itself, and fires once its construction completes', () => {
    const { w, gun, ram } = setup(true);
    const full = bodyOf(ram)!.health;
    w.run(400);
    expect(bodyOf(ram)!.health).toBe(full);
    expect(w.events.some((e) => e.type === 'weaponFired')).toBe(false);
    w.world.completeConstruction(gun, null);
    w.run(400);
    expect(bodyOf(ram)!.health).toBeLessThan(full);
  });

  it('the finished Rail Battery fires on the same enemy', () => {
    const { w, ram } = setup(false);
    const full = bodyOf(ram)!.health;
    w.run(400);
    expect(bodyOf(ram)!.health).toBeLessThan(full);
  });

  it('a non-2050 structure still being built fires as it always did (Zero Hour recorded games)', () => {
    const { w, ram } = setup(true, NOT_2050);
    const full = bodyOf(ram)!.health;
    w.run(400);
    expect(bodyOf(ram)!.health).toBeLessThan(full);
  });
});
