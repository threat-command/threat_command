// The Ripper's Pounce (docs/skins/2050/null-directive.md; the rule in aiplayer/doctrine/pounce.ts): the Null Directive AI leaps a Ripper onto a visible enemy just out of saw reach, and only
// where the jet pack can land: a target the component would refuse (no free spot near it, as at the middle of a big structure) is a refused order, so the rule holds it. The AI is the real one
// (`AiPlayer` of the Null Directive, player 1), driven one tick at a time as the controller drives it, on the 2050 rules.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from './harness';
import { FOE, ND, ndWorld } from '../fixtures/u2050Nd';

const POUNCE = 'u2050.Ability_RipperPounce';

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
  const to = (t: number): void => {
    while (w.world.tick < t) w.run(1);
  };
  return { ...w, ai, issued, events, tick, to };
}

const press = (c: Command): boolean => c.type === 'specialPower' && c.power === POUNCE;
const rejected = (events: SimEvent[]): SimEvent[] => events.filter((e) => e.type === 'commandRejected');
const sturdy = (o: SimObject): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};

describe('pounce: the Ripper leaps only where it can land', () => {
  it('leaps onto a Warden 90 away', () => {
    const g = game();
    const ripper = g.make('u2050.Ripper', ND, 500, 500);
    sturdy(ripper);
    sturdy(g.make('u2050.Warden', FOE, 590, 500));
    g.to(755);
    g.tick(60);
    expect(g.issued.find(press)).toMatchObject({ objects: [ripper.id] });
    expect(rejected(g.events)).toEqual([]);
  });

  it('holds it at an enemy Workshop, where the jet pack finds no free spot', () => {
    const g = game();
    const ripper = g.make('u2050.Ripper', ND, 500, 500);
    sturdy(ripper);
    sturdy(g.make('u2050.Workshop', FOE, 560, 530));
    g.to(755);
    g.tick(60);
    expect(rejected(g.events)).toEqual([]);
    expect(g.issued.filter(press)).toEqual([]);
    expect(rejected(g.events)).toEqual([]);
  });
});
