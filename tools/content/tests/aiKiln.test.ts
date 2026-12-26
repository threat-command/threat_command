// The Kiln's skirmish plan (track ai-roster, coder kiln): what the plan holds that the shared plan tests do not pin.
import { describe, expect, it } from 'vitest';
import type { SkirmishAiEntryV3 } from '@threat-command/packs';
import { entriesOf, toolchain } from './helpers';

describe('the Kiln plan', () => {
  const { built } = toolchain();
  const plans = entriesOf(built, 'skirmishAi') as unknown as SkirmishAiEntryV3[];
  const kiln = plans.find((p) => p.id === 'u2050.FactionKiln')!;
  const sciences = entriesOf(built, 'sciences') as unknown as { id: string; prerequisites: string[]; excludes?: string[]; grantable: boolean }[];
  const byId = new Map(sciences.map((s) => [s.id, s]));
  const rankOf = (s: { prerequisites: string[] }): string => s.prerequisites.find((p) => /Science_Rank\d$/.test(p))!;

  it('its promotion sets hold every Standard Kiln card, and each set is one a player could hold: one card of each rank 2 to 5, no card with its rival', () => {
    const cards = sciences.filter((s) => s.grantable && s.prerequisites.includes('u2050.Science_Kiln') && s.id.startsWith('u2050.Science_Card_Standard_')).map((s) => s.id).sort();
    expect(cards.length, 'three rival cards at each of ranks 2 to 5').toBe(12);
    const sets = kiln.sideInfo.skillSets;
    expect(sets.length).toBe(3);
    expect([...new Set(sets.flat())].sort()).toEqual(cards);
    for (const set of sets) {
      expect(set.length).toBe(4);
      const defs = set.map((id) => byId.get(id)!);
      for (const d of defs) for (const x of d.excludes ?? []) expect(set, `${d.id} with its rival ${x}`).not.toContain(x);
      expect(new Set(defs.map(rankOf)).size, `${set.join(' + ')}: two cards of one rank`).toBe(4);
    }
    // no two sets are the same
    expect(new Set(sets.map((s) => [...s].sort().join('+'))).size).toBe(sets.length);
  });

  const teamUnits = (name: string): string[] => kiln.teams.find((t) => t.name === `u2050.FactionKiln ${name}`)!.units.map((u) => u.template.replace('u2050.', ''));
  const scriptNamed = (name: string) => kiln.scripts.find((s) => s.name === name)!;

  it('builds the Airstrip, a second defence and spare power, and fields two to three aircraft from the Airstrip', () => {
    for (const step of ['Build Airstrip', 'Build Spare Power']) expect(scriptNamed(step), step).toBeDefined();
    expect(scriptNamed('Build Airstrip').then[0]!.args).toEqual(['u2050.Airstrip']);
    expect(scriptNamed('Build Defense 2').then[0]).toEqual({ kind: 'buildStructureFront', args: ['u2050.Blockhouse'] });
    expect(teamUnits('Wave Flint')).toEqual(['Flint']);
    expect(teamUnits('Wave Bison')).toEqual(['Bison']);
    const aircraft = ['Wave Flint', 'Wave Bison'].flatMap((n) => kiln.teams.find((t) => t.name === `u2050.FactionKiln ${n}`)!.units.map((u) => u.max));
    expect(aircraft.reduce((a, b) => a + b, 0)).toBe(3); // solar.io: airfields misbehave past four aircraft
  });

  it('asks for the Rotary Turret only while it has the spare power for its draw (one point), so it never goes up into a brown-out; the Blockhouse draws none', () => {
    const turret = scriptNamed('Build Defense');
    expect(turret.then[0]!.kind).toBe('buildDefenseFront'); // the side's own base defence (baseDefense: rotary-turret)
    expect(turret.when[0]!.find((c) => c.kind === 'excessPower')!.args).toEqual([{ cmp: 'ge' }, 1]);
    expect(scriptNamed('Build Defense 2').when[0]!.some((c) => c.kind === 'excessPower')).toBe(false);
  });

  it('fields a Hive with the infantry it carries, a Hark when the enemy has stealth, and two Splicers at home on a loss budget', () => {
    expect(teamUnits('Wave Hive')).toEqual(['Hive', 'Levy', 'Breaker']);
    for (const n of ['Wave Hark Jacks', 'Wave Hark Needles', 'Wave Hark Mites']) {
      expect(teamUnits(n), n).toEqual(['Hark']);
      expect(scriptNamed(`${n} Condition`).when.every((g) => g.some((c) => c.kind === 'hasObjectCount' && JSON.stringify(c.args).includes('enemy'))), n).toBe(true);
    }
    const splicers = kiln.teams.find((t) => t.name === 'u2050.FactionKiln Splicers')!;
    expect(splicers.units).toEqual([{ template: 'u2050.Splicer', min: 2, max: 2 }]);
    expect(splicers.genericHooks).toEqual([]); // stays home: no attack hook
    expect(splicers.onUnitDestroyed).toBe('Lost Splicers');
  });
});
