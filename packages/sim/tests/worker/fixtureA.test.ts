// `fixture:glaA` is itself tested (WP-A): every component config of A's templates has its descriptor's shape, every reference resolves, every template can be made in a world, and the phase 0
// pack `fixture:gla` is left alone (the state hash covers the content, so the recorded phase 0 hashes depend on it).
import { describe, expect, it } from 'vitest';
import {
  SIM_COMPONENT_TYPES_V5, isSimComponentTypeV2, isSimComponentTypeV3, isSimComponentTypeV4, isSimComponentTypeV5, validateComponentConfig, validateComponentConfigV2, validateComponentConfigV3,
  validateComponentConfigV4, validateComponentConfigV5,
} from '@threat-command/packs/sim';
import { compileContent, isV5Content } from '../../src';
import { glaRuleset as phase0Ruleset } from '../fixtures/gla';
import { glaARuleset } from '../fixtures/glaAEngine';
import { glaAWorld } from '../fixtures/glaAWorld';

const ruleset = glaARuleset();
const phase0Ids = new Set((phase0Ruleset().objects ?? []).map((o) => o.id));
const mine = (ruleset.objects ?? []).filter((o) => !phase0Ids.has(o.id));
const STAND_INS = new Set(['fxg.sneak', 'fxg.tunnel', 'fxg.infiltrate', 'fxg.disguise', 'fxg.rider']);

describe('fixture:glaA', () => {
  it('adds A\'s templates to the phase 0 ruleset and leaves every phase 0 template as it was', () => {
    expect(mine.length).toBeGreaterThanOrEqual(30);
    const before = phase0Ruleset();
    const after = glaARuleset();
    expect(after.objects?.slice(0, before.objects?.length ?? 0)).toEqual(before.objects);
    expect(new Set((after.objects ?? []).map((o) => o.id)).size).toBe(after.objects?.length); // no duplicate id
  });

  it('every component config of A\'s templates validates against its descriptor', () => {
    let checked = 0;
    for (const o of mine) {
      for (const c of o.components ?? []) {
        if (STAND_INS.has(c.type)) continue;
        let errors: readonly unknown[] = [];
        if (isSimComponentTypeV5(c.type)) errors = validateComponentConfigV5(c.type, c.config).errors;
        else if (isSimComponentTypeV4(c.type)) errors = validateComponentConfigV4(c.type, c.config).errors;
        else if (isSimComponentTypeV3(c.type)) errors = validateComponentConfigV3(c.type, c.config).errors;
        else if (isSimComponentTypeV2(c.type)) errors = validateComponentConfigV2(c.type, c.config).errors;
        else if (c.type.startsWith('body.') || c.type.startsWith('ai.')) errors = validateComponentConfig(c.type, c.config ?? {}).errors;
        else continue;
        expect(errors, `${o.id}.${c.key} (${c.type})`).toEqual([]);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('uses the A-owned gen.rules/5 types: ai.worker, death.rebuildHole, rebuildHole, upgrade.replaceObject, crate.salvage, power.cashBounty, productionExit.spawnPoint, demoTrap, grantStealth', () => {
    const used = new Set<string>();
    for (const o of mine) for (const c of o.components ?? []) if (isSimComponentTypeV5(c.type) && c.type !== 'container.transport') used.add(c.type); // (the cargo plane's transport is the older shape of a type B extends)
    expect([...used].sort()).toEqual([
      'ai.worker', 'crate.salvage', 'death.rebuildHole', 'demoTrap', 'grantStealth', 'power.cashBounty', 'productionExit.spawnPoint', 'rebuildHole', 'upgrade.replaceObject',
    ]);
    expect(SIM_COMPONENT_TYPES_V5).toContain('ai.worker');
  });

  it('compiles (a dangling reference throws) and is gen.rules/5 content', () => {
    const content = compileContent(ruleset);
    expect(isV5Content(content)).toBe(true);
    expect(content.template('fxg.WorkerA')).toBeDefined();
    expect(content.specialPowers.get('fxg.PowerScud')?.reloadTicks).toBe(9000); // 300,000 ms
    expect(content.specialPowers.get('fxg.PowerScud')?.publicTimer).toBe(true);
  });

  it('every template of A can be created and finished in a world, and none is reported as an unported type', () => {
    const w = glaAWorld();
    let n = 0;
    for (const o of mine) {
      if (o.kinds?.includes('crate') === true) { w.spawn(o.id, 0, 30 + (n % 10) * 8, 30 + Math.floor(n / 10) * 8); n++; continue; }
      w.spawn(o.id, 1, 30 + (n % 10) * 8, 30 + Math.floor(n / 10) * 8);
      n++;
    }
    const events = w.step(5);
    const unported = events.filter((e) => e.type === 'unportedComponent').map((e) => (e as { componentType: string }).componentType);
    for (const t of ['ai.worker', 'death.rebuildHole', 'rebuildHole', 'upgrade.replaceObject', 'crate.salvage', 'power.cashBounty', 'productionExit.spawnPoint', 'demoTrap', 'grantStealth']) {
      expect(unported, t).not.toContain(t);
    }
  });

  it('is still gen.rules/5 content in a fixture that registers A\'s factories for it only (a v4-shaped pack gets none)', () => {
    const v4 = glaARuleset();
    for (const o of v4.objects ?? []) {
      for (const c of (o.components ?? []) as { type: string; config: unknown }[]) {
        if ((SIM_COMPONENT_TYPES_V5 as readonly string[]).includes(c.type)) c.config = c.type === 'body.undead' ? { maxHealth: 1, initialHealth: 1, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } : {};
      }
    }
    expect(isV5Content(compileContent(v4))).toBe(false);
  });
});
