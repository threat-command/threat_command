// `fixture:m6b` is itself tested (Milestone 6b phase 0): every component config has its descriptor's shape (V4 types against the V4 descriptors, older types against theirs),
// the plan's contents are there, the references resolve (compileContent throws on a dangling one), and every template can be created in a real world.
import { describe, expect, it } from 'vitest';
import {
  isSimComponentTypeV2, isSimComponentTypeV3, isSimComponentTypeV4, validateComponentConfig, validateComponentConfigV2, validateComponentConfigV3, validateComponentConfigV4,
} from '@threat-command/packs/sim';
import { compileContent } from '../../src';
import { m6bRuleset } from './m6bEngine';
import { m6bWorld } from './m6bWorld';

const ruleset = m6bRuleset();
const content = compileContent(ruleset);

describe('fixture:m6b contents', () => {
  it('has the plan\'s objects, five powers, five sciences, and two factions with a skirmish plan', () => {
    const ids = new Set((ruleset.objects ?? []).map((o) => o.id));
    for (const id of ['fx.StrikeCenter', 'fx.BeamTower', 'fx.LockedCenter', 'fx.Bunker', 'fx.Sneaker', 'fx.Scanner', 'fx.DroneMaster', 'fx.Drone', 'fx.MineLayer', 'fx.Mine', 'fx.Derrick', 'fx.StrategyCentre', 'fx.Bomber', 'fx.Bomb']) {
      expect(ids.has(id), id).toBe(true);
    }
    // the phase 0 powers; a work package's own (`fxa.*`, `fxb.*` ...) are added beside them by tests/fixtures/m6b{A,B,C,D}.ts
    expect([...content.specialPowers.keys()].filter((id) => id.startsWith('fx.')).sort()).toEqual(['fx.PowerAirstrike', 'fx.PowerBeam', 'fx.PowerLocked', 'fx.PowerPlans', 'fx.PowerStrike']);
    expect(content.sciences.has('fx.SciStrike')).toBe(true);
    expect(content.sciences.has('fx.SciUpgraded')).toBe(true);
    expect(content.skirmishAi.has('fx.FactionUsa')).toBe(true);
  });

  it('every component config validates against its descriptor', () => {
    let v4 = 0;
    for (const o of ruleset.objects ?? []) {
      for (const c of o.components ?? []) {
        if (c.type === 'fx.power') continue; // the kernel's test module
        if (isSimComponentTypeV4(c.type)) {
          v4++;
          expect(validateComponentConfigV4(c.type, c.config).errors, `${o.id}.${c.key} (${c.type})`).toEqual([]);
        } else if (isSimComponentTypeV3(c.type)) {
          expect(validateComponentConfigV3(c.type, c.config).errors, `${o.id}.${c.key} (${c.type})`).toEqual([]);
        } else if (isSimComponentTypeV2(c.type)) {
          expect(validateComponentConfigV2(c.type, c.config).errors, `${o.id}.${c.key} (${c.type})`).toEqual([]);
        } else if (c.type.startsWith('body.') || c.type.startsWith('ai.')) {
          expect(validateComponentConfig(c.type, c.config ?? {}).errors, `${o.id}.${c.key} (${c.type})`).toEqual([]);
        }
      }
    }
    expect(v4).toBeGreaterThanOrEqual(8);
  });

  it('every template can be created and finished in a world (unported V4 types are skipped, never thrown)', () => {
    const w = m6bWorld();
    let n = 0;
    for (const o of ruleset.objects ?? []) {
      if (o.id === 'fx.Mine' || o.id === 'fx.Drone') continue; // spawned by their parents
      const obj = w.spawn(o.id, 1, 20 + (n % 10) * 8, 20 + Math.floor(n / 10) * 8);
      expect(obj.template.id, o.id).toBe(o.id);
      n++;
    }
    expect(n).toBeGreaterThan(20);
    w.step(5);
  });
});
