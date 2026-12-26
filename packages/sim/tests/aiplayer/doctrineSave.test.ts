// Save and reload with the doctrine on (docs/plans/2050-ai-roster.md, task R3): a game whose AI plans carry every doctrine feature is checkpointed mid-game, rebuilt from the
// checkpoint, and must agree with the original on the next tick's hash, and every tick of the next 300, and on the whole state graph. A ledger claim is made at tick 3 so the saved
// state is not empty. Mutation: leave the ledger's claims out of the checkpoint and the check must fail, naming them.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioV2 } from '@threat-command/packs/sim';
import { aiControllerOf, compileContent, createReadonlyView, DOCTRINE_FEATURES, parseScenario, runScenario } from '../../src';
import type { CheckpointCheck, CheckpointConformance, Command, RulesetInput } from '../../src';
import { skirmishParts, skirmishRuleset } from '../fixtures/skirmishEngine';

const FILE = join(fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url)), 'm6-a-ai-waves-n.json');
const scenario = (): ScenarioV2 => {
  const sc = parseScenario(readFileSync(FILE, 'utf8')).scenario as ScenarioV2;
  // the doctrine is in the controller hash, so the recorded hashes of the plan-engine-only run do not apply; this test checks the save, not the game
  return { ...sc, hashes: undefined, expect: [] } as unknown as ScenarioV2;
};
/** The fixture ruleset with every plan carrying the given doctrine features. */
const rulesetWith = (features: readonly string[] | null): RulesetInput => {
  const r = skirmishRuleset();
  if (features === null) return r;
  return { ...r, skirmishAi: (r.skirmishAi ?? []).map((p) => ({ ...p, doctrine: { features: [...features] } })) } as RulesetInput;
};

function conform(features: readonly string[] | null, omit?: CheckpointConformance['omit']): { checks: CheckpointCheck[]; claims: number; orders: number } {
  const ruleset = rulesetWith(features);
  const checks: CheckpointCheck[] = [];
  let claims = 0;
  let orders = 0;
  runScenario(scenario(), {
    content: compileContent(ruleset), ruleset, parts: skirmishParts,
    onTick(tick, world) {
      if (tick !== 3) return;
      for (const p of [1, 2, 3]) {
        const ai = aiControllerOf(createReadonlyView(world), p);
        if (ai !== undefined && ai.doctrine.on) { ai.doctrine.ledger.claim('saving', 'fx.NoSuchStructure', 300, tick); claims++; }
        // the abilities registry's remembered team order (abilities.ts), set directly so the saved state is not empty
        if (ai !== undefined && ai.doctrine.has('abilities')) { ai.doctrine.abilities.orders.set('1.0', { type: 'attackMove', player: p, objects: [1], to: { x: 10, y: 10 } } as Command); orders++; }
      }
    },
    checkpoints: { ticks: [3, 400, 900], continueTicks: 300, ...(omit === undefined ? {} : { omit }), onResult: (c) => checks.push(c) },
  });
  return { checks, claims, orders };
}

describe('save and reload mid-game with the doctrine on', () => {
  it('every feature on: the restored world agrees with the original at each checkpoint and for the next 300 ticks, hash for hash and state for state', () => {
    const { checks, claims, orders } = conform([...DOCTRINE_FEATURES]);
    expect(claims).toBeGreaterThan(0); // not vacuous: a doctrine was on and held a claim
    expect(orders).toBeGreaterThan(0); // and the abilities registry held a team order to save
    expect(checks.length).toBe(3);
    expect(checks.filter((c) => !c.ok).map((c) => `tick ${c.tick}: ${c.failure} at ${c.at}: ${c.detail}`)).toEqual([]);
  });

  it('one feature on, as a harness would switch it: the same', () => {
    for (const f of ['ledger', 'composition', 'support']) {
      const { checks } = conform([f]);
      expect(checks.length, f).toBe(3);
      expect(checks.filter((c) => !c.ok).map((c) => `${f} tick ${c.tick}: ${c.failure} ${c.detail}`)).toEqual([]);
    }
  });

  it('composition on: the threat picture and the composed lines are in the saved state, and a checkpoint that forgets one fails', () => {
    // not vacuous: by the first checkpoint after the opening the AI has looked at the enemy and composed lines for its teams
    const ruleset = rulesetWith(['composition']);
    let composed = 0;
    runScenario(scenario(), {
      content: compileContent(ruleset), ruleset, parts: skirmishParts,
      onTick(tick, world) {
        if (tick !== 400) return;
        for (const p of [1, 2, 3]) {
          const ai = aiControllerOf(createReadonlyView(world), p);
          if (ai !== undefined && ai.doctrine.threat !== null && ai.doctrine.lineSets.length > 0) composed++;
        }
      },
    });
    expect(composed).toBeGreaterThan(0);
    for (const field of ['threat', 'lineSets', 'stealthTick']) {
      const omit: CheckpointConformance['omit'] = { field, match: (v: object) => v.constructor.name === 'Doctrine' && field in v };
      let failures: string[];
      try {
        failures = conform(['composition'], omit).checks.filter((c) => !c.ok).map((c) => `${c.failure}: ${c.detail}`);
      } catch (e) {
        failures = [`threw: ${(e as Error).message}`];
      }
      expect(failures.length, `Doctrine.${field}`).toBeGreaterThan(0);
    }
  });

  it('powers and purchases on (R6), alone and together: the same (the real 2050 game with both on is checkpointed by the scenario CLI, see the task report)', () => {
    for (const fs of [['powers'], ['purchases'], ['powers', 'purchases']]) {
      const { checks } = conform(fs);
      expect(checks.length, fs.join()).toBe(3);
      expect(checks.filter((c) => !c.ok).map((c) => `${fs.join()} tick ${c.tick}: ${c.failure} ${c.detail}`)).toEqual([]);
    }
  });

  it('support on (R7): the garrisons, healers, riders to send on and the last attack are saved, and a checkpoint that forgets one fails', () => {
    const run = (omit?: CheckpointConformance['omit']): CheckpointCheck[] => {
      const ruleset = rulesetWith(['support']);
      const checks: CheckpointCheck[] = [];
      let injected = 0;
      runScenario(scenario(), {
        content: compileContent(ruleset), ruleset, parts: skirmishParts,
        onTick(tick, world) {
          if (tick !== 3) return;
          for (const p of [1, 2, 3]) {
            const ai = aiControllerOf(createReadonlyView(world), p);
            if (ai === undefined || !ai.doctrine.has('support')) continue;
            // state the next doctrine pass would prune (no such objects), so the saved copy is what the checkpoint must carry
            ai.doctrine.support.garrisons.push(900001);
            ai.doctrine.support.healers.push(900002);
            ai.doctrine.support.drops.push({ unit: 900003, x: 12, y: 34, since: tick });
            ai.doctrine.support.lastAttack = tick;
            injected++;
          }
          expect(injected).toBeGreaterThan(0);
        },
        checkpoints: { ticks: [3, 400], continueTicks: 300, ...(omit === undefined ? {} : { omit }), onResult: (c) => checks.push(c) },
      });
      return checks;
    };
    expect(run().filter((c) => !c.ok).map((c) => `${c.failure}: ${c.detail}`)).toEqual([]);
    for (const field of ['garrisons', 'healers', 'drops', 'lastAttack']) {
      let failures: string[];
      try {
        failures = run({ field, match: (v: object) => v.constructor.name === 'SupportState' && field in v }).filter((c) => !c.ok).map((c) => `${c.failure}: ${c.detail}`);
      } catch (e) {
        failures = [`threw: ${(e as Error).message}`];
      }
      expect(failures.length, `SupportState.${field}`).toBeGreaterThan(0);
    }
  });

  it('features off (an empty block): the same, and nothing was claimed', () => {
    const { checks, claims } = conform([]);
    expect(claims).toBe(0);
    expect(checks.filter((c) => !c.ok)).toEqual([]);
  });

  it('a checkpoint that forgets a doctrine field fails: the ledger and the doctrine are really saved', () => {
    for (const [cls, field] of [['Ledger', 'nextId'], ['Ledger', 'claims'], ['Doctrine', 'lastPass']] as const) {
      const omit: CheckpointConformance['omit'] = { field, match: (v: object) => v.constructor.name === cls && field in v };
      // forgetting the claim list leaves nothing to hash, so the restored world cannot even be hashed; the other two are hash mismatches
      let failures: string[];
      try {
        failures = conform([...DOCTRINE_FEATURES], omit).checks.filter((c) => !c.ok).map((c) => `${c.failure}: ${c.detail}`);
      } catch (e) {
        failures = [`threw: ${(e as Error).message}`];
      }
      expect(failures.length, `${cls}.${field}`).toBeGreaterThan(0);
    }
  });
});
