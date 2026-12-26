// The Hush's pulse rule (aiplayer/doctrine/hush.ts, docs/components/silence.md). The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at a time as the controller drives it;
// the units and powers are the 2050 rules. It presses when the enemy ability holders and aura sources within 200 are worth 400 credits or more, and never on nothing. Every press it makes must be
// one the sim accepts (no `commandRejected`), and each press is one `specialPowerFired` event.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const PULSE = 'u2050.Ability_HushPulse';
/** Ticks after which the pulse is ready (its reload is 60 s, and the first press is ready that long after the Hush appears). */
const READY = 1850;

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Jammers', { units: [{ template: 'u2050.Hush', min: 1, max: 1 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  const events: SimEvent[] = [];
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      events.push(...w.run(1));
      ai.update(ctx());
    }
  };
  const team = (...units: { id: ObjectId }[]): void => {
    const inst = ai.teams.createInstance(0, true);
    for (const u of units) ai.teams.join(inst, u.id);
  };
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max; i++) {
      if (done()) return true;
      tick(1);
    }
    return done();
  };
  return { ...w, ai, issued, events, tick, team, until };
}
type G = ReturnType<typeof game>;

const pulse = (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === PULSE;
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const pulsesFired = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'specialPowerFired' && 'source' in e && e.source !== undefined && e.power === PULSE);

describe('the Hush pulse rule: press on an enemy ability holder or aura source in reach', () => {
  it('presses when an enemy Static (an aura) and Vesper (an ability) stand within 200 of the Hush, and the sim accepts it', () => {
    const g = game();
    const hush = g.make('u2050.Hush', ME, 500, 500);
    g.run(READY);
    g.make('u2050.Static', FOE, 600, 600);
    g.make('u2050.Vesper', FOE, 560, 680);
    g.team(hush);
    expect(g.until(() => g.issued.some(pulse), 120), 'the rule gives a pulse order').toBe(true);
    expect(g.issued.find(pulse)).toMatchObject({ objects: [hush.id] });
    g.tick(4);
    expect(pulsesFired(g)).toHaveLength(1); // one press, one use event
    expect(rejected(g)).toEqual([]);
  });

  it('does not press at an enemy Sabre alone (no aura, no ability) within 200, nor at a Static beyond 200', () => {
    const g = game();
    const hush = g.make('u2050.Hush', ME, 500, 500);
    g.run(READY);
    g.make('u2050.Sabre', FOE, 600, 560);
    g.make('u2050.Static', FOE, 500, 760); // 260 from the Hush
    g.team(hush);
    g.tick(120);
    expect(g.issued.some(pulse)).toBe(false);
    expect(pulsesFired(g)).toHaveLength(0);
  });
});
