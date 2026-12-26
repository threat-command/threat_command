// The Audit's mark (docs/skins/2050/null-directive.md; the rule in aiplayer/doctrine/audit.ts): the Null Directive AI presses the mark on the visible enemy object that most of its units are
// shooting, when at least three are. The AI is the real one (`AiPlayer` of the Null Directive, player 1), driven one tick at a time as the controller drives it, on the 2050 rules. Reload 30 s = 900 ticks.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { auditsOf } from '../../src/combat/audit';
import { def, scriptedRng } from './harness';
import { FOE, ND, ndWorld } from '../fixtures/u2050Nd';

const AUDIT = 'u2050.Ability_AuditMark';

function game() {
  const w = ndWorld(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ND, 'normal', withDoctrine(def({ faction: 'u2050.FactionNullDirective' }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng(); // throws on a draw: none of these rules may draw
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
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max; i++) {
      if (done()) return true;
      tick(1);
    }
    return done();
  };
  /** Runs the world (the AI idle) to tick `t`, so that the power's reload is over. */
  const to = (t: number): void => {
    while (w.world.tick < t) w.run(1);
  };
  return { ...w, ai, issued, events, tick, until, to };
}
type G = ReturnType<typeof game>;

const pressOf = (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === AUDIT;
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const sturdy = (o: SimObject): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};

describe('auditMark: the Audit marks what its side is shooting', () => {
  it('marks the Dart that three Stalkers are all shooting', () => {
    const g = game();
    const audit = g.make('u2050.Audit', ND, 500, 500);
    sturdy(audit);
    const dart = g.make('u2050.Dart', FOE, 580, 500);
    sturdy(dart);
    for (const [x, y] of [[540, 540], [540, 460], [520, 500]] as const) sturdy(g.make('u2050.Stalker', ND, x, y));
    g.to(905);
    expect(g.until(() => g.issued.some(pressOf), 120), 'the rule presses').toBe(true);
    expect(g.issued.find(pressOf)).toMatchObject({ objects: [audit.id], target: dart.id });
    g.tick(3);
    expect(auditsOf(g.world)?.markOn(dart.id, g.world.tick)).toBeDefined();
    expect(rejected(g)).toEqual([]);
  });

  it('holds it when only two of its units are shooting the Dart', () => {
    const g = game();
    const audit = g.make('u2050.Audit', ND, 500, 500);
    sturdy(audit);
    const dart = g.make('u2050.Dart', FOE, 580, 500);
    sturdy(dart);
    for (const [x, y] of [[520, 560], [520, 440]] as const) sturdy(g.make('u2050.Stalker', ND, x, y));
    g.to(905);
    g.tick(150);
    expect(g.issued.filter(pressOf)).toEqual([]);
    expect(rejected(g)).toEqual([]);
  });
});
