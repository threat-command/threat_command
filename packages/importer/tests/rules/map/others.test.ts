import { describe, expect, it } from 'vitest';
import type {
  CommandEntryV0, CommandSetEntryV0, FactionEntryV0, ObjectCreationListEntryV0, ScienceEntryV0, SpecialPowerEntryV0, UpgradeEntryV0,
} from '@threat-command/packs';
import type { EntryKind } from '../../../src/rules/contracts';
import { createSideLookup } from '../../../src/rules/map/factions';
import { runMapper, withCode } from './helpers';
import type { CtxOptions } from './helpers';

const IDS: NonNullable<CtxOptions['ids']> = {
  object: ['Dozer', 'CommandCenter', 'Crusader'], science: ['Rank1', 'Rank3'], upgrade: ['UpgradeA'], specialPower: ['PowerA'],
  command: ['CmdStop', 'CmdGuard'],
};
const OPTS: CtxOptions = { ids: IDS, text: { 'UPGRADE:A': 'Upgrade A', 'SCIENCE:Rank3': 'Rank 3', 'FACTION:USA': 'USA' } };
const run = <E>(kind: EntryKind, text: string, opts: CtxOptions = OPTS) => runMapper<E>(kind, text, opts);

describe('upgrade mapper', () => {
  const FULL = 'Upgrade UpgradeA\nDisplayName = UPGRADE:A\nType = OBJECT\nBuildCost = 750\nBuildTime = 12.5\nButtonImage = Btn\nResearchSound = Snd\nEnd\n';
  it('maps every native field', () => {
    const r = run<UpgradeEntryV0>('upgrade', FULL);
    expect(r.entry).toEqual({
      id: 'zh.UpgradeA', label: 'Upgrade A', type: 'object', cost: { money: 750, buildTimeSec: 12.5 }, builtin: false, unmapped: [],
    });
    expect(r.skin).toEqual(['ButtonImage Btn', 'ResearchSound Snd']);
    expect(r.unaccounted).toEqual([]);
    expect(r.diags).toEqual([]);
  });
  it('defaults: player, cost 0, time 0, no label', () => {
    expect(run<UpgradeEntryV0>('upgrade', 'Upgrade U\nEnd\n').entry).toEqual({
      id: 'zh.U', label: null, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: false, unmapped: [],
    });
  });
  it('BuildCost is read with %d, BuildTime keeps the decimal', () => {
    const e = run<UpgradeEntryV0>('upgrade', 'Upgrade U\nBuildCost = 500.9\nBuildTime = 5.1\nEnd\n').entry;
    expect(e.cost).toEqual({ money: 500, buildTimeSec: 5.1 });
  });
  it('a built-in veterancy upgrade is an object upgrade of cost 0 and time 0', () => {
    expect(run<UpgradeEntryV0>('upgrade', 'Upgrade Upgrade_Veterancy_ELITE\nEnd\n', { ...OPTS, builtin: true }).entry).toEqual({
      id: 'zh.Upgrade_Veterancy_ELITE', label: null, type: 'object', cost: { money: 0, buildTimeSec: 0 }, builtin: true, unmapped: [],
    });
  });
  it('an unknown Type warns and falls back', () => {
    const r = run<UpgradeEntryV0>('upgrade', 'Upgrade U\nType = CLAN\nEnd\n');
    expect(r.entry.type).toBe('clan');
    expect(withCode(r.diags, 'unknown-name').length).toBe(1);
  });
  it('unknown keys stay verbatim on the rules side', () => {
    expect(run<UpgradeEntryV0>('upgrade', 'Upgrade U\nNewField = 3\nEnd\n').entry.unmapped).toEqual(['NewField 3']);
  });
});

describe('science mapper', () => {
  it('maps every native field', () => {
    const r = run<ScienceEntryV0>('science', 'Science Rank3\nDisplayName = SCIENCE:Rank3\nDescription = DESC:Rank3\nPrerequisiteSciences = Rank1\nSciencePurchasePointCost = 3\nIsGrantable = No\nEnd\n');
    expect(r.entry).toEqual({ id: 'zh.Rank3', label: 'Rank 3', prerequisites: ['zh.Rank1'], purchaseCost: 3, grantable: false, unmapped: [] });
    expect(r.skin).toEqual(['Description DESC:Rank3']);
    expect(r.unaccounted).toEqual([]);
  });
  it('defaults: no label, no prerequisites, cost 0, grantable', () => {
    expect(run<ScienceEntryV0>('science', 'Science S\nEnd\n').entry).toEqual({ id: 'zh.S', label: null, prerequisites: [], purchaseCost: 0, grantable: true, unmapped: [] });
  });
  it('PrerequisiteSciences None means no prerequisite; None after names clears them', () => {
    expect(run<ScienceEntryV0>('science', 'Science S\nPrerequisiteSciences = None\nEnd\n').entry.prerequisites).toEqual([]);
    expect(run<ScienceEntryV0>('science', 'Science S\nPrerequisiteSciences = Rank1 None\nEnd\n').entry.prerequisites).toEqual([]);
  });
  it('several prerequisites keep their order; an unresolved one is recorded', () => {
    const r = run<ScienceEntryV0>('science', 'Science S\nPrerequisiteSciences = Rank3 Rank1 Ghost\nEnd\n');
    expect(r.entry.prerequisites).toEqual(['zh.Rank3', 'zh.Rank1', 'zh.Ghost']);
    expect(r.unresolved).toEqual([{ field: 'prerequisites', target: 'Ghost' }]);
  });
});

describe('special power mapper', () => {
  it('maps every native field', () => {
    const r = run<SpecialPowerEntryV0>('specialPower', `SpecialPower P
      Enum = SPECIAL_DAISY_CUTTER
      ReloadTime = 240000
      RequiredScience = Rank3
      PublicTimer = Yes
      SharedSyncedTimer = Yes
      ViewObjectRange = 50
      InitiateSound = Snd
    End`);
    expect(r.entry).toEqual({
      id: 'zh.P', power: 'daisyCutter', reloadMs: 240000, requiredScience: 'zh.Rank3', publicTimer: true, sharedSyncedTimer: true, unmapped: ['ViewObjectRange 50'],
    });
    expect(r.skin).toEqual(['InitiateSound Snd']);
    expect(r.unaccounted).toEqual([]);
  });
  it('defaults: invalid power, reload 0, no science, both flags off', () => {
    expect(run<SpecialPowerEntryV0>('specialPower', 'SpecialPower P\nEnd\n').entry).toEqual({
      id: 'zh.P', power: 'invalid', reloadMs: 0, requiredScience: null, publicTimer: false, sharedSyncedTimer: false, unmapped: [],
    });
  });
  it('ReloadTime is a %u millisecond count', () => {
    expect(run<SpecialPowerEntryV0>('specialPower', 'SpecialPower P\nReloadTime = 1000.7\nEnd\n').entry.reloadMs).toBe(1000);
  });
  it('RequiredScience None is null', () => {
    expect(run<SpecialPowerEntryV0>('specialPower', 'SpecialPower P\nRequiredScience = None\nEnd\n').entry.requiredScience).toBeNull();
  });
});

describe('command set mapper', () => {
  it('maps slots 1 to 18 by number, in slot order, skipping None', () => {
    const r = run<CommandSetEntryV0>('commandSet', 'CommandSet CS\n3 = CmdGuard\n1 = CmdStop\n18 = CmdStop\n2 = None\nEnd\n');
    expect(r.entry.slots).toEqual([{ slot: 1, command: 'zh.CmdStop' }, { slot: 3, command: 'zh.CmdGuard' }, { slot: 18, command: 'zh.CmdStop' }]);
    expect(r.unaccounted).toEqual([]);
  });
  it('an empty set has no slots', () => {
    expect(run<CommandSetEntryV0>('commandSet', 'CommandSet CS\nEnd\n').entry).toEqual({ id: 'zh.CS', slots: [], unmapped: [] });
  });
  it('an unresolved command is kept and recorded; a slot outside 1..18 stays verbatim', () => {
    const r = run<CommandSetEntryV0>('commandSet', 'CommandSet CS\n1 = Ghost\n19 = CmdStop\nEnd\n');
    expect(r.entry.slots).toEqual([{ slot: 1, command: 'zh.Ghost' }]);
    expect(r.unresolved).toEqual([{ field: 'slots.command', target: 'Ghost' }]);
    expect(r.entry.unmapped).toEqual(['19 CmdStop']);
  });
});

describe('command button mapper', () => {
  it('maps every native field', () => {
    const r = run<CommandEntryV0>('command', `CommandButton Cmd
      Command = SPECIAL_POWER
      Object = Dozer
      Upgrade = UpgradeA
      SpecialPower = PowerA
      Science = Rank1 Rank3
      WeaponSlot = SECONDARY
      Options = NEED_TARGET_POS OK_FOR_MULTI_SELECT
      MaxShotsToFire = 2
      TextLabel = CONTROLBAR:Cmd
      ButtonImage = Img
    End`);
    expect(r.entry).toEqual({
      id: 'zh.Cmd', action: 'specialPower', object: 'zh.Dozer', upgrade: 'zh.UpgradeA', specialPower: 'zh.PowerA', sciences: ['zh.Rank1', 'zh.Rank3'],
      weaponSlot: 'secondary', options: ['needTargetPos', 'okForMultiSelect'], unmapped: ['MaxShotsToFire 2'],
    });
    expect(r.skin).toEqual(['TextLabel CONTROLBAR:Cmd', 'ButtonImage Img']);
    expect(r.unaccounted).toEqual([]);
    expect(r.diags).toEqual([]);
  });
  it('defaults: action none, no references, no options', () => {
    expect(run<CommandEntryV0>('command', 'CommandButton C\nEnd\n').entry).toEqual({
      id: 'zh.C', action: 'none', object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], unmapped: [],
    });
  });
  it('commands and options match ignoring case; an unknown command warns', () => {
    expect(run<CommandEntryV0>('command', 'CommandButton C\nCommand = unit_build\nOptions = check_like\nEnd\n').entry).toMatchObject({ action: 'unitBuild', options: ['checkLike'] });
    const r = run<CommandEntryV0>('command', 'CommandButton C\nCommand = TELEPORT\nEnd\n');
    expect(r.entry.action).toBe('teleport');
    expect(withCode(r.diags, 'unknown-name').length).toBe(1);
  });
  it('WeaponSlot None is null; an unknown slot warns', () => {
    expect(run<CommandEntryV0>('command', 'CommandButton C\nWeaponSlot = None\nEnd\n').entry.weaponSlot).toBeNull();
    expect(withCode(run<CommandEntryV0>('command', 'CommandButton C\nWeaponSlot = FOURTH\nEnd\n').diags, 'unknown-name').length).toBe(1);
  });
  it('unresolved object, upgrade, power and science are all recorded under their native field', () => {
    const r = run<CommandEntryV0>('command', 'CommandButton C\nObject = A\nUpgrade = B\nSpecialPower = D\nScience = E\nEnd\n');
    expect(r.unresolved).toEqual([
      { field: 'object', target: 'A' }, { field: 'upgrade', target: 'B' }, { field: 'specialPower', target: 'D' }, { field: 'sciences', target: 'E' },
    ]);
  });
});

describe('object creation list mapper', () => {
  it('keeps every nugget verbatim in source order', () => {
    const r = run<ObjectCreationListEntryV0>('objectCreationList', `ObjectCreationList OCL_A
      CreateObject
        ObjectNames = Crate
        Count = 2
      End
      FireWeapon
        Weapon = Boom
      End
    End`);
    expect(r.entry).toEqual({
      id: 'zh.OCL_A',
      unmapped: [{ block: 'CreateObject', entries: ['ObjectNames Crate', 'Count 2'] }, { block: 'FireWeapon', entries: ['Weapon Boom'] }],
    });
    expect(r.skin).toEqual([]);
    expect(r.unaccounted).toEqual([]);
  });
  it('an empty list is an entry with no nuggets', () => {
    expect(run<ObjectCreationListEntryV0>('objectCreationList', 'ObjectCreationList E\nEnd\n').entry).toEqual({ id: 'zh.E', unmapped: [] });
  });
});

describe('faction mapper', () => {
  const FULL = `PlayerTemplate FactionAmerica
    Side = America
    BaseSide = USA
    PlayableSide = Yes
    DisplayName = FACTION:USA
    StartMoney = 10000
    StartingBuilding = CommandCenter
    StartingUnit0 = Dozer
    StartingUnit2 = Crusader
    IntrinsicSciences = Rank1
    PreferredColor = R:1 G:2 B:3
    ProductionCostChange = Crusader -10%
    IsObserver = No
  End`;
  it('maps every native field', () => {
    const r = run<FactionEntryV0>('faction', FULL);
    expect(r.entry).toEqual({
      id: 'zh.FactionAmerica', label: 'USA', side: 'america', baseSide: 'usa', playable: true, startMoney: 10000,
      startingBuilding: 'zh.CommandCenter', startingUnits: ['zh.Dozer', 'zh.Crusader'], intrinsicSciences: ['zh.Rank1'],
      unmapped: ['ProductionCostChange Crusader -10%', 'IsObserver No'],
    });
    expect(r.skin).toEqual(['PreferredColor R:1 G:2 B:3']);
    expect(r.unaccounted).toEqual([]);
    expect(r.diags).toEqual([]);
  });
  it('a template without BaseSide is its own base; side and base are lower case', () => {
    const e = run<FactionEntryV0>('faction', 'PlayerTemplate FactionCivilian\nSide = Civilian\nEnd\n').entry;
    expect(e).toMatchObject({ side: 'civilian', baseSide: 'civilian', playable: false, startMoney: 0, startingBuilding: null, startingUnits: [], intrinsicSciences: [], label: null });
  });
  it('base sides keep one engine spelling whatever the INI case', () => {
    expect(run<FactionEntryV0>('faction', 'PlayerTemplate F\nSide = GLAToxinGeneral\nBaseSide = Gla\nEnd\n').entry).toMatchObject({ side: 'glatoxingeneral', baseSide: 'gla' });
  });
  it('IntrinsicSciences None is empty', () => {
    expect(run<FactionEntryV0>('faction', 'PlayerTemplate F\nSide = X\nIntrinsicSciences = None\nEnd\n').entry.intrinsicSciences).toEqual([]);
  });
  it('an unresolved starting unit is recorded', () => {
    const r = run<FactionEntryV0>('faction', 'PlayerTemplate F\nSide = X\nStartingUnit1 = Ghost\nEnd\n');
    expect(r.unresolved).toEqual([{ field: 'startingUnits', target: 'Ghost' }]);
  });
});

describe('createSideLookup', () => {
  const lookup = createSideLookup([
    { id: 'zh.FactionAmerica', side: 'america', baseSide: 'usa' },
    { id: 'zh.FactionAmericaAlias', side: 'america', baseSide: 'usa' },
    { id: 'zh.FactionChina', side: 'china', baseSide: 'china' },
  ]);
  it('finds the first template declaring the side, ignoring case', () => {
    expect(lookup('America')).toEqual({ id: 'zh.FactionAmerica', baseSide: 'usa' });
    expect(lookup('CHINA')).toEqual({ id: 'zh.FactionChina', baseSide: 'china' });
  });
  it('returns undefined for a side nobody declares', () => {
    expect(lookup('Mars')).toBeUndefined();
  });
});
