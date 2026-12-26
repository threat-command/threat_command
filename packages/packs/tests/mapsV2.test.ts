// gen.map/2 (decision M6b-D2): gen.map/1 plus `civilianPlayer`, the name of the player that owns the map's neutral and civilian objects. An earlier document stays valid.
import { describe, expect, it } from 'vitest';
import { upgradeMapV1, validateMap } from '../src/validateMaps';
import type { MapV2 } from '../src/maps';
import { clone, map } from './mapSamples';

const v2 = (civilianPlayer: string | null): MapV2 => ({ ...clone(map()), schema: 'gen.map/2', areas: [], civilianPlayer }) as MapV2;

describe('gen.map/2', () => {
  it('validates with a null civilian, and with a civilian that is a player of the map', () => {
    expect(validateMap(v2(null)).errors).toEqual([]);
    expect(validateMap(v2('Player_1')).errors).toEqual([]);
  });

  it('refuses a civilian that is not a player, a missing civilianPlayer, and a wrong type', () => {
    const r = validateMap(v2('Nobody'));
    expect(r.ok).toBe(false);
    expect(r.errors.find((e) => e.path === '$.civilianPlayer')?.message).toContain('not a player');
    const missing = v2(null) as unknown as Record<string, unknown>;
    delete missing.civilianPlayer;
    expect(validateMap(missing).ok).toBe(false);
    expect(validateMap({ ...v2(null), civilianPlayer: 3 }).ok).toBe(false);
  });

  it('gen.map/0 and gen.map/1 documents keep validating; gen.map/4 does not exist', () => {
    expect(validateMap(map()).ok).toBe(true);
    expect(validateMap({ ...clone(map()), schema: 'gen.map/1', areas: [] }).ok).toBe(true);
    expect(validateMap({ ...clone(map()), schema: 'gen.map/4', areas: [], civilianPlayer: null }).ok).toBe(false);
  });

  it('upgradeMapV1 picks the first player the caller calls civilian, or null, and the result validates', () => {
    const none = upgradeMapV1(map());
    expect(none.schema).toBe('gen.map/2');
    expect(none.civilianPlayer).toBeNull();
    expect(validateMap(none).errors).toEqual([]);
    const named = upgradeMapV1(map(), (p) => p.name === 'Player_1');
    expect(named.civilianPlayer).toBe('Player_1');
    expect(validateMap(named).errors).toEqual([]);
    const missed = upgradeMapV1(map(), () => false);
    expect(missed.civilianPlayer).toBeNull();
  });
});
