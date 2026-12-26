// The objective mission's `power` is the special power the crew presses with, and `advance` reads the crew's exact `gx`/`gy` at the
// ARRIVE (70) and ARRIVE_IDLE (100) distances; two gathering points inside the same rounded unit can flip arrival (a unit at x=139.3
// arrives at gx 69.4, 69.9 away, but not at 69.1, 70.2 away) without changing a hash that rounds them. The pass must therefore hash the
// power and both coordinates exactly: a save or replay that dropped the power (or moved a point within the rounded unit) would otherwise
// diverge without the controller hash naming it (docs/components/ai-doctrine-passes.md, `ObjectivePass.writeHash`).
import { describe, expect, it } from 'vitest';
import { createHashWriter } from '../../src';
import { ObjectivePass } from '../../src/aiplayer/doctrine/objectives';

interface CrewUnit { unit: number; gx: number; gy: number }
interface Mission { building: number; kind: string; power?: string; start: number; deadline: number; phase: string; from: number; need: number; lost: number; crew: CrewUnit[] }

const mission = (patch: Partial<Mission> = {}): Mission => ({
  building: 7, kind: 'gather', power: 'u2050.Ability_WardenCapture', start: 90, deadline: 500, phase: 'gather', from: 0, need: 4, lost: 0,
  crew: [{ unit: 3, gx: 69.1, gy: 0 }], ...patch,
});

/** The controller-hash part of one open objective mission. */
const digest = (m: Mission): number => {
  const pass = new ObjectivePass();
  (pass as unknown as { open: Mission[] }).open = [m];
  const h = createHashWriter();
  pass.writeHash(h);
  return h.digest();
};

describe('the objective mission hash', () => {
  it('writes the power the crew presses with', () => {
    expect(digest(mission({ power: 'u2050.Ability_WardenCapture' }))).not.toBe(digest(mission({ power: 'u2050.Ability_LevyCapture' })));
  });

  it('a mission whose power was left out hashes differently, not with a TypeError', () => {
    let missing = 0;
    expect(() => { missing = digest(mission({ power: undefined })); }).not.toThrow();
    expect(missing).not.toBe(digest(mission()));
  });

  it('writes the exact gather x (69.1 and 69.4 round alike, and arrive differently)', () => {
    expect(digest(mission({ crew: [{ unit: 3, gx: 69.1, gy: 0 }] }))).not.toBe(digest(mission({ crew: [{ unit: 3, gx: 69.4, gy: 0 }] })));
  });

  it('writes the exact gather y (69.1 and 69.4 round alike)', () => {
    expect(digest(mission({ crew: [{ unit: 3, gx: 0, gy: 69.1 }] }))).not.toBe(digest(mission({ crew: [{ unit: 3, gx: 0, gy: 69.4 }] })));
  });
});
