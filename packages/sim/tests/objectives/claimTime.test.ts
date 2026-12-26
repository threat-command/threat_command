// How long the Kiln Levy's claim takes on each capturable structure (docs/plans/2050-objectives-build.md, "Merge-owner ruling of 2026-12-12"), on the real 2050 rules. The time is data on the
// structure (`objective.claimSeconds`): the cannon and the drone tower say 10 s, the war factory and the solar tower say nothing and keep the Levy's own 30 s. Claim Crews halves either.
// Clock (as in combat/holdToClaim.test.ts): a press at tick 196 with the Levy beside the structure gains 15 ticks at each beat from tick 210, so the claim of G ticks finishes at 210 + (G/15 - 1) * 15.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { claimsOf } from '../../src/combat/claims';
import { validateComponentConfigU2050 } from '@threat-command/packs/sim';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const KILN = 2;
const CLAIM = 'u2050.Ability_LevyCapture';
const CREWS = 'u2050.Upgrade_ClaimCrews';
const CANNON = 'u2050.obj.MisfireCannon';
const TOWER = 'u2050.obj.DroneTower';
const FACTORY = 'u2050.obj.WarFactory';
const SOLAR = 'u2050.obj.SolarTower';

/** The tick the structure turns Kiln's when `n` Levies stand 36 from its centre at tick 0 and every one still alive presses at tick 195 (the power's 6 s reload is over then); null if it never does. */
interface Result { owned: number | null; levies: number; survivors: number; neutralBefore: boolean }

function claim(template: string, n: number, crews: boolean, edit?: (files: RulesFiles) => void): Result {
  const w: U2050World = u2050World(5, edit);
  const s = w.make(template, 0, 800, 800);
  const all: SimObject[] = [];
  for (let i = 0; i < n; i++) all.push(w.make('u2050.Levy', KILN, 764, 800 + (i - n / 2) * 4));
  if (crews) w.world.players[KILN]?.upgrades.add(CREWS);
  while (w.world.tick < 195) w.run(1);
  const living = all.filter((l) => w.world.get(l.id) !== undefined);
  for (const l of living) w.world.enqueue({ type: 'specialPower', player: KILN, objects: [l.id], power: CLAIM, target: s.id } as never);
  w.run(1);
  const rejected = w.events.filter((e) => e.type === 'commandRejected').length;
  expect(rejected, 'every press is taken').toBe(0);
  let owned: number | null = null;
  let neutralBefore = true;
  for (let t = 0; t < 1300 && owned === null; t++) {
    w.run(1);
    if (s.owner === KILN) owned = w.world.tick;
    else if (s.owner !== 0) neutralBefore = false;
  }
  if (owned === null) expect(claimsOf(w.world)?.size, 'a claim that failed is closed').toBe(0);
  return { owned, levies: living.length, survivors: all.filter((l) => w.world.get(l.id) !== undefined).length, neutralBefore };
}

describe('the claim time is data on the structure', () => {
  it('the cannon and the drone tower say 10 s; the war factory and the solar tower say nothing', () => {
    const w = u2050World(5);
    const seconds = (id: string): unknown => {
      const t = w.world.content.templates.find((x) => x.id === id);
      return (t?.components.find((c) => c.type === 'objective')?.config as { claimSeconds?: number } | undefined)?.claimSeconds;
    };
    expect([CANNON, TOWER, FACTORY, SOLAR].map(seconds)).toEqual([10, 10, undefined, undefined]);
  });

  it('a claim time is a positive number', () => {
    const base = { role: 'cannon', hostileWhileUnheld: true, heldWeaponSetFlag: null };
    expect(validateComponentConfigU2050('objective', { ...base, claimSeconds: 10 }).ok).toBe(true);
    expect(validateComponentConfigU2050('objective', { ...base, claimSeconds: 0 }).ok).toBe(false);
    expect(validateComponentConfigU2050('objective', { ...base, claimSeconds: -5 }).ok).toBe(false);
  });
});

describe('a Levy beside an unheld cannon (its shells cannot reach so close)', () => {
  it('owns it after 10 s and not before: neutral at tick 494, Kiln\'s at 495', () => {
    const r = claim(CANNON, 1, false);
    expect(r).toMatchObject({ owned: 495, neutralBefore: true, survivors: 1 });
  });

  it('with Claim Crews it takes 5 s: Kiln\'s at tick 345', () => {
    expect(claim(CANNON, 1, true).owned).toBe(345);
  });
});

describe('Levies beside an unheld drone tower (36 damage a second: a Levy lasts about 3.5 s)', () => {
  it('three Levies at the foot (140 health since the Kiln +10%) are now enough: one is left and the tower is Kiln\'s at tick 495; two are not', () => {
    const r = claim(TOWER, 3, false);
    expect(r).toMatchObject({ owned: 495, survivors: 1, neutralBefore: true });
    const two = claim(TOWER, 2, false);
    expect(two).toMatchObject({ owned: null, survivors: 0 });
  });

  it('with Claim Crews it takes 5 s: Kiln\'s at tick 345', () => {
    expect(claim(TOWER, 3, true).owned).toBe(345);
  });
});

describe('the other two structures keep the Levy\'s own 30 s', () => {
  it.each([[FACTORY], [SOLAR]])('%s: neutral at tick 1094, Kiln\'s at 1095', (template) => {
    expect(claim(template, 1, false)).toMatchObject({ owned: 1095, neutralBefore: true });
  });

  it('with Claim Crews they take 15 s: tick 645', () => {
    expect(claim(SOLAR, 1, true).owned).toBe(645);
  });
});

describe('the time is read from the structure\'s data, not from a name', () => {
  type Row = { id: string; components: { type: string; config: Record<string, unknown> }[] };
  const setSeconds = (id: string, seconds: number | undefined) => (files: RulesFiles): void => {
    const row = (files['objects']?.entries as Row[]).find((r) => r.id === id) as Row;
    const cfg = (row.components.find((c) => c.type === 'objective') as { config: Record<string, unknown> }).config;
    if (seconds === undefined) delete cfg['claimSeconds'];
    else cfg['claimSeconds'] = seconds;
  };

  it('a cannon with no claimSeconds takes the Levy\'s 30 s (tick 1095); a solar tower that says 5 takes 5 s (tick 345)', () => {
    expect(claim(CANNON, 1, false, setSeconds(CANNON, undefined)).owned).toBe(1095);
    expect(claim(SOLAR, 1, false, setSeconds(SOLAR, 5)).owned).toBe(345);
  });
});
