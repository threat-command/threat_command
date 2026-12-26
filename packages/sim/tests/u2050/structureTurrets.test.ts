// Graphics bug (solar.io): a 2050 gun defence always faced the same way while shooting elsewhere. The sim sent no turret yaw for it because the ruleset gave it no turret. A defence whose
// art has a separable head (Rotary Turret, Interceptor, Rail Battery) now carries a turret, so `turretYaw` in the snapshot follows its target while the body (`yaw`) stays put.
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;

/** The defence at (150, 150) and an enemy Sabre `dx, dy` away; runs until the defence has fired, then returns the turret yaw and the body yaw. */
function aimed(template: string, owner: number, foeOwner: number, dx: number, dy: number): { turret: number; body: number; fired: boolean } {
  const w = u2050World(1);
  w.make('u2050.FusionPlant', owner, 40, 40); // the Interceptor and the Rail Battery are powered
  const def = w.make(template, owner, 150, 150);
  w.make('u2050.Sabre', foeOwner, 150 + dx, 150 + dy);
  const events = w.run(120);
  const turrets = def.slots.turrets;
  return { turret: turrets?.yaw[0] ?? Number.NaN, body: def.yaw, fired: events.some((e) => e.type === 'weaponFired') };
}

describe('structures that shoot turn their gun toward the target', () => {
  it('the Rotary Turret aims at a target 90 degrees off its facing (north, +y)', () => {
    const r = aimed('u2050.RotaryTurret', KILN, ARGENT, 0, 120);
    expect(r.fired).toBe(true);
    expect(r.turret).toBeCloseTo(Math.PI / 2, 1);
    expect(r.body).toBe(0);
  });

  it('the Rotary Turret aims at a target behind it (west, -x): yaw is a half turn', () => {
    const r = aimed('u2050.RotaryTurret', KILN, ARGENT, -120, 0);
    expect(Math.abs(r.turret)).toBeCloseTo(Math.PI, 1);
    expect(r.body).toBe(0);
  });

  it('the Interceptor aims at a target south of it (-y): yaw is minus 90 degrees', () => {
    const r = aimed('u2050.Interceptor', ARGENT, KILN, 0, -150);
    expect(r.fired).toBe(true);
    expect(r.turret).toBeCloseTo(-Math.PI / 2, 1);
    expect(r.body).toBe(0);
  });

  it('the Rail Battery aims at a target north-west of it (outside its 120 minimum range)', () => {
    const r = aimed('u2050.RailBattery', ARGENT, KILN, -200, 200);
    expect(r.fired).toBe(true);
    expect(r.turret).toBeCloseTo((3 * Math.PI) / 4, 1);
    expect(r.body).toBe(0);
  });
});
