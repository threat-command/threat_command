import { describe, expect, it } from 'vitest';
import type { ModelInfo } from '../../src/contracts';
import { buildVisualStates } from '../../src/skin/visualStates';
import { draw } from '../helpers/ini';

// Muzzle flashes are hidden in every state at rest (validateWeaponBarrelInfo + hideAllMuzzleFlashes in
// W3DModelDraw.cpp), so they belong in hiddenNodes.

type Sub = ModelInfo['subObjects'][number];
const sub = (n: string, bone: number): Sub => ({ name: n, fullName: `GUN.${n}`, node: `GUN.${n}`, bone, kind: 'mesh', hiddenByDefault: false });
const bones = (...names: string[]): ModelInfo['bones'] => [
  { name: 'ROOT', node: 'ROOT', parent: -1 },
  ...names.map((n) => ({ name: n, node: n, parent: 0 })),
];
const model = (b: ModelInfo['bones'], subObjects: Sub[]): ModelInfo => ({ key: 'gun', asset: 'models/gun.glb', hierarchy: 'GUN_SKL', bones: b, subObjects });

/** bones MUZZLEFX01, MUZZLEFX02, (gap at 03), MUZZLEFX04, TURRET; a flash sub-object on each MUZZLEFX bone */
const gun = (): ModelInfo =>
  model(bones('MUZZLEFX01', 'MUZZLEFX02', 'MUZZLEFX04', 'TURRET'), [
    sub('BODY', 0), sub('FLASH1', 1), sub('FLASH2', 2), sub('FLASH4', 3), sub('TUR', 4),
  ]);

const run = (body: string, info: ModelInfo = gun()) =>
  buildVisualStates({ id: 'zh.G', modules: [draw(body)], models: (k) => (k === info.key ? info : undefined), clips: () => undefined }).parts[0]!;

describe('muzzle-flash sub-objects are hidden', () => {
  it('numbered bones MUZZLEFX01 and MUZZLEFX02 hide their sub-objects, and the probe stops at the first gap', () => {
    const part = run(`DefaultConditionState
      Model = Gun
      WeaponMuzzleFlash = PRIMARY MuzzleFX
    End`);
    // FLASH4 sits on MUZZLEFX04, past the gap at 03, so the engine never sees it
    expect(part.states[0]!.hiddenNodes).toEqual(['GUN.FLASH1', 'GUN.FLASH2']);
  });

  it('a numbered fire-FX bone ends the search, so the unadorned muzzle flash is never tried (the engine only falls back when the loop found nothing)', () => {
    const info = model(bones('MUZZLEFX', 'FXB01'), [sub('BODY', 0), sub('FLASH', 1), sub('FX', 2)]);
    const part = run(`DefaultConditionState
      Model = Gun
      WeaponMuzzleFlash = PRIMARY MuzzleFX
      WeaponFireFXBone = PRIMARY FXB
    End`, info);
    expect(part.states[0]!.hiddenNodes).toEqual([]);
  });

  it('a gap ends the numbered run even when a launch bone exists beyond it', () => {
    const info = model(bones('MUZZLEFX01', 'MUZZLEFX03', 'LAUNCH03'), [sub('BODY', 0), sub('F1', 1), sub('F3', 2)]);
    const part = run(`DefaultConditionState
      Model = Gun
      WeaponMuzzleFlash = PRIMARY MuzzleFX
      WeaponLaunchBone = PRIMARY Launch
    End`, info);
    expect(part.states[0]!.hiddenNodes).toEqual(['GUN.F1']);
  });

  it('uses the unadorned name when no numbered bone exists', () => {
    const info = model(bones('MUZZLEFX', 'TURRET'), [sub('BODY', 0), sub('FLASH', 1), sub('TUR', 2)]);
    const part = run(`DefaultConditionState
      Model = Gun
      WeaponMuzzleFlash = PRIMARY MuzzleFX
    End`, info);
    expect(part.states[0]!.hiddenNodes).toEqual(['GUN.FLASH']);
  });

  it('with no such bone, sub-objects named like the bone stand in for it', () => {
    const info = model(bones('A', 'B'), [sub('BODY', 0), sub('MUZZLEFX01', 1), sub('MUZZLEFX02', 2)]);
    const part = run(`DefaultConditionState
      Model = Gun
      WeaponMuzzleFlash = PRIMARY MuzzleFX
    End`, info);
    expect(part.states[0]!.hiddenNodes).toEqual(['GUN.MUZZLEFX01', 'GUN.MUZZLEFX02']);
  });

  it('a ConditionState inherits the default flash names, and can replace or clear them', () => {
    const part = run(`DefaultConditionState
      Model = Gun
      WeaponMuzzleFlash = PRIMARY MuzzleFX
    End
    ConditionState = MOVING
      Model = Gun
    End
    ConditionState = DYING
      Model = Gun
      WeaponMuzzleFlash = PRIMARY None
    End`);
    expect(part.states.map((s) => s.hiddenNodes)).toEqual([['GUN.FLASH1', 'GUN.FLASH2'], ['GUN.FLASH1', 'GUN.FLASH2'], []]);
  });

  it('a state with no WeaponMuzzleFlash is left alone, and each slot is read on its own', () => {
    const part = run(`DefaultConditionState
      Model = Gun
    End
    ConditionState = MOVING
      Model = Gun
      WeaponMuzzleFlash = SECONDARY MuzzleFX
    End`);
    expect(part.states.map((s) => s.hiddenNodes)).toEqual([[], ['GUN.FLASH1', 'GUN.FLASH2']]);
  });

  it('merges with the hide/show list, sorted without duplicates', () => {
    const part = run(`DefaultConditionState
      Model = Gun
      HideSubObject = FLASH2 TUR
      WeaponMuzzleFlash = PRIMARY MuzzleFX
    End`);
    expect(part.states[0]!.hiddenNodes).toEqual(['GUN.FLASH1', 'GUN.FLASH2', 'GUN.TUR']);
  });

  it('a bad weapon slot is a parse error; a name that matches no bone hides nothing', () => {
    const bad = draw('DefaultConditionState\n Model = Gun\n WeaponMuzzleFlash = QUATERNARY MuzzleFX\nEnd');
    expect(bad.diagnostics.map((d) => d.code)).toContain('bad-weapon-slot');
    const part = run(`DefaultConditionState
      Model = Gun
      WeaponMuzzleFlash = PRIMARY Nothing
    End`);
    expect(part.states[0]!.hiddenNodes).toEqual([]);
  });

  it('reads each slot and each bone kind on its own, lowercases, and None clears', () => {
    const m = draw(`DefaultConditionState
      Model = Gun
      WeaponFireFXBone = PRIMARY FxA
      WeaponRecoilBone = PRIMARY RecA
      WeaponMuzzleFlash = PRIMARY MuzA
      WeaponLaunchBone = PRIMARY LaunchA
      WeaponMuzzleFlash = SECONDARY MuzB
      WeaponMuzzleFlash = TERTIARY MuzC
      WeaponMuzzleFlash = TERTIARY None
    End`);
    expect(m.states[0]!.weaponBones).toEqual([
      { fireFx: 'fxa', recoil: 'reca', muzzleFlash: 'muza', launch: 'launcha' },
      { fireFx: null, recoil: null, muzzleFlash: 'muzb', launch: null },
      { fireFx: null, recoil: null, muzzleFlash: null, launch: null },
    ]);
  });

  it('two slots with different flash bones hide both sets', () => {
    const info = model(bones('MFA01', 'MFB01'), [sub('BODY', 0), sub('A', 1), sub('B', 2)]);
    const part = run(`DefaultConditionState
      Model = Gun
      WeaponMuzzleFlash = PRIMARY MfA
      WeaponMuzzleFlash = SECONDARY MfB
    End`, info);
    expect(part.states[0]!.hiddenNodes).toEqual(['GUN.A', 'GUN.B']);
  });
});
