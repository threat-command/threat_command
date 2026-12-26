import { describe, expect, it } from 'vitest';
import type { FactionV0, UnitV0, VisualPartV0 } from '@threat-command/packs';
import {
  assertAnimationMode, buildRetargetMap, chooseDefaultState, conditionChips, findAttachTarget, findNodeName, genMaterialFlags, groupUnits,
  isFootNode, meshHideNames, nextIdleIndex, playbackFor, resolveHidden, speedRatio, walkSpeedRatio, withPrimitiveParents, unitMatches, unitTitle,
} from '../src/render/stateLogic';

const state = (conditions: string[][] = [[]]) => ({ conditions }) as VisualPartV0['states'][number];

describe('chooseDefaultState', () => {
  it('uses the declared defaultState when valid', () => {
    expect(chooseDefaultState({ states: [state(), state(), state()], defaultState: 2 })).toBe(2);
  });
  it('falls back to 0 for an out-of-range or fractional default', () => {
    expect(chooseDefaultState({ states: [state(), state()], defaultState: 5 })).toBe(0);
    expect(chooseDefaultState({ states: [state(), state()], defaultState: -1 })).toBe(0);
    expect(chooseDefaultState({ states: [state(), state()], defaultState: 0.5 })).toBe(0);
  });
  it('returns -1 when a part has no states', () => {
    expect(chooseDefaultState({ states: [], defaultState: 0 })).toBe(-1);
  });
});

describe('conditionChips', () => {
  it('shows "default" for the empty set and joins AND sets', () => {
    expect(conditionChips(state([[]]))).toEqual(['default']);
    expect(conditionChips(state([['reallyDamaged'], ['rubble', 'night']]))).toEqual(['reallyDamaged', 'rubble + night']);
  });
});

describe('playbackFor (mode -> playback settings)', () => {
  it.each([
    ['loop', { loop: true, pingPong: false, reverse: false, manual: false, holdEnd: false }],
    ['once', { loop: false, pingPong: false, reverse: false, manual: false, holdEnd: true }],
    ['pingPong', { loop: false, pingPong: true, reverse: false, manual: false, holdEnd: false }],
    ['loopBackwards', { loop: true, pingPong: false, reverse: true, manual: false, holdEnd: false }],
    ['onceBackwards', { loop: false, pingPong: false, reverse: true, manual: false, holdEnd: true }],
    ['manual', { loop: false, pingPong: false, reverse: false, manual: true, holdEnd: true }],
  ] as const)('%s', (mode, expected) => {
    expect(playbackFor(mode)).toEqual(expected);
  });
});

describe('speedRatio', () => {
  it('multiplies the mid-point of the range by the transport speed', () => {
    expect(speedRatio([0.9, 1.1], 2, false)).toBeCloseTo(2);
    expect(speedRatio([2, 4], 0.5, false)).toBeCloseTo(1.5);
  });
  it('is negative when reversed', () => {
    expect(speedRatio([1, 1], 1, true)).toBe(-1);
  });
  it('treats a zero range as 1x so a clip never freezes', () => {
    expect(speedRatio([0, 0], 1.5, false)).toBe(1.5);
  });
});

describe('walkSpeedRatio (a walk cycle follows the ground speed and the drawn scale)', () => {
  it('plays as many cycles per second as the ground covers strides: 30 world units/s over 2 model units/s drawn at 5 is 3x', () => {
    expect(walkSpeedRatio(30, 2, 5)).toBeCloseTo(3);
  });
  it('halves with half the ground speed and halves again when the art is drawn twice as large', () => {
    expect(walkSpeedRatio(15, 2, 5)).toBeCloseTo(1.5);
    expect(walkSpeedRatio(30, 2, 10)).toBeCloseTo(1.5);
  });
  it('multiplies the state\'s authored speed factor', () => {
    expect(walkSpeedRatio(30, 2, 5, 1.5)).toBeCloseTo(4.5);
  });
  it('freezes at rest (a paused match does not restart the clip) and never spins on a bad speed', () => {
    expect(walkSpeedRatio(0, 2, 5)).toBe(0);
    expect(walkSpeedRatio(-1, 2, 5)).toBe(0);
    expect(walkSpeedRatio(1e9, 2, 5)).toBe(12);
  });
  it('returns 0 rather than NaN when the measurement failed', () => {
    expect(walkSpeedRatio(30, 0, 5)).toBe(0);
    expect(walkSpeedRatio(30, 2, 0)).toBe(0);
  });
  it('caps a short clip at 4 cycles a second at 1x and scales the cap with the playback factor', () => {
    // 96 wu/s over 3.2 x 5 is a 6x match; a 0.5 s loop would be 12 cycles/s, so it is held at 4 cycles/s = rate 2
    expect(walkSpeedRatio(96, 3.2, 5, 1, 0.5, 1)).toBeCloseTo(2);
    expect(walkSpeedRatio(96, 3.2, 5, 1, 0.5, 0.5)).toBeCloseTo(1);
    expect(walkSpeedRatio(96, 3.2, 5, 1, 0.5, 2)).toBeCloseTo(4);
    // a long clip's match is under the cap and unchanged
    expect(walkSpeedRatio(96, 3.2, 5, 1, 2, 1)).toBeCloseTo(6);
    // If the clip is very short, the safety floor must not defeat the cadence cap.
    expect(walkSpeedRatio(10, 2, 5, 1, 0.02, 0.25)).toBeCloseTo(0.02);
  });
});

describe('isFootNode', () => {
  it('recognises the generated walkers and the rigged infantry, and nothing else', () => {
    for (const name of ['LEG_1', 'LEG_6', 'LEG', 'L_Foot', 'R_Foot', 'L_ToeBase', 'R_ToeBase']) expect(isFootNode(name), name).toBe(true);
    for (const name of ['HULL', 'Foot', 'Thigh_L', 'L_FootTwist01', 'TURRET']) expect(isFootNode(name), name).toBe(false);
  });
});

describe('nextIdleIndex', () => {
  it('cycles through idle entries and skips non-idle ones', () => {
    const anims = [{ idle: true }, { idle: false }, { idle: true }, { idle: true }];
    expect(nextIdleIndex(anims, 0)).toBe(2);
    expect(nextIdleIndex(anims, 2)).toBe(3);
    expect(nextIdleIndex(anims, 3)).toBe(0);
  });
  it('stays on the current index when there is no other idle entry', () => {
    expect(nextIdleIndex([{ idle: false }, { idle: false }], 1)).toBe(1);
    expect(nextIdleIndex([{ idle: true }], 0)).toBe(0);
  });
});

describe('buildRetargetMap (retarget name map with missing-target count)', () => {
  it('maps exact names and counts the targets with no node', () => {
    const r = buildRetargetMap(['TURRET', 'BARREL|meshes', 'GHOST'], ['ROOT', 'TURRET', 'BARREL', 'BARREL|meshes']);
    expect([...r.map]).toEqual([['TURRET', 'TURRET'], ['BARREL|meshes', 'BARREL|meshes']]);
    expect(r.missing).toEqual(['GHOST']);
  });
  it('falls back to a case-insensitive match', () => {
    const r = buildRetargetMap(['turret'], ['TURRET']);
    expect(r.map.get('turret')).toBe('TURRET');
    expect(r.missing).toEqual([]);
  });
  it('prefers the exact name over a case variant', () => {
    expect(buildRetargetMap(['Bone'], ['bone', 'Bone']).map.get('Bone')).toBe('Bone');
  });
  it('counts a repeated missing target once', () => {
    expect(buildRetargetMap(['X', 'X', 'X'], []).missing).toEqual(['X']);
  });
});

describe('findAttachTarget', () => {
  const parts = [
    { key: 'A', attachTo: null },
    { key: 'B', attachTo: { part: 'A', bone: 'turret' } },
    { key: 'C', attachTo: { part: 'Z', bone: 'x' } },
  ];
  const lookup = (names: string[]) => (part: string, bone: string) => (part === 'A' ? findNodeName(names, bone) : undefined);
  it('is null for a part with no attachTo', () => {
    expect(findAttachTarget(parts, 'A', lookup([]))).toBeNull();
  });
  it('resolves the bone with its real (case-correct) name', () => {
    expect(findAttachTarget(parts, 'B', lookup(['ROOT', 'TURRET']))).toEqual({ ok: true, targetPart: 'A', bone: 'TURRET' });
  });
  it('reports a missing bone', () => {
    const r = findAttachTarget(parts, 'B', lookup(['ROOT']));
    expect(r).toMatchObject({ ok: false });
    expect((r as { reason: string }).reason).toContain('bone "turret" not found');
  });
  it('reports an attach target part that does not exist', () => {
    const r = findAttachTarget(parts, 'C', lookup([]));
    expect((r as { reason: string }).reason).toContain('part "Z" does not exist');
  });
});

describe('resolveHidden', () => {
  it('hides exactly the listed nodes and reports unknown ones', () => {
    const r = resolveHidden(['T.HULL', 'T.TURRET', 'T.BARREL'], ['T.BARREL', 'T.GHOST']);
    expect(r.hide).toEqual(['T.BARREL']);
    expect(r.unknown).toEqual(['T.GHOST']);
  });
  it('matches case-insensitively and does not duplicate', () => {
    expect(resolveHidden(['T.BARREL'], ['t.barrel', 'T.BARREL']).hide).toEqual(['T.BARREL']);
  });
  it('finds a multi-material sub-object by its parent node name (meshes load as <node>_primitiveN)', () => {
    const names = withPrimitiveParents(['R.BODY', 'R.MUZZLEFX01_primitive0', 'R.MUZZLEFX01_primitive1']);
    expect(resolveHidden(names, ['R.MUZZLEFX01']).hide).toEqual(['R.MUZZLEFX01']);
    expect(resolveHidden(names, ['R.MUZZLEFX01']).unknown).toEqual([]);
    expect(resolveHidden(names, ['R.MUZZLEFX02']).unknown).toEqual(['R.MUZZLEFX02']);
  });
  it('finds a packed mesh (gltfpack: an unnamed child `node<N>` of the named node) by its parent, a named mesh only by itself', () => {
    const names = [...meshHideNames('node0', 'CHUTE_MESH'), ...meshHideNames('HULL', 'DROP-PAD-CRATE')];
    expect(resolveHidden(names, ['CHUTE_MESH']).hide).toEqual(['CHUTE_MESH']);
    expect(resolveHidden(names, ['DROP-PAD-CRATE']).unknown).toEqual(['DROP-PAD-CRATE']);
    expect(meshHideNames('node3', undefined)).toEqual(['node3']);
  });
  it('hides nothing for an empty list', () => {
    expect(resolveHidden(['A', 'B'], [])).toEqual({ hide: [], unknown: [] });
  });
});

describe('genMaterialFlags', () => {
  it('reads blend, depth write, team colour and uv scroll', () => {
    expect(genMaterialFlags({ gen: { blend: 'add', depthWrite: false, teamColor: 'mesh', uvScroll: [0.5, -1] } }))
      .toEqual({ blend: 'add', depthWrite: false, teamColor: 'mesh', uvScroll: [0.5, -1] });
  });
  it('defaults safely for missing or malformed extras', () => {
    const d = { blend: null, depthWrite: true, teamColor: null, uvScroll: null };
    expect(genMaterialFlags(undefined)).toEqual(d);
    expect(genMaterialFlags({ gen: { blend: 'weird', teamColor: 3, uvScroll: [1] } })).toEqual(d);
  });
});

describe('unit tree', () => {
  const factions: FactionV0[] = [
    { id: 'zh.FactionAmerica', label: 'America', faction: 'usa', isBase: true, playable: true },
    { id: 'zh.FactionAmericaLaserGeneral', label: 'Laser General', faction: 'usa', isBase: false, playable: true },
    { id: 'zh.FactionChina', label: 'China', faction: 'china', isBase: true, playable: true },
    { id: 'zh.FactionGLA', label: 'GLA', faction: 'gla', isBase: true, playable: true },
  ];
  const u = (id: string, label: string | null, faction: string, general: string, category: string, variations: string[] = []): UnitV0 =>
    ({ id, label, faction, general, category, kinds: [], variations });
  const units = [
    u('zh.GLATank', 'Scorpion', 'gla', 'zh.FactionGLA', 'vehicle'),
    u('zh.AmericaTankCrusader', 'Crusader', 'usa', 'zh.FactionAmerica', 'vehicle'),
    u('zh.AmericaInfantryRanger', 'Ranger', 'usa', 'zh.FactionAmerica', 'infantry'),
    u('zh.Lazr_Crusader', null, 'usa', 'zh.FactionAmericaLaserGeneral', 'vehicle'),
    u('zh.ChinaOverlord', 'Overlord', 'china', 'zh.FactionChina', 'vehicle'),
  ];

  it('groups faction -> general -> category with counts, in faction order usa, china, gla', () => {
    const g = groupUnits(units, factions);
    expect(g.map((f) => [f.label, f.count])).toEqual([['USA', 3], ['China', 1], ['GLA', 1]]);
    const usa = g[0]!;
    expect(usa.children.map((c) => [c.label, c.count])).toEqual([['America', 2], ['Laser General', 1]]);
    expect(usa.children[0]!.children.map((c) => [c.label, c.units.map((x) => x.id)])).toEqual([
      ['infantry', ['zh.AmericaInfantryRanger']], ['vehicle', ['zh.AmericaTankCrusader']],
    ]);
  });
  it('filters by tokens over label, id and general, and drops empty groups', () => {
    const g = groupUnits(units, factions, 'laser crusader');
    expect(g).toHaveLength(1);
    expect(g[0]!.count).toBe(1);
    expect(groupUnits(units, factions, 'zzz')).toEqual([]);
  });
  it('counts equal the number of matching units', () => {
    const g = groupUnits(units, factions, 'vehicle');
    expect(g.reduce((n, f) => n + f.count, 0)).toBe(4);
  });
  it('titles a unit by label, else by id without the zh. prefix', () => {
    expect(unitTitle(units[0]!)).toBe('Scorpion');
    expect(unitTitle(units[3]!)).toBe('Lazr_Crusader');
  });
  it('unitMatches requires every token', () => {
    expect(unitMatches(units[1]!, 'America', 'crusader america')).toBe(true);
    expect(unitMatches(units[1]!, 'America', 'crusader china')).toBe(false);
  });
});

describe('assertAnimationMode', () => {
  it('accepts every real mode and rejects the app-mode names that were once passed to setMode', () => {
    for (const m of ['manual', 'loop', 'once', 'pingPong', 'loopBackwards', 'onceBackwards']) {
      expect(assertAnimationMode(m)).toBe(m);
      expect(playbackFor(m as never)).toBeDefined();
    }
    expect(() => assertAnimationMode('maps')).toThrow(/not an animation mode/);
    expect(() => assertAnimationMode('units')).toThrow(/__gen\.mode/);
  });
});

describe('headlightsLit', () => {
  it('follows the NIGHT flag of the object, whatever state it shows (a dozer has no night state)', async () => {
    const { headlightsLit } = await import('../src/render/stateLogic');
    expect(headlightsLit(new Uint32Array([0, 0, 0, 0]), 3)).toBe(false);
    expect(headlightsLit(new Uint32Array([8, 0, 0, 0]), 3)).toBe(true);
    expect(headlightsLit(new Uint32Array([0, 4, 0, 0]), 34)).toBe(true);
    expect(headlightsLit(new Uint32Array([0xfffffff7, 0, 0, 0]), 3)).toBe(false);
  });
});
