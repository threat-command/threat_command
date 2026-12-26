// forge.references: the reference index. Hand-built ruleset files for the exact cases, and the synthetic INI archive for the
// single-archive import (plan 10.1: the rules import must run on INIZH.big alone).
import { describe, expect, it } from 'vitest';
import type { RulesDocs } from '@threat-command/packs';
import { referenceIndexFromArchive, referenceIndexFromRuleset } from '../../src/forge';
import { rulesDocsFromArchive } from '../../src/forge/references';
import { fixtureArchive } from './fixture';

const file = (entries: unknown[]): { schema: string; entries: unknown[] } => ({ schema: 'gen.rules/3', entries });
const object = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, weaponSets: [], armorSets: [], locomotorSets: [], components: [], unmapped: [], ...extra,
});
const docs = (parts: Partial<Record<string, unknown[]>>): RulesDocs => {
  const out: Record<string, { schema: string; entries: unknown[] }> = {};
  for (const [kind, entries] of Object.entries(parts)) out[kind] = file(entries ?? []);
  return out;
};

describe('forge.references', () => {
  it('set slots of objects are weaponSet, armorSet and locomotorSet uses', () => {
    const index = referenceIndexFromRuleset(docs({
      weapons: [{ id: 'zh.Gun' }], armors: [{ id: 'zh.Plate' }], locomotors: [{ id: 'zh.Legs' }, { id: 'zh.Wheels' }],
      objects: [object('zh.A', {
        weaponSets: [{ key: '', weapons: [{ slot: 'primary', ref: 'zh.Gun' }, { slot: 'secondary', ref: 'zh.Gun' }], unmapped: [] }],
        armorSets: [{ key: 'playerUpgrade', conditions: ['playerUpgrade'], armor: 'zh.Plate' }],
        locomotorSets: [{ set: 'normal', refs: ['zh.Wheels', 'zh.Legs'] }],
      })],
    }));
    expect(index.weapons['zh.Gun']).toEqual([
      { via: 'weaponSet', object: 'zh.A', key: '', slot: 'primary' },
      { via: 'weaponSet', object: 'zh.A', key: '', slot: 'secondary' },
    ]);
    expect(index.armors['zh.Plate']).toEqual([{ via: 'armorSet', object: 'zh.A', key: 'playerUpgrade' }]);
    expect(index.locomotors['zh.Legs']).toEqual([{ via: 'locomotorSet', object: 'zh.A', key: 'normal', slot: '1' }]);
    expect(index.locomotors['zh.Wheels']).toEqual([{ via: 'locomotorSet', object: 'zh.A', key: 'normal', slot: '0' }]);
  });

  it('every weapon, armour and locomotor appears, with [] when nothing uses it', () => {
    const index = referenceIndexFromRuleset(docs({ weapons: [{ id: 'zh.Idle' }], armors: [{ id: 'zh.Idle' }], locomotors: [{ id: 'zh.Idle' }], objects: [] }));
    expect(index).toEqual({ schema: 'gen.ref-index/0', weapons: { 'zh.Idle': [] }, armors: { 'zh.Idle': [] }, locomotors: { 'zh.Idle': [] } });
  });

  it('a reference field inside a component config is an other use, with the config path', () => {
    const index = referenceIndexFromRuleset(docs({
      weapons: [{ id: 'zh.DeathGun' }],
      objects: [object('zh.Bomb', { components: [{ key: 'ModuleTag_05', type: 'death.fireWeapon', config: { deathWeapon: 'zh.DeathGun', other: 3 }, unmapped: [] }] })],
    }));
    expect(index.weapons['zh.DeathGun']).toEqual([{ via: 'other', from: 'objects:zh.Bomb', field: 'components[key=ModuleTag_05].config.deathWeapon' }]);
  });

  it('a weapon spelled in an unmapped module line is an other use', () => {
    const index = referenceIndexFromRuleset(docs({
      weapons: [{ id: 'zh.LaserGun' }],
      objects: [object('zh.Jet', { components: [{ key: 'ModuleTag_Laser', type: 'unknown', config: {}, unmapped: [{ block: 'Behavior PointDefenseLaserUpdate ModuleTag_Laser', entries: ['WeaponTemplate LaserGun', 'ScanRate 100'] }] }] })],
    }));
    expect(index.weapons['zh.LaserGun']).toEqual([{ via: 'other', from: 'objects:zh.Jet', field: 'components[key=ModuleTag_Laser].unmapped' }]);
  });

  it('a weapon spelled in an object creation list is an other use', () => {
    const index = referenceIndexFromRuleset(docs({
      weapons: [{ id: 'zh.StrikeGun' }],
      objectCreationLists: [{ id: 'zh.OCL_Strike', steps: [{ kind: 'fireWeapon', weapon: 'zh.StrikeGun' }], unmapped: [] }],
    }));
    expect(index.weapons['zh.StrikeGun']).toEqual([{ via: 'other', from: 'objectCreationLists:zh.OCL_Strike', field: 'steps[0].weapon' }]);
  });

  it('a weapon set slot is not also counted as an other use', () => {
    const index = referenceIndexFromRuleset(docs({
      weapons: [{ id: 'zh.Gun' }],
      objects: [object('zh.A', { weaponSets: [{ key: '', weapons: [{ slot: 'primary', ref: 'zh.Gun' }], unmapped: [] }] })],
    }));
    expect(index.weapons['zh.Gun']?.map((u) => u.via)).toEqual(['weaponSet']);
  });

  it('a name inside an unmapped weapon-set line is an other use of that set', () => {
    const index = referenceIndexFromRuleset(docs({
      weapons: [{ id: 'zh.Gun' }],
      objects: [object('zh.A', { weaponSets: [{ key: 'veteran', weapons: [], unmapped: ['AutoChooseSources PRIMARY Gun'] }] })],
    }));
    expect(index.weapons['zh.Gun']).toEqual([{ via: 'other', from: 'objects:zh.A', field: 'weaponSets[key=veteran].unmapped' }]);
  });

  it('an entry naming itself is not another user', () => {
    const index = referenceIndexFromRuleset(docs({ weapons: [{ id: 'zh.Gun', unmapped: ['SelfNote Gun'] }] }));
    expect(index.weapons['zh.Gun']).toEqual([]);
  });

  it('lists are sorted by (via, object or from, key, slot or field)', () => {
    const index = referenceIndexFromRuleset(docs({
      weapons: [{ id: 'zh.Gun' }],
      objects: [
        object('zh.B', { weaponSets: [{ key: '', weapons: [{ slot: 'primary', ref: 'zh.Gun' }], unmapped: [] }] }),
        object('zh.A', { weaponSets: [{ key: 'veteran', weapons: [{ slot: 'secondary', ref: 'zh.Gun' }, { slot: 'primary', ref: 'zh.Gun' }], unmapped: [] }, { key: '', weapons: [{ slot: 'primary', ref: 'zh.Gun' }], unmapped: [] }] }),
        object('zh.C', { components: [{ key: 'T', type: 'x', config: { w: 'zh.Gun' }, unmapped: [] }] }),
      ],
    }));
    expect((index.weapons['zh.Gun'] ?? []).map((u) => (u.via === 'other' ? `other ${u.from}` : `${u.via} ${u.object} [${u.key}] ${u.slot}`))).toEqual([
      'other objects:zh.C',
      'weaponSet zh.A [] primary',
      'weaponSet zh.A [veteran] primary',
      'weaponSet zh.A [veteran] secondary',
      'weaponSet zh.B [] primary',
    ]);
  });

  it('the index is plain JSON and the same input gives the same bytes', () => {
    const d = docs({ weapons: [{ id: 'zh.Gun' }], objects: [object('zh.A', { weaponSets: [{ key: '', weapons: [{ slot: 'primary', ref: 'zh.Gun' }], unmapped: [] }] })] });
    expect(JSON.stringify(referenceIndexFromRuleset(d))).toBe(JSON.stringify(referenceIndexFromRuleset(d)));
  });

  describe('from one archive', () => {
    it('the rules import runs on a single INIZH.big with no base archives, and the index reads the fixture', async () => {
      const docsFromArchive = await rulesDocsFromArchive(fixtureArchive());
      expect(docsFromArchive['objects']?.entries.length).toBe(9);
      const index = await referenceIndexFromArchive(fixtureArchive());
      const sets = (id: string): string[] => (index.weapons[id] ?? []).filter((u) => u.via === 'weaponSet').map((u) => (u.via === 'other' ? '' : `${u.object}[${u.key}]`));
      expect(sets('zh.CrusaderGun')).toEqual(['zh.TankA[]', 'zh.TankB[]', 'zh.TankC[]', 'zh.TankC[playerUpgrade]']);
      expect(sets('zh.TomahawkGun')).toEqual(['zh.MissileA[]', 'zh.MissileB[]']);
      expect(index.weapons['zh.OclGun']?.some((u) => u.via === 'other')).toBe(true);
      expect((index.locomotors['zh.DualGround'] ?? []).map((u) => (u.via === 'other' ? '' : `${u.object}/${u.key}/${u.slot}`))).toEqual([
        'zh.Burton/normal/0', 'zh.Burton/normalUpgraded/0', 'zh.Burton2/normal/0',
      ]);
    });

    it('the index of the archive equals the index of its ruleset', async () => {
      expect(await referenceIndexFromArchive(fixtureArchive())).toEqual(referenceIndexFromRuleset(await rulesDocsFromArchive(fixtureArchive())));
    });

    it('a file that is not a .big archive rejects instead of returning an empty index', async () => {
      await expect(referenceIndexFromArchive(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow();
    });
  });
});
