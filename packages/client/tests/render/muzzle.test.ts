// The weapon barrels of a model and its muzzle flashes (WP-B): validateWeaponBarrelInfo and handleWeaponFireFX.
import { describe, expect, it } from 'vitest';
import { SlotFx, barrelsOf, finderOf } from '../../src/render/muzzle';

const recoil = { initialSpeed: 2, maxDistance: 3, damping: 0.4, settleSpeed: 0.065 };
const fb = (o: Partial<Record<'fxBone' | 'launchBone' | 'muzzleFlash' | 'recoilBone', string>>) => ({ fxBone: o.fxBone ?? null, launchBone: o.launchBone ?? null, muzzleFlash: o.muzzleFlash ?? null, recoilBone: o.recoilBone ?? null });

describe('barrelsOf', () => {
  it('numbers the bones from 01 until none of the four exists, case-insensitive, and keeps the model\'s own spelling', () => {
    const find = finderOf(['MUZZLE01', 'MUZZLE02', 'BARREL01', 'FLASH01', 'FLASH02', 'LAUNCH01', 'LAUNCH02']);
    const b = barrelsOf(find, fb({ fxBone: 'muzzle', recoilBone: 'barrel', muzzleFlash: 'flash', launchBone: 'launch' }));
    expect(b).toEqual([
      { fxBone: 'MUZZLE01', launchBone: 'LAUNCH01', flashBone: 'FLASH01', recoilBone: 'BARREL01' },
      { fxBone: 'MUZZLE02', launchBone: 'LAUNCH02', flashBone: 'FLASH02', recoilBone: null },
    ]);
  });

  it('with several flashes and one fx bone, the fx bone serves every barrel (EA: use the previous one)', () => {
    const b = barrelsOf(finderOf(['FX01', 'FLASH01', 'FLASH02']), fb({ fxBone: 'fx', muzzleFlash: 'flash' }));
    expect(b.map((x) => [x.fxBone, x.flashBone])).toEqual([['FX01', 'FLASH01'], ['FX01', 'FLASH02']]);
  });

  it('with no numbered bone it tries the unadorned names; with none at all, no barrels', () => {
    expect(barrelsOf(finderOf(['FLASH']), fb({ muzzleFlash: 'flash' }))).toEqual([{ fxBone: null, launchBone: null, flashBone: 'FLASH', recoilBone: null }]);
    expect(barrelsOf(finderOf(['BODY']), fb({ muzzleFlash: 'flash', fxBone: 'fx' }))).toEqual([]);
    expect(barrelsOf(finderOf(['FLASH01']), fb({}))).toEqual([]);
  });
});

describe('the muzzle flash', () => {
  const barrels = [
    { fxBone: 'FX01', launchBone: null, flashBone: 'FLASH01', recoilBone: 'BARREL01' },
    { fxBone: 'FX02', launchBone: null, flashBone: 'FLASH02', recoilBone: null },
  ];

  it('is hidden at rest and shown on the fire tick, for as long as the barrel recoils out (the muzzle flash is shown on weaponFired, P3 / B-3)', () => {
    const s = new SlotFx(barrels, recoil);
    expect(s.flashVisible(0)).toBe(false);
    expect(s.fire(0)).toBe(0);
    expect(s.flashVisible(0)).toBe(true);
    s.step();
    s.step();
    expect(s.flashVisible(0)).toBe(true);
    s.step();
    // 2.0 + 0.8 + 0.32 passes the 3.0 maximum on the third frame: the flash is over, the barrel starts back
    expect(s.flashVisible(0)).toBe(false);
    expect(s.shift(0)).toBeCloseTo(3, 12);
  });

  it('a barrel with a flash and no recoil bone shows its flash for one frame', () => {
    const s = new SlotFx(barrels, recoil);
    s.fire(1);
    expect(s.flashVisible(1)).toBe(true);
    s.step();
    expect(s.flashVisible(1)).toBe(false);
  });

  it('a barrel number past the last uses the first (EA: specificBarrelToUse > size gives 0)', () => {
    const s = new SlotFx(barrels, recoil);
    expect(s.fire(7)).toBe(0);
    expect(s.flashVisible(0)).toBe(true);
    expect(s.flashVisible(1)).toBe(false);
  });

  it('a slot with no barrel shows nothing and does not throw', () => {
    const s = new SlotFx([], recoil);
    expect(s.fire(0)).toBe(-1);
    s.step();
  });
});
