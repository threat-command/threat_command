// gen.rules/5 natives outside the component set (GLA milestone plan section 6 item 2): the weapon key `AllowAttackGarrisonedBldgs` (the M6b seam bug; mutation 23: mapped false) and the
// game data's `MaxTunnelCapacity`. Hand-written blocks, literal expectations; schema 4 leaves both lines alone.
import { describe, expect, it } from 'vitest';
import { runMapper } from './helpers';

const weapon = (lines: string, rulesSchema: 4 | 5) => runMapper<Record<string, unknown> & { unmapped: unknown[] }>('weapon', `Weapon W\nPrimaryDamage = 5\nAttackRange = 100\n${lines}\nEnd\n`, { rulesSchema });
const gameData = (lines: string, rulesSchema: 4 | 5) => runMapper<Record<string, unknown> & { unmapped: unknown[] }>('gameData', `GameData\nBuildSpeed = 1.0\n${lines}\nEnd\n`, { rulesSchema });

describe('weapon AllowAttackGarrisonedBldgs', () => {
  it('Yes is true and No is false, as written, and the line leaves unmapped', () => {
    const yes = weapon('AllowAttackGarrisonedBldgs = Yes', 5);
    expect(yes.entry.allowAttackGarrisonedBldgs).toBe(true);
    expect(yes.entry.unmapped).toEqual([]);
    expect(yes.unaccounted).toEqual([]);
    const no = weapon('AllowAttackGarrisonedBldgs = No', 5);
    expect(no.entry.allowAttackGarrisonedBldgs).toBe(false);
    expect(no.entry.unmapped).toEqual([]);
  });
  it('a weapon without the line has no key at all (only the 17 stock weapons that carry it change)', () => {
    const r = weapon('', 5);
    expect('allowAttackGarrisonedBldgs' in r.entry).toBe(false);
  });
  it('an unreadable value is reported and writes no key', () => {
    const r = weapon('AllowAttackGarrisonedBldgs = Maybe', 5);
    expect('allowAttackGarrisonedBldgs' in r.entry).toBe(false);
    expect(r.diags.filter((d) => d.severity === 'error').map((d) => d.code)).toEqual(['bad-value']);
  });
  it('schema 4 leaves the line in unmapped, as the M6b importer did', () => {
    const r = weapon('AllowAttackGarrisonedBldgs = Yes', 4);
    expect('allowAttackGarrisonedBldgs' in r.entry).toBe(false);
    expect(r.entry.unmapped).toEqual(['AllowAttackGarrisonedBldgs Yes']);
  });
});

describe('gameData MaxTunnelCapacity', () => {
  it('is read as an integer and the row leaves unmapped; the default is the stock 10', () => {
    const r = gameData('MaxTunnelCapacity = 12', 5);
    expect(r.entry.maxTunnelCapacity).toBe(12);
    expect(r.entry.unmapped).not.toContainEqual(expect.stringMatching(/MaxTunnelCapacity/));
    expect(r.unaccounted).toEqual([]);
    expect(gameData('', 5).entry.maxTunnelCapacity).toBe(10);
  });
  it('is written just before `unmapped`, where the migration puts it', () => {
    const keys = Object.keys(gameData('MaxTunnelCapacity = 7', 5).entry);
    expect(keys.slice(-2)).toEqual(['maxTunnelCapacity', 'unmapped']);
  });
  it('schema 4 writes no key and keeps the row', () => {
    const r = gameData('MaxTunnelCapacity = 12', 4);
    expect('maxTunnelCapacity' in r.entry).toBe(false);
    expect(r.entry.unmapped).toContainEqual('MaxTunnelCapacity 12');
  });
});
