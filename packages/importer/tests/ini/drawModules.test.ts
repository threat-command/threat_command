import { describe, expect, it } from 'vitest';
import { parseDrawModule, rendererOf } from '../../src/ini/drawModules';
import { draw, drawBlock, errorCodes } from '../helpers/ini';

// One test per rule of plan section 3.5 (W3DModelDraw semantics). Each is written so that removing
// the rule from drawModules.ts fails it; the mutation run is recorded in the work report.

describe('GEN-A5 state inheritance from DefaultConditionState', () => {
  it('a ConditionState copies the default state model and hide/show list', () => {
    const m = draw(`
      DefaultConditionState
        Model = AVLeopard
        HideSubObject = Rocket_Pod
        ShowSubObject = Flag
      End
      ConditionState = DAMAGED
      End
      ConditionState = REALLYDAMAGED
        Model = AVLeopard_D
      End`);
    expect(errorCodes(m)).toEqual([]);
    expect(m.states).toHaveLength(3);
    const [dflt, damaged, really] = m.states;
    expect(dflt!.model).toBe('avleopard');
    // No Model line: copied from the default.
    expect(damaged!.model).toBe('avleopard');
    expect(damaged!.hideShow).toEqual([{ name: 'rocket_pod', hide: true }, { name: 'flag', hide: false }]);
    // Own Model line wins, the hide/show list is still the default's.
    expect(really!.model).toBe('avleopard_d');
    expect(really!.hideShow).toEqual(damaged!.hideShow);
    // Copies, not shared references.
    expect(damaged!.hideShow).not.toBe(dflt!.hideShow);
  });

  it('the first Animation line clears the copied animations; a state with no Animation line keeps them', () => {
    const m = draw(`
      DefaultConditionState
        Model = M
        Animation = M_SKL.M_IDLE
        AnimationMode = LOOP
      End
      ConditionState = DAMAGED
      End
      ConditionState = MOVING
        Animation = M_SKL.M_MOVE
        Animation = M_SKL.M_MOVE2
      End`);
    expect(errorCodes(m)).toEqual([]);
    const names = m.states.map((s) => s.animations.map((a) => a.name));
    expect(names).toEqual([['m_skl.m_idle'], ['m_skl.m_idle'], ['m_skl.m_move', 'm_skl.m_move2']]);
    // the mode is copied too
    expect(m.states.map((s) => s.mode)).toEqual(['loop', 'loop', 'loop']);
  });

  it('Animation = None still clears the copied animations', () => {
    const m = draw(`
      DefaultConditionState
        Model = M
        Animation = A.B
      End
      ConditionState = DAMAGED
        Animation = None
      End`);
    expect(m.states[1]!.animations).toEqual([]);
    expect(m.states[0]!.animations).toHaveLength(1);
  });

  it('timesToRepeat 3 gives three entries; distanceCovered is kept; a repeat below 1 counts once', () => {
    const m = draw(`
      DefaultConditionState
        Model = M
        Animation = H.A 12.5 3
        Animation = H.B 0 0
      End`);
    // The second line is a fresh state-level Animation (not copied), so both lines accumulate.
    expect(m.states[0]!.animations).toEqual([
      { name: 'h.a', idle: false, distanceCovered: 12.5 },
      { name: 'h.a', idle: false, distanceCovered: 12.5 },
      { name: 'h.a', idle: false, distanceCovered: 12.5 },
      { name: 'h.b', idle: false, distanceCovered: 0 },
    ]);
  });

  it('Model = NONE means no model (null), in any case, and is not an error', () => {
    const m = draw(`
      DefaultConditionState
        Model = NONE
      End
      ConditionState = DYING
        Model = none
      End`);
    expect(errorCodes(m)).toEqual([]);
    expect(m.states.map((s) => s.model)).toEqual([null, null]);
  });

  it('AliasConditionState adds a second condition set to the previous ConditionState', () => {
    const m = draw(`
      DefaultConditionState
        Model = M
      End
      ConditionState = REALLYDAMAGED
        Model = M_D
      End
      AliasConditionState = RUBBLE
      ConditionState = DYING
        Model = M_X
      End`);
    expect(errorCodes(m)).toEqual([]);
    expect(m.states.map((s) => s.conditions)).toEqual([[[]], [['reallyDamaged'], ['rubble']], [['dying']]]);
  });

  it('a TransitionState copies the default but clears TransitionKey and WaitForStateToFinishIfPossible', () => {
    const m = draw(`
      DefaultConditionState
        Model = M
        Animation = H.IDLE
        TransitionKey = TRANS_Stand
        WaitForStateToFinishIfPossible = TRANS_Wait
      End
      ConditionState = PRONE
        Model = M
      End
      TransitionState = TRANS_Stand TRANS_Prone
        Animation = H.DOWN
      End`);
    expect(errorCodes(m)).toEqual([]);
    // an ordinary ConditionState keeps the default's keys...
    expect(m.states[1]!.transitionKey).toBe('trans_stand');
    expect(m.states[1]!.finishKey).toBe('trans_wait');
    // ...a transition does not, but it does copy the model.
    expect(m.transitions).toHaveLength(1);
    const t = m.transitions[0]!;
    expect([t.from, t.to]).toEqual(['trans_stand', 'trans_prone']);
    expect(t.transitionKey).toBeNull();
    expect(t.finishKey).toBeNull();
    expect(t.model).toBe('m');
    expect(t.animations.map((a) => a.name)).toEqual(['h.down']);
    expect(t.conditions).toEqual([]);
    expect(m.states).toHaveLength(2); // transitions are not states
  });

  it('a transition with no Animation line keeps the default animations', () => {
    const m = draw(`
      DefaultConditionState
        Model = M
        Animation = H.IDLE
      End
      TransitionState = A B
      End`);
    expect(m.transitions[0]!.animations.map((a) => a.name)).toEqual(['h.idle']);
  });
});

describe('GEN-A5 default-state rules', () => {
  it('no DefaultConditionState and a first state with conditions is an error', () => {
    const m = draw(`
      ConditionState = DAMAGED
        Model = M_D
      End`);
    expect(errorCodes(m)).toContain('first-state-needs-none');
    const d = m.diagnostics.find((x) => x.code === 'first-state-needs-none')!;
    expect(d.line).toBeGreaterThan(0);
    expect(d.file).toBe('test.ini');
  });

  it('no default is fine when the first state is NONE (the Paladin shape), and later states do not inherit', () => {
    const m = draw(`
      ConditionState = NONE
        Model = AVPaladin
        Turret = Turret01
      End
      ConditionState = DAMAGED
        Model = AVPaladin_D
      End`);
    expect(errorCodes(m)).toEqual([]);
    expect(m.states.map((s) => s.conditions)).toEqual([[[]], [['damaged']]]);
    expect(m.defaultIndex).toBe(0);
    // DAMAGED did not copy the NONE state's turret: only a DefaultConditionState is copied from.
    expect(m.states[0]!.turrets).toHaveLength(1);
    expect(m.states[1]!.turrets).toEqual([]);
  });

  it('a second DefaultConditionState, or one that is not first, is an error', () => {
    expect(errorCodes(draw(`DefaultConditionState\n Model = A\nEnd\nDefaultConditionState\n Model = B\nEnd`))).toContain('duplicate-default-state');
    expect(errorCodes(draw(`ConditionState = NONE\n Model = A\nEnd\nDefaultConditionState\n Model = B\nEnd`))).toContain('default-not-first');
  });

  it('a Default state plus a NONE state is an error', () => {
    const m = draw(`DefaultConditionState\n Model = A\nEnd\nConditionState = NONE\n Model = B\nEnd`);
    expect(errorCodes(m)).toContain('default-and-none');
  });

  it('defaultIndex is the DefaultConditionState, else the first state, else -1', () => {
    expect(draw(`DefaultConditionState\n Model = A\nEnd`).defaultIndex).toBe(0);
    expect(draw(`ConditionState = NONE\n Model = A\nEnd`).defaultIndex).toBe(0);
    expect(draw(``, 'W3DDefaultDraw').defaultIndex).toBe(-1);
  });

  it('duplicate condition sets (including via an alias) are an error; set order does not matter', () => {
    const m = draw(`
      DefaultConditionState
        Model = M
      End
      ConditionState = DAMAGED NIGHT
        Model = M1
      End
      ConditionState = NIGHT DAMAGED
        Model = M2
      End`);
    expect(errorCodes(m)).toContain('duplicate-condition-state');
    const alias = draw(`
      DefaultConditionState
        Model = M
      End
      ConditionState = DAMAGED
      End
      AliasConditionState = DAMAGED`);
    expect(errorCodes(alias)).toContain('duplicate-condition-state');
  });
});

describe('GEN-A5 hide/show list', () => {
  it('HideSubObject = None clears the list, including entries copied from the default', () => {
    const m = draw(`
      DefaultConditionState
        Model = M
        HideSubObject = A B
      End
      ConditionState = DAMAGED
        HideSubObject = None
      End
      ConditionState = NIGHT
        HideSubObject = None
        ShowSubObject = C
      End`);
    expect(m.states[0]!.hideShow).toHaveLength(2);
    expect(m.states[1]!.hideShow).toEqual([]);
    expect(m.states[2]!.hideShow).toEqual([{ name: 'c', hide: false }]);
  });

  it('a hide/show line updates an entry with the same name (any case) instead of adding a second one', () => {
    const m = draw(`
      DefaultConditionState
        Model = M
        HideSubObject = Gun
      End
      ConditionState = DAMAGED
        ShowSubObject = GUN
        HideSubObject = Other
      End`);
    expect(m.states[1]!.hideShow).toEqual([{ name: 'gun', hide: false }, { name: 'other', hide: true }]);
    expect(m.states[0]!.hideShow).toEqual([{ name: 'gun', hide: true }]); // the default is untouched
  });
});

describe('GEN-A5 animation mode and checks', () => {
  it('the animation mode defaults to once', () => {
    const m = draw(`
      DefaultConditionState
        Model = M
      End
      ConditionState = MOVING
        Model = M
        Animation = H.A
        AnimationMode = LOOP_PINGPONG
      End`);
    expect(m.states.map((s) => s.mode)).toEqual(['once', 'pingPong']);
  });

  it('maps every AnimationMode name', () => {
    const modes = ['MANUAL', 'LOOP', 'ONCE', 'LOOP_PINGPONG', 'LOOP_BACKWARDS', 'ONCE_BACKWARDS'];
    const m = draw(modes.map((x, i) => `ConditionState = ${i === 0 ? 'NONE' : `USER_${i}`}\n Model = M\n AnimationMode = ${x}\nEnd`).join('\n'));
    expect(errorCodes(m)).toEqual([]);
    expect(m.states.map((s) => s.mode)).toEqual(['manual', 'loop', 'once', 'pingPong', 'loopBackwards', 'onceBackwards']);
  });

  it('an unknown AnimationMode is an error and leaves the mode alone', () => {
    const m = draw(`DefaultConditionState\n Model = M\n AnimationMode = SPIN\nEnd`);
    expect(errorCodes(m)).toContain('bad-animation-mode');
    expect(m.states[0]!.mode).toBe('once');
  });

  it('IdleAnimation entries are flagged idle, and idle with a looping mode is an error', () => {
    const ok = draw(`DefaultConditionState\n Model = M\n IdleAnimation = H.IDLEA\n IdleAnimation = H.IDLEB\nEnd`);
    expect(errorCodes(ok)).toEqual([]);
    expect(ok.states[0]!.animations.map((a) => a.idle)).toEqual([true, true]);
    expect(errorCodes(draw(`DefaultConditionState\n Model = M\n IdleAnimation = H.IDLEA\n AnimationMode = LOOP\nEnd`))).toContain('idle-mode');
    expect(errorCodes(draw(`DefaultConditionState\n Model = M\n IdleAnimation = H.I\n Animation = H.A\nEnd`))).toContain('idle-and-nonidle');
  });

  it('transition states must be ONCE and must not set keys', () => {
    expect(errorCodes(draw(`DefaultConditionState\n Model = M\nEnd\nTransitionState = A B\n AnimationMode = LOOP\nEnd`))).toContain('transition-mode');
    expect(errorCodes(draw(`DefaultConditionState\n Model = M\nEnd\nTransitionState = A B\n TransitionKey = X\nEnd`))).toContain('transition-keys');
    expect(errorCodes(draw(`DefaultConditionState\n Model = M\nEnd\nTransitionState = A B\n IdleAnimation = H.I\nEnd`))).toContain('transition-idle');
    expect(errorCodes(draw(`DefaultConditionState\n Model = M\nEnd\nTransitionState = A A\nEnd`))).toContain('transition-identical');
  });

  it('a state with no Model and nothing to inherit it from is an error', () => {
    expect(errorCodes(draw(`ConditionState = NONE\n Animation = H.A\nEnd`))).toContain('missing-model-name');
  });
});

describe('state fields', () => {
  it('reads flags with plain and +/- syntax, speed range, and keys', () => {
    const m = draw(`
      DefaultConditionState
        Model = M
        Flags = RANDOMSTART MAINTAIN_FRAME_ACROSS_STATES
        AnimationSpeedFactorRange 0.9 1.1
      End
      ConditionState = DAMAGED
        Flags = +START_FRAME_LAST -RANDOMSTART
        TransitionKey = Stand
        WaitForStateToFinishIfPossible = Walk
      End
      ConditionState = NIGHT
        Flags = NONE
      End`);
    expect(errorCodes(m)).toEqual([]);
    expect(m.states.map((s) => s.flags)).toEqual([['randomStart', 'maintainFrameAcrossStates'], ['startFrameLast', 'maintainFrameAcrossStates'], []]);
    expect(m.states[0]!.speedRange).toEqual([0.9, 1.1]);
    expect(m.states[1]!.speedRange).toEqual([0.9, 1.1]); // copied
    expect([m.states[1]!.transitionKey, m.states[1]!.finishKey]).toEqual(['stand', 'walk']);
  });

  it('reads turrets (main and alt), keeping copied values unless overridden', () => {
    const m = draw(`
      DefaultConditionState
        Model = M
        Turret = TURRET01
        TurretPitch = TURRETEL01
        TurretArtAngle = 90
        AltTurret = Turret02
      End
      ConditionState = DAMAGED
        TurretArtAngle = 45
      End`);
    expect(m.states[0]!.turrets).toEqual([
      { slot: 'main', yawBone: 'turret01', pitchBone: 'turretel01', artYawDeg: 90, artPitchDeg: 0 },
      { slot: 'alt', yawBone: 'turret02', pitchBone: null, artYawDeg: 0, artPitchDeg: 0 },
    ]);
    expect(m.states[1]!.turrets[0]).toMatchObject({ yawBone: 'turret01', pitchBone: 'turretel01', artYawDeg: 45 });
  });

  it('IgnoreConditionStates, AttachToBoneInAnotherModule and OkToChangeModelColor', () => {
    const m = draw(`
      OkToChangeModelColor = Yes
      AttachToBoneInAnotherModule = Dum_Turret
      IgnoreConditionStates = WEAPONSET_PLAYER_UPGRADE NIGHT
      DefaultConditionState
        Model = M
      End`);
    expect(m.okToChangeModelColor).toBe(true);
    expect(m.attachToBoneInAnotherModule).toBe('dum_turret');
    expect(m.ignoreConditions).toEqual(['night', 'weaponsetPlayerUpgrade']);
    const using = draw(`IgnoreConditionStates = NIGHT\nDefaultConditionState\n Model = M\nEnd\nConditionState = NIGHT\nEnd`);
    expect(errorCodes(using)).toContain('condition-in-ignore-list');
  });

  it('warns about an unknown condition but keeps it', () => {
    const m = draw(`ConditionState = NONE\n Model = M\nEnd\nConditionState = BOGUS_FLAG\n Model = M\nEnd`);
    expect(m.diagnostics.map((d) => [d.severity, d.code])).toEqual([['warning', 'unknown-condition']]);
    expect(m.states[1]!.conditions).toEqual([['bogusFlag']]);
  });

  it('records the source line of each state', () => {
    const m = draw(`DefaultConditionState\n Model = M\nEnd\nConditionState = NIGHT\nEnd`);
    // The fixture wrapper puts the Draw on line 2 of the file, so DefaultConditionState is line 3 and ConditionState line 6.
    expect(m.states.map((s) => s.line)).toEqual([3, 6]);
  });
});

describe('renderers', () => {
  it('maps the draw-module families', () => {
    for (const t of ['W3DModelDraw', 'W3DTankDraw', 'W3DTruckDraw', 'W3DTankTruckDraw', 'W3DOverlordTankDraw', 'W3DOverlordTruckDraw', 'W3DOverlordAircraftDraw', 'W3DPoliceCarDraw', 'W3DSupplyDraw', 'W3DDependencyModelDraw', 'W3DScienceModelDraw']) {
      expect(rendererOf(t), t).toBe('model');
    }
    expect(rendererOf('W3DTreeDraw')).toBe('tree');
    expect(rendererOf('W3DDefaultDraw')).toBe('none');
    for (const t of ['W3DLaserDraw', 'W3DRopeDraw', 'W3DTracerDraw', 'W3DProjectileStreamDraw', 'W3DDebrisDraw']) {
      expect(rendererOf(t), t).toBe('unsupported');
    }
  });

  it('a tree draw has one state whose model is ModelName; default draw has none; unsupported warns', () => {
    const tree = draw(`ModelName = PTDogwood01\nTextureName = PTDogwood01.tga`, 'W3DTreeDraw');
    expect(tree.renderer).toBe('tree');
    expect(tree.treeModel).toBe('ptdogwood01');
    expect(tree.states).toHaveLength(1);
    expect(tree.states[0]!.model).toBe('ptdogwood01');
    expect(tree.defaultIndex).toBe(0);

    const none = draw('', 'W3DDefaultDraw');
    expect([none.renderer, none.states.length, none.diagnostics.length]).toEqual(['none', 0, 0]);

    const laser = draw('Texture = EXLaser', 'W3DLaserDraw');
    expect(laser.renderer).toBe('unsupported');
    expect(laser.states).toEqual([]);
    expect(laser.diagnostics.map((d) => d.code)).toEqual(['unsupported-draw']);
  });

  it('exposes the module tag and type', () => {
    const m = parseDrawModule(drawBlock('Draw = W3DTankDraw ModuleTag_07\nDefaultConditionState\n Model = M\nEnd\nEnd'));
    expect([m.type, m.tag]).toEqual(['W3DTankDraw', 'ModuleTag_07']);
  });
});
