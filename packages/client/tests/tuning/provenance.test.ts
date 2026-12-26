// The per-field provenance view (M7 WP-B, plan 8): base, one line per overlay change in stack order, result, in ruleset units. Mutation B8
// (provenance drops an overlay step) fails the first test.
import { describe, expect, it } from 'vitest';
import type { OverlayTraceStep } from '@threat-command/packs';
import { derivedOf, explainLines, fieldLabel, formatValue, groupFieldViews, opText, provenanceOf } from '../../src/tuning/provenance';
import type { FieldViewLike } from '../../src/tuning/provenance';
import { CRUSADER, GUN, GUN_CLONE, SCORPION } from './fixtureDocs';

const step = (overlay: string, patch: number, op: 'set' | 'add' | 'mul', value: number, before: number, after: number, rounded?: boolean): OverlayTraceStep =>
  ({ overlay, patch, op, value, before, after, ...(rounded ? { rounded } : {}) });

describe('tuning.provenance', () => {
  it('rows list base, each overlay and the result', () => {
    const p = provenanceOf({ base: 900, steps: [step('forge-sample', 0, 'set', 700, 900, 700), step('owner-crusader-buff', 3, 'mul', 1.1, 700, 770)], result: 770 }, '$', new Map([['owner-crusader-buff', 'Crusader buff']]));
    expect(p.start).toBe('$900');
    expect(p.steps.map((s) => [s.label, s.opText, s.before, s.after])).toEqual([
      ['forge-sample', '= $700', '$900', '$700'],
      ['Crusader buff', '× 1.1', '$700', '$770'],
    ]);
    expect([p.result, p.changed, p.origin.kind]).toEqual(['$770', true, 'base']);
    expect(explainLines('cost.money', p)).toEqual(['cost.money: base $900', '  forge-sample: = $700 -> $700', '  Crusader buff: × 1.1 -> $770', '  result $770']);
  });

  it('a clone\'s field starts from the source\'s value and says where it was copied from', () => {
    const p = provenanceOf({ base: undefined, clonedFrom: GUN, steps: [step('sam', 2, 'set', 90, 60, 90)], result: 90 }, '');
    expect([p.origin, p.start, p.result, p.changed]).toEqual([{ kind: 'clone', from: GUN }, '60', '90', true]);
    expect(explainLines('damage.primary', p)[0]).toBe(`damage.primary: cloned from ${GUN} (60)`);
    // an untouched field of a clone is not a change
    expect(provenanceOf({ base: undefined, clonedFrom: GUN, steps: [], result: 150 }, '').changed).toBe(false);
  });

  it('a step that lands back on the base is not a change; rounding is marked', () => {
    expect(provenanceOf({ base: 60, steps: [step('a', 0, 'set', 60, 60, 60)], result: 60 }, '').changed).toBe(false);
    expect(provenanceOf({ base: 905, steps: [step('a', 0, 'mul', 1.1, 905, 996, true)], result: 996 }, '$').steps[0]?.rounded).toBe(true);
  });

  it('values carry their units; derived figures help read a shot delay', () => {
    expect([formatValue(10, 's'), formatValue(2000, 'ms'), formatValue(25, '%'), formatValue(402.5, ''), formatValue(undefined, ''), formatValue(1 / 3, '/s')]).toEqual(['10 s', '2000 ms', '25%', '402.5', '—', '0.333 /s']);
    expect([opText('add', 25, '%'), opText('mul', 1.15, ''), opText('set', 90, '')]).toEqual(['+ 25%', '× 1.15', '= 90']);
    expect(derivedOf('weapon.delayBetweenShotsMs.max', 2000)).toBe('30/min');
    expect(derivedOf('cost.money', 900)).toBeNull();
  });

  it('groups movement by locomotor set: the other locomotors at the set are siblings of each row (solar.io, 2026-10-19)', () => {
    const v = (row: string, entry: string, path: string, result: number, via: string): FieldViewLike => ({ row, kind: 'locomotors', entry, path, via, base: result, steps: [], result, live: 'live', users: [entry, 'zh.Other'] });
    const normal = 'locomotorSets[set=normal] -> ';
    const groups = groupFieldViews([
      v('movement.speed', 'zh.Ground', 'speed', 20, `${normal}zh.Ground`),
      v('movement.turnRateDegPerSec', 'zh.Ground', 'turnRateDegPerSec', 180, `${normal}zh.Ground`),
      v('movement.speed', 'zh.Cliff', 'speed', 10, `${normal}zh.Cliff`),
      v('movement.speed', 'zh.Ground', 'speed', 25, 'locomotorSets[set=panic] -> zh.Ground'),
      { row: 'ref.locomotor', kind: 'objects', entry: 'zh.Burton', path: 'locomotorSets[set=normal].refs', via: null, base: undefined, steps: [], result: ['zh.Ground', 'zh.Cliff'], live: 'live', users: [] },
    ]);
    expect(groups.map((g) => [g.key, g.title, g.entry, g.siblings.map((s) => s.entry), g.fields.map((f) => [f.label, f.view.result, f.others.map((o) => [o.entry, o.result])]), g.sites.map((s) => s.path)])).toEqual([
      ['movement|locomotors|normal', 'Movement', 'zh.Ground', ['zh.Cliff'], [['Speed', 20, [['zh.Cliff', 10]]], ['Turn rate', 180, []]], ['locomotorSets[set=normal].refs']],
      ['movement|locomotors|panic', 'Movement (panic set)', 'zh.Ground', [], [['Speed', 25, []]], []],
    ]);
  });

  it('groups field views per definition with their reference sites, in catalogue order', () => {
    const v = (row: string, kind: string, entry: string, path: string, result: unknown, extra: Partial<FieldViewLike> = {}): FieldViewLike =>
      ({ row, kind, entry, path, via: null, base: result as number, steps: [], result: result as number, live: 'live', users: [], ...extra });
    const via = `weaponSets[key=].weapons[slot=primary] -> ${GUN_CLONE}`;
    const groups = groupFieldViews([
      v('vision.range', 'objects', CRUSADER, 'vision.range', 150),
      v('cost.money', 'objects', CRUSADER, 'cost.money', 900),
      v('body.maxHealth', 'objects', CRUSADER, 'components[key=ModuleTag_02].config.maxHealth', 480, { live: 'newObjects' }),
      v('weapon.damage.primary', 'weapons', GUN_CLONE, 'damage.primary', 90, { via, users: [CRUSADER], clonedFrom: GUN }),
      v('armor.damagePercent', 'armors', 'zh.TankArmor', 'damagePercent.smallArms', 25, { via: 'armorSets[key=] -> zh.TankArmor', users: [CRUSADER, SCORPION] }),
      v('ref.weapon', 'objects', CRUSADER, 'weaponSets[key=].weapons[slot=primary].ref', GUN_CLONE),
      v('ref.armor', 'objects', CRUSADER, 'armorSets[key=].armor', 'zh.TankArmor'),
    ]);
    expect(groups.map((g) => [g.key, g.title, g.live, g.fields.map((f) => f.label)])).toEqual([
      ['cost', 'Cost and build', 'live', ['Cost']],
      ['body', 'Body', 'newObjects', ['Max health']],
      ['weapon|weapons|0', 'Primary weapon', 'live', ['Damage']],
      ['armor|armors|0', 'Armour', 'live', ['Small arms']],
      ['vision', 'Vision', 'live', ['Vision range']],
    ]);
    const gun = groups[2];
    expect([gun?.entry, gun?.clonedFrom, gun?.sites.map((s) => [s.path, s.value, s.key, s.slot])]).toEqual([GUN_CLONE, GUN, [['weaponSets[key=].weapons[slot=primary].ref', GUN_CLONE, '', 'primary']]]);
    expect(fieldLabel({ row: 'armor.damagePercent', path: 'damagePercent.armorPiercing' })).toBe('Armor piercing');
  });
});
