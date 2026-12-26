// `fixture:gla` is itself tested (GLA milestone phase 0): every component config has its descriptor's shape (V5 types against the V5 descriptors, older types against theirs), the plan's
// contents are there, the references resolve (compileContent throws on a dangling one), and every template can be created in a real world.
import { describe, expect, it } from 'vitest';
import {
  SIM_COMPONENT_TYPES_V5, isSimComponentTypeV2, isSimComponentTypeV3, isSimComponentTypeV4, isSimComponentTypeV5, validateComponentConfig, validateComponentConfigV2, validateComponentConfigV3,
  validateComponentConfigV4, validateComponentConfigV5,
} from '@threat-command/packs/sim';
import { compileContent, isV5Content } from '../../src';
import { glaRuleset } from './glaEngine';
import { glaWorld } from './glaWorld';

const ruleset = glaRuleset();
const content = compileContent(ruleset);
const STAND_INS = new Set(['fxg.sneak', 'fxg.tunnel', 'fxg.infiltrate', 'fxg.disguise', 'fxg.rider']);

describe('fixture:gla contents', () => {
  it('has the plan\'s objects: a worker and a stash, a hole, tunnels, a salvager and a crate, a disguiser and an enemy vehicle, a trappable building, a bike, a bus, a mob, a sniper, a fake', () => {
    const ids = new Set((ruleset.objects ?? []).map((o) => o.id));
    for (const id of [
      'fxg.Worker', 'fxg.Stash', 'fxg.Barracks', 'fxg.HoleBarracks', 'fxg.TunnelA', 'fxg.TunnelB', 'fxg.Salvager', 'fxg.SalvageCrate', 'fxg.BombTruck', 'fx.Tank', 'fxg.Trapped', 'fxg.Bike',
      'fxg.RealBike', 'fxg.Bus', 'fxg.MobMember', 'fxg.Sniper', 'fxg.FakeBarracks', 'fxg.RealBarracks', 'fxg.Technical', 'fxg.GlaCC', 'fxg.TunnelStart',
    ]) expect(ids.has(id), id).toBe(true);
    expect(content.factions.has('fxg.FactionGla')).toBe(true);
    expect(content.gameData.maxTunnelCapacity).toBe(10);
  });

  it('the fixture AI plan uses exactly the nine new script kinds', () => {
    const plan = content.skirmishAi.get('fxg.FactionGla');
    const kinds = new Set<string>();
    for (const s of plan?.scripts ?? []) for (const k of [...s.when.flat(), ...s.then, ...s.otherwise]) kinds.add(k.kind);
    kinds.delete('always');
    expect([...kinds].sort()).toEqual([
      'aiBuildTypeNearestTeam', 'playerCompletedSpecialPower', 'playerTriggeredSpecialPower', 'setRandomMsecTimer', 'setRandomTimer', 'teamEnteredAreaEntirely', 'teamGuardInTunnelNetwork',
      'teamIncreasePriority', 'teamSomeHaveObjectStatus',
    ]);
  });

  it('every one of the 26 gen.rules/5 types appears in the fixture with a config that validates against its descriptor', () => {
    const used = new Set<string>();
    for (const o of ruleset.objects ?? []) {
      for (const c of o.components ?? []) {
        if (STAND_INS.has(c.type)) continue;
        if (isSimComponentTypeV5(c.type)) {
          used.add(c.type);
          expect(validateComponentConfigV5(c.type, c.config).errors, `${o.id}.${c.key} (${c.type})`).toEqual([]);
        } else if (isSimComponentTypeV4(c.type)) {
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
    expect(SIM_COMPONENT_TYPES_V5).toHaveLength(26);
    expect([...used].sort()).toEqual([...SIM_COMPONENT_TYPES_V5].sort());
  });

  it('is gen.rules/5 content (the GLA factories would register), and fixture:base alone is not', () => {
    expect(isV5Content(content)).toBe(true);
    expect(isV5Content(compileContent(ruleset.objects === undefined ? { objects: [] } : { ...ruleset, objects: ruleset.objects.filter((o) => !JSON.stringify(o).includes('"fxg')) }))).toBe(false);
  });

  it('every template can be created and finished in a world (GLA types with no factory are reported once, never thrown)', () => {
    const w = glaWorld();
    let n = 0;
    const created: string[] = [];
    for (const o of ruleset.objects ?? []) {
      if (['fxg.TechnicalOne', 'fxg.TechnicalTwo', 'fxg.TechnicalThree', 'fxg.HoleBarracks', 'fxg.TunnelStart', 'fxg.RealBarracks'].includes(o.id)) continue; // made by their parents
      const obj = w.spawn(o.id, 1, 30 + (n % 10) * 8, 30 + Math.floor(n / 10) * 8);
      created.push(obj.template.id);
      n++;
    }
    expect(n).toBeGreaterThan(30);
    const events = w.step(5);
    expect(events.filter((e) => e.type === 'unportedComponent' && SIM_COMPONENT_TYPES_V5.includes((e as { componentType: never }).componentType)).length).toBeLessThanOrEqual(26);
  });
});
