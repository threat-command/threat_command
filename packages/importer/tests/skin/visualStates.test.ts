import { validateVisualStates } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import type { ModelInfo } from '../../src/contracts';
import { buildVisualStates, expandHiddenNodes, findSubObject } from '../../src/skin/visualStates';
import { buildBindings, visualStatesPath } from '../../src/skin/bindings';
import { draw } from '../helpers/ini';

type Sub = ModelInfo['subObjects'][number];
const sub = (name: string, bone: number, extra: Partial<Sub> = {}): Sub => ({
  name,
  fullName: `TANK.${name}`,
  node: `TANK.${name}`,
  bone,
  kind: 'mesh',
  hiddenByDefault: false,
  ...extra,
});

/** bones root -> turret -> barrel; one sub-object per bone plus a hidden-by-default one and a pick box. */
function tank(): ModelInfo {
  return {
    key: 'tank',
    asset: 'models/tank.glb',
    hierarchy: 'TANK_SKL',
    bones: [
      { name: 'ROOT', node: 'ROOT', parent: -1 },
      { name: 'TURRET', node: 'TURRET', parent: 0 },
      { name: 'BARREL', node: 'BARREL', parent: 1 },
    ],
    subObjects: [
      sub('BODY', 0),
      sub('BODY2', 0),
      sub('TURRET', 1),
      sub('BARREL', 2),
      sub('HIDDENTHING', 0, { hiddenByDefault: true }),
      sub('PICKBOX', 0, { kind: 'box' }),
    ],
  };
}

const MODELS: Record<string, ModelInfo> = { tank: tank() };
const lookup = (key: string): ModelInfo | undefined => MODELS[key];
const noClips = (): undefined => undefined;

const states = (body: string, models = lookup, clips: (c: string) => string | undefined = noClips) =>
  buildVisualStates({ id: 'zh.T', modules: [draw(body)], models, clips });

describe('GEN-A5 hidden-node expansion', () => {
  const info = tank();
  const hidden = (list: Array<[string, boolean]>, warnings: string[] = []) =>
    expandHiddenNodes(info, list.map(([name, hide]) => ({ name, hide })), (w) => warnings.push(w));

  it('HideSubObject = TURRET hides the turret, the barrel below it, and the hidden-by-default part, sorted; never the pick box', () => {
    expect(hidden([['turret', true]])).toEqual(['TANK.BARREL', 'TANK.HIDDENTHING', 'TANK.TURRET']);
  });

  it('with nothing to hide: hidden-by-default sub-objects only, never a box', () => {
    expect(hidden([])).toEqual(['TANK.HIDDENTHING']);
  });

  it('ShowSubObject removes a hidden-by-default part; boxes never appear', () => {
    expect(hidden([['hiddenthing', false]])).toEqual([]);
    expect(hidden([['pickbox', false]])).toEqual(['TANK.HIDDENTHING']);
  });

  it('hiding a sub-object does not hide siblings on the same bone, only sub-objects on bones below', () => {
    const r = hidden([['turret', true]]);
    expect(r).not.toContain('TANK.BODY');
    expect(r).not.toContain('TANK.BODY2');
    // Hiding BODY (bone 0) hides every sub-object on a bone below the root, but not BODY2 beside it.
    const body = hidden([['body', true]]);
    expect(body).toEqual(['TANK.BARREL', 'TANK.BODY', 'TANK.HIDDENTHING', 'TANK.TURRET']);
  });

  it('entries apply in order: a later Show of the turret brings the barrel back with it', () => {
    expect(hidden([['turret', true], ['turret', false]])).toEqual(['TANK.HIDDENTHING']);
    expect(hidden([['turret', true], ['barrel', false]])).toEqual(['TANK.HIDDENTHING', 'TANK.TURRET']);
  });

  it('matches by the part after the dot and by full name, in any case', () => {
    expect(hidden([['TuRrEt', true]])).toContain('TANK.TURRET');
    expect(hidden([['tank.turret', true]])).toContain('TANK.TURRET');
  });

  it('the full name wins over a suffix match, and the first suffix match wins among equals', () => {
    const subs: Sub[] = [
      { name: 'GUN', fullName: 'A.GUN', node: 'A.GUN', bone: 0, kind: 'mesh', hiddenByDefault: false },
      { name: 'GUN', fullName: 'B.GUN', node: 'B.GUN', bone: 0, kind: 'mesh', hiddenByDefault: false },
    ];
    expect(findSubObject(subs, 'b.gun')).toBe(1);
    expect(findSubObject(subs, 'gun')).toBe(0);
    expect(findSubObject(subs, 'c.gun')).toBe(-1);
    // A sub-object with no container has fullName == name; it beats an earlier suffix-only match.
    const mixed: Sub[] = [
      { name: 'GUN', fullName: 'A.GUN', node: 'A.GUN', bone: 0, kind: 'mesh', hiddenByDefault: false },
      { name: 'GUN', fullName: 'GUN', node: 'GUN', bone: 0, kind: 'mesh', hiddenByDefault: false },
    ];
    expect(findSubObject(mixed, 'gun')).toBe(1);
  });

  it('an unknown name warns "missing-subobject:<name>" and changes nothing', () => {
    const w: string[] = [];
    expect(hidden([['nothing', true]], w)).toEqual(['TANK.HIDDENTHING']);
    expect(w).toEqual(['missing-subobject:nothing']);
  });

  it('the result is sorted and duplicate-free whatever the entry order', () => {
    const a = hidden([['barrel', true], ['turret', true], ['body2', true]]);
    const b = hidden([['body2', true], ['turret', true], ['barrel', true]]);
    expect(a).toEqual(b);
    expect(a).toEqual([...a].sort());
    expect(new Set(a).size).toBe(a.length);
  });
});

describe('buildVisualStates', () => {
  it('builds states from a draw module: model path, hidden nodes per state, conditions and keys pass through', () => {
    const vs = states(`
      DefaultConditionState
        Model = Tank
        HideSubObject = Turret
      End
      ConditionState = REALLYDAMAGED
        Model = Tank
        ShowSubObject = Turret
        TransitionKey = Dmg
      End
      AliasConditionState = RUBBLE`);
    expect(vs.schema).toBe('gen.visual-states/0');
    expect(vs.id).toBe('zh.T');
    expect(vs.parts).toHaveLength(1);
    const part = vs.parts[0]!;
    expect([part.key, part.renderer, part.defaultState, part.attachTo, part.teamColor]).toEqual(['ModuleTag_01', 'model', 0, null, false]);
    expect(part.states.map((s) => s.model)).toEqual(['models/tank.glb', 'models/tank.glb']);
    expect(part.states.map((s) => s.hiddenNodes)).toEqual([
      ['TANK.BARREL', 'TANK.HIDDENTHING', 'TANK.TURRET'],
      ['TANK.HIDDENTHING'],
    ]);
    expect(part.states.map((s) => s.conditions)).toEqual([[[]], [['reallyDamaged'], ['rubble']]]);
    expect(part.states[1]!.transitionKey).toBe('dmg');
    expect(vs.warnings).toEqual([]);
  });

  it('a missing model is null with a warning; Model = NONE is null without one', () => {
    const vs = states(`
      DefaultConditionState
        Model = NotConverted
      End
      ConditionState = DYING
        Model = NONE
      End`);
    const part = vs.parts[0]!;
    expect(part.states.map((s) => s.model)).toEqual([null, null]);
    expect(part.states.map((s) => s.hiddenNodes)).toEqual([[], []]);
    expect(vs.warnings).toEqual(['missing-model:notconverted']);
  });

  it('animations carry the clip, the asset from the clip index, and idle/distance; unresolved ones warn', () => {
    const clips = (c: string) => (c === 'tank_skl.tank_run' ? 'anims/tank_run.glb' : undefined);
    const vs = states(
      `DefaultConditionState
        Model = Tank
        Animation = TANK_SKL.TANK_RUN 4.5
        Animation = TANK_SKL.TANK_GONE
        AnimationMode = LOOP
      End`,
      lookup,
      clips,
    );
    const s = vs.parts[0]!.states[0]!;
    expect(s.animations).toEqual([
      { asset: 'anims/tank_run.glb', clip: 'tank_skl.tank_run', idle: false, distanceCovered: 4.5 },
      { asset: null, clip: 'tank_skl.tank_gone', idle: false, distanceCovered: 0 },
    ]);
    expect(s.animationMode).toBe('loop');
    expect(vs.warnings).toEqual(['missing-animation:tank_skl.tank_gone']);
  });

  it('turret bones become model node names; a bone the model lacks warns', () => {
    const vs = states(`
      DefaultConditionState
        Model = Tank
        Turret = turret
        TurretPitch = Barrel
        TurretArtAngle = 30
        AltTurret = NoSuchBone
      End`);
    expect(vs.parts[0]!.states[0]!.turrets).toEqual([
      { slot: 'main', yawNode: 'TURRET', pitchNode: 'BARREL', artYawDeg: 30, artPitchDeg: 0 },
      { slot: 'alt', yawNode: null, pitchNode: null, artYawDeg: 0, artPitchDeg: 0 },
    ]);
    expect(vs.warnings).toEqual(['missing-bone:nosuchbone']);
  });

  it('transitions keep the from/to keys and get their own hidden nodes', () => {
    const vs = states(`
      DefaultConditionState
        Model = Tank
      End
      TransitionState = Stand Prone
        Animation = TANK_SKL.DOWN
        HideSubObject = Barrel
      End`);
    const t = vs.parts[0]!.transitions;
    expect(t).toHaveLength(1);
    expect([t[0]!.fromKey, t[0]!.toKey]).toEqual(['stand', 'prone']);
    expect(t[0]!.hiddenNodes).toEqual(['TANK.BARREL', 'TANK.HIDDENTHING']);
    expect(Object.keys(t[0]!).sort()).not.toContain('conditions');
  });

  it('GEN-A5 attachTo: the owner is the first OTHER part whose default model has the bone; the bone is the model node name', () => {
    const gunner: ModelInfo = { key: 'gunner', asset: 'models/gunner.glb', hierarchy: null, bones: [{ name: 'ROOT', node: 'ROOT', parent: -1 }, { name: 'DUM_TURRET', node: 'DUM_TURRET', parent: 0 }], subObjects: [] };
    const models = (k: string) => (k === 'gunner' ? gunner : lookup(k));
    const truck: ModelInfo = { ...tank(), key: 'truck', asset: 'models/truck.glb', bones: [...tank().bones, { name: 'Dum_Turret#2', node: 'Dum_Turret#2', parent: 0 }] };
    const all = (k: string) => (k === 'truck' ? truck : models(k));
    const vs = buildVisualStates({
      id: 'zh.Technical',
      modules: [
        draw(`DefaultConditionState\n Model = Gunner\nEnd\nAttachToBoneInAnotherModule = Dum_Turret`, 'W3DModelDraw', 'ModuleTag_02'),
        draw(`DefaultConditionState\n Model = Tank\nEnd`, 'W3DTruckDraw', 'ModuleTag_00'),
        draw(`DefaultConditionState\n Model = Truck\nEnd`, 'W3DTruckDraw', 'ModuleTag_03'),
      ],
      models: all,
      clips: noClips,
    });
    // Module 0 (gunner) wants Dum_Turret; module 1 (tank) has no such bone; module 2 (truck) only has 'Dum_Turret#2'.
    expect(vs.parts[0]!.attachTo).toBeNull();
    expect(vs.warnings).toContain('missing-attach-bone:dum_turret');

    const ok = buildVisualStates({
      id: 'zh.Technical',
      modules: [
        draw(`DefaultConditionState\n Model = Truck\nEnd`, 'W3DTruckDraw', 'ModuleTag_01'),
        draw(`DefaultConditionState\n Model = Gunner\nEnd\nAttachToBoneInAnotherModule = DUM_TURRET`, 'W3DModelDraw', 'ModuleTag_02'),
        draw(`DefaultConditionState\n Model = Gunner\nEnd`, 'W3DModelDraw', 'ModuleTag_03'),
      ],
      // Module 1's own model (gunner) has the bone, but a part never attaches to itself; module 2's does.
      models: all,
      clips: noClips,
    });
    expect(ok.parts[1]!.attachTo).toEqual({ part: 'ModuleTag_03', bone: 'DUM_TURRET' });
    expect(ok.parts[0]!.attachTo).toBeNull();
    expect(ok.parts[2]!.attachTo).toBeNull();
    expect(ok.warnings).toEqual([]);
  });

  it('teamColor, ignoreConditions, unsupported and none renderers', () => {
    const vs = buildVisualStates({
      id: 'zh.X',
      modules: [
        draw(`OkToChangeModelColor = Yes\nIgnoreConditionStates = NIGHT\nDefaultConditionState\n Model = Tank\nEnd`),
        draw('', 'W3DDefaultDraw', 'ModuleTag_02'),
        draw('Texture = X', 'W3DLaserDraw', 'ModuleTag_03'),
        draw('ModelName = Tree', 'W3DTreeDraw', 'ModuleTag_04'),
      ],
      models: lookup,
      clips: noClips,
    });
    const [m, none, unsupported, tree] = vs.parts;
    expect([m!.teamColor, m!.ignoreConditions]).toEqual([true, ['night']]);
    // A part without states has defaultState 0, as the pack format requires (a real-data run caught -1).
    expect([none!.renderer, none!.states, none!.defaultState]).toEqual(['none', [], 0]);
    expect(validateVisualStates(vs).errors).toEqual([]);
    expect([unsupported!.renderer, unsupported!.note]).toEqual(['unsupported', 'draw module W3DLaserDraw is not supported']);
    expect(tree!.renderer).toBe('tree');
    expect(tree!.states[0]!.model).toBeNull(); // no model named Tree was converted
    expect(vs.warnings).toEqual(expect.arrayContaining(['unsupported-draw: draw module W3DLaserDraw is not supported', 'missing-model:tree']));
  });

  it('part keys are unique even when two modules share a tag', () => {
    const vs = buildVisualStates({
      id: 'zh.X',
      modules: [draw('DefaultConditionState\n Model = Tank\nEnd'), draw('DefaultConditionState\n Model = Tank\nEnd')],
      models: lookup,
      clips: noClips,
    });
    expect(vs.parts.map((p) => p.key)).toEqual(['ModuleTag_01', 'ModuleTag_01#1']);
  });

  it('is deterministic: the same input twice gives identical JSON', () => {
    const body = `DefaultConditionState\n Model = Tank\n HideSubObject = Turret Barrel\nEnd\nConditionState = NIGHT\n Model = Tank\nEnd`;
    expect(JSON.stringify(states(body))).toBe(JSON.stringify(states(body)));
  });
});

describe('bindings', () => {
  it('maps every unit id to its visual-states file, sorted by id', () => {
    const b = buildBindings(['zh.B', 'zh.A']);
    expect(b.schema).toBe('gen.skin-bindings/0');
    expect(Object.keys(b.bindings)).toEqual(['zh.A', 'zh.B']);
    expect(b.bindings['zh.A']).toEqual({ visualStates: 'visual-states/zh.A.json' });
    expect(visualStatesPath('zh.Q')).toBe('visual-states/zh.Q.json');
  });
});
