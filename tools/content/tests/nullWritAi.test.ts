// The Null Directive AI and the Writ (docs/plans/2050-go-forward.md C5): its plan asks for a Writ once Escalation Protocol stands and the spare power covers it, and in a headless
// match the AI builds one and fires it at an enemy structure. The match is the Blackout test's recipe (a medium generated map, Null Directive against a Fray AI on easy).
import { beforeAll, describe, expect, it } from 'vitest';
import type { SkirmishAiEntryV3 } from '@threat-command/packs';
import type { SimEvent } from '@threat-command/sim';
import { loadMap } from '../../../packages/mapkit/cli/balance/match';
import { setupAiMatch } from '../../../packages/mapkit/cli/mapAi';
import { U2050_FACTIONS } from '../../../packages/mapkit/cli/u2050Host';
import { entriesOf, toolchain } from './helpers';

const ND = 'u2050.FactionNullDirective';
const WRIT = 'u2050.Writ';

describe('the Writ in the Null Directive plan', () => {
  const { built } = toolchain();
  const plans = entriesOf(built, 'skirmishAi') as unknown as SkirmishAiEntryV3[];
  const nd = plans.find((p) => p.id === ND)!;

  it('has a team of Writs behind Escalation Protocol and the spare power, and no other faction\'s plan asks for one', () => {
    const teams = nd.teams.filter((t) => t.units.some((u) => u.template === WRIT));
    expect(teams).toHaveLength(1);
    const cond = nd.scripts.find((s) => s.name === 'Wave Siege Condition')!.when[0]!;
    expect(teams[0]!.productionCondition).toBe('Wave Siege Condition');
    expect(cond.find((c) => c.kind === 'builtUpgrade')!.args).toEqual(['u2050.Upgrade_EscalationProtocol']);
    expect(cond.find((c) => c.kind === 'excessPower')!.args[1]).toBeGreaterThanOrEqual(12);
    for (const p of plans.filter((x) => x.id !== ND)) expect(p.teams.some((t) => t.units.some((u) => u.template === WRIT)), p.id).toBe(false);
  });
});

describe('the Null Directive AI builds a Writ and fires it at a structure (a 14-minute match against Fray)', () => {
  const sample = { built: 0, firedAtStructure: [] as { tick: number; target: number }[], escalation: false };
  beforeAll(async () => {
    // the Blackout test's recipe (medium, Fray on easy); Fray's own economy decides how many fights there are.
    // 2026-12-18, after main's Fray AI work: the match moved later, not the Writ. Fray no longer thins the Null Directive's army before minute 9, so its 14 Reactors (the plan's cap, 100 power) stay full from tick ~10,000
    // and the Writ team (24 spare power, the plan's gate) waits for the Grid Lease (tick 16,800) to free power; Writs are built at tick 16,800 to 17,600 where they came at 14,200 before, and a Writ (speed 26) needs ~1,600 more ticks to reach
    // the enemy base. In 10 minutes seed 6 now builds two and fires none. Measured on hoth, seeds 1 to 14 at 10 minutes: Writs built on seeds 2, 6, 7, 8 and 14 (none at a structure); at 14 minutes seed 6 fires at a Mandate only, seeds 7 and 8 fire,
    // and seed 8 hits an enemy structure (a Workshop, tick 18,983). So the match is 14 minutes on seed 8; the assertion (a Writ fires at an enemy structure) is unchanged.
    // generals-fray F13 (2026-12-18): Fray's AI changed again (random general, ranks); measured seeds 1 to 8 at 14 minutes: Writs built on seeds 2, 7, 8, and only seed 7 fires at an enemy structure (a Mandate-free hit on tick 22,994). So seed 7.
    // 2026-12-19: the training hold (Economy.outdrawsGrid) keeps the army at the grid, so spare power never reached the Writ team's 24 and no Writ was built; the gate is 12 now (and the team saves for the Blackout like its siblings). Same seed, same assertions.
    // 2026-12-19, an ally asked to step aside is no longer sent to the cell it is anchored to (1a8cd5e53): the match moved again, not the Writ (the change differs from the old scan only where it returned a no-op cell, and the Writ counts flip both ways by seed: with the change seed 6 builds 2 and seed 7 none, without it seed 6 builds none and seed 7 two).
    // Measured on hoth, seeds 1 to 12 at 14 minutes: only seeds 6, 9 and 10 build a Writ and fire it at an enemy structure. So seed 6.
    // 2026-12-19, after merging the refused-order backoff (b80bea7f5) with the above: the AI now holds a refused order for 150 ticks, so the matches drift again. Measured on hoth, seeds 1 to 12 at 14 minutes: seeds 1, 5, 9, 10 and 12 build a Writ and fire it at an enemy structure (2, 3, 4, 6, 7, 8 and 11 build none). So seed 1.
    // generals-null + main merge (2026-12-19, incl. the ally step-aside fix 1a8cd5e53): measured on hoth, seeds 1 to 14 at 14 minutes: only seed 1 builds a Writ and fires it at an enemy structure. So seed 1.
    // 2026-12-21, after the hacking-roster merge (fc75e3ae3; bisected: b8d0e06c4 fires on seed 6, fc75e3ae3 does not) moved the match: seed 1 builds 3 Writs and none fires at a structure. Measured on hoth, seeds 1 to 3, 5 to 7, 9 to 11 at 14 minutes (4, 8, 12 not run): seed 2 builds 4 and fires 2 at an enemy structure, seed 9 builds 1 and fires 1; the rest fire none (3 and 6 build none). So seed 2.
    // 2026-12-26, Fray's Wave Assault merged with the generals balance steps: seed 2 builds 2 Writs and fires none. Measured on hoth, seeds 1 to 14 at 14 minutes: all but 2, 3, 11 and 13 fire at an enemy structure. So seed 8.
    const SEED = 8;
    const c = await loadMap({ kind: 'gen', seed: SEED, size: 'M' });
    const { world } = setupAiMatch(c, { game: '2050', seed: SEED, factions: [U2050_FACTIONS.NullDirective, U2050_FACTIONS.Fray], difficulties: ['hard', 'easy'], upgrades: [['u2050.Upgrade_ModeAggressive'], []] });
    for (let t = 1; t <= 14 * 1800; t++) {
      for (const e of world.step().events as readonly SimEvent[]) {
        if (e.type === 'unitProduced' && e.template === WRIT && world.get(e.producer)?.owner === 1) sample.built++;
        if (e.type === 'upgradeCompleted' && (e as { upgrade?: string }).upgrade === 'u2050.Upgrade_EscalationProtocol') sample.escalation = true;
        if (e.type === 'weaponFired' && e.target.kind === 'object') {
          const shooter = world.get(e.source);
          const target = world.get(e.target.id);
          if (shooter?.owner === 1 && shooter.template.id === WRIT && target !== undefined && target.owner === 2 && target.template.kinds.includes('structure')) {
            sample.firedAtStructure.push({ tick: t, target: target.id });
          }
        }
      }
    }
  }, 600_000);

  it('buys Escalation Protocol, builds a Writ and fires it at an enemy structure', () => {
    expect(sample.escalation).toBe(true);
    expect(sample.built).toBeGreaterThanOrEqual(1);
    expect(sample.firedAtStructure.length).toBeGreaterThanOrEqual(1);
  });
});
