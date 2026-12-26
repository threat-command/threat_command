import type { CsfTable } from '@threat-command/formats';
import { describe, expect, it } from 'vitest';
import { describeMap, playableSize } from '../../src/maps/convertRaw';
import { rawMap, waypoint } from './rawFixture';

const text: CsfTable = { language: 0, size: 1, get: (k) => (k.toLowerCase() === 'map:sample' ? 'Sample Map' : undefined) };
const withStarts = (...n: number[]) => {
  const raw = rawMap();
  raw.objects = n.map((i) => waypoint(i, `Player_${i}_Start`, i, i));
  return raw;
};

describe('map description (skirmish rule)', () => {
  it('start spots 1 and 2 make a two-player skirmish map', () => {
    expect(describeMap(withStarts(1, 2), text)).toMatchObject({ players: 2, skirmish: true, label: 'Sample Map' });
  });
  it('start spots 1 and 3 are not skirmish: EA stops counting at the gap', () => {
    expect(describeMap(withStarts(1, 3), text)).toMatchObject({ players: 1, skirmish: false });
  });
  it('a gap after a run still ends the count (1, 2, 4 is two players)', () => {
    expect(describeMap(withStarts(1, 2, 4), text)).toMatchObject({ players: 2, skirmish: true });
  });
  it('start spots are matched without regard to case; order in the file does not matter', () => {
    const raw = rawMap();
    raw.objects = [waypoint(2, 'PLAYER_2_START', 0, 0), waypoint(1, 'player_1_start', 0, 0)];
    expect(describeMap(raw, null)).toMatchObject({ players: 2, skirmish: true, label: null });
  });
  it('a map with no start waypoints has no players', () => {
    expect(describeMap(rawMap(), null)).toMatchObject({ players: 0, skirmish: false });
  });
  it('the label lookup is case-insensitive (MAP:TourneyArena style labels)', () => {
    const raw = rawMap();
    raw.worldInfo = [['mapName', { type: 'ascii', value: 'MAP:SAMPLE' }]];
    expect(describeMap(raw, text).label).toBe('Sample Map');
  });
  it('the playable size is the first boundary in world units, or the grid minus the borders', () => {
    expect(describeMap(rawMap(), null).size).toEqual([30, 40]);
    expect(playableSize({ samplesX: 270, samplesY: 340, border: 35 }, [])).toEqual([1990, 2690]);
  });
});
