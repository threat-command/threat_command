// FI-6a: the Argent Hush jams enemy defences. Fixed layout on the real 2050 rules, so the item is proved where a real match cannot promise it (in 21 matches the Hush is built 13 times and
// stands inside an enemy defence's reach in none of them, so `hushJam` is in the aiArgent gate's KNOWN_OPEN: nothing in the plan sends a Hush to a defence, and the evidence is chance).
// A Kiln Rotary Turret (range 180) and an unarmed Argent Mite 150 away: the Mite is inside the turret's reach, and outside the 126 it has with the Hush's 70 percent range jam.
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';

const TURRET_RANGE = 180;
const MITE_AT = 150;

function turretVsMite(hushAt: { x: number; y: number } | null): { jammed: boolean; hurt: boolean } {
  const w = u2050World(1, undefined, 1200);
  const turret = w.make('u2050.RotaryTurret', 2, 600, 600);
  w.make('u2050.FusionFurnace', 2, 1000, 1000); // the Kiln's power: a Rotary Turret draws 1 and is offline in a brown-out (B5)
  const mite = w.make('u2050.Mite', 1, 600 + MITE_AT, 600);
  if (hushAt !== null) w.make('u2050.Hush', 1, hushAt.x, hushAt.y);
  w.run(300);
  const bonus = (turret.slots.weapons as unknown as { bonusConditions(): readonly string[] }).bonusConditions();
  return { jammed: bonus.includes('jammed'), hurt: (mite.slots.body?.health ?? 0) < (mite.slots.body?.maxHealth ?? 0) };
}

describe('the Hush jams a defence beside it (FI-6)', () => {
  it('the Mite 150 from the turret is inside its 180 reach: without a Hush it is shot', () => {
    expect(MITE_AT).toBeLessThan(TURRET_RANGE);
    expect(turretVsMite(null)).toEqual({ jammed: false, hurt: true });
  });

  it('a Hush 120 from the turret (inside its 200 aura) cuts the range to 70 percent (126): the Mite is no longer shot', () => {
    expect(MITE_AT).toBeGreaterThan(TURRET_RANGE * 0.7);
    expect(turretVsMite({ x: 600, y: 720 })).toEqual({ jammed: true, hurt: false });
  });

  it('a Hush 260 away is outside the aura: nothing is jammed and the Mite is shot again', () => {
    expect(turretVsMite({ x: 600, y: 860 })).toEqual({ jammed: false, hurt: true });
  });
});
