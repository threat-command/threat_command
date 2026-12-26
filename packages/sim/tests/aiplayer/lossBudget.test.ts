// The loss budget of a hacker team (ai-roster D2, "the AI plays the whole roster"): a plan team with `onUnitDestroyed: "Lost <team>"` and a sibling script `Budget <team>` caps what the
// flush may spend on hackers. Before, the flush bought a hacker whenever none was spare and the budget never saw it (Kiln built 6 Splicers a side on average, 35 in one long game).
import { describe, expect, it } from 'vitest';
import { act, cmpOf, cond, script, teamDef } from './harness';
import { ARGENT, KILN, game } from './tapGame';
import type { G } from './tapGame';

const SECOND = 30;
const CIPHER = 'u2050.Cipher';

/** The compiled shape of a `lossBudget` team: the counter, the loss script the team runs, and the script that holds while the budget is not spent. */
const plan = (budget: number | null) => ({
  teams: [teamDef('Hackers', { units: [{ template: CIPHER, min: 1, max: 1 }], ...(budget === null ? {} : { onUnitDestroyed: 'Lost Hackers' }) })],
  scripts: budget === null ? [] : [
    script('Lost Hackers', { subroutine: true, when: [[cond('always')]], then: [act('incrementCounter', '_LOST_HACKERS', 1)] }),
    script('Budget Hackers', { subroutine: true, when: [[cond('counter', '_LOST_HACKERS', cmpOf('lt'), budget)]], then: [] }),
  ],
});

/** An Argent base with a Muster Point (it trains Ciphers) and an enemy hacker in view near it, which is the sign the flush answers; no Cipher stands, so the flush wants one. */
function wantsAHacker(budget: number | null): G {
  const g = game(ARGENT, plan(budget));
  g.make('u2050.MusterPoint', ARGENT, 300, 600);
  g.make('u2050.Depot', ARGENT, 1000, 1200);
  g.make('u2050.ForwardRelay', ARGENT, 1000, 1330); // a detector: a Splicer standing still is stealthed, and the AI sees only what it perceives
  const splicer = g.make('u2050.Splicer', KILN, 1000, 1900);
  g.world.enqueue({ type: 'move', player: KILN, objects: [splicer.id], to: { x: 1000, y: 1600 } });
  return g;
}
/** Runs `seconds`, killing every Cipher the moment it stands (each one the AI buys is lost, so none is ever spare). */
function playLosing(g: G, seconds: number): void {
  for (let i = 0; i < seconds * SECOND; i++) {
    g.tick(1);
    for (const o of g.world.objects()) if (o.owner === ARGENT && o.template.id === CIPHER) o.slots.body?.kill();
  }
}
const trained = (g: G): number => g.issued.filter((c) => c.type === 'train' && c.template === CIPHER).length;

describe('the flush spends the hacker team loss budget', () => {
  it('control: a team with no loss budget is bought a hacker for as long as none is spare (more than the budget below allows)', () => {
    const g = wantsAHacker(null);
    playLosing(g, 120);
    expect(trained(g)).toBeGreaterThan(2);
  });

  it('with a budget of 2 the flush trains exactly 2 hackers, charges them to the counter, and then stops', () => {
    const g = wantsAHacker(2);
    playLosing(g, 120);
    expect(trained(g)).toBe(2);
    expect(g.ai.rules.counters.get('_LOST_HACKERS')?.value).toBe(2);
  });
});
