// The skirmish list on solar.io's stock import of Zero Hour: 62 maps (the 64 official ones minus the two EA hides), fewest starting positions first, every label ending with
// the number of starting positions the map file has. Skipped without the pack (tests/realData.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MapIndexV0 } from '@threat-command/packs';
import { realPacks } from '../../../../tests/realData';
import { skirmishMaps } from '../../src/ui/skirmishChoice';

const real = realPacks({ label: 'stock maps pack (skirmish list)', need: ['zh-maps/maps.json'], env: ['GEN_MAPS_PACKS'] });

describe.skipIf(real.skip)('skirmishMaps on the real maps pack', () => {
  it('lists 62 maps, grouped by player count, each labelled "Name (N)" with N the map file\'s start positions', () => {
    expect(real.have, real.reason).toBe(true);
    const index = JSON.parse(readFileSync(real.path('zh-maps', 'maps.json'), 'utf8')) as MapIndexV0;
    const list = skirmishMaps(index);
    expect(index.maps).toHaveLength(64);
    expect(list).toHaveLength(62);
    expect(list.map((m) => m.id)).not.toContain('zh.armored-fury');
    expect(list.map((m) => m.id)).not.toContain('zh.scorched-earth');
    for (const m of list) {
      const starts = (JSON.parse(readFileSync(real.path('zh-maps', 'maps', m.id.replace(/^zh\./, ''), 'map.json'), 'utf8')) as { startPositions: unknown[] }).startPositions.length;
      expect(m.label).toBe(`${m.name} (${starts})`);
    }
    expect(list.map((m) => m.players)).toEqual([...list.map((m) => m.players)].sort((a, b) => a - b));
    expect(list[0]!.label).toBe('Alpine Assault (2)');
    expect(list.find((m) => m.id === 'zh.tournament-desert')!.label).toBe('Tournament Desert (2)');
    expect(list.find((m) => m.id === 'zh.twilight-flame')!.label).toBe('Twilight Flame (8)');
  });
});
