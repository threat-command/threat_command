// A synthetic RulesSource for the inventory tests: 3 objects, 4 module types (one with no map row), 4 factions, 1 weapon.
//
//   A  Object, owns ActiveBody, DestroyDie, W3DModelDraw and X
//   B  Reskin of A, owns only a W3DModelDraw; the rest is inherited
//   C  Object, owns ActiveBody and W3DModelDraw; DestroyDie is inherited from the default template
//   FactionAmerica -> A, FactionChina -> C, FactionGLA -> B (all playable), FactionCivilian (not playable) -> nothing
import type { IniBlock, IniField } from '@threat-command/formats';
import type { DomainTable, ModuleMapRow, ModuleSlot, ResolvedEntry, ResolvedModule, RulesSource, Sourced } from '../../src/rules/contracts';
import { SLOT_KEYWORD } from '../../src/rules/inventory/collect';

const file = 'Data\\INI\\Test.ini';
export const field = (key: string, ...values: string[]): Sourced<IniField> => ({ file, node: { kind: 'field', key, values, line: 1 } });
const block = (type: string, args: string[], entries: IniBlock['entries'] = []): IniBlock => ({ kind: 'block', type, args, line: 1, endLine: 2, entries });
const mod = (slot: ModuleSlot, zh: string, tag: string, inherited = false): ResolvedModule => ({
  slot, zh, tag, inherited, block: { file, node: block(SLOT_KEYWORD[slot], [zh, tag]) },
});
const entry = (kind: ResolvedEntry['kind'], name: string, over: Partial<ResolvedEntry> = {}): ResolvedEntry => ({
  kind, name, source: { file, line: 1, endLine: 2 }, copiedFrom: null, redefinedAt: [], builtin: false, fields: [], blocks: [], modules: [], ...over,
});
const faction = (name: string, playable: boolean, unit: string | null): ResolvedEntry =>
  entry('faction', name, { fields: [field('PlayableSide', playable ? 'Yes' : 'No'), ...(unit ? [field('StartingUnit0', unit)] : [])] });

export function syntheticSource(): RulesSource {
  const weaponSet = { file, node: block('WeaponSet', [], [{ kind: 'field', key: 'Weapon', values: ['PRIMARY', 'W'], line: 1 }]) };
  return {
    entries: [
      entry('object', 'A', {
        fields: [field('KindOf', 'VEHICLE'), field('BuildCost', '100')],
        blocks: [weaponSet],
        modules: [mod('body', 'ActiveBody', 'ModuleTag_01'), mod('behavior', 'DestroyDie', 'ModuleTag_02'), mod('draw', 'W3DModelDraw', 'ModuleTag_03'), mod('behavior', 'X', 'ModuleTag_04')],
      }),
      entry('object', 'B', {
        copiedFrom: 'A',
        fields: [field('KindOf', 'VEHICLE')],
        modules: [mod('body', 'ActiveBody', 'ModuleTag_01', true), mod('behavior', 'DestroyDie', 'ModuleTag_02', true), mod('draw', 'W3DModelDraw', 'ModuleTag_03'), mod('behavior', 'X', 'ModuleTag_04', true)],
      }),
      entry('object', 'C', {
        fields: [field('KindOf', 'INFANTRY'), field('BuildCost', '50')],
        modules: [mod('body', 'ActiveBody', 'ModuleTag_01'), mod('behavior', 'DestroyDie', 'ModuleTag_DefaultDie', true), mod('draw', 'W3DModelDraw', 'ModuleTag_03')],
      }),
      entry('weapon', 'W', { fields: [field('PrimaryDamage', '10')] }),
      faction('FactionAmerica', true, 'A'),
      faction('FactionChina', true, 'C'),
      faction('FactionCivilian', false, null),
      faction('FactionGLA', true, 'B'),
    ],
    properties: Array.from({ length: 5 }, (_, i) => ({ file, line: i + 1, key: 'K', store: 'object' })),
    superseded: [{ file, line: 9, key: 'K', store: 'object' }],
    diagnostics: [],
  };
}

const row = (zh: string, over: Partial<ModuleMapRow>): ModuleMapRow => ({
  zh, slot: 'behavior', interfaces: ['update'], isAi: false, type: 'x', domain: 'rules', status: 'unported', effort: 'S', eaLoc: 1, source: 'a.cpp', cards: [], ...over,
});

/** A four-row module map: ActiveBody, DestroyDie and W3DModelDraw are used by the data, SlowDeathBehavior is not, and `X` has no row. */
export const SYNTHETIC_MODULES: readonly ModuleMapRow[] = [
  row('ActiveBody', { slot: 'body', interfaces: ['body'], type: 'body.active', status: 'partial', effort: 'XL', eaLoc: 1654, cards: ['demo-card'] }),
  row('DestroyDie', { interfaces: ['die'], type: 'death.destroy', effort: 'S', eaLoc: 105 }),
  row('SlowDeathBehavior', { interfaces: ['update', 'die'], type: 'slowDeath.basic', effort: 'L', eaLoc: 584 }),
  row('W3DModelDraw', { slot: 'draw', interfaces: ['draw'], type: 'renderer.model', domain: 'skin', effort: 'XL', eaLoc: 4326 }),
];
export const syntheticLookup = (zh: string): ModuleMapRow | undefined => SYNTHETIC_MODULES.find((m) => m.zh === zh);

const empty = { keys: {}, blocks: {} };
/** Classifies some of the fixture's keys and leaves the rest (object `WeaponSet`, weapon `PrimaryDamage`) unknown. */
export const SYNTHETIC_DOMAINS: DomainTable = {
  object: { keys: { KindOf: 'native', BuildCost: 'native' }, blocks: { Body: 'rules', Behavior: 'rules', Draw: 'skin' } },
  weapon: empty, armor: empty, locomotor: empty, upgrade: empty, science: empty, specialPower: empty, commandSet: empty, command: empty, objectCreationList: empty,
  faction: { keys: { PlayableSide: 'native', StartingUnit0: 'native' }, blocks: {} },
};
