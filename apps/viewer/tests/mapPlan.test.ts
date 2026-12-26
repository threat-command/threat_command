// Prototype grouping, camera presets and the map list filter (pure parts of map mode).
import { describe, expect, it } from 'vitest';
import type { MapIndexEntryV0, MapObjectV0 } from '@threat-command/packs';
import { eaToScene, gamePose, overviewPose, parsePreset } from '../src/map/cameraPresets';
import { groupByPrototype, ownerColor, planPlacements } from '@threat-command/client/map/prototypePlan';
import { filterMaps } from '../src/ui/mapList';

const obj = (object: string, team: number | null, over: Partial<MapObjectV0> = {}): MapObjectV0 => ({
  object, position: [0, 0, 0], angle: 0, team, name: null, health: null, snowModels: null, nightModels: null, mirror: false, unmapped: [], ...over,
});
const map = (objects: MapObjectV0[], weather: 'normal' | 'snowy' = 'normal') => ({ objects, weather, teams: [{ name: 't0', player: 1 }, { name: 't1', player: 2 }] });
const look = { playerColors: ['#ffffff', '#ff0000', '#0000ff'], timeOfDay: 'morning' as const };

describe('prototype plan', () => {
  it('1,000 placements of 5 objects under one owner make 5 groups holding all 1,000', () => {
    const objects = Array.from({ length: 1000 }, (_, i) => obj(`zh.O${i % 5}`, 0));
    const groups = groupByPrototype(planPlacements(map(objects), look));
    expect(groups).toHaveLength(5);
    expect(groups.map((g) => g.placements.length)).toEqual([200, 200, 200, 200, 200]);
    expect(groups[0]?.key.color).toBe(0xff0000);
  });

  it('owner colour splits groups; snow and night flags split them; no owner has no colour', () => {
    const g = groupByPrototype(planPlacements(map([obj('zh.A', 0), obj('zh.A', 1), obj('zh.A', null), obj('zh.A', 0, { snowModels: true })]), look));
    expect(g.map((x) => [x.key.color, x.key.snow])).toEqual([[0xff0000, false], [0x0000ff, false], [null, false], [0xff0000, true]]);
    const snowy = planPlacements(map([obj('zh.A', 0)], 'snowy'), { ...look, timeOfDay: 'night' });
    expect(snowy[0]?.key).toMatchObject({ snow: true, night: true });
  });

  it('ownerColor handles missing team, player and colour', () => {
    expect(ownerColor(map([]), look, null)).toBeNull();
    expect(ownerColor(map([]), look, 9)).toBeNull();
    expect(ownerColor(map([]), { playerColors: ['#ffffff'] }, 0)).toBeNull();
  });
});

describe('camera presets', () => {
  it('game view: pitch 37.5 degrees, height 232, looking north from the south', () => {
    const p = gamePose([100, 200, 5]);
    expect(p.radius).toBeCloseTo(232 / Math.sin((37.5 * Math.PI) / 180), 9);
    expect(p.radius).toBeCloseTo(381.1, 1);
    expect(p.beta).toBeCloseTo((52.5 * Math.PI) / 180, 12);
    expect(p.alpha).toBeCloseTo(Math.PI / 2, 12);
    expect(p.target).toEqual([100, 5, -200]);
    expect(p.hfov).toBeCloseTo((50 * Math.PI) / 180, 12);
  });

  it('overview fits the wider dimension with a 4 percent margin and looks down at the centre', () => {
    const wide = overviewPose(2000, 1000, 2);        // window 2:1, area 2:1: width decides
    expect(wide.radius).toBeCloseTo((1000 / Math.tan((25 * Math.PI) / 180)) * 1.04, 6);
    const tall = overviewPose(1000, 2000, 2);        // height decides: tan(vfov/2) = tan(25 deg) / 2
    expect(tall.radius).toBeCloseTo((1000 / (Math.tan((25 * Math.PI) / 180) / 2)) * 1.04, 6);
    expect(wide.target).toEqual([1000, 0, -500]);
    expect(wide.beta).toBeLessThan(0.02);
  });

  it('scene coordinates are (x, z, -y); preset names parse', () => {
    expect(eaToScene([1, 2, 3])).toEqual([1, 3, -2]);
    expect(parsePreset('overview')).toEqual({ kind: 'overview' });
    expect(parsePreset('game')).toEqual({ kind: 'start', index: 0 });
    expect(parsePreset('start3')).toEqual({ kind: 'start', index: 2 });
    expect(parsePreset('start9')).toBeNull();
  });
});

describe('map list filter', () => {
  const e = (id: string, label: string | null, official: boolean, skirmish: boolean): MapIndexEntryV0 => ({ id, label, path: 'p', official, skirmish, players: 2, size: [0, 0] });
  const maps = [e('zh.b', 'Bravo', true, true), e('zh.a', 'alpha', true, false), e('zh.c', null, false, true)];
  it('sorts by label then filters by text and switches', () => {
    expect(filterMaps(maps, '', false, false).map((m) => m.id)).toEqual(['zh.a', 'zh.b', 'zh.c']);
    expect(filterMaps(maps, 'BRA', false, false).map((m) => m.id)).toEqual(['zh.b']);
    expect(filterMaps(maps, '', true, false).map((m) => m.id)).toEqual(['zh.a', 'zh.b']);
    expect(filterMaps(maps, '', true, true).map((m) => m.id)).toEqual(['zh.b']);
  });
});
