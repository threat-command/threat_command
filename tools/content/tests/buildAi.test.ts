// WP-4B: a skirmish AI plan per faction from the roster and a build-order file, and the plan validator that stands between a plan and a game that silently does nothing.
import { describe, expect, it } from 'vitest';
import { validateSkirmishPlans } from '@threat-command/packs';
import type { SkirmishAiEntryV3 } from '@threat-command/packs';
import { aiVocabulary } from '@threat-command/sim';
import { buildPlan, BuildOrderError, loadBuildOrder, rosterIdsOf, type BuildOrderDefense } from '../build-ai';
import { buildRules } from '../build-rules';
import { planProblems } from '../content';
import { clone, entriesOf, REPO, toolchain } from './helpers';

describe('the AI plans', () => {
  const { built, lib, models } = toolchain();
  const plans = entriesOf(built, 'skirmishAi') as unknown as SkirmishAiEntryV3[];

  it('exist for Argent, Kiln, Fray and Null Directive, one per faction, and pass the plan validator against the ruleset, its roster and the palette\'s path labels', () => {
    // Argent has its Standard plan and one per general (A1a: Skyward; A1b: Hardlight; A1c: Netrunner), each of the general's own player upgrade; Kiln's three (K12) are placeholders of Standard's plan minus what each gives up, until K15; Fray's three (F11) likewise
    expect(plans.map((p) => [p.id, p.general ?? null])).toEqual([['u2050.FactionArgent', null], ['u2050.FactionArgent', 'u2050.Upgrade_GeneralHardlight'], ['u2050.FactionArgent', 'u2050.Upgrade_GeneralNetrunner'], ['u2050.FactionArgent', 'u2050.Upgrade_GeneralSkyward'], ['u2050.FactionFray', null], ['u2050.FactionFray', 'u2050.Upgrade_GeneralGhostCell'], ['u2050.FactionFray', 'u2050.Upgrade_GeneralSkyRats'], ['u2050.FactionFray', 'u2050.Upgrade_GeneralWreckers'], ['u2050.FactionKiln', null], ['u2050.FactionKiln', 'u2050.Upgrade_GeneralFirestorm'], ['u2050.FactionKiln', 'u2050.Upgrade_GeneralHost'], ['u2050.FactionKiln', 'u2050.Upgrade_GeneralIronclad'], ['u2050.FactionNullDirective', null], ['u2050.FactionNullDirective', 'u2050.Upgrade_GeneralColossus'], ['u2050.FactionNullDirective', 'u2050.Upgrade_GeneralGrid'], ['u2050.FactionNullDirective', 'u2050.Upgrade_GeneralSwarm']]);
    expect(planProblems(built)).toEqual([]);
  });

  it('begin with the headquarters, name only what the faction has, and send their waves down the palette\'s Center path', () => {
    for (const p of plans) {
      const f = models.find((m) => m.id === p.id)!;
      expect(p.buildList[0]!.template).toBe(f.roles.hq);
      for (const b of p.buildList) expect(f.entries.some((e) => e.id === b.template), b.template).toBe(true);
      for (const t of p.teams) for (const u of t.units) expect(f.entries.some((e) => e.id === u.template && (e.kind === 'unit' || e.kind === 'support')), u.template).toBe(true);
      const path = p.scripts.find((s) => s.name === 'Attack Sequence')!;
      expect(path.then.map((a) => a.kind)).toEqual(['teamMoveToApproachPath', 'teamFollowPath', 'teamApplyAttackPrioritySet', 'teamHunt']);
      expect(path.then[0]!.args).toContain('Center');
      expect(p.sideInfo.baseDefense).toBe(f.baseDefense);
    }
  });

  it('carry the abilities doctrine block of their build order (FI-5g), and the compiler writes the features it is given', () => {
    expect(plans).toHaveLength(16);
    // FI-7 close-out: all four build orders turn the `powers` doctrine on (`purchases` stays off: the cards come from the build order's `sciences`)
    // ai-roster D2: the Kiln also turns `support` on (its Hive loads the infantry of its team, the Blockhouse is garrisoned, the Hark follows the wave)
    for (const p of plans) expect((p as unknown as SkirmishAiEntryV3).doctrine, p.id).toEqual({ features: p.id === 'u2050.FactionKiln' ? ['abilities', 'powers', 'support'] : ['abilities', 'powers'] });
    const f = models[0]!;
    const plan = buildPlan(f, loadBuildOrder(REPO, f.slug), lib, [], [], ['ledger', 'support'], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    expect(plan.doctrine).toEqual({ features: ['ledger', 'support'] });
  });

  it('every kind of condition and action in a plan is one the AI interprets', () => {
    const v = aiVocabulary();
    const kinds = new Set(plans.flatMap((p) => p.scripts.flatMap((s) => [...s.when.flat().map((c) => `c:${c.kind}`), ...s.then.map((a) => `a:${a.kind}`), ...s.otherwise.map((a) => `a:${a.kind}`)])));
    expect(kinds.size).toBeGreaterThan(10);
    for (const k of kinds) expect((k.startsWith('c:') ? v.conditions : v.actions).includes(k.slice(2)), k).toBe(true);
  });

  it('the massed push (FI-8 B3): a build order with `mass` raises the launch flag only on a massed army, one without it every launch period', () => {
    const launchWhen = (p: SkirmishAiEntryV3) => p.scripts.find((s) => s.name === 'Wave Execute Normal')!.when.map((g) => g.map((c) => c.kind));
    const byId = (id: string) => plans.find((p) => p.id === id)!;
    // Kiln and Null Directive also fall back to a launch at escalation 120 (FI-8 C4s), so their mass has a third group
    expect(launchWhen(byId('u2050.FactionKiln'))).toEqual([['flag', 'stagedValue'], ['flag', 'stagedOverEnemy'], ['flag', 'counter']]);
    expect(launchWhen(byId('u2050.FactionNullDirective'))).toEqual([['flag', 'stagedValue'], ['flag', 'stagedOverEnemy'], ['flag', 'counter']]);
    expect(launchWhen(byId('u2050.FactionArgent'))).toEqual([['flag']]);
    expect(launchWhen(byId('u2050.FactionFray'))).toEqual([['flag']]);
    const f = models.find((m) => m.id === 'u2050.FactionKiln')!;
    const order = clone(loadBuildOrder(REPO, f.slug));
    order.mass = { value: 4000, fallbackAfter: 90 };
    const plan = buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    const when = plan.scripts.find((s) => s.name === 'Wave Execute Normal')!.when;
    expect(when.map((g) => g.map((c) => c.kind))).toEqual([['flag', 'stagedValue'], ['flag', 'counter']]);
    expect(when[0]![1]!.args).toContainEqual(4000);
    expect(when[1]![1]!.args).toContainEqual(90);
  });

  it('`mass.needs` adds an object count of the listed units to every launch group, fallback included, and makes the list; no shipped plan uses it (N11)', () => {
    const f = models.find((m) => m.id === 'u2050.FactionNullDirective')!;
    const order = clone(loadBuildOrder(REPO, f.slug));
    order.mass = { value: 4000, enemyPercent: 120, fallbackAfter: 90, needs: { slugs: ['decree', 'writ'], atLeast: 2 } };
    const plan = buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    const groups = plan.scripts.find((s) => s.name === 'Wave Execute Normal')!.when;
    expect(groups.map((g) => g.map((c) => c.kind))).toEqual([['flag', 'stagedValue', 'hasObjectCount'], ['flag', 'stagedOverEnemy', 'hasObjectCount'], ['flag', 'counter', 'hasObjectCount']]);
    for (const g of groups) expect(g[2]!.args).toEqual(['MassNeeds', { cmp: 'ge' }, 2]);
    expect(plan.objectLists.find((l) => l.name === 'MassNeeds')!.templates).toEqual(['u2050.Decree', 'u2050.Writ']);
    for (const p of plans) expect(p.objectLists.some((l) => l.name === 'MassNeeds')).toBe(false);
  });

  it('rearmAfterEscalation adds the global script that arms sent, settled wave teams again from that level and leaves every team hook alone; without it no script (ai-roster close)', () => {
    const f = models.find((m) => m.id === 'u2050.FactionKiln')!;
    const order = clone(loadBuildOrder(REPO, f.slug));
    const hooksOf = (p: SkirmishAiEntryV3) => (p as unknown as { teams: { name: string; genericHooks: string[] }[] }).teams.map((t) => [t.name, t.genericHooks]);
    const without = clone(order);
    delete without.rearmAfterEscalation;
    const off = buildPlan(f, without, lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    expect(off.scripts.some((s) => s.name === 'Rearm Waves')).toBe(false);
    order.rearmAfterEscalation = 77;
    const on = buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    expect(hooksOf(on)).toEqual(hooksOf(off)); // a second armed hook would count every sent team as staged and move the massed push
    const rearm = on.scripts.find((s) => s.name === 'Rearm Waves')!;
    expect(rearm.subroutine).toBe(false);
    expect(rearm.when[0]![0]!.args).toContainEqual(77);
    expect(rearm.then.map((x) => x.kind)).toEqual(['skirmishRearmWave']);
    // every shipped build order sets it
    expect(plans.filter((p) => p.scripts.some((s) => s.name === 'Rearm Waves'))).toHaveLength(plans.length);
  });

  it('a step with `stockBelow` opens at the escalation level or when the stock in reach runs low, whichever comes first; a step without it is unchanged (X0)', () => {
    const f = models.find((m) => m.id === 'u2050.FactionArgent')!;
    const order = clone(loadBuildOrder(REPO, f.slug));
    const kindsOf = (p: SkirmishAiEntryV3, name: string) => p.scripts.find((s) => s.name === name)!.when.map((g) => g.map((c) => c.kind));
    const step = order.steps.find((s) => s.afterEscalation !== undefined && s.creditsAtLeast !== undefined)!;
    const base = buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    const before = kindsOf(base, step.name);
    expect(before).toHaveLength(1);
    step.stockBelow = 20000;
    const plan = buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    const when = plan.scripts.find((s) => s.name === step.name)!.when;
    expect(when).toHaveLength(2);
    expect(when[0]!.map((c) => c.kind)).toEqual(before[0]);
    expect(when[1]!.map((c) => c.kind)).toEqual(before[0]!.map((k) => (k === 'counter' ? 'supplyStock' : k)));
    expect(when[1]!.find((c) => c.kind === 'supplyStock')!.args).toContainEqual(20000);
    // the rest of the plan does not move
    expect(plan.scripts.filter((s) => s.name !== step.name)).toEqual(base.scripts.filter((s) => s.name !== step.name));
  });

  it('an upgrade with `stockBelow` opens at the escalation level or when the stock in reach runs low, with every other condition in both groups; Kiln buys Overdrive that way (track C)', () => {
    const f = models.find((m) => m.id === 'u2050.FactionKiln')!;
    const order = clone(loadBuildOrder(REPO, f.slug));
    const kindsOf = (p: SkirmishAiEntryV3, name: string) => p.scripts.find((s) => s.name === name)!.when.map((g) => g.map((c) => c.kind));
    const shipped = buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    expect(kindsOf(shipped, 'Upgrade Overdrive')).toEqual([['builtByPlayer', 'credits', 'counter'], ['builtByPlayer', 'credits', 'supplyStock']]);
    const shippedWhen = shipped.scripts.find((s) => s.name === 'Upgrade Overdrive')!.when;
    expect(shippedWhen[0]![2]!.args).toContainEqual(54);
    expect(shippedWhen[1]![2]!.args).toContainEqual(20000);
    // an upgrade without it is one group, as before
    expect(kindsOf(shipped, 'Upgrade Rail Rotors')).toEqual([['builtByPlayer', 'credits', 'counter']]);
    // with only a stock gate the escalation group is left out
    const only = order.upgrades!.find((u) => u.name === 'Overdrive')!;
    delete only.afterEscalation;
    for (const t of order.teams ?? []) delete t.savesFor; // a team that saves for the upgrade needs its escalation level
    const plan = buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    expect(kindsOf(plan, 'Upgrade Overdrive')).toEqual([['builtByPlayer', 'credits', 'supplyStock']]);
  });

  it('a team that saves for a team with `requiresUpgrade` or `lossBudget` may also stop saving: the player does not own the upgrade, or the team\'s losses have used its budget (a War Rig copy of Fray\'s order)', () => {
    const f = models.find((m) => m.slug === 'fray')!;
    const order = clone(loadBuildOrder(REPO, f.slug));
    // F11: the War Rig is the Wreckers general's now, so Standard's order has no War Rig team and no mode gate; the test builds the old shape (a team with both a mode gate and a budget, that another team saves for) on a copy of it
    order.teams.push({ name: 'War Rig', units: [{ slug: 'war-rig', min: 1, max: 1 }], priority: 9, maxInstances: 1, wave: 'any', requires: 'chop-shop', requiresUpgrade: 'Mode Aggressive', afterEscalation: 18, creditsAtLeast: 1400, lossBudget: 3 } as (typeof order.teams)[number]);
    const scrapTeam = order.teams.find((t) => t.name === 'Wave Scrap')!;
    scrapTeam.savesFor = [...(Array.isArray(scrapTeam.savesFor) ? scrapTeam.savesFor : scrapTeam.savesFor === undefined ? [] : [scrapTeam.savesFor]), 'War Rig'];
    const shape = (p: SkirmishAiEntryV3, team: string): string[] => {
      // the options for saving for the War Rig: the conditions of a group that no other saved-for thing contributes, read as "kind arg0 arg1 arg2"
      const groups = p.scripts.find((s) => s.name === `${team} Condition`)!.when;
      return [...new Set(groups.flatMap((g) => g.filter((c) => (c.kind === 'flag' && c.args[0] === '_OWNS_MODE_AGGRESSIVE') || (c.kind === 'counter' && c.args[0] === '_LOST_WAR_RIG')).map((c) => JSON.stringify([c.kind, ...c.args]))))].sort();
    };
    const plan = buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    expect(order.teams.find((t) => t.name === 'War Rig')).toMatchObject({ requiresUpgrade: 'Mode Aggressive', lossBudget: 3 });
    expect(order.teams.find((t) => t.name === 'Wave Scrap')!.savesFor).toContain('War Rig');
    // a Wave Scrap group per option; the two new options are in them (the flag reads false, the counter has reached 3)
    expect(shape(plan, 'Wave Scrap')).toEqual([JSON.stringify(['counter', '_LOST_WAR_RIG', { cmp: 'ge' }, 3]), JSON.stringify(['flag', '_OWNS_MODE_AGGRESSIVE', false])].sort());
    // the flag is raised once, by a one-shot script that waits for the upgrade
    const marks = plan.scripts.filter((s) => s.name === 'Mark Mode Aggressive');
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ oneShot: true });
    expect(marks[0]!.when).toEqual([[{ kind: 'builtUpgrade', args: ['u2050.Upgrade_ModeAggressive'] }]]);
    expect(marks[0]!.then).toEqual([{ kind: 'setFlag', args: ['_OWNS_MODE_AGGRESSIVE', true] }]);
    // each field on its own: without the loss budget only the flag option is added, without the upgrade only the counter option (and no mark script)
    const noBudget = clone(order);
    delete noBudget.teams.find((t) => t.name === 'War Rig')!.lossBudget;
    const a = buildPlan(f, noBudget, lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    expect(shape(a, 'Wave Scrap')).toEqual([JSON.stringify(['flag', '_OWNS_MODE_AGGRESSIVE', false])]);
    const noUpgrade = clone(order);
    delete noUpgrade.teams.find((t) => t.name === 'War Rig')!.requiresUpgrade;
    const b = buildPlan(f, noUpgrade, lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    expect(shape(b, 'Wave Scrap')).toEqual([JSON.stringify(['counter', '_LOST_WAR_RIG', { cmp: 'ge' }, 3])]);
    expect(b.scripts.some((s) => s.name === 'Mark Mode Aggressive')).toBe(false);
  });

  it('an upgrade with `requiresEnemyAny` repeats each gate group once per alternative with the enemy count added, and an empty list or an unknown slug is refused (ai-roster upgrades)', () => {
    const f = models.find((m) => m.slug === 'fray')!;
    const order = clone(loadBuildOrder(REPO, f.slug));
    const whenOf = (p: SkirmishAiEntryV3, name: string) => p.scripts.find((s) => s.name === name)!.when;
    const plan = buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    // Argent's Seer Lenses: one gate group (escalation) x nine enemy units that hide
    const argent = models.find((m) => m.slug === 'argent')!;
    const argentPlan = buildPlan(argent, loadBuildOrder(REPO, 'argent'), lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    const lenses = whenOf(argentPlan, 'Upgrade Seer Lenses');
    expect(lenses).toHaveLength(9);
    for (const g of lenses) expect(g.map((c) => c.kind)).toEqual(['builtByPlayer', 'credits', 'counter', 'builtUpgrade', 'hasObjectCount', 'hasObjectCount']);
    expect(lenses.map((g) => g[5]!.args)).toEqual(['u2050.Wire', 'u2050.SnarePost', 'u2050.Jack', 'u2050.Nomad', 'u2050.Splicer', 'u2050.Vesper', 'u2050.Hark', 'u2050.Static', 'u2050.Mite'].map((id) => [id, { cmp: 'ge' }, 1, { player: 'enemy' }]));
    // an upgrade without it is one group and no enemy count
    expect(whenOf(plan, 'Upgrade Tow Winch').map((g) => g.map((c) => c.kind))).toEqual([['builtByPlayer', 'credits', 'counter', 'hasObjectCount']]);
    // with a stock gate as well: two gate groups x two alternatives
    const scrambler = order.upgrades!.find((u) => u.name === 'Scrambler I')!;
    scrambler.stockBelow = 20000;
    scrambler.requiresEnemyAny = [{ slug: 'core', atLeast: 1 }, { slug: 'cipher', atLeast: 1 }];
    const two = whenOf(buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3, 'Upgrade Scrambler I');
    expect(two.map((g) => g.map((c) => c.kind).join(','))).toEqual([
      'builtByPlayer,credits,counter,builtUpgrade,hasObjectCount', 'builtByPlayer,credits,counter,builtUpgrade,hasObjectCount',
      'builtByPlayer,credits,supplyStock,builtUpgrade,hasObjectCount', 'builtByPlayer,credits,supplyStock,builtUpgrade,hasObjectCount',
    ]);
    scrambler.requiresEnemyAny = [];
    expect(() => buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models))).toThrow(/upgrade "Scrambler I": requiresEnemyAny lists no alternative/);
    scrambler.requiresEnemyAny = [{ slug: 'no-such-unit', atLeast: 1 }];
    expect(() => buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models))).toThrow(/upgrade "Scrambler I" requiresEnemyAny: "no-such-unit" is not an entry of any faction document/);
  });

  it('a launched wave hunts by an attack priority set that puts the headquarters and supply centre first, production next, power structures last, and the units and defences it meets above them all (FI-8 B3b)', () => {
    for (const p of plans) {
      const set = p.attackPrioritySets.find((s) => s.name === 'Base')!;
      const at = (t: string): number => set.entries.find((e) => e.template === t)?.priority ?? set.defaultPriority;
      expect(set.defaultPriority, p.id).toBe(6);
      // every faction's roles, since the enemy is any of them
      expect(at('u2050.Core')).toBe(5);
      // Firestorm's Raider (`attackFirst`: harvester, supply) ranks the enemy's supply centres and harvesters at 7, above the units' 6
      const raid = p.general === 'u2050.Upgrade_GeneralFirestorm' || p.general === 'u2050.Upgrade_GeneralSkyRats'; // F9/F11: the Sky Rats' Raider burns harvesters and supply centres first too
      const first = p.general === 'u2050.Upgrade_GeneralSkyRats' ? 12 : 7; // `raidPriority`: the Sky Rats' Gnats must pass a defender 600 units nearer (F14); Firestorm keeps the default 7
      expect(at('u2050.Intake')).toBe(raid ? first : 5);
      expect(at('u2050.Hideout')).toBe(5);
      expect(at('u2050.Ferry')).toBe(raid ? first : 6);
      expect(at('u2050.Hauler')).toBe(raid ? first : 6);
      expect(at('u2050.Fabricator')).toBe(4);
      expect(at('u2050.Reactor')).toBe(1);
      expect(at('u2050.Stalker')).toBe(6);
      const seq = p.scripts.find((s) => s.name === 'Attack Sequence')!.then.map((a) => a.kind);
      expect(seq.indexOf('teamApplyAttackPrioritySet')).toBe(seq.indexOf('teamHunt') - 1);
    }
    // without targets no set is applied and the hunt is Zero Hour's nearest-enemy hunt
    const f = models[0]!;
    const bare = buildPlan(f, loadBuildOrder(REPO, f.slug), lib, [], [], [], [], rosterIdsOf(models)) as unknown as SkirmishAiEntryV3;
    expect(bare.scripts.find((s) => s.name === 'Attack Sequence')!.then.map((a) => a.kind)).toEqual(['teamMoveToApproachPath', 'teamFollowPath', 'teamHunt']);
  });

  it('a team with a loss budget counts its dead and is asked for only under the budget (FI-8 B3c)', () => {
    // the teams with a budget, by faction: the Null Directive's, Argent's and Fray's Tappers (two hackers each), Argent's Kite Picket and Forward Relay, the Wreckers' War Rig and the Kiln's Splicers (two hackers and a budget of two; capped so a team that dies at the front is not rebuilt without end)
    const budgets: Record<string, Record<string, number>> = { 'u2050.FactionNullDirective': { Tappers: 3 }, 'u2050.FactionArgent': { 'Forward Relay': 2, 'Kite Picket': 4, Tappers: 3 }, 'u2050.FactionFray': { Tappers: 3 }, 'u2050.FactionKiln': { Splicers: 2 } };
    // Kiln's generals: Ironclad's Crucible Line (a budget of four) and Firestorm's Cinder Raid (six) join the Splicers they share with Standard
    const kilnGeneralBudgets: Record<string, Record<string, number>> = { 'u2050.Upgrade_GeneralIronclad': { Splicers: 2, 'Crucible Line': 4 }, 'u2050.Upgrade_GeneralFirestorm': { Splicers: 2, 'Cinder Raid': 6 } };
    // Argent's generals: the Standard plan has no Forward Relay (it is the Netrunner's, in a team of its own with a budget of three since 067a8e975), the Raider has the Stratos Link and the Talon Raid (a budget of six since 626d1dbca)
    const generalBudgets: Record<string, Record<string, number>> = { 'u2050.Upgrade_GeneralSkyward': { 'Stratos Picket': 2, Tappers: 3, 'Stratos Link': 2, 'Talon Raid': 3, 'Point Defence': 4 }, 'u2050.Upgrade_GeneralHardlight': { 'Canopy Escort': 3, 'Canopy Guard': 3, 'Kite Picket': 4, Tappers: 3, 'Point Defence': 4 }, 'u2050.Upgrade_GeneralNetrunner': { 'Forward Relay': 3, 'Rookery Wing': 3, 'Kite Picket': 4, Tappers: 3, 'Point Defence': 4 }, 'u2050.Upgrade_GeneralWreckers': { Tappers: 3, 'War Rig': 3 }, 'u2050.Upgrade_GeneralGhostCell': { Tappers: 3, 'Mirage Line': 4, 'Jack Guard': 3 }, 'u2050.Upgrade_GeneralSkyRats': { Tappers: 3 }, 'u2050.Upgrade_GeneralSwarm': { Tappers: 3, 'Wave Batch': 3 } };
    // every Argent plan also has the Point Defence Lumen (card B2: one Lumen for shells and rockets against a side that does not fly; a budget of four so it is not fed to the enemy for ever)
    budgets['u2050.FactionArgent'] = { 'Kite Picket': 4, Tappers: 3, 'Point Defence': 4 };
    for (const p of plans) {
      const expected = (p.general === undefined ? undefined : generalBudgets[p.general] ?? kilnGeneralBudgets[p.general]) ?? budgets[p.id] ?? {};
      const withBudget = p.teams.filter((t) => t.onUnitDestroyed !== null && t.onUnitDestroyed !== undefined);
      expect(withBudget.map((t) => t.name).sort(), p.id).toEqual(Object.keys(expected).map((n) => `${p.id} ${n}`).sort());
      for (const [teamName, budget] of Object.entries(expected)) {
        const counter = `_LOST_${teamName.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
        const lost = p.scripts.find((s) => s.name === `Lost ${teamName}`)!;
        expect(lost.then.map((a) => [a.kind, ...a.args])).toEqual([['incrementCounter', counter, 1]]);
        // the sibling script the doctrine's flush reads before it buys a hacker for this team: it holds while the budget is not spent
        const room = p.scripts.find((s) => s.name === `Budget ${teamName}`)!;
        expect(room.when.map((g) => g.map((c) => [c.kind, ...c.args])), `${p.id} ${teamName}`).toEqual([[['counter', counter, { cmp: 'lt' }, budget]]]);
        expect(room.then).toEqual([]);
        const team = withBudget.find((t) => t.name === `${p.id} ${teamName}`)!;
        const gate = p.scripts.find((s) => s.name === team.productionCondition)!;
        expect(gate.when.every((g) => g.some((c) => c.kind === 'counter' && c.args.includes(counter) && c.args.includes(budget))), `${p.id} ${teamName}`).toBe(true);
      }
    }
  });

  it('a build order that names an entry the faction does not have is refused, naming the faction, the step and the slug', () => {
    const order = clone(loadBuildOrder(REPO, 'argent'));
    order.steps[2]!.slug = 'barracks';
    expect(() => buildPlan(models.find((m) => m.slug === 'argent')!, order, lib)).toThrow(new BuildOrderError('argent build order, step "Build Infantry Production": "barracks" is not an entry of docs/skins/2050/argent.json'));
  });

  it('a build order that does not start with the headquarters is refused', () => {
    const order = clone(loadBuildOrder(REPO, 'kiln'));
    order.buildList.reverse();
    expect(() => buildPlan(models.find((m) => m.slug === 'kiln')!, order, lib)).toThrow(/first build-list entry must be the headquarters/);
  });

  it('an enemy-count condition (FI-8 C4l2, round 2): Fray plays its Null Directive build only while the enemy has a Core, and the Null Directive skips Augers against a Kiln Command Bunker', () => {
    const fray = plans.find((p) => p.id === 'u2050.FactionFray')!;
    const nd = plans.find((p) => p.id === 'u2050.FactionNullDirective')!;
    const gate = (plan: (typeof plans)[number], team: string) => plan.scripts.find((s) => s.name === plan.teams.find((t) => t.name === team)!.productionCondition)!.when;
    const enemy = (id: string, cmpName: string) => ({ kind: 'hasObjectCount', args: [id, { cmp: cmpName }, 1, { player: 'enemy' }] });
    for (const g of gate(fray, 'u2050.FactionFray Wave Infantry')) expect(g).toContainEqual(enemy('u2050.Core', 'lt'));
    for (const team of ['Wave Armor Spindle', 'Wave Scrap Spindle', 'Wave Slinger ND']) for (const g of gate(fray, `u2050.FactionFray ${team}`)) expect(g).toContainEqual(enemy('u2050.Core', 'ge'));
    expect(fray.teams.find((t) => t.name === 'u2050.FactionFray Wave Slinger ND')!.maxInstances).toBe(3);
    for (const g of gate(nd, 'u2050.FactionNullDirective Wave Breakers')) expect(g).toContainEqual(enemy('u2050.CommandBunker', 'lt'));
    // the base Rattler, Magpie and Slinger teams are unchanged (no enemy condition), and no Argent or Kiln team names an enemy HQ (their firewall upgrades do: they are bought against the Null Directive only)
    // one exception: Standard Argent's Wave Sniper stays home against a Core (generals balance, 2026-12-25); Hardlight's runs only against the Fray
    for (const team of ['Wave Armor', 'Wave Scrap', 'Wave Slinger']) for (const g of gate(fray, `u2050.FactionFray ${team}`)) expect(g.some((c) => c.kind === 'hasObjectCount' && c.args.includes('u2050.Core'))).toBe(false);
    for (const p of plans.filter((x) => x.id === 'u2050.FactionArgent' || x.id === 'u2050.FactionKiln')) {
      const sniper = p.teams.find((t) => t.name === 'u2050.FactionArgent Wave Sniper')?.productionCondition;
      if (p.id === 'u2050.FactionArgent' && p.general === undefined) for (const g of gate(p, 'u2050.FactionArgent Wave Sniper')) expect(g).toContainEqual(enemy('u2050.Core', 'lt'));
      expect(JSON.stringify(p.scripts.filter((x) => !x.name.startsWith('Upgrade ') && x.name !== sniper)), p.id).not.toMatch(/"u2050\.(Core|CommandBunker)",\{"cmp"/);
    }
  });

  it('a base defence can carry requiresEnemy and unlessEnemy: against the Fray, Colossus adds a second early Sentinel and skips the later one', () => {
    const colossus = plans.find((p) => p.id === 'u2050.FactionNullDirective' && p.general === 'u2050.Upgrade_GeneralColossus')!;
    const when = (name: string) => colossus.scripts.find((s) => s.name === name)!.when[0]!;
    const hideout = (cmpName: string) => ({ kind: 'hasObjectCount', args: ['u2050.Hideout', { cmp: cmpName }, 1, { player: 'enemy' }] });
    expect(when('Build Defense 2')).toContainEqual(hideout('ge'));
    expect(when('Build Defense 4')).toContainEqual(hideout('lt'));
    expect(JSON.stringify(when('Build Defense'))).not.toContain('u2050.Hideout');
  });

  it('an enemy-count condition naming a slug no faction has is refused', () => {
    const order = clone(loadBuildOrder(REPO, 'fray'));
    order.teams[0]!.unlessEnemy = { slug: 'no-such-unit', atLeast: 3 };
    const f = models.find((m) => m.slug === 'fray')!;
    expect(() => buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models))).toThrow(new BuildOrderError('fray build order, team "Wave Infantry" unlessEnemy: "no-such-unit" is not an entry of any faction document'));
    delete order.teams[0]!.unlessEnemy;
    (order.defense as BuildOrderDefense[])[0]!.requiresEnemy = { slug: 'no-such-unit', atLeast: 1 };
    expect(() => buildPlan(f, order, lib, [], [], [], [], rosterIdsOf(models))).toThrow(/requiresEnemy: "no-such-unit" is not an entry of any faction document/);
  });
});

describe('the plan validator', () => {
  const { built, lib, models } = toolchain();
  const argent = models.find((m) => m.slug === 'argent')!;
  const rebuilt = (edit: (p: any) => void) => {
    const plan = clone(entriesOf(built, 'skirmishAi').find((p) => p['id'] === argent.id)) as any;
    edit(plan);
    return planProblems(built, [plan]);
  };

  it('finds nothing wrong with the real plan (so the problems below are the edits, not the plan)', () => {
    expect(rebuilt(() => {})).toEqual([]);
  });

  it('names a template the ruleset does not have, in a build list, a team and the base defence', () => {
    const problems = rebuilt((p) => {
      p.buildList[1].template = 'u2050.Nowhere';
      p.teams[0].units[0].template = 'u2050.NoSuchUnit';
      p.sideInfo.baseDefense = 'u2050.Nothing';
    });
    expect(problems).toEqual(expect.arrayContaining([
      expect.stringContaining('buildList[1]: "u2050.Nowhere" is not an object of the ruleset'),
      expect.stringContaining('units[0]: "u2050.NoSuchUnit" is not an object of the ruleset'),
      expect.stringContaining('sideInfo.baseDefense: "u2050.Nothing" is not an object of the ruleset'),
    ]));
  });

  it('names a template that is outside the roster, so the AI may not build it', () => {
    const problems = rebuilt((p) => { p.teams[1].units[0].template = 'u2050.Caravan'; });
    expect(problems.join('\n')).toContain('"u2050.Caravan" is not in the roster');
  });

  it('names an approach path the map palette does not label: the attack would never leave home', () => {
    const problems = rebuilt((p) => { p.scripts.find((s: any) => s.name === 'Attack Sequence').then[0].args[1] = 'Highway'; });
    expect(problems.join('\n')).toContain('follows the path "Highway", which the map palette does not label (it has Center, Flank, Backdoor)');
  });

  it('names a script a team or an action calls that the plan does not have', () => {
    const problems = rebuilt((p) => {
      p.teams[0].productionCondition = 'No Such Condition';
      p.scripts.find((s: any) => s.name === 'Attack Hook').then[0].args[1] = 'Attack Sequenc';
    });
    expect(problems.join('\n')).toContain('names the script "No Such Condition", which the plan does not have');
    expect(problems.join('\n')).toContain('teamExecuteSequentialScript names the script "Attack Sequenc", which the plan does not have');
  });

  it('names a kind the AI does not interpret, and an upgrade or a button that does not exist', () => {
    const problems = rebuilt((p) => {
      p.scripts.find((s: any) => s.name === 'Build Power').then.push({ kind: 'summonOrbitalFleet', args: [] });
      p.scripts.find((s: any) => s.name === 'Escalation Normal').then.push({ kind: 'buildUpgrade', args: ['u2050.Upgrade_Nothing'] });
    });
    expect(problems.join('\n')).toContain('action kind "summonOrbitalFleet" is not one the AI interprets');
    expect(problems.join('\n')).toContain('buildUpgrade names "u2050.Upgrade_Nothing", which is not an upgrade of the ruleset');
  });

  it('finds the deadlock a structure asked for too early causes: the Interceptor needs the Muster Point, and a defence requested before one stands blocks every build behind it', () => {
    const problems = rebuilt((p) => {
      const s = p.scripts.find((x: any) => x.name === 'Build Defense');
      s.when[0] = s.when[0].filter((c: any) => c.kind !== 'builtByPlayer');
    });
    expect(problems.join('\n')).toContain('script Build Defense.then[0]: asks for "u2050.Interceptor" without waiting for u2050.MusterPoint');
    // and the same plan with the wait is clean (the check is the wait, not the structure)
    expect(rebuilt(() => {})).toEqual([]);
  });

  it('the same deadlock in a build step: the Foundry asked for without waiting for the Muster Point', () => {
    const problems = rebuilt((p) => {
      const s = p.scripts.find((x: any) => x.name === 'Build Vehicle Production');
      s.when[0] = s.when[0].filter((c: any) => c.kind !== 'builtByPlayer');
    });
    expect(problems.join('\n')).toContain('asks for "u2050.Foundry" without waiting for u2050.MusterPoint');
  });

  it('a count that is below a number does not count as waiting (a missing Muster Point satisfies "fewer than one")', () => {
    const problems = rebuilt((p) => {
      const s = p.scripts.find((x: any) => x.name === 'Build Vehicle Production');
      s.when[0] = [{ kind: 'hasObjectCount', args: ['u2050.MusterPoint', { cmp: 'lt' }, 1] }];
    });
    expect(problems.join('\n')).toContain('asks for "u2050.Foundry" without waiting for u2050.MusterPoint');
  });

  it('builtByPlayer with "fewer than" does not count as waiting either', () => {
    const problems = rebuilt((p) => {
      const s = p.scripts.find((x: any) => x.name === 'Build Vehicle Production');
      s.when[0] = [{ kind: 'builtByPlayer', args: ['u2050.MusterPoint', { cmp: 'lt' }, 1] }];
    });
    expect(problems.join('\n')).toContain('asks for "u2050.Foundry" without waiting for u2050.MusterPoint');
  });

  it('the first build-list entry must be the faction\'s starting building, and the faction must exist', () => {
    const problems = rebuilt((p) => { p.buildList.reverse(); p.id = 'u2050.FactionNobody'; });
    expect(problems.join('\n')).toContain('no faction "u2050.FactionNobody" in the ruleset');
    const wrong = rebuilt((p) => { [p.buildList[0], p.buildList[1]] = [p.buildList[1], p.buildList[0]]; });
    expect(wrong.join('\n')).toContain('buildList[0]: must be the starting building "u2050.CommandHub"');
  });

  it('works without a vocabulary, a roster or labels (each check is opt-in) and still catches an unknown template', () => {
    const plan = clone(plans(built)[0]) as any;
    plan.buildList[1].template = 'u2050.Nowhere';
    const issues = validateSkirmishPlans([plan], { objects: new Set(['u2050.CommandHub']), upgrades: new Set(), commands: new Set(), factions: new Map() });
    expect(issues.some((i) => i.message.includes('"u2050.Nowhere" is not an object'))).toBe(true);
    void lib; void buildRules;
  });

  it('asks for the Argent Flight Deck with no build-list entry: it is too big for the pinned circle, so the AI finds the spot (markBuild)', () => {
    const argent = plans(toolchain().built).find((p) => p.id === 'u2050.FactionArgent')!;
    expect(argent.buildList.some((b) => b.template === 'u2050.FlightDeck')).toBe(false);
    const s = argent.scripts.find((x) => x.name === 'Build Flight Deck')!;
    expect(s.then).toEqual([{ kind: 'buildBuilding', args: ['u2050.FlightDeck'] }]);
    expect(argent.scripts.find((x) => x.name === 'Build Rail Battery')!.then[0]!.kind).toBe('buildBuilding');
  });
});

const plans = (b: ReturnType<typeof toolchain>['built']): SkirmishAiEntryV3[] => entriesOf(b, 'skirmishAi') as unknown as SkirmishAiEntryV3[];
