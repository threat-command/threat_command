// D2 (docs/plans/2050-ai-roster-d2.md), Argent's build order: the promotion sets, the Kite and Cipher teams, the Orbital Lance that the heavy teams save for.
// The compiled Argent plan is read as the AI would read it; expected values are written out.
import { describe, expect, it } from 'vitest';
import type { SkirmishAiEntryV3 } from '@threat-command/packs';
import { planProblems } from '../content';
import { entriesOf, toolchain } from './helpers';

type Any = Record<string, any>;
const { built, models } = toolchain();
const argent = models.find((m) => m.slug === 'argent')!;
const allPlans = (entriesOf(built, 'skirmishAi') as unknown as SkirmishAiEntryV3[]).filter((p) => p.id === argent.id);
const plan = allPlans.find((p) => p.general === undefined) as unknown as Any; // Argent's Standard plan (A1a: its generals' plans are the other entries)
const generalPlan = (key: string): Any => allPlans.find((p) => p.general === `u2050.Upgrade_General${key}`) as unknown as Any;
const sciences = new Map(entriesOf(built, 'sciences').map((s) => [String(s['id']), s as Any]));
const script = (name: string): Any => plan['scripts'].find((s: Any) => s.name === name);
const team = (name: string): Any => plan['teams'].find((t: Any) => t.name === `${argent.id} ${name}`);
const units = (name: string): string[] => team(name).units.map((u: Any) => `${u.template.replace('u2050.', '')} ${u.min}-${u.max}`);
const counters = (name: string): unknown[][] => script(name).when.flat().filter((c: Any) => c.kind === 'counter').map((c: Any) => c.args);
const creditsArgs = (name: string): number[] => script(name).when.flat().filter((c: Any) => c.kind === 'credits').map((c: Any) => c.args[0]);

describe('the Argent build order (D2)', () => {
  it('compiles to a plan the validator accepts', () => {
    expect(planProblems(built)).toEqual([]);
  });

  it('every Standard promotion card is in some skill set, and each set is one a player could hold: one card of each rank 2 to 5, no rival pair', () => {
    const sets: string[][] = plan['sideInfo'].skillSets;
    // generals-fray F12: Fray's Standard cards share the `Science_Card_Standard_` prefix, so Argent's twelve are the ones in its own promotion sets (it was every such card: 12 before Fray had any)
    const setById = new Map(entriesOf(built, 'commandSets').map((s) => [String(s['id']), s as Any]));
    const commandById = new Map(entriesOf(built, 'commands').map((c) => [String(c['id']), c as Any]));
    const argentSets = (entriesOf(built, 'factions').find((f) => f['id'] === argent.id) as Any)['purchaseScienceSets'] as { commandSet: string }[];
    const argentCards = new Set(argentSets.flatMap((s) => setById.get(s.commandSet)!['slots'].map((x: Any) => String(commandById.get(x.command)!['sciences'][0]))));
    const purchasable = [...sciences.values()].filter((s) => s['grantable'] === true && s['purchaseCost'] > 0 && argentCards.has(String(s['id']))).map((s) => String(s['id'])).sort();
    expect(purchasable.length, 'three rival cards at each of ranks 2 to 5').toBe(12);
    expect([...new Set(sets.flat())].sort(), 'every card is in some set').toEqual(purchasable);
    expect(sets.length, 'five sets, so every card is bought in some game').toBe(5);
    expect(new Set(sets.map((s) => s.join('+'))).size, 'no set twice').toBe(5);
    for (const set of sets) {
      const defs = set.map((id) => sciences.get(id)!);
      for (const d of defs) for (const other of set) expect((d['excludes'] ?? []) as string[], `${set.join(', ')}: ${d['id']} excludes ${other}`).not.toContain(other);
      expect(defs.map((d) => (d['prerequisites'] as string[]).find((p) => p.includes('Rank')) ?? '').sort(), set.join(', ')).toEqual(['u2050.Science_Rank2', 'u2050.Science_Rank3', 'u2050.Science_Rank4', 'u2050.Science_Rank5']);
    }
  });

  it('the Standard plan buys Ablative Airframes at the Flight Deck and Swarm Expansion at the Muster Point', () => {
    const ups = (p: Any): string[] => p['scripts'].flatMap((s: Any) => s.then.filter((a: Any) => a.kind === 'buildUpgrade').map((a: Any) => a.args[0]));
    expect(ups(plan)).toEqual(expect.arrayContaining(['u2050.Upgrade_AblativeAirframes', 'u2050.Upgrade_SwarmExpansion']));
  });

  it('Ablative Airframes is asked for once any one of the six combat aircraft stands (one condition group each), and both upgrades wait for 1,200 in the bank, not 2,600 or 1,800: the price is 850 and a plan that spends what it earns never held more', () => {
    const aircraft = ['comet', 'mantis', 'shade', 'shrike', 'stratos', 'talon'].map((u) => `u2050.${u[0]!.toUpperCase()}${u.slice(1)}`).sort();
    for (const p of [plan, generalPlan('Skyward'), generalPlan('Hardlight'), generalPlan('Netrunner')]) {
      const ablative = p['scripts'].find((s: Any) => s.name === 'Upgrade Ablative Airframes');
      const swarm = p['scripts'].find((s: Any) => s.name === 'Upgrade Swarm Expansion');
      const owned = (g: Any[]): string[] => g.filter((c: Any) => c.kind === 'hasObjectCount').map((c: Any) => c.args[0]);
      expect(ablative.when.map((g: Any[]) => owned(g)[0]).sort()).toEqual(aircraft);
      expect(swarm.when.map((g: Any[]) => owned(g))).toEqual([['u2050.Conductor']]);
      for (const s of [ablative, swarm]) for (const g of s.when) expect(g.find((c: Any) => c.kind === 'credits').args[0]).toBe(1200);
    }
  });

  it('the Kite Picket is two Kites that stay home with a loss budget; the Tappers are two Ciphers that stay home with a loss budget of 3; both wait for the sixth minute and 1,000 in the bank, so they are bought from spare money, not out of the opening', () => {
    expect(units('Kite Picket')).toEqual(['Kite 2-2']);
    expect(team('Kite Picket').genericHooks).toEqual([]);
    expect(team('Kite Picket').recruitable).toBe(false);
    expect(counters('Kite Picket Condition')).toContainEqual(['_LOST_KITE_PICKET', expect.anything(), 4]);
    expect(counters('Kite Picket Condition')).toContainEqual(['_ESCALATION', expect.anything(), 36]);
    expect(counters('Tappers Condition')).toContainEqual(['_ESCALATION', expect.anything(), 36]);
    expect(creditsArgs('Kite Picket Condition')).toEqual([1000]);
    expect(creditsArgs('Tappers Condition')).toEqual([1000]);
    expect(units('Tappers')).toEqual(['Cipher 2-2']);
    expect(team('Tappers').genericHooks).toEqual([]);
    expect(team('Tappers').recruitable).toBe(false);
    expect(counters('Tappers Condition')).toContainEqual(['_LOST_TAPPERS', expect.anything(), 3]);
  });

  it('the Forward Relay is the Netrunner general\'s: Standard has none; the Netrunner has a team of its own for it (one relay, its armoured group stays two Sabres and its field team has none), and the Forward Relay and the Rookery Wing stop after their third loss', () => {
    const lines = (p: Any, team: string): string[] => p['teams'].find((t: Any) => t.name === `${argent.id} ${team}`).units.map((u: Any) => `${u.template.replace('u2050.', '')} ${u.min}-${u.max}`);
    expect(plan['teams'].some((t: Any) => t.name.endsWith('Forward Relay'))).toBe(false);
    expect(plan['teams'].some((t: Any) => t.units.some((u: Any) => u.template === 'u2050.ForwardRelay'))).toBe(false);
    const nr = generalPlan('Netrunner');
    expect(lines(nr, 'Forward Relay')).toEqual(['ForwardRelay 1-1']); // since the relay moved out of the armoured group (which waited for the relay and was late) into a team that is built as the Foundry stands
    expect(lines(nr, 'Wave Armor')).toEqual(['Sabre 2-2']);
    expect(lines(nr, 'Wave Field')).not.toContain('ForwardRelay 0-1');
    expect(nr['scripts'].find((s: Any) => s.name === 'Forward Relay Condition').when.flat().filter((c: Any) => c.kind === 'counter').map((c: Any) => c.args)).toContainEqual(['_LOST_FORWARD_RELAY', expect.anything(), 3]);
    const gate = nr['scripts'].find((s: Any) => s.name === 'Rookery Wing Condition');
    expect(gate.when.flat().filter((c: Any) => c.kind === 'counter').map((c: Any) => c.args)).toContainEqual(['_LOST_ROOKERY_WING', expect.anything(), 3]);
  });

  it('the Orbital Lance is asked for from the eighth minute with its price in hand; every wave and air team saves for it; the anti-air, Kite, Cipher and Relay teams do not', () => {
    expect(counters('Build Orbital Lance')).toContainEqual(['_ESCALATION', expect.anything(), 48]);
    expect(creditsArgs('Build Orbital Lance')).toContain(4500);
    const saving = (name: string): boolean => script(`${name} Condition`).when.flat().some((c: Any) => c.kind === 'credits' && c.args[0] === 4500);
    for (const t of ['Wave Infantry', 'Wave Field', 'Wave Armor', 'Wave Heavy', 'Wave Sniper', 'Wave Drones', 'Wave Artillery', 'Wave Hero', 'Wave Gunship', 'Wave Air', 'Wave Shade', 'Comet Strike']) expect(saving(t), t).toBe(true);
    for (const t of ['Wave Anti-Air', 'Kite Picket', 'Tappers']) expect(saving(t), t).toBe(false);
  });
  // 2026-12-17 (Buzz 8z1ggfmg9q3m): the army teams saved for the Logistics AI at 1,700 credits but nothing saved for the Ops Center it needs (asked for at 2,100), so an army that trains at every
  // 1,700 never banked 2,100, the Ops Center never stood and the Logistics AI was never bought (0 of seeds 80 to 85 of u2050.ai-abilities-3p on the Fray integration tree).
  // 2026-12-19 (N12b): the wave hold was dropped again: it kept Argent's army home until the Ops Center stood and sank Null v Argent from 22 to 9 of 36; the Ops Center step's own saveUp still banks the 2,100 (seeds 80 to 85 checked by balance run).
  it('no team waits for the Ops Center: its saveUp step banks the 2,100 alone, so the army is not held at home', () => {
    const opsAsked = creditsArgs('Build Tech Center')[0]!;
    expect(opsAsked).toBe(2100);
    const waiting = (name: string): boolean => script(`${name} Condition`).when.some((g: Any[]) => g.some((c) => c.kind === 'credits' && c.args[0] === opsAsked));
    for (const t of ['Wave Infantry', 'Wave Field', 'Wave Armor', 'Wave Heavy', 'Wave Sniper', 'Wave Drones', 'Wave Artillery', 'Wave Hero', 'Wave Anti-Air', 'Kite Picket', 'Tappers']) expect(waiting(t), t).toBe(false);
  });
});
