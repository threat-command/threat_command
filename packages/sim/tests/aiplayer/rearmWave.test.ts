// A wave team that was sent once and stands idle keeps its slot for the rest of the game (the attack hook is one-shot), so nothing new is built for it, the bank grows and the side far ahead does
// not close a won game (ai-roster close). The plan's late global script `Rearm Waves` (`skirmishRearmWave`) arms such a team again once the escalation level is reached.
import { describe, expect, it } from 'vitest';
import { act, cmpOf, cond, script, teamDef } from './harness';
import { ARGENT, game } from './tapGame';
import type { G } from './tapGame';

const SECOND = 30;
const LATE = 120;

/** A wave team with the one-shot attack hook (it never fires here: no launch flag) and the plan's late global script. */
const plan = {
  teams: [teamDef('Wave', { units: [{ template: 'u2050.Warden', min: 1, max: 1 }], genericHooks: ['Attack Hook'] })],
  scripts: [
    script('Attack Hook', { subroutine: true, oneShot: true, when: [[cond('flag', '_LAUNCH_ATTACK', true)]], then: [] }),
    script('Rearm Waves', { delayTicks: SECOND, when: [[cond('counter', '_ESCALATION', cmpOf('ge'), LATE)]], then: [act('skirmishRearmWave')] }),
  ],
};

/** An active team of two Wardens whose attack hook is spent, as after one wave. */
function sent(): G {
  const g = game(ARGENT, plan);
  g.team(g.make('u2050.Warden', ARGENT, 300, 600), g.make('u2050.Warden', ARGENT, 330, 600));
  g.tick(2);
  g.ai.teams.instances[0]!.hookArmed[0] = false;
  return g;
}
const armed = (g: G): boolean => g.ai.teams.instances[0]!.hookArmed[0] === true;

describe('the late re-arm script (skirmishRearmWave)', () => {
  it('control: a spent hook stays spent before the escalation level, however long the team stands idle', () => {
    const g = sent();
    g.ai.rules.setCounter('_ESCALATION', LATE - 1);
    g.tick(20 * SECOND);
    expect(armed(g)).toBe(false);
  });

  it('arms the hook of an idle sent team once the escalation level is reached', () => {
    const g = sent();
    g.ai.rules.setCounter('_ESCALATION', LATE);
    g.tick(2 * SECOND);
    expect(armed(g)).toBe(true);
  });

  it('leaves a team that is still marching alone', () => {
    const g = sent();
    const inst = g.ai.teams.instances[0]!;
    g.world.enqueue({ type: 'move', player: ARGENT, objects: [...inst.members], to: { x: 2000, y: 2000 } }, 'ai');
    g.ai.rules.setCounter('_ESCALATION', LATE);
    g.tick(SECOND); // under way for a second, far from there yet
    expect(armed(g)).toBe(false);
  });

  it('arms it again after the march ends and the team stands idle', () => {
    const g = sent();
    const inst = g.ai.teams.instances[0]!;
    g.world.enqueue({ type: 'move', player: ARGENT, objects: [...inst.members], to: { x: 330, y: 700 } }, 'ai');
    g.ai.rules.setCounter('_ESCALATION', LATE);
    g.tick(SECOND);
    expect(armed(g)).toBe(false);
    g.tick(30 * SECOND);
    expect(armed(g)).toBe(true);
  });
});
