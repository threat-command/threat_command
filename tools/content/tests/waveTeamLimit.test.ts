// FI-8 C4s: a 2050 AI team that joins waves gets a build time limit (60 s), so a queued team that cannot reach its count is sent on or disbanded instead of holding its slot all game.
// Teams that stay home or enter a structure default to 0. An authored timeout takes precedence over either default.
import { describe, expect, it } from 'vitest';
import type { SkirmishAiEntryV3 } from '@threat-command/packs';
import { loadBuildOrder, resolveGeneral, standardOrder } from '../build-ai';
import { generalUpgradeName } from '../lib/generals';
import { upgradeIdOf } from '../lib/model';
import { entriesOf, REPO, toolchain } from './helpers';

const { built, models } = toolchain();
const plans = entriesOf(built, 'skirmishAi') as unknown as SkirmishAiEntryV3[];
const teams = plans.flatMap((plan) => {
  const f = models.find((m) => m.id === plan.id);
  if (f === undefined) throw new Error(`No faction for ${plan.id}`);
  const base = loadBuildOrder(REPO, f.slug);
  const general = f.generals.find((g) => upgradeIdOf(generalUpgradeName(g.key)) === plan.general);
  if (plan.general !== undefined && general === undefined) throw new Error(`No general for ${plan.id} / ${plan.general}`);
  const order = general === undefined ? standardOrder(base) : resolveGeneral(base, general.key);
  return plan.teams.map((team) => {
    const source = order.teams.find((t) => `${plan.id} ${t.name}` === team.name);
    if (source === undefined) throw new Error(`No build-order team for ${team.name} (${plan.general ?? 'Standard'})`);
    const joinsWaves = source.stayHome !== true && source.enterOwn === undefined;
    const hasAttackHook = team.genericHooks.some((h) => h.startsWith('Attack Hook'));
    return { general: plan.general, team, source, joinsWaves, hasAttackHook };
  });
});

describe('the build time limit of AI teams (FI-8 C4s)', () => {
  it.each([
    { kind: 'wave', joinsWaves: true, frames: 1800, count: 208 }, // the Kiln balance AI fixes added 11 (181 before), Kiln slice 2 fix 2 added 6 (its Wave Fire ND and Wave Flint ND teams); N11: the Wave Batch, Wave Decree and Wave Liens teams; F14 adds Ghost Cell's Rattler team v Core; the Kiln mirror's Wave Fire Kiln adds 3 (Standard, Firestorm, Ironclad); Null Swarm's and Colossus's Fray-only teams add 2 (Fray Shield, Fray Heavy); the 2026-12-25 generals balance removes 2 (Wreckers Wave Slinger ND, Ghost Cell Wave Armor ND) and adds 5 (Colossus Kiln Anti-Air and Kiln Siege; Swarm Kiln, Fray and Null Infantry); Fray's Wave Assault (the loaded Ark) adds 3; main adds 1 (Grid Kiln Siege); balance 2026-12-26 removes 2 (Ironclad's Wave Fire Fray and Wave Fire ND)
    { kind: 'non-wave', joinsWaves: false, frames: 0, count: 50 }, // the Kiln balance AI fixes added 4 (46 before)
  ])('$kind teams without an authored limit default to $frames frames', ({ joinsWaves, frames, count }) => {
    expect(plans).toHaveLength(16);
    const defaults = teams.filter((t) => t.joinsWaves === joinsWaves && t.source.initialIdleFrames === undefined);
    expect(defaults).toHaveLength(count);
    for (const { general, team, hasAttackHook } of defaults) {
      const label = `${team.name} (${general ?? 'Standard'})`;
      expect(hasAttackHook, label).toBe(joinsWaves);
      expect(team.initialIdleFrames, label).toBe(frames);
    }
  });

  it('wave teams keep their authored time limits', () => {
    const explicit = teams.filter((t) => t.joinsWaves && t.source.initialIdleFrames !== undefined);
    expect(explicit).toHaveLength(13);
    for (const { general, team, source, hasAttackHook } of explicit) {
      const label = `${team.name} (${general ?? 'Standard'})`;
      expect(hasAttackHook, label).toBe(true);
      expect(team.initialIdleFrames, label).toBe(source.initialIdleFrames);
    }
  });

  it('Hardlight Point Defence is the only non-wave team with an authored limit', () => {
    const explicit = teams.filter((t) => !t.joinsWaves && t.source.initialIdleFrames !== undefined);
    expect(explicit.map(({ general, team, source, hasAttackHook }) => ({
      general, name: team.name, stayHome: source.stayHome, hasAttackHook,
      authoredFrames: source.initialIdleFrames, compiledFrames: team.initialIdleFrames,
    }))).toEqual([{
      general: 'u2050.Upgrade_GeneralHardlight', name: 'u2050.FactionArgent Point Defence',
      stayHome: true, hasAttackHook: false, authoredFrames: 1800, compiledFrames: 1800,
    }]);
  });

  it('Wave Armor keeps the 30-frame value its build order states (explicit values are not overridden)', () => {
    const armor = plans.flatMap((p) => p.teams).filter((t) => t.name.endsWith(' Wave Armor'));
    expect(armor.length).toBe(11); // Kiln's Standard plan and its three generals', Fray, and Argent's Standard plan and its three generals'
    for (const t of armor) expect(t.initialIdleFrames, t.name).toBe(30);
  });
});
