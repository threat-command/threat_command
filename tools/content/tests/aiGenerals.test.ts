// A1a (docs/plans/2050-ai-roster-d2.md): a general's plan is data in the build order's `generals`, and the coverage check runs for Standard and for each general. These tests build the plans
// from the real build order and from edited copies of it, and show each way a general's plan can be wrong is refused with the faction, the general and the unit or card named.
import { describe, expect, it } from 'vitest';
import type { SkirmishAiEntryV3 } from '@threat-command/packs';
import { buildOrderCoverageProblems } from '../ai-coverage';
import { BuildOrderError, loadBuildOrder, resolveGeneral, standardOrder } from '../build-ai';
import type { BuildOrder } from '../build-ai';
import { clone, entriesOf, REPO, toolchain } from './helpers';

const { built, models } = toolchain();
const argent = (): BuildOrder => loadBuildOrder(REPO, 'argent');
/** The coverage problems of Argent with `edit` applied to its build order. */
const problemsWith = (edit: (o: BuildOrder) => void): string[] => buildOrderCoverageProblems(REPO, models, built, ['argent'], (repo, f) => { const o = clone(loadBuildOrder(repo, f)); edit(o); return o; });

describe('a general\'s build order (A1a)', () => {
  it('the committed Argent orders pass the coverage check for Standard and for each general', () => {
    expect(buildOrderCoverageProblems(REPO, models, built, ['argent'])).toEqual([]);
  });

  it('resolveGeneral applies the overlay by name and leaves Standard\'s lists alone', () => {
    const o = argent();
    const sky = resolveGeneral(o, 'skyward');
    expect(sky.generals).toBeUndefined();
    expect(o.generals).toBeDefined();
    expect(standardOrder(o).generals).toBeUndefined();
    const names = (xs: { name: string }[]): string[] => xs.map((x) => x.name);
    expect(names(sky.teams)).toEqual(expect.arrayContaining(['Talon Raid', 'Stratos Link']));
    expect(names(sky.teams)).not.toContain('Vigil Guard');
    expect(names(sky.steps)).toContain('Build Second Flight Deck');
    expect(names(sky.steps).filter((n) => n === 'Build Flight Deck').length).toBe(1);
    // the Raider's own early Flight Deck (escalation 4, $1,300), not Standard's late one (20, $2,000): without the overlay step the count above still holds
    const deck = (xs: { name: string; afterEscalation?: number; creditsAtLeast?: number }[]): { afterEscalation?: number; creditsAtLeast?: number } => xs.find((x) => x.name === 'Build Flight Deck')!;
    expect([deck(sky.steps).afterEscalation, deck(sky.steps).creditsAtLeast]).toEqual([4, 1300]);
    expect([deck(o.steps).afterEscalation, deck(o.steps).creditsAtLeast]).toEqual([20, 2000]);
    expect(names(o.teams)).not.toContain('Talon Raid');
    expect(names(o.teams)).toContain('Vigil Guard');
    expect(sky.sciences).toEqual(o.generals!['skyward']!.sciences);
    expect(sky.sciences).not.toEqual(o.sciences);
  });

  it('a general the file does not have, a key the compiler does not know and an overlay without its own promotion sets are build errors', () => {
    const o = clone(argent());
    expect(() => resolveGeneral(o, 'nosuchgeneral')).toThrow(BuildOrderError);
    (o.generals!['skyward'] as unknown as Record<string, unknown>)['nosuchkey'] = 1;
    expect(() => resolveGeneral(o, 'skyward')).toThrow(/unknown key "nosuchkey"/);
    const p = clone(argent());
    p.generals!['skyward']!.sciences = [];
    expect(() => resolveGeneral(p, 'skyward')).toThrow(/"sciences" must list/);
  });

  it('an overlay that both removes and adds one name is refused', () => {
    const o = clone(argent());
    o.generals!['skyward']!.removeTeams = [...(o.generals!['skyward']!.removeTeams ?? []), 'Wave Gunship'];
    expect(() => resolveGeneral(o, 'skyward')).toThrow(/both removes and puts "Wave Gunship"/);
  });

  it('a general with no overlay would play Standard\'s plan with a general it cannot use: the check names it', () => {
    const problems = problemsWith((o) => { delete o.generals!['hardlight']; });
    expect(problems.filter((p) => /hardlight/.test(p) && /no entry in "generals"/.test(p)).length).toBe(1);
  });

  it('an overlay for a general the faction does not have is refused', () => {
    expect(problemsWith((o) => { o.generals!['bogus'] = clone(o.generals!['skyward']!); }).some((p) => /"bogus"/.test(p))).toBe(true);
  });

  it('a general\'s plan that builds a unit the general removes is refused, naming the unit', () => {
    // the Raider gives up the Vigil: a team that asks for it is a plan the computer player could never fill
    const problems = problemsWith((o) => { o.generals!['skyward']!.teams = [...(o.generals!['skyward']!.teams ?? []), { name: 'Vigil Again', units: [{ slug: 'vigil', min: 1, max: 1 }], priority: 5, maxInstances: 1, wave: 'any' }]; });
    expect(problems.some((p) => /skyward/i.test(p) && /vigil/i.test(p))).toBe(true);
  });

  it('a card of another ladder in a general\'s promotion sets is refused: a draw of it would buy nothing', () => {
    const problems = problemsWith((o) => { o.generals!['skyward']!.sciences[0]![1] = 'Card_Standard_R3_Hardline'; });
    expect(problems.some((p) => /skyward/i.test(p) && /Card_Standard_R3_Hardline/.test(p))).toBe(true);
  });

  it('a Skyward card dropped from every promotion set is refused as a card nobody buys', () => {
    const problems = problemsWith((o) => { o.generals!['skyward']!.sciences = o.generals!['skyward']!.sciences.map((s) => s.map((c) => (c === 'Card_Skyward_R2_HotPads' ? 'Card_Skyward_R2_Stratos' : c))); });
    expect(problems.some((p) => /Card_Skyward_R2_HotPads/.test(p))).toBe(true);
  });

  it('Hardlight, the Turtle (A1b): the Canopy is in the plan, its Comet and Shade are out, and its sets buy all twelve of its cards with the Canopy card in most of them', () => {
    const o = argent();
    const hard = resolveGeneral(o, 'hardlight');
    const names = (xs: { name: string }[]): string[] => xs.map((x) => x.name);
    expect(names(hard.teams)).toEqual(expect.arrayContaining(['Canopy Escort', 'Canopy Guard']));
    expect(names(hard.teams)).not.toContain('Comet Strike');
    expect(names(hard.teams)).not.toContain('Wave Shade');
    expect(hard.teams.filter((t) => t.name.startsWith('Canopy')).every((t) => t.requiresScience === 'Unit_Canopy')).toBe(true);
    expect(hard.teams.find((t) => t.name === 'Canopy Guard')?.stayHome).toBe(true);
    expect(hard.teams.find((t) => t.name === 'Canopy Escort')?.stayHome).toBeUndefined();
    // Only the first Pylon site moves up; the build conditions and front defence order stay put.
    expect(hard.steps).toEqual(o.steps);
    expect(hard.defense).toEqual(o.defense);
    expect(hard.buildList.slice(3, 5)).toEqual([
      { slug: 'foundry', pos: [0, 115], angleDeg: 270 },
      { slug: 'relay-pylon', pos: [170, -50], angleDeg: 0 },
    ]);
    expect(hard.buildList.filter((_, i) => i !== 4)).toEqual(o.buildList.filter((_, i) => i !== 8));
    for (const other of [o, resolveGeneral(o, 'skyward'), resolveGeneral(o, 'netrunner')]) {
      expect(other.buildList.slice(8, 10).map((b) => b.pos)).toEqual([[170, -50], [110, 146]]);
    }
    expect(hard.teams.find((t) => t.name === 'Point Defence')).toMatchObject({
      units: [{ slug: 'lumen', min: 1, max: 1 }], requires: 'foundry', afterEscalation: 36,
      needsCredits: 1000, lossBudget: 4, maxInstances: 1, stayHome: true,
    });
    expect(o.teams.find((t) => t.name === 'Point Defence')?.stayHome).toBeUndefined();
    expect(hard.teams.find((t) => t.name === 'Wave Anti-Air')).toEqual(o.teams.find((t) => t.name === 'Wave Anti-Air'));
    // the Turtle still attacks: its army leaves as a mass, or at the fallback time
    expect(hard.mass).toEqual({ value: 5000, enemyPercent: 120, fallbackAfter: 60 });
    expect(o.mass).toBeUndefined();
    expect(hard.notBuilt).toEqual([]);
    expect(hard.notBought).toEqual([]);
    const sets = hard.sciences as string[][];
    expect(sets.length).toBeLessThanOrEqual(5);
    for (const one of sets) expect(one.map((c) => Number(/_R(\d)_/.exec(c)![1]))).toEqual([2, 3, 4, 5]); // a card at each rank
    expect([...new Set(sets.flat())]).toHaveLength(12); // all twelve cards across games
    expect(sets.filter((one) => one[0] === 'Card_Hardlight_R2_Canopy').length).toBeGreaterThan(sets.length / 2);
    expect(sets.filter((one) => one[3] === 'Card_Hardlight_R5_StandFast').length).toBeGreaterThanOrEqual(2);
  });

  it('Netrunner, the Economist (A1c): a second Depot and Foundry, the Forward Relay in a team of its own, the Rookery behind its card, nothing the general gives up, and sets that buy all twelve cards', () => {
    const o = argent();
    const net = resolveGeneral(o, 'netrunner');
    const names = (xs: { name: string }[]): string[] => xs.map((x) => x.name);
    expect(names(net.steps)).toEqual(expect.arrayContaining(['Build Second Supply Center', 'Build Second Vehicle Production']));
    expect(names(o.steps)).not.toContain('Build Second Supply Center');
    const second = net.steps.find((s) => s.name === 'Build Second Supply Center')!;
    expect(second).toMatchObject({ slug: 'depot', below: 2, supplyCenter: true });
    expect(names(net.teams)).toEqual(expect.arrayContaining(['Rookery Wing', 'Wave Field', 'Forward Relay']));
    expect(names(net.teams)).not.toContain('Wave Sniper');
    expect(names(net.teams)).not.toContain('Vigil Guard');
    const unitsIn = (t: string): string[] => net.teams.find((x) => x.name === t)!.units.map((u) => u.slug);
    expect(unitsIn('Forward Relay')).toEqual(['forward-relay']); // the relay has a team of its own (one, built as the Foundry stands, so it is up by 5:00; rebuilt within its loss budget when it falls)
    expect(net.teams.find((t) => t.name === 'Forward Relay')).toMatchObject({ units: [{ slug: 'forward-relay', min: 1, max: 1 }], requires: 'foundry', lossBudget: 3, maxInstances: 1 });
    expect(unitsIn('Wave Field')).not.toContain('forward-relay'); // no longer in the field team: that team waited for a full group before the relay was ever built
    expect(unitsIn('Wave Armor')).toEqual(['sabre']); // the first armoured group is the standard one again: two Sabres, no relay
    expect(unitsIn('Wave Heavy')).not.toContain('vigil');
    expect(net.teams.find((t) => t.name === 'Rookery Wing')?.requiresScience).toBe('Unit_Rookery');
    expect(net.mass).toEqual({ value: 6000, enemyPercent: 120, fallbackAfter: 72 });
    expect(net.notBuilt).toEqual([]);
    expect(net.notBought).toEqual([]);
    const sets = net.sciences as string[][];
    expect(sets.length).toBeLessThanOrEqual(5);
    for (const one of sets) expect(one.map((c) => Number(/_R(\d)_/.exec(c)![1]))).toEqual([2, 3, 4, 5]);
    expect([...new Set(sets.flat())]).toHaveLength(12);
    expect(sets.filter((one) => one[0] === 'Card_Netrunner_R2_Rookery').length).toBeGreaterThan(sets.length / 2);
    expect(sets.filter((one) => one[3] === 'Card_Netrunner_R5_TotalNetwork').length).toBeGreaterThanOrEqual(2);
  });

  it('the compiled plans: one per general carrying its player upgrade, and Standard\'s entry carries none', () => {
    const plans = (entriesOf(built, 'skirmishAi') as unknown as SkirmishAiEntryV3[]).filter((p) => p.id === 'u2050.FactionArgent');
    expect(plans.map((p) => p.general ?? null)).toEqual([null, 'u2050.Upgrade_GeneralHardlight', 'u2050.Upgrade_GeneralNetrunner', 'u2050.Upgrade_GeneralSkyward']);
    const sky = plans.find((p) => p.general === 'u2050.Upgrade_GeneralSkyward')!;
    const unitsOf = (p: SkirmishAiEntryV3): string[] => p.teams.flatMap((t) => t.units.map((u) => u.template.replace('u2050.', '')));
    expect(unitsOf(sky)).toEqual(expect.arrayContaining(['Talon', 'Stratos']));
    expect(unitsOf(sky)).not.toContain('Vigil');
    expect(unitsOf(sky)).not.toContain('Longbow');
    expect(unitsOf(plans[0]!)).not.toContain('Talon');
    expect(unitsOf(plans[0]!)).toContain('Vigil');
    const hard = plans.find((p) => p.general === 'u2050.Upgrade_GeneralHardlight')!;
    expect(unitsOf(hard)).toEqual(expect.arrayContaining(['Canopy', 'Vigil']));
    expect(unitsOf(hard)).not.toContain('Comet');
    expect(unitsOf(hard)).not.toContain('Shade');
    const pointDefence = (p: SkirmishAiEntryV3) => p.teams.find((t) => t.name === 'u2050.FactionArgent Point Defence');
    expect(pointDefence(plans[0]!)).toMatchObject({ genericHooks: ['Attack Hook'], initialIdleFrames: 1800, recruitable: true });
    expect(pointDefence(hard)).toEqual({ ...pointDefence(plans[0]!), genericHooks: [] });
    expect(unitsOf(plans[0]!)).not.toContain('Canopy');
    const net = plans.find((p) => p.general === 'u2050.Upgrade_GeneralNetrunner')!;
    expect(unitsOf(net)).toEqual(expect.arrayContaining(['ForwardRelay', 'Rookery', 'Sabre']));
    for (const gone of ['Vigil', 'Needle']) expect(unitsOf(net)).not.toContain(gone);
    expect(unitsOf(plans[0]!)).not.toContain('Rookery');
  });
});
