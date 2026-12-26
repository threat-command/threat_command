// The Null Directive's flush on the SHIPPED plan (docs/components/tap.md, an outside review said "the AI never flushes a Tap"). flush.test.ts injects an Argent Cipher; this one runs the real
// compiled Null Directive plan from the committed pack: an enemy Tap sits in a Null Directive structure, and the plan must end it (no upgrade is bought: a Mite walks to the
// structure and the sim's flush kills the Tap). Each test first shows the Tap went in, so a rule that does nothing cannot pass.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, PlayerSetup, SimEvent } from '../../src';
import { createReadonlyView } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ND = 1;
const KILN = 2;
const SECOND = 30;
const PLAYERS: PlayerSetup[] = [
  { index: ND, faction: 'u2050.FactionNullDirective', color: 1, money: 100000, relations: [{ with: KILN, relation: 'enemies' }] },
  { index: KILN, faction: 'u2050.FactionKiln', color: 2, money: 100000 },
];

/** The real Null Directive AI of the shipped pack, driven one tick at a time as the controller drives it. */
function game(driveAi = true) {
  const w = u2050World(1, undefined, 2400, undefined, PLAYERS);
  const view = createReadonlyView(w.world);
  const plan = w.world.content.skirmishAi.get('u2050.FactionNullDirective');
  if (plan === undefined) throw new Error('the pack has no Null Directive plan');
  expect(plan.doctrine?.features, 'the shipped plan carries the doctrine block').toContain('abilities');
  const ai = new AiPlayer(ND, 'normal', plan);
  const all: SimEvent[] = [];
  let events: SimEvent[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c: Command) => { w.world.enqueue(c, 'ai'); }, emit: () => {}, events });
  ai.ctx = ctx();
  ai.w = view;
  const g = {
    ...w, ai, all,
    tick(n = 1): void {
      for (let i = 0; i < n; i++) {
        events = w.run(1);
        all.push(...events);
        if (driveAi) ai.update(ctx());
      }
    },
    until(done: () => boolean, max: number): boolean {
      for (let i = 0; i < max; i++) {
        if (done()) return true;
        g.tick(1);
      }
      return done();
    },
  };
  return g;
}
type G = ReturnType<typeof game>;

const flushed = (g: G, building: number): boolean => g.all.some((e) => e.type === 'tapEnded' && e.reason === 'flushed' && e.building === building);

/** A Null Directive base: a Core, the Fabricator that trains Mites, a Reactor for the Tap to sit in, an Audit beside it (a detector marks the Tap), and a Mite in the open. */
function base(g: G) {
  g.make('u2050.Core', ND, 300, 1200);
  g.make('u2050.Fabricator', ND, 300, 1000);
  const reactor = g.make('u2050.Reactor', ND, 1000, 1200);
  g.make('u2050.Audit', ND, 1000, 1280);
  const mite = g.make('u2050.Mite', ND, 500, 1200);
  return { reactor, mite };
}

describe('the shipped Null Directive plan flushes an enemy Tap', () => {
  it('a Kiln Splicer inside a Reactor: the Tap is marked and flushed, with no upgrade', () => {
    const g = game();
    const { reactor } = base(g);
    const splicer = g.make('u2050.Splicer', KILN, 1000, 1000);
    g.world.enqueue({ type: 'enterAndCollide', player: KILN, objects: [splicer.id], target: reactor.id, kind: 'tap' });
    expect(g.until(() => g.all.some((e) => e.type === 'tapPlaced' && e.building === reactor.id), 900)).toBe(true); // the Tap is in
    expect(g.until(() => flushed(g, reactor.id), 120 * SECOND)).toBe(true); // a hacker of the plan, with no upgrade, ends the Tap
    expect(g.ai.doctrine.abilities.flushes.size === 0 || [...g.ai.doctrine.abilities.flushes.keys()].every((id) => g.world.get(id)?.template.id === 'u2050.Mite')).toBe(true);
  });

  it('control: with the AI switched off the same Tap stays in the Reactor (the AI is what ends it)', () => {
    const g = game(false);
    const { reactor } = base(g);
    const splicer = g.make('u2050.Splicer', KILN, 1000, 1000);
    g.world.enqueue({ type: 'enterAndCollide', player: KILN, objects: [splicer.id], target: reactor.id, kind: 'tap' });
    expect(g.until(() => g.all.some((e) => e.type === 'tapPlaced' && e.building === reactor.id), 900)).toBe(true);
    g.tick(150 * SECOND);
    expect(flushed(g, reactor.id)).toBe(false);
    expect(g.all.some((e) => e.type === 'tapEnded' && e.building === reactor.id)).toBe(false);
  });

  it('control: the same base with no Tap in it flushes nothing', () => {
    const g = game();
    const { reactor } = base(g);
    g.tick(60 * SECOND);
    expect(flushed(g, reactor.id)).toBe(false);
    expect(g.all.some((e) => e.type === 'tapPlaced')).toBe(false);
  });
});
