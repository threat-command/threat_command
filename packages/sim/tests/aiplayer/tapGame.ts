// The fixed-layout game of the Tap tests (FI-5g G2 and G3): the real 2050 rules, with the real AI driven as the controller drives it (the same loop as the sim does).
import type { Command, ControllerCtx, ObjectId, SimEvent, SimObject, SkirmishAiDef } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

export const ARGENT = 1;
export const KILN = 2;
export const SIZE = 2400;

const FACTION_OF: Record<number, string> = { 1: 'u2050.FactionArgent', 2: 'u2050.FactionKiln', 3: 'u2050.FactionFray' };

/** A 2050 game on a map of SIZE with the AI of `me`, its hacker team 0, and its rng stream counted (`draws`). */
export function game(me: number, over: Partial<SkirmishAiDef> = {}) {
  const w = u2050World(1, undefined, SIZE);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(me, 'normal', withDoctrine(def({ faction: FACTION_OF[me] as string, teams: [teamDef('Hackers', { units: [{ template: 'u2050.Cipher', min: 1, max: 1 }] })], ...over }), ['abilities']));
  const issued: Command[] = [];
  let events: SimEvent[] = [];
  const all: SimEvent[] = [];
  const rng = scriptedRng();
  let draws = 0;
  const counted = new Proxy(rng, { get: (t, k, r) => { draws++; return Reflect.get(t, k, r); } });
  const ctx = (): ControllerCtx => ({
    tick: w.world.tick,
    world: view,
    rng: counted,
    issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); },
    emit: () => {},
    events,
  });
  ai.ctx = ctx();
  ai.w = view;
  const g = {
    ...w, ai, issued, all,
    draws: (): number => draws,
    tick(n = 1): void {
      for (let i = 0; i < n; i++) {
        events = w.run(1);
        all.push(...events);
        ai.update(ctx());
      }
    },
    until(done: () => boolean, max: number): boolean {
      for (let i = 0; i < max; i++) {
        if (done()) return true;
        g.tick(1);
      }
      return done();
    },
    /** Puts units into one active instance of the AI's team 0, as the team logic does. */
    team(...units: { id: ObjectId }[]): void {
      const inst = ai.teams.createInstance(0, true);
      for (const u of units) ai.teams.join(inst, u.id);
    },
    placed: (): Extract<SimEvent, { type: 'tapPlaced' }>[] => all.filter((e): e is Extract<SimEvent, { type: 'tapPlaced' }> => e.type === 'tapPlaced'),
    missions: () => ai.doctrine.abilities.missions,
  };
  return g;
}
export type G = ReturnType<typeof game>;

export const health = (o: SimObject): number => (o.slots.body?.health ?? 0) / (o.slots.body?.maxHealth ?? 1);
export const dist = (a: { pos: { x: number; y: number } }, b: { pos: { x: number; y: number } }): number => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);

