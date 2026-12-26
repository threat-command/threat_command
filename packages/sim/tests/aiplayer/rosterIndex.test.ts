// R1 of docs/plans/2050-ai-roster.md: the roster index and the coverage check, on a faction invented in this file (no Zero Hour or 2050 data).
import { describe, expect, it } from 'vitest';
import { buildRosterIndex, coverage, coverageProblems } from '../../src/aiplayer/doctrine/rosterIndex';
import type { RosterRules } from '../../src/aiplayer/doctrine/rosterIndex';
import { MECHANICS } from '../../src/aiplayer/doctrine/mechanics';
import type { MechanicRule } from '../../src/aiplayer/doctrine/mechanics';

const comp = (type: string, config: Record<string, unknown> = {}) => ({ key: type, type, config, unmapped: [] });
const obj = (id: string, extra: Record<string, unknown>) => ({ id, faction: 'test.Faction', category: 'unit', kinds: [], cost: { money: 100 }, buildable: 'yes', prerequisites: [], commandSet: null, components: [], ...extra });

/** A made-up faction: a Wisp that captures and hides, a Lantern that reveals, a Hollow hosting a transport, a Cairn that is a wall, one power, one upgrade, two sciences. */
function synthetic(): RosterRules {
  return {
    objects: [
      obj('t.Wisp', { components: [comp('power.ability', { specialPower: 't.Grab' }), comp('stealth'), comp('upgrade.armorSet', { triggeredBy: ['t.Plating'] })] }),
      obj('t.Lantern', { components: [comp('stealthDetector')], commandSet: 't.Set_Lantern' }),
      obj('t.Hollow', { kinds: ['transport'], components: [comp('container.transport')] }),
      obj('t.Cairn', { kinds: ['structure', 'defensiveWall', 'selectable'], components: [] }),
      obj('t.Hidden', { buildable: 'no', components: [comp('mysteryModule')] }),
    ],
    specialPowers: [
      { id: 't.Grab', power: 'infantryCaptureBuilding', requiredScience: null },
      { id: 't.Storm', power: 'carpetStrike', requiredScience: 't.Science_Storm' },
      { id: 't.Ping', power: 'radarVanScan', requiredScience: null },
    ],
    upgrades: [{ id: 't.Plating', cost: { money: 300 } }, { id: 't.Idle', cost: { money: 50 } }],
    sciences: [
      { id: 't.Science_Faction', prerequisites: [], purchaseCost: 0 },
      { id: 't.Science_Storm', prerequisites: ['t.Science_Faction'], purchaseCost: 1 },
    ],
    commands: [
      { id: 't.Cmd_Ping', action: 'specialPower', specialPower: 't.Ping', upgrade: null, sciences: [] },
      { id: 't.Cmd_Plating', action: 'playerUpgrade', specialPower: null, upgrade: 't.Plating', sciences: [] },
    ],
    commandSets: [{ id: 't.Set_Lantern', slots: [{ slot: 1, command: 't.Cmd_Ping' }] }],
  };
}

describe('roster index on a synthetic faction', () => {
  const index = buildRosterIndex(synthetic());
  const object = (id: string) => index.objects.find((o) => o.id === id)!;

  it('indexes only buildable objects, with mechanics read from components, kinds and hosted powers', () => {
    expect(index.objects.map((o) => o.id)).toEqual(['t.Cairn', 't.Hollow', 't.Lantern', 't.Wisp']);
    expect(object('t.Wisp').mechanics).toEqual(['component:power.ability', 'component:stealth', 'component:upgrade.armorSet', 'power:infantryCaptureBuilding']);
    expect(object('t.Wisp').powers).toEqual(['t.Grab']);
    expect(object('t.Lantern').mechanics).toEqual(['component:stealthDetector', 'power:radarVanScan']); // the power comes from its command set
    expect(object('t.Hollow').mechanics).toEqual(['component:container.transport', 'kind:transport']);
    expect(object('t.Cairn').mechanics).toEqual(['kind:defensiveWall']); // 'structure' and 'selectable' are labels, not mechanics
    expect(object('t.Wisp').cost).toBe(100);
  });

  it('links powers to their hosts and sciences, upgrades to what they change, sciences to what they unlock', () => {
    const power = (id: string) => index.powers.find((p) => p.id === id)!;
    expect(power('t.Grab')).toMatchObject({ mechanic: 'power:infantryCaptureBuilding', hostedBy: ['t.Wisp'] });
    expect(power('t.Storm')).toMatchObject({ mechanic: 'power:carpetStrike', hostedBy: [], requiredScience: 't.Science_Storm', sciences: ['t.Science_Storm'] });
    expect(index.upgrades.find((u) => u.id === 't.Plating')).toMatchObject({ mechanics: ['component:upgrade.armorSet', 'upgrade:research'], changes: ['t.Wisp'], cost: 300 });
    expect(index.upgrades.find((u) => u.id === 't.Idle')!.mechanics).toEqual([]);
    expect(index.sciences.find((s) => s.id === 't.Science_Storm')!.mechanics).toEqual(['science:power']);
    expect(index.sciences.find((s) => s.id === 't.Science_Faction')!.mechanics).toEqual(['science:prerequisite']);
  });

  it('is independent of the order the rules list things in', () => {
    const r = synthetic();
    const shuffled: RosterRules = { ...r, objects: [...r.objects].reverse(), specialPowers: [...r.specialPowers].reverse(), upgrades: [...r.upgrades].reverse(), sciences: [...r.sciences].reverse(), commands: [...r.commands].reverse() };
    expect(buildRosterIndex(shuffled)).toEqual(index);
  });
});

describe('coverage check', () => {
  const index = buildRosterIndex(synthetic());

  it('passes when every mechanic has a row, and lists every item with its mechanic or why it is not used', () => {
    const c = coverage(index);
    expect(coverageProblems(c)).toEqual([]);
    expect(c.counts).toEqual({ object: 4, power: 3, upgrade: 2, science: 2 });
    expect(c.rows.length).toBe(11);
    expect(c.rows.find((r) => r.id === 't.Idle')!.notUsed).toMatch(/^not used: /);
    expect(c.rows.find((r) => r.id === 't.Cairn')!.mechanics[0]).toMatchObject({ key: 'kind:defensiveWall', rule: { status: 'existing' } }); // the build order's walls (base/walls.ts)
    expect(c.rows.find((r) => r.id === 't.Cairn')!.notUsed).toBeNull();
  });

  it('fails on a mechanic the table has no row for, naming it and who uses it', () => {
    const rules = synthetic();
    const withNew: RosterRules = { ...rules, objects: [...rules.objects, obj('t.Novel', { components: [comp('reactiveCarapace')] })], specialPowers: [...rules.specialPowers, { id: 't.Zap', power: 'chainLightning', requiredScience: null }] };
    const problems = coverageProblems(coverage(buildRosterIndex(withNew)));
    expect(problems.length).toBe(2);
    expect(problems[0]).toContain('unknown mechanic "component:reactiveCarapace" used by t.Novel');
    expect(problems[1]).toContain('unknown mechanic "power:chainLightning" used by t.Zap');
  });

  it('does not fail on an unknown component of an object the player cannot build', () => {
    expect(coverageProblems(coverage(index))).toEqual([]); // t.Hidden carries `mysteryModule` and is buildable: 'no'
  });

  it('passes once the new mechanic is given a row', () => {
    const rules = synthetic();
    const withNew: RosterRules = { ...rules, objects: [...rules.objects, obj('t.Novel', { components: [comp('reactiveCarapace')] })] };
    const table: Record<string, MechanicRule> = { ...MECHANICS, 'component:reactiveCarapace': { status: 'planned', task: 'R5' } };
    const c = coverage(buildRosterIndex(withNew), table);
    expect(coverageProblems(c)).toEqual([]);
    expect(c.byStatus['planned']).toBeGreaterThan(0);
  });

  it('every row names a plan task, a decision or a reason', () => {
    for (const [key, rule] of Object.entries(MECHANICS)) {
      if (rule.status === 'planned') expect(['R4', 'R5', 'R6', 'R7', 'E4', 'A1', 'FI-7', 'G5'], key).toContain(rule.task);
      if (rule.status === 'skipped') expect(rule.until, key).toContain('solar.io decision 2');
      if (rule.status === 'engine') expect(rule.reason.length, key).toBeGreaterThan(5);
      if (rule.status === 'exempt') expect(rule.by, key).toBe('solar.io');
    }
    // the mechanics solar.io's decision 2 asks about are skipped, and nothing else is (the walls left the list when the AI got a rule for them)
    const skipped = Object.entries(MECHANICS).filter(([, r]) => r.status === 'skipped').map(([k]) => k).sort();
    expect(skipped).toEqual(['component:container.tunnel', 'component:demoTrap', 'kind:fsFake']);
  });
});
