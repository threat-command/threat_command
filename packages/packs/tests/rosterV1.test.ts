// gen.roster/1 (decision M6b-D5): gen.roster/0 plus the sciences and special powers of the sides. A /0 file stays valid.
import { describe, expect, it } from 'vitest';
import { ROSTER_SCHEMA, ROSTER_SCHEMA_V1, validateRosterFile } from '../src/simRoster';

const v0 = () => ({ schema: ROSTER_SCHEMA, id: 'r', description: 'd', objects: ['a', 'b'], upgrades: ['u'] });
const v1 = (over: Record<string, unknown> = {}) => ({ ...v0(), schema: ROSTER_SCHEMA_V1, sciences: ['s1', 's2'], powers: ['p1'], ...over });

describe('gen.roster/1', () => {
  it('validates, and a /0 file keeps validating', () => {
    expect(validateRosterFile(v1()).errors).toEqual([]);
    expect(validateRosterFile(v0()).errors).toEqual([]);
  });

  it('refuses unsorted, duplicate or empty ids in the new lists, and a /1 file without them', () => {
    expect(validateRosterFile(v1({ sciences: ['b', 'a'] })).ok).toBe(false);
    expect(validateRosterFile(v1({ powers: ['p', 'p'] })).ok).toBe(false);
    expect(validateRosterFile(v1({ powers: [''] })).ok).toBe(false);
    const missing = v1() as Record<string, unknown>;
    delete missing.sciences;
    expect(validateRosterFile(missing).ok).toBe(false);
  });

  it('refuses an unknown schema and a non-object', () => {
    expect(validateRosterFile(v1({ schema: 'gen.roster/2' })).ok).toBe(false);
    expect(validateRosterFile(7).ok).toBe(false);
  });
});
