// The QA URL parameters (Look milestone phase 0, packages/client/src/look/params.ts).
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK_LOD, LOOK_SUBSYSTEMS, LOOK_SUBSYSTEM_IDS, ownerOfSubsystem } from '../../src/look/contracts';
import {
  isLookOn, lodFor, parseCamParam, parseFreezeParam, parseLodParam, parseLookParam, parseLookParams, parseResParam, parseUiParam, parseUiScaleParam,
} from '../../src/look/params';

describe('subsystems', () => {
  it('ids are unique and every one has an owner among A, B, C and D', () => {
    expect(new Set(LOOK_SUBSYSTEM_IDS).size).toBe(LOOK_SUBSYSTEMS.length);
    for (const s of LOOK_SUBSYSTEMS) expect(['A', 'B', 'C', 'D']).toContain(s.owner);
    expect(ownerOfSubsystem('shadows')).toBe('B');
    expect(ownerOfSubsystem('particles')).toBe('A');
    expect(ownerOfSubsystem('music')).toBe('C');
    expect(ownerOfSubsystem('sky')).toBe('C');
  });
});

describe('?look=', () => {
  it('-id switches a subsystem off, others stay on', () => {
    const t = parseLookParam('-shadows,-particles');
    expect([...t.off].sort()).toEqual(['particles', 'shadows']);
    expect(isLookOn(t, 'shadows')).toBe(false);
    expect(isLookOn(t, 'sky')).toBe(true);
    expect(t.unknown).toEqual([]);
  });

  it('-all switches everything off and +id brings one back; unknown names are reported, never fatal', () => {
    const t = parseLookParam('-all,+sky, -nonsense ,+alsoNot');
    expect(t.off.has('sky')).toBe(false);
    expect(t.off.size).toBe(LOOK_SUBSYSTEM_IDS.length - 1);
    expect(t.unknown).toEqual(['nonsense', 'alsoNot']);
  });

  it('absent, empty and plain ids leave everything on', () => {
    expect(parseLookParam(null).off.size).toBe(0);
    expect(parseLookParam('').off.size).toBe(0);
    expect(parseLookParam('shadows').off.size).toBe(0);
    expect(parseLookParam('-all,+all').off.size).toBe(0);
  });
});

describe('?lod=, ?res=, ?freeze=, ?cam=, ?ui=', () => {
  it('lod: low, medium or high, case-insensitive, else null; lodFor reads the document and falls back to the built-in High row', () => {
    expect(parseLodParam('LOW')).toBe('low');
    expect(parseLodParam('ultra')).toBeNull();
    expect(lodFor(null, null)).toBe(DEFAULT_LOOK_LOD);
    expect(lodFor('low', null)).toEqual({ ...DEFAULT_LOOK_LOD, id: 'low' });
    const low = { ...DEFAULT_LOOK_LOD, id: 'low' as const, maxParticleCount: 500 };
    expect(lodFor('low', [low, DEFAULT_LOOK_LOD]).maxParticleCount).toBe(500);
    expect(lodFor(null, [low, DEFAULT_LOOK_LOD])).toBe(DEFAULT_LOOK_LOD);
  });

  it('res: WxH within 320x240 to 8192, else null', () => {
    expect(parseResParam('1920x1080')).toEqual({ width: 1920, height: 1080 });
    expect(parseResParam('3840x2160')).toEqual({ width: 3840, height: 2160 });
    for (const bad of [null, '', '1920', '1920x', 'x1080', '100x100', '9000x9000', '1920X1080', '19200x1080', '1920x1080x2']) expect(parseResParam(bad), String(bad)).toBeNull();
  });

  it('freeze: a non-negative integer tick, else null', () => {
    expect(parseFreezeParam('0')).toBe(0);
    expect(parseFreezeParam('9000')).toBe(9000);
    for (const bad of [null, '', '-1', '1.5', 'abc', '1e3', '9999999999']) expect(parseFreezeParam(bad), String(bad)).toBeNull();
  });

  it('cam: game, overview, top or start1..start8', () => {
    expect(parseCamParam('game')).toEqual({ kind: 'game' });
    expect(parseCamParam('top')).toEqual({ kind: 'top' });
    expect(parseCamParam('start3')).toEqual({ kind: 'start', index: 2 });
    expect(parseCamParam('start9')).toBeNull();
    expect(parseCamParam('close')).toBeNull();
  });

  it('ui: html or wnd with the caller\'s default; ui-scale fit unless stretch', () => {
    expect(parseUiParam('wnd')).toBe('wnd');
    expect(parseUiParam('html')).toBe('html');
    expect(parseUiParam(null)).toBe('html'); // the engine's own UI unless the game says otherwise
    expect(parseUiParam(null, 'wnd')).toBe('wnd');
    expect(parseUiParam(null, 'html')).toBe('html');
    expect(parseUiParam('canvas', 'wnd')).toBe('wnd');
    expect(parseUiScaleParam('stretch')).toBe('stretch');
    expect(parseUiScaleParam(null)).toBe('fit');
  });

  it('parseLookParams reads the whole URL', () => {
    const p = parseLookParams(new URLSearchParams('bench=look&res=1920x1080&lod=low&look=-sky&freeze=300&cam=game&ui=wnd&ui-scale=stretch'));
    expect(p).toMatchObject({ lod: 'low', res: { width: 1920, height: 1080 }, freeze: 300, cam: { kind: 'game' }, bench: true, ui: 'wnd', uiScale: 'stretch' });
    expect([...p.toggles.off]).toEqual(['sky']);
    const none = parseLookParams(new URLSearchParams(''));
    expect(none).toMatchObject({ lod: null, res: null, freeze: null, cam: null, bench: false, ui: 'html', uiScale: 'fit' });
    expect(parseLookParams(new URLSearchParams(''), 'wnd').ui).toBe('wnd'); // a game whose manifest says wnd
    expect(parseLookParams(new URLSearchParams('ui=html'), 'wnd').ui).toBe('html'); // ?ui= wins
    expect(parseLookParams(new URLSearchParams('ui=html')).ui).toBe('html');
  });
});
