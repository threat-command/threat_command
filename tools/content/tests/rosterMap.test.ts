// roster-map (tools/content/roster-map.ts, docs/plans/2050-faction-identity.md section 10). Synthetic inputs only; the last block runs on a local rules import of the install when there is one and is skipped otherwise.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMPONENT_TYPE_ALIASES } from '@threat-command/packs/sim';
import { ZH_SIGNATURE_COMPONENTS, DEFAULT_ZH_RULES } from '../originality';
import { GENERIC_COMPONENTS, ZH_GENERAL_POWER_KINDS, isGeneric, readBaseline, readMechanicPairs, repoRosterInput, rosterMap, formatRosterMap, type RosterInput } from '../roster-map';

const comp = (...types: string[]) => types.map((type, i) => ({ type, key: `k${i}`, config: {} }));
const obj = (id: string, faction: string, types: string[], extra: Record<string, unknown> = {}) => ({ id, faction: `u2050.Faction${faction}`, kinds: ['infantry'], prerequisites: [], components: comp(...types), ...extra });
const zh = (id: string, types: string[], extra: Record<string, unknown> = {}) => ({ id, faction: 'usa', kinds: ['infantry'], prerequisites: [], components: comp(...types), ...extra });
const input = (over: Partial<RosterInput> = {}): RosterInput => ({ objects: [], zhObjects: [], pairs: [], sciences: [], powers: [], commands: [], commandSets: [], factions: [], ...over });

describe('the generic allowlist', () => {
  it('holds no Zero Hour signature type, neutral alias or canonical, and matches exact names and prefixes', () => {
    const signature = [...ZH_SIGNATURE_COMPONENTS, ...Object.keys(COMPONENT_TYPE_ALIASES), ...Object.values(COMPONENT_TYPE_ALIASES)];
    expect(signature.length).toBeGreaterThan(40);
    expect(signature.filter((t) => isGeneric(t))).toEqual([]);
    expect(GENERIC_COMPONENTS.filter((g) => signature.includes(g))).toEqual([]);
    expect(isGeneric('upgrade.weaponBonus')).toBe(true);
    expect(isGeneric('stealth')).toBe(true);
    expect(isGeneric('stealthy')).toBe(false);
    expect(isGeneric('horde')).toBe(false);
  });
});

describe('mechanic twins', () => {
  const zhObjects = [zh('zh.Tank', ['body.active', 'horde']), zh('zh.Rifle', ['body.active', 'stealth']), zh('zh.Heli', ['body.active', 'container.helix', 'ai.chinook'])];
  const pairs = [['u2050.A', 'zh.Tank'], ['u2050.B', 'zh.Tank'], ['u2050.C', 'zh.Rifle'], ['u2050.D', 'zh.Heli']] as const;

  it('a copied non-generic set is a twin; a different one is not; a generic-only counterpart is a role match', () => {
    const r = rosterMap(input({
      zhObjects, pairs,
      objects: [
        obj('u2050.A', 'Kiln', ['body.active', 'horde', 'death.destroy']),   // covers the counterpart's horde
        obj('u2050.B', 'Kiln', ['body.active', 'heat']),                       // a different mechanic
        obj('u2050.C', 'Fray', ['body.active']),                               // the counterpart has only generic types
        obj('u2050.D', 'Argent', ['container.rotorMount']),                    // the alias covers container.helix but not ai.chinook
      ],
    }));
    expect(r.twins).toEqual([{ faction: 'kiln', id: 'u2050.A', detail: 'zh.Tank' }]);
    expect(r.roleMatches).toEqual([{ faction: 'fray', id: 'u2050.C', detail: 'zh.Rifle' }]);
    expect(r.failures).toContain('kiln: 1 mechanic twins (target 0)');
  });

  it('counts a neutral alias as the signature it stands for', () => {
    const r = rosterMap(input({ zhObjects, pairs, objects: [obj('u2050.D', 'Argent', ['container.rotorMount', 'ai.cargoLifter'])] }));
    expect(r.twins.map((t) => t.id)).toEqual(['u2050.D']);
  });

  it('ignores objects of other factions, and objects with no pair', () => {
    const r = rosterMap(input({ zhObjects, pairs, objects: [obj('u2050.A', 'NullDirective', ['horde']), obj('u2050.Z', 'Kiln', ['horde'])] }));
    expect(r.twins).toEqual([]);
  });

  it('a pair that is only in the baseline still counts: the second pair of an id is checked too', () => {
    const r = rosterMap(input({ zhObjects, pairs: [['u2050.A', 'zh.Rifle'], ['u2050.A', 'zh.Tank']], objects: [obj('u2050.A', 'Kiln', ['horde'])] }));
    expect(r.twins).toEqual([{ faction: 'kiln', id: 'u2050.A', detail: 'zh.Tank' }]);
  });
});

describe('tech edges and rank sciences', () => {
  it('a unit that requires a science fails, one that requires only a building does not', () => {
    const r = rosterMap(input({ objects: [obj('u2050.Gated', 'Fray', [], { prerequisites: [{ science: 'u2050.Science_Gated' }, { anyOfObjects: ['u2050.Hall'] }] }), obj('u2050.Free', 'Fray', [], { prerequisites: [{ anyOfObjects: ['u2050.Hall'] }] })] }));
    expect(r.rankGates).toEqual([{ faction: 'fray', id: 'u2050.Gated', detail: 'u2050.Science_Gated' }]);
    expect(r.failures).toContain('1 entries require a rank science (target 0)');
  });

  it('a general\'s card unit waits for its own science (Science_Unit_), which is not a rank gate; a rank science beside it still is', () => {
    const r = rosterMap(input({ objects: [obj('u2050.Card', 'Argent', [], { prerequisites: [{ upgrade: 'u2050.Upgrade_GeneralX' }, { science: 'u2050.Science_Unit_Card' }] }), obj('u2050.Both', 'Argent', [], { prerequisites: [{ science: 'u2050.Science_Unit_Both' }, { science: 'u2050.Science_Rank3' }] })] }));
    expect(r.rankGates).toEqual([{ faction: 'argent', id: 'u2050.Both', detail: 'u2050.Science_Rank3' }]);
  });

  it('an edge is preserved when the counterpart requires the other counterpart (general variants count as the base), and differs otherwise', () => {
    const r = rosterMap(input({
      objects: [
        obj('u2050.Unit', 'Argent', [], { prerequisites: [{ anyOfObjects: ['u2050.Hall'] }] }),
        obj('u2050.Hall', 'Argent', []),
        obj('u2050.Other', 'Argent', [], { prerequisites: [{ anyOfObjects: ['u2050.Lab'] }] }),
        obj('u2050.Lab', 'Argent', []),
      ],
      zhObjects: [zh('zh.Unit', [], { prerequisites: [{ anyOfObjects: ['zh.AirF_Hall'] }] }), zh('zh.Hall', []), zh('zh.Other', []), zh('zh.Lab', [])],
      pairs: [['u2050.Unit', 'zh.Unit'], ['u2050.Hall', 'zh.Hall'], ['u2050.Other', 'zh.Other'], ['u2050.Lab', 'zh.Lab']],
    }));
    expect(r.preservedEdges).toEqual([{ faction: 'argent', id: 'u2050.Unit', detail: 'requires u2050.Hall' }]);
    expect(r.differingEdges).toEqual({ argent: 1, kiln: 0, fray: 0 });
    expect(r.failures).toContain('kiln: 0 tech edges its counterpart lacks (target at least 1)');
  });
});

describe('powers', () => {
  const factions = [{ id: 'u2050.FactionKiln', intrinsicSciences: ['u2050.Science_Kiln'] }, { id: 'u2050.FactionFray', intrinsicSciences: ['u2050.Science_Fray'] }];
  const sciences = [{ id: 'u2050.Science_Kiln', prerequisites: [] }, { id: 'u2050.Science_Fray', prerequisites: [] }, { id: 'u2050.Science_Bounty1', prerequisites: ['u2050.Science_Fray'] }, { id: 'u2050.Science_Own', prerequisites: ['u2050.Science_Kiln'] }];

  it('a listed kind fails, by its canonical name too, and a power of the faction\'s own does not', () => {
    const r = rosterMap(input({
      factions, sciences,
      powers: [
        { id: 'u2050.Power_Bounty', power: 'cashBounty', requiredScience: 'u2050.Science_Bounty1' },
        { id: 'u2050.Power_Drop', power: 'thermobaricDrop', requiredScience: 'u2050.Science_Own' },
        { id: 'u2050.Power_Mine', power: 'bargeIn', requiredScience: 'u2050.Science_Own' },
        { id: 'u2050.Ability_Grab', power: 'infantryCaptureBuilding', requiredScience: null },
      ],
    }));
    expect(r.powers).toEqual([{ faction: 'fray', id: 'u2050.Power_Bounty', detail: 'cashBounty' }, { faction: 'kiln', id: 'u2050.Power_Drop', detail: 'daisyCutter' }]);
    expect(r.failures).toContain('fray: 1 powers on the Zero Hour list (target 0)');
  });

  it('a listed power that belongs to no faction fails too, and the list names no unit ability', () => {
    const r = rosterMap(input({ powers: [{ id: 'u2050.Power_Lost', power: 'frenzy', requiredScience: null }] }));
    expect(r.failures).toContain('1 powers on the Zero Hour list belong to no faction');
    expect(ZH_GENERAL_POWER_KINDS).not.toContain('infantryCaptureBuilding');
  });
});

describe('upgrades', () => {
  const carrier = (id: string, faction: string, kinds: string[], upgrade: string, type = 'upgrade.armorSet') => ({ id, faction, kinds, prerequisites: [], components: [{ type, key: 'u', config: { triggeredBy: [upgrade] } }] });

  it('an upgrade with the same module type on the same kind of object as one of the matching faction\'s matches; another kind does not', () => {
    const r = rosterMap(input({
      objects: [
        obj('u2050.Hall', 'Kiln', [], { kinds: ['structure'] }), carrier('u2050.Tank', 'u2050.FactionKiln', ['vehicle'], 'u2050.Upgrade_Plate'), carrier('u2050.Tank2', 'u2050.FactionKiln', ['infantry'], 'u2050.Upgrade_Boots'),
      ],
      zhObjects: [carrier('zh.Tank', 'usa', ['vehicle'], 'zh.Upgrade_Plate')],
      pairs: [['u2050.Hall', 'zh.Tank']],
    }));
    expect(r.upgrades).toEqual([{ faction: 'kiln', id: 'u2050.Upgrade_Plate', detail: 'same effect as zh.Upgrade_Plate' }]);
  });
});

describe('upgrades: a command-set swap that only advances a step carries no signature', () => {
  const cmds = [
    { id: 'u2050.Cmd_Step1', action: 'playerUpgrade', upgrade: 'u2050.Upgrade_Step1' }, { id: 'u2050.Cmd_Step2', action: 'playerUpgrade', upgrade: 'u2050.Upgrade_Step2' },
    { id: 'u2050.Cmd_Sell', action: 'sell' }, { id: 'u2050.Cmd_Mines', action: 'playerUpgrade', upgrade: 'u2050.Upgrade_Mines' }, { id: 'u2050.Cmd_Dig', action: 'unitBuild' },
  ];
  const base = [{ slot: 1, command: 'u2050.Cmd_Step1' }, { slot: 2, command: 'u2050.Cmd_Sell' }];
  const sets = (swapped: { slot: number; command: string }[]) => [{ id: 'u2050.Set_Hq', slots: base }, { id: 'u2050.Set_Hq_Swapped', slots: swapped }];
  const hq = (): Record<string, unknown> => ({
    id: 'u2050.Hq', faction: 'u2050.FactionKiln', kinds: ['structure'], prerequisites: [], commandSet: 'u2050.Set_Hq',
    components: [{ type: 'upgrade.commandSet', key: 'swap', config: { triggeredBy: ['u2050.Upgrade_Step1'], commandSet: 'u2050.Set_Hq_Swapped' } }],
  });
  const zhMines = { id: 'zh.Supply', faction: 'usa', kinds: ['structure'], prerequisites: [], components: [{ type: 'upgrade.commandSet', key: 'm', config: { triggeredBy: ['zh.Upgrade_ChinaMines'], commandSet: 'zh.Set_Mines' } }] };
  const run = (swapped: { slot: number; command: string }[]) => rosterMap(input({ objects: [hq() as never], zhObjects: [zhMines as never], pairs: [['u2050.Hq', 'zh.Supply']], commands: cmds, commandSets: sets(swapped) })).upgrades;

  it('a pure step swap (step I button becomes step II in the same slot) is not counted against Zero Hour\'s ChinaMines', () => {
    expect(run([{ slot: 1, command: 'u2050.Cmd_Step2' }, { slot: 2, command: 'u2050.Cmd_Sell' }])).toEqual([]);
  });
  it('a swap that adds a button is still counted, and matches the Zero Hour upgrade by its signature', () => {
    expect(run([{ slot: 1, command: 'u2050.Cmd_Step2' }, { slot: 2, command: 'u2050.Cmd_Sell' }, { slot: 3, command: 'u2050.Cmd_Dig' }])).toEqual([{ faction: 'kiln', id: 'u2050.Upgrade_Step1', detail: 'same effect as zh.Upgrade_ChinaMines' }]);
  });
  it('a swap that removes a different button, or replaces the step with a button that is not an upgrade, is still counted', () => {
    expect(run([{ slot: 1, command: 'u2050.Cmd_Step2' }])).toHaveLength(1);
    expect(run([{ slot: 1, command: 'u2050.Cmd_Step2' }, { slot: 2, command: 'u2050.Cmd_Mines' }])).toHaveLength(1);
    expect(run([{ slot: 1, command: 'u2050.Cmd_Dig' }, { slot: 2, command: 'u2050.Cmd_Sell' }])).toHaveLength(1);
  });
  it('the Zero Hour side keeps its signature: the ChinaMines swap matches a 2050 swap that is not a step', () => {
    const r = rosterMap(input({ objects: [hq() as never], zhObjects: [zhMines as never], pairs: [['u2050.Hq', 'zh.Supply']], commands: cmds, commandSets: sets([{ slot: 1, command: 'u2050.Cmd_Dig' }, { slot: 2, command: 'u2050.Cmd_Sell' }]) }));
    expect(r.upgrades.map((u) => u.detail)).toEqual(['same effect as zh.Upgrade_ChinaMines']);
  });
});

describe('report', () => {
  it('prints counts and ids, and exits ok only with no failure', () => {
    const clean = rosterMap(input({ objects: [obj('u2050.A', 'Argent', [], { prerequisites: [{ anyOfObjects: ['u2050.B'] }] }), obj('u2050.B', 'Argent', []), obj('u2050.C', 'Kiln', [], { prerequisites: [{ anyOfObjects: ['u2050.D'] }] }), obj('u2050.D', 'Kiln', []), obj('u2050.E', 'Fray', [], { prerequisites: [{ anyOfObjects: ['u2050.F'] }] }), obj('u2050.F', 'Fray', [])], pairs: [['u2050.A', 'zh.A'], ['u2050.C', 'zh.C'], ['u2050.E', 'zh.E']] }));
    expect(clean.failures).toEqual([]);
    expect(formatRosterMap(clean).split('\n')[0]).toBe('roster-map: ok');
    expect(formatRosterMap(rosterMap(input())).split('\n')[0]).toBe('roster-map: 3 targets missed');
  });
});

describe('the frozen baseline', () => {
  const ID = /^(u2050|zh)\.[A-Za-z0-9_]+$/;
  it('holds ids only: no value other than an object id', () => {
    const all = { ...readBaseline(), ...readMechanicPairs() };
    expect(Object.keys(readBaseline()).length).toBe(127); // + the Caravan (FI-6c-13a), the Ghost (FI-7 R2)
    expect(Object.entries(all).filter(([a, z]) => !a.startsWith('u2050.') || !z.startsWith('zh.') || !ID.test(a) || !ID.test(z))).toEqual([]);
    expect(readMechanicPairs()).toEqual({ 'u2050.Levy': 'zh.ChinaInfantryRedguard' });
  });

  it('is a superset of today\'s counterparts: pairs are added to it, never dropped from it', async () => {
    const { counterparts } = await import('../zh-footprints');
    const base = readBaseline();
    const missing = Object.keys(counterparts()).filter((id) => base[id] === undefined);
    expect(missing).toEqual([]);
  });
});

const zhDir = DEFAULT_ZH_RULES;
describe.skipIf(!existsSync(join(zhDir, 'zh-rules/rules/objects.json')))('on the committed 2050 rules and a local Zero Hour import', () => {
  it('merges every baseline pair into the live ones', () => {
    const merged = new Set(repoRosterInput(zhDir)!.pairs.map(([a, z]) => `${a} ${z}`));
    expect(Object.entries(readBaseline()).filter(([a, z]) => !merged.has(`${a} ${z}`))).toEqual([]);
  });

  it('names the Levy while it carries the horde and stops when the horde is gone (the live break, in memory)', () => {
    const real = repoRosterInput(zhDir)!;
    const withHorde = { ...real, objects: real.objects.map((o) => (o.id === 'u2050.Levy' ? { ...o, components: [...(o.components ?? []).filter((c) => c.type !== 'horde'), { type: 'horde', config: {} }] } : o)) };
    const without = { ...real, objects: real.objects.map((o) => (o.id === 'u2050.Levy' ? { ...o, components: (o.components ?? []).filter((c) => c.type !== 'horde') } : o)) };
    expect(rosterMap(withHorde).twins.map((t) => t.id)).toContain('u2050.Levy');
    expect(rosterMap(without).twins.map((t) => t.id)).not.toContain('u2050.Levy');
  });

  it('a rank-gated unit is named on the real data until the gate is removed', () => {
    const real = repoRosterInput(zhDir)!;
    const stripped = { ...real, objects: real.objects.map((o) => ({ ...o, prerequisites: (o.prerequisites ?? []).filter((p) => p['science'] === undefined) })) };
    expect(rosterMap(stripped).rankGates).toEqual([]);
  });

  it('the committed 2050 roster meets every target (no failures)', () => {
    expect(rosterMap(repoRosterInput(zhDir)!).failures).toEqual([]);
  });
});
