// 2050 Fray, slice F13 (docs/plans/2050-generals-fray-build.md 1.6): the computer plays Fray's three generals. What the compiled plans of each general carry: the card unit's team, the
// rank 2 card every set buys first, the ambush teams that stay home, and the Raider's attackFirst (the target priorities a Sky Rats wave hunts by).
import { describe, expect, it } from 'vitest';
import type { SkirmishAiEntryV3 } from '@threat-command/packs';
import { entriesOf, toolchain } from './helpers';

const { built, models } = toolchain();
const plans = (entriesOf(built, 'skirmishAi') as unknown as SkirmishAiEntryV3[]).filter((p) => p.id === 'u2050.FactionFray');
const planOf = (general: string | undefined): SkirmishAiEntryV3 => plans.find((p) => p.general === (general === undefined ? undefined : `u2050.Upgrade_General${general}`))!;
const teamOf = (p: SkirmishAiEntryV3, name: string) => p.teams.find((t) => t.name === `u2050.FactionFray ${name}`);
const unitsOf = (p: SkirmishAiEntryV3): string[] => [...new Set(p.teams.flatMap((t) => t.units.map((u) => u.template)))].sort();
const prioritySet = (p: SkirmishAiEntryV3) => p.attackPrioritySets.find((s) => s.name === 'Base')!;
const priorityOf = (p: SkirmishAiEntryV3, template: string): number => prioritySet(p).entries.find((e) => e.template === template)?.priority ?? prioritySet(p).defaultPriority;
const gate = (p: SkirmishAiEntryV3, teamName: string) => p.scripts.find((s) => s.name === teamOf(p, teamName)!.productionCondition)!;
const hasCondition = (p: SkirmishAiEntryV3, teamName: string, kind: string, arg: string): boolean => gate(p, teamName).when.some((g) => g.some((c) => c.kind === kind && c.args[0] === arg));

describe('Fray plans per general (F13)', () => {
  it('Fray has Standard and three general plans', () => {
    expect(plans.map((p) => p.general ?? '').sort()).toEqual(['', 'u2050.Upgrade_GeneralGhostCell', 'u2050.Upgrade_GeneralSkyRats', 'u2050.Upgrade_GeneralWreckers']);
  });

  it('Wreckers: a Heap team behind the Heap card, the War Rig, a cheap early team, a small mass value with an early fallback; no Mire, no Ark', () => {
    const p = planOf('Wreckers');
    expect(hasCondition(p, 'Wave Heap', 'acquiredScience', 'u2050.Science_Unit_Heap')).toBe(true);
    expect(teamOf(p, 'Wave Heap')!.units.map((u) => [u.template, u.min, u.max])).toEqual([['u2050.Heap', 1, 2]]);
    expect(teamOf(p, 'War Rig')).toBeDefined();
    expect(teamOf(p, 'Wave Trade')).toBeDefined();
    expect(unitsOf(p)).not.toContain('u2050.Mire');
    expect(unitsOf(p)).not.toContain('u2050.Ark');
    const execute = p.scripts.find((s) => s.name === 'Wave Execute Normal')!;
    expect(execute.when.map((g) => g.map((c) => [c.kind, ...c.args.filter((a) => typeof a === 'number')]))).toEqual([
      [['flag'], ['stagedValue', 3000]], [['flag'], ['stagedOverEnemy', 90]], [['flag'], ['counter', 30]],
    ]);
    // the Heap card is the rank 2 pick of every set
    expect(p.sideInfo.skillSets.map((set) => set[0])).toEqual(Array(3).fill('u2050.Science_Card_Wreckers_R2_Heap'));
    expect(p.sideInfo.skillSets.map((set) => set[3])).toEqual(Array(3).fill('u2050.Science_Card_Wreckers_R5_ScrapDetonation'));
    // Standard and the other generals never ask for the card unit
    for (const other of [planOf(undefined), planOf('GhostCell'), planOf('SkyRats')]) expect(unitsOf(other)).not.toContain('u2050.Heap');
  });

  it('Ghost Cell: the Mirages and a Jack stay home, the army waits for a mass value; no Sling, no Magpie', () => {
    const p = planOf('GhostCell');
    for (const name of ['Mirage Line', 'Jack Guard']) {
      const t = teamOf(p, name)!;
      expect(t.genericHooks.some((h) => h.startsWith('Attack Hook')), name).toBe(false); // stayHome: no attack hook, so it never joins a wave
      expect(t.initialIdleFrames, name).toBe(0);
    }
    expect(hasCondition(p, 'Mirage Line', 'acquiredScience', 'u2050.Science_Unit_Mirage')).toBe(true);
    expect(unitsOf(p)).not.toContain('u2050.Sling');
    expect(unitsOf(p)).not.toContain('u2050.Magpie');
    const execute = p.scripts.find((s) => s.name === 'Wave Execute Normal')!;
    expect(execute.when.flat().some((c) => c.kind === 'stagedValue' && c.args.includes(8000))).toBe(true);
    // F14: the army also leaves once it holds one stolen unit; no other Fray plan has the row
    expect(execute.when.filter((g) => g.some((c) => c.kind === 'stolenUnits' && c.args.includes(1))).length).toBe(1);
    for (const other of [planOf(undefined), planOf('Wreckers'), planOf('SkyRats')]) expect(other.scripts.some((x) => x.when.flat().some((c) => c.kind === 'stolenUnits'))).toBe(false);
    expect(p.sideInfo.skillSets.map((set) => set[0])).toEqual(Array(3).fill('u2050.Science_Card_GhostCell_R2_Mirage'));
    expect(p.sideInfo.skillSets.map((s) => s[3])).toEqual(Array(3).fill('u2050.Science_Card_GhostCell_R5_Turncoat')); // rank 5 of every set
  });

  it('Sky Rats: attackFirst puts every faction\'s harvester and supply centre above the units a wave meets, and no other Fray plan does; Gnat flights of two to three and a Buzzard team', () => {
    const raider = planOf('SkyRats');
    const harvesters = models.flatMap((m) => (m.harvester === null ? [] : [m.harvester]));
    const supplies = models.flatMap((m) => (m.roles.supply === undefined ? [] : [m.roles.supply]));
    expect(harvesters.length).toBeGreaterThanOrEqual(4);
    expect(supplies.length).toBeGreaterThanOrEqual(4);
    expect(prioritySet(raider).defaultPriority).toBe(6);
    for (const t of [...harvesters, ...supplies]) expect(priorityOf(raider, t), t).toBe(12); // `raidPriority` (F14): a defender must be 600 units nearer to outrank them
    expect(priorityOf(raider, 'u2050.Cache')).toBe(12); // Fray's own Cache, since the enemy may be Fray
    for (const other of [planOf(undefined), planOf('Wreckers'), planOf('GhostCell')]) {
      for (const t of harvesters) expect(priorityOf(other, t), `${other.general ?? 'Standard'} ${t}`).toBeLessThan(7);
      for (const t of supplies) expect(priorityOf(other, t), `${other.general ?? 'Standard'} ${t}`).toBe(5); // the supply centre stays a plain structure target
    }
    expect(teamOf(raider, 'Wave Gnat')!.units.map((u) => [u.template, u.min, u.max])).toEqual([['u2050.Gnat', 2, 3]]);
    expect(hasCondition(raider, 'Wave Buzzard', 'acquiredScience', 'u2050.Science_Unit_Buzzard')).toBe(true);
    expect(raider.sideInfo.skillSets.map((set) => set[0])).toEqual(Array(3).fill('u2050.Science_Card_SkyRats_R2_Buzzard'));
    expect(raider.sideInfo.skillSets.map((set) => set[3])).toEqual(Array(3).fill('u2050.Science_Card_SkyRats_R5_LocustRun'));
    expect(unitsOf(raider)).not.toContain('u2050.Rattler');
    expect(unitsOf(raider)).not.toContain('u2050.Trojan');
  });
});
