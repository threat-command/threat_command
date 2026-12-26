// The shot sound of a 2050 weapon by kind: every weapon of the ruleset gets a stand-in, the kinds sound different from one another, and a weapon the table does not know keeps the plain burst.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { WEAPON_SOUND_KINDS, kindStandIn, setWeaponKinds, weaponKindOf, weaponStandIn } from '../src/audio/weaponSounds';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const json = <T>(p: string): T => JSON.parse(readFileSync(join(ROOT, p), 'utf8')) as T;
const table = json<{ kinds: string[]; weapons: Record<string, string> }>('content/packs/engine-generic/weapon-kinds.json');
const ruleset = json<{ entries: { id: string }[] }>('content/packs/u2050-rules/rules/weapons.json');
const RATE = 24000;

/** Samples above a threshold per second at the start of the sound: a rough brightness (a laser's zap is high, an artillery thump is low). */
const crossings = (x: Float32Array, seconds: number): number => {
  const n = Math.min(x.length, Math.floor(seconds * RATE));
  let c = 0;
  for (let i = 1; i < n; i++) if (((x[i - 1] as number) < 0) !== ((x[i] as number) < 0)) c++;
  return c / seconds;
};
const rms = (x: Float32Array): number => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const seconds = (x: Float32Array): number => x.length / RATE;

beforeEach(() => { setWeaponKinds(table); });

describe('the stand-in shot sounds', () => {
  it('knows the kind of every weapon of the 2050 ruleset, and the kinds are the ones the document lists', () => {
    expect([...WEAPON_SOUND_KINDS].sort()).toEqual([...table.kinds].sort());
    for (const e of ruleset.entries) expect(weaponKindOf(e.id), e.id).toBeDefined();
    expect(weaponKindOf('u2050.weapon_conscriptrifle')).toBe('rifle');
    expect(weaponKindOf('u2050.Weapon_ObjAccurateShell')).toBe('artillery');
    expect(weaponKindOf('u2050.Weapon_ObjDroneSwarm')).toBe('machinegun');
    expect(weaponKindOf('u2050.Weapon_ObjMisfireShell')).toBe('artillery');
    expect(weaponKindOf('ZH_RangerWeapon')).toBeUndefined();
    expect(weaponKindOf(undefined)).toBeUndefined();
  });

  it('ignores rows that are not a map of known kinds', () => {
    expect(setWeaponKinds({ weapons: { 'a.B': 'rifle', 'a.C': 'plasma', 'a.D': 3 } })).toBe(1);
    expect(setWeaponKinds(null)).toBe(0);
    expect(setWeaponKinds({ weapons: [] })).toBe(0);
    expect(weaponKindOf('a.B')).toBeUndefined();
  });

  it('every kind makes finite samples that are loud enough, not clipped, quiet at both ends', () => {
    for (const kind of WEAPON_SOUND_KINDS) for (let take = 0; take < 3; take++) {
      const x = weaponStandIn(kind, RATE, take);
      expect(x.length, kind).toBeGreaterThan(0.1 * RATE);
      let peak = 0;
      for (const v of x) { expect(Number.isFinite(v)).toBe(true); peak = Math.max(peak, Math.abs(v)); }
      expect(peak, kind).toBeGreaterThan(0.7);
      expect(peak, kind).toBeLessThanOrEqual(0.8001);
      expect(Math.abs(x[0] as number), kind).toBeLessThan(0.05);
      expect(Math.abs(x[x.length - 1] as number), kind).toBeLessThan(0.01);
      expect(rms(x), kind).toBeGreaterThan(0.01);
    }
  });

  it('is deterministic, and the takes of a kind differ', () => {
    for (const kind of WEAPON_SOUND_KINDS) {
      expect(weaponStandIn(kind, RATE, 1)).toEqual(weaponStandIn(kind, RATE, 1));
      expect(weaponStandIn(kind, RATE, 0)).not.toEqual(weaponStandIn(kind, RATE, 1));
    }
  });

  it('no two kinds sound alike: different length or different brightness or different loudness over time', () => {
    const sig = (k: (typeof WEAPON_SOUND_KINDS)[number]): number[] => {
      const x = weaponStandIn(k, RATE, 0);
      return [seconds(x), crossings(x, 0.05), crossings(x, Math.min(0.5, seconds(x))), rms(x.subarray(0, Math.floor(0.05 * RATE))) / rms(x)];
    };
    for (const a of WEAPON_SOUND_KINDS) for (const b of WEAPON_SOUND_KINDS) {
      if (a >= b) continue;
      const sa = sig(a); const sb = sig(b);
      const far = sa.some((v, i) => Math.abs(v - (sb[i] as number)) > 0.15 * Math.max(Math.abs(v), Math.abs(sb[i] as number), 1e-9));
      expect(far, `${a} vs ${b}`).toBe(true);
    }
  });

  it('sounds like the kind: a laser is bright, artillery is low and long, a sniper rings on, a machine gun is a burst', () => {
    const laser = weaponStandIn('laser', RATE);
    const artillery = weaponStandIn('artillery', RATE);
    const cannon = weaponStandIn('cannon', RATE);
    const rifle = weaponStandIn('rifle', RATE);
    const sniper = weaponStandIn('sniper', RATE);
    expect(crossings(laser, 0.03)).toBeGreaterThan(crossings(artillery, 0.03) * 4);
    expect(seconds(artillery)).toBeGreaterThan(seconds(cannon));
    expect(seconds(cannon)).toBeGreaterThan(seconds(rifle));
    expect(seconds(sniper)).toBeGreaterThan(seconds(rifle) * 2);
    // a machine gun fires three cracks: three separate loud peaks 80+ ms apart
    const mg = weaponStandIn('machinegun', RATE);
    const win = Math.floor(0.01 * RATE);
    const loud: number[] = [];
    for (let i = 0; i + win < mg.length; i += win) {
      let p = 0;
      for (let j = 0; j < win; j++) p = Math.max(p, Math.abs(mg[i + j] as number));
      if (p > 0.3 && (loud.length === 0 || i - (loud[loud.length - 1] as number) > 0.05 * RATE)) loud.push(i);
    }
    expect(loud.length).toBe(3);
  });
});

describe('which stand-in a cue gets', () => {
  it('a fire cue of a known weapon gets the shot of its kind, with a cache key per kind and take', () => {
    const rifle = kindStandIn('fire', 'u2050.Weapon_ConscriptRifle', RATE, 0);
    const laser = kindStandIn('fire', 'u2050.Weapon_SentinelLance', RATE, 0);
    expect(rifle?.key).toBe('stand-in:fire:rifle:0');
    expect(laser?.key).toBe('stand-in:fire:laser:0');
    expect(rifle?.make()).toEqual(weaponStandIn('rifle', RATE, 0));
    expect(kindStandIn('fire', 'u2050.Weapon_ConscriptRifle', RATE, 4)?.key).toBe('stand-in:fire:rifle:1');
    expect(rifle?.make()).not.toEqual(laser?.make());
  });

  it('a Zero Hour weapon, a weapon with no variant and every other cue keep the plain stand-in', () => {
    expect(kindStandIn('fire', 'ZH_RangerWeapon', RATE, 0)).toBeNull();
    expect(kindStandIn('fire', undefined, RATE, 0)).toBeNull();
    expect(kindStandIn('death.unit', 'u2050.Weapon_ConscriptRifle', RATE, 0)).toBeNull();
  });
});
