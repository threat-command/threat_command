// FI-6c-AI slice B (docs/plans/fi-6c-ai.md): Fray's build order buys its new units, Snare Posts and Workshop upgrades, and the compiler takes a list of defences. Fixed layout: the compiled
// Fray plan is read as the AI would read it (teams, conditions, scripts); expected values are written out.
import { describe, expect, it } from 'vitest';
import type { SkirmishAiEntryV3 } from '@threat-command/packs';
import { buildPlan, loadBuildOrder, rosterIdsOf } from '../build-ai';
import { planProblems } from '../content';
import { clone, entriesOf, REPO, toolchain } from './helpers';

type Any = Record<string, any>;
const { built, lib, models } = toolchain();
const fray = models.find((m) => m.slug === 'fray')!;
const plan = (entriesOf(built, 'skirmishAi') as unknown as SkirmishAiEntryV3[]).find((p) => p.id === fray.id) as unknown as Any;
const script = (name: string): Any => plan['scripts'].find((s: Any) => s.name === name);
const team = (name: string): Any => plan['teams'].find((t: Any) => t.name === `${fray.id} ${name}`);
const units = (name: string): string[] => team(name).units.map((u: Any) => `${u.template.replace('u2050.', '')} ${u.min}-${u.max}`);
const kinds = (s: Any): string[] => s.when.flat().map((c: Any) => c.kind);
const args = (s: Any, kind: string): unknown[] => s.when.flat().find((c: Any) => c.kind === kind).args;
const upgrade = (n: string): Any => script(`Upgrade ${n}`);

describe('the Fray build order (FI-6c-AI B)', () => {
  it('compiles to a plan the validator accepts', () => {
    expect(planProblems(built)).toEqual([]);
  });

  it('Wave Bombs is Wave Razor (Razor 1-2, Tick 2-3, and the Jack 0-1: the Jack comes with the Razors, not in the first infantry); Wave Raiders keeps only Skitters', () => {
    expect(units('Wave Infantry')).toEqual(['Partisan 4-6', 'Barb 2-4']);
    expect(team('Wave Bombs')).toBeUndefined();
    expect(units('Wave Razor')).toEqual(['Razor 1-2', 'Tick 2-3', 'Jack 0-1']);
    expect(units('Wave Raiders')).toEqual(['Skitter 1-2']);
  });

  it('Salvage is one Bandit that stays home (no attack hook, not recruited); Wave Forward is one Ark after escalation 8 with a credit gate', () => {
    expect(units('Salvage')).toEqual(['Bandit 1-1']);
    expect(team('Salvage').genericHooks).toEqual([]);
    expect(team('Salvage').recruitable).toBe(false);
    expect(units('Wave Forward')).toEqual(['Ark 1-1']);
    expect(team('Wave Forward').genericHooks).toEqual(['Attack Hook']);
    const cond = script('Wave Forward Condition');
    expect(args(cond, 'counter')).toEqual(['_ESCALATION', expect.anything(), 8]);
    expect(cond.when.flat().some((c: Any) => c.kind === 'credits' && c.args[0] === 2000)).toBe(true);
  });

  it('asks for the Flak Nest as the base defence and two Snare Posts by their own template, each after escalation 4 and behind the Workshop (G: the early Snare Posts and Jacks starved the Workshop and the Nomad)', () => {
    expect(plan['sideInfo'].baseDefense).toBe('u2050.FlakNest');
    expect(script('Build Defense').then.map((a: Any) => a.kind)).toEqual(['buildDefenseFront']);
    const snare = script('Build Defense 2');
    expect(snare.oneShot).toBe(true);
    expect(snare.then).toEqual([{ kind: 'buildStructureFront', args: ['u2050.SnarePost'] }, { kind: 'buildStructureFront', args: ['u2050.SnarePost'] }]);
    expect(args(snare, 'counter')).toEqual(['_ESCALATION', expect.anything(), 4]);
    expect(kinds(snare)).toContain('builtByPlayer');
    expect(snare.when.flat().find((c: Any) => c.kind === 'builtByPlayer').args).toEqual(['u2050.Workshop']);
  });

  it('buys Tow Winch (once a Bandit stands), then Quick Hitch, then Hard Cover last, all at the Workshop', () => {
    const tow = upgrade('Tow Winch');
    expect(tow.then).toEqual([{ kind: 'buildUpgrade', args: ['u2050.Upgrade_TowWinch'] }]);
    expect(tow.when.flat().find((c: Any) => c.kind === 'hasObjectCount' && c.args[0] === 'u2050.Bandit')).toBeDefined();
    expect(upgrade('Quick Hitch').then[0].args).toEqual(['u2050.Upgrade_QuickHitch']);
    const hard = upgrade('Hard Cover');
    expect(hard.then[0].args).toEqual(['u2050.Upgrade_HardCover']);
    expect(args(hard, 'builtUpgrade')).toEqual(['u2050.Upgrade_QuickHitch']);
    const esc = (n: string): number => (args(upgrade(n), 'counter') as number[])[2]!;
    expect([esc('Tow Winch'), esc('Quick Hitch'), esc('Hard Cover')]).toEqual([8, 10, 12]);
    const cash = (n: string): number => (args(upgrade(n), 'credits') as number[])[0]!;
    expect([cash('Tow Winch'), cash('Quick Hitch'), cash('Hard Cover')]).toEqual([1500, 1800, 2000]);
  });
});

describe('the Fray build order (ai-roster D2, card B4)', () => {
  it('Wave Corrosive (the Mire) is asked for against every faction: its condition has no "the enemy has fewer than 1 Core" clause, since card B4 gave the spray an effect on machines', () => {
    const core = rosterIdsOf(models).get('core')!;
    expect(core).toHaveLength(1);
    expect(team('Wave Corrosive').productionCondition).toBe('Wave Corrosive Condition');
    const conds = script('Wave Corrosive Condition').when as Any[][];
    expect(conds.length).toBeGreaterThan(0);
    for (const group of conds) expect(group.find((x: Any) => x.kind === 'hasObjectCount' && x.args[0] === core[0])).toBeUndefined();
    expect(units('Wave Corrosive')).toEqual(['Mire 1-2']);
  });

  it('uses one Mire in place of a Rattler in the Core-gated Spindle armor wave without displacing Magpie-first or the Null Sling wave', () => {
    expect(units('Wave Armor')).toEqual(['Rattler 2-3']);
    expect(units('Wave Armor Spindle')).toEqual(['Mire 1-1', 'Rattler 1-2']);
    expect(team('Wave Armor Spindle')).toMatchObject({ priority: 7, maxInstances: 2, autoReinforce: true });
    const core = { kind: 'hasObjectCount', args: ['u2050.Core', { cmp: 'ge' }, 1, { player: 'enemy' }] };
    const groups = script('Wave Armor Spindle Condition').when as Any[][];
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) expect(group).toContainEqual(core);
    expect(team('Wave Scrap').priority).toBe(8);
    expect(team('Wave Scrap Spindle').priority).toBe(8);
    expect(units('Wave Slinger ND')).toEqual(['Sling 1-2']);
    expect(team('Wave Slinger ND')).toMatchObject({ priority: 9, maxInstances: 3 });
  });
});

describe('the Fray detector teams (ai-roster D2)', () => {
  const stealthers = ['wraith', 'needle', 'kite', 'shade', 'cipher', 'splicer', 'vesper', 'hark', 'mite', 'jack', 'nomad', 'wire', 'flak-nest'];
  it('a Snoop (with a Rattler) for the army and a Snoop for home, each asked for only while the enemy fields some stealth carrier (one alternative per carrier)', () => {
    expect(units('Wave Detector')).toEqual(['Rattler 1-1', 'Snoop 1-1']); // the Snoop marches with a fighter, as Argent's Mender does
    expect(units('Home Detector')).toEqual(['Snoop 1-1']);
    for (const name of ['Wave Detector', 'Home Detector']) {
      const groups = script(`${name} Condition`).when as Any[][];
      expect(groups).toHaveLength(stealthers.length);
      const ids = groups.map((g) => g.find((c: Any) => c.kind === 'hasObjectCount' && c.args[3]?.player === 'enemy').args[0]).sort();
      expect(ids).toEqual(stealthers.map((s) => rosterIdsOf(models).get(s)![0]).sort());
      for (const g of groups) expect(g.map((c: Any) => c.kind)).toContain('flag'); // every alternative still waits for the wave
    }
    expect(team('Wave Detector').genericHooks).toEqual(['Attack Hook']);
    expect(team('Home Detector').genericHooks).toEqual([]);
  });

  it('the compiler refuses an empty list of alternatives', () => {
    const o = clone(loadBuildOrder(REPO, 'fray')) as Any;
    o['teams'].find((t: Any) => t.name === 'Wave Detector').requiresEnemyAny = [];
    expect(() => buildPlan(fray, o as never, lib, [], [], [], [], rosterIdsOf(models))).toThrow(/requiresEnemyAny lists no alternative/);
  });
});

describe('the Fray Hailstorm and Wires (ai-roster D2)', () => {
  const holds = (name: string): boolean => (script(`${name} Condition`).when as Any[][]).some((g) => g.some((c: Any) => c.kind === 'credits' && c.args[0] === 4300));
  it('the Hailstorm waits for escalation 42 and 4,300 in the bank, which the bank only reaches because the cheap teams save for it', () => {
    expect(script('Build Hailstorm').when.flat().filter((c: Any) => c.kind === 'counter' || c.kind === 'credits').map((c: Any) => [c.kind, ...c.args])).toEqual([['counter', '_ESCALATION', { cmp: 'ge' }, 42], ['credits', 4300, { cmp: 'le' }]]);
    for (const n of ['Wave Infantry', 'Wave Raiders', 'Wave Corrosive', 'Wave Razor', 'Wave Mob', 'Salvage', 'Wave Forward', 'Wave Slinger', 'Wave Scrap']) expect(holds(n), n).toBe(true);
  });

  it('the army that must not starve does not save for it: Armor, Anti-Air, the Hero and the detectors', () => {
    for (const n of ['Wave Armor', 'Wave Anti-Air', 'Wave Hero', 'Wave Detector', 'Home Detector']) expect(holds(n), n).toBe(false);
  });

  it('two Wires stay home with a loss budget of 3 (the Null Directive Tappers pattern)', () => {
    expect(units('Tappers')).toEqual(['Wire 2-2']);
    expect(team('Tappers').genericHooks).toEqual([]);
    expect(team('Tappers').onUnitDestroyed).toBe('Lost Tappers');
    expect(script('Tappers Condition').when.flat().find((c: Any) => c.kind === 'counter' && c.args[0] === '_LOST_TAPPERS').args).toEqual(['_LOST_TAPPERS', { cmp: 'lt' }, 3]);
  });
});

describe('the Fray scrap kits (ai-roster D2)', () => {
  const lists = (plan['objectLists'] as Any[]).filter((l) => /^Kit/.test(l.name)).map((l) => `${l.name}: ${l.templates.map((t: string) => t.replace('u2050.', '')).join(' ')}`);
  it('writes each vehicle\'s kits in order as object lists, and the anti-air kit as an answer to aircraft', () => {
    // kit index 0 of each vehicle first (the Magpie and the War Rig take the Plow, the Hail and the Rattler the Weld Rig), then index 1 (the War Rig's Flak Pod, the Magpie's Weld Rig)
    expect(lists.slice(0, 4)).toEqual([
      'Kit 0 u2050.Upgrade_Plow: Magpie WarRig',
      'Kit 0 u2050.Upgrade_WeldRig: Hail Rattler',
      'Kit 1 u2050.Upgrade_FlakPod: WarRig',
      'Kit 1 u2050.Upgrade_WeldRig: Magpie',
    ]);
    expect(lists[4]).toMatch(/^KitAnswer u2050\.Upgrade_FlakPod: Bison /);
    expect(lists).toHaveLength(5);
  });

  it('refuses a kit that is not an upgrade of the faction, an answer that names no enemy and a unit that is not an entry', () => {
    const edit = (f: (o: Any) => void): (() => unknown) => () => { const o = clone(loadBuildOrder(REPO, 'fray')) as Any; f(o); return buildPlan(fray, o as never, lib, [], [], [], [], rosterIdsOf(models)); };
    expect(edit((o) => { o['kits'].defaults[0].kits.push('Moon Kit'); })).toThrow(/"Moon Kit" is not an upgrade/);
    expect(edit((o) => { o['kits'].answers[0] = { kit: 'Flak Pod' }; })).toThrow(/names no enemy/);
    expect(edit((o) => { o['kits'].defaults[0].unit = 'nobody'; })).toThrow(/"nobody" is not an entry/);
  });
});

describe('the Fray promotion sets (ai-roster D2)', () => {
  const sciences = entriesOf(built, 'sciences') as unknown as { id: string; prerequisites: string[]; excludes?: string[]; grantable: boolean }[];
  const cards = sciences.filter((s) => s.grantable && s.prerequisites.includes('u2050.Science_Fray'));
  const sets = (plan['sideInfo'] as Any)['skillSets'] as string[][];

  it('is three sets: one chain of a card for each rank 2 to 5 (F12: the Standard ladder\'s twelve cards; the generals\' overlays name their own)', () => {
    expect(sets).toEqual([
      ['u2050.Science_Card_Standard_R2_ScrapRain', 'u2050.Science_Card_Standard_R3_BoltOn', 'u2050.Science_Card_Standard_R4_WeldedPlating', 'u2050.Science_Card_Standard_R5_FrayFieldCommand'],
      ['u2050.Science_Card_Standard_R2_GhostArmy', 'u2050.Science_Card_Standard_R3_CheapKits', 'u2050.Science_Card_Standard_R4_FrayLongBarrels', 'u2050.Science_Card_Standard_R5_HairTrigger'],
      ['u2050.Science_Card_Standard_R2_SalvageCrews', 'u2050.Science_Card_Standard_R3_FraySeasonedCrews', 'u2050.Science_Card_Standard_R4_QuickBuilds', 'u2050.Science_Card_Standard_R5_ScrapKings'],
    ]);
  });

  it('every Fray Standard card a player can buy is in some set (twelve cards, three in each of ranks 2 to 5)', () => {
    const standard = cards.filter((c) => c.id.startsWith('u2050.Science_Card_Standard_'));
    expect(standard.length).toBe(12);
    const inSome = new Set(sets.flat());
    for (const c of standard) expect(inSome.has(c.id), c.id).toBe(true);
  });

  it('each set is one a player could hold: no card with its rival, and each prerequisite is a rank or an earlier card of the set', () => {
    const byId = new Map(sciences.map((s) => [s.id, s]));
    for (const set of sets) {
      expect(set.length).toBeGreaterThan(0);
      set.forEach((id, i) => {
        const c = byId.get(id)!;
        expect(c, id).toBeDefined();
        for (const x of c.excludes ?? []) expect(set.includes(x), `${id} excludes ${x}`).toBe(false);
        for (const p of c.prerequisites) expect(/Science_(Rank\d|Fray)$/.test(p) || set.slice(0, i).includes(p), `${id} needs ${p}`).toBe(true);
      });
    }
  });
});

describe('the compiler: a defence list (FI-6c-AI B)', () => {
  const order = loadBuildOrder(REPO, 'fray');
  const compiled = (edit: (o: Any) => void): Any => { const o = clone(order) as Any; edit(o); return buildPlan(fray, o as never, lib, [], [], [], [], rosterIdsOf(models)) as unknown as Any; };

  it('a single defence object still compiles to one Build Defense script, as it did before', () => {
    const p = compiled((o) => { o['defense'] = o['defense'][0]; });
    const names = p['scripts'].map((s: Any) => s.name).filter((n: string) => n.startsWith('Build Defense'));
    expect(names).toEqual(['Build Defense']);
    expect(p['sideInfo'].baseDefense).toBe('u2050.FlakNest');
  });

  it('a list writes one script per entry, and `count` repeats the placement', () => {
    const p = compiled((o) => { o['defense'][0].count = 3; });
    const names = p['scripts'].map((s: Any) => s.name).filter((n: string) => n.startsWith('Build Defense'));
    expect(names).toEqual(['Build Defense', 'Build Defense 2']);
    expect(p['scripts'].find((s: Any) => s.name === 'Build Defense').then).toHaveLength(3);
  });
});
