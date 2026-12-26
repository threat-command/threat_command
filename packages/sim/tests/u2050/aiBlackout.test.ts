// The skirmish AI's Blackout action (WP7, docs/components/skirmish-ai.md): `skirmishFireBlackout <power> [minimum engaged] [reach]` launches the no-target power from the AI's Blackout when it is
// ready and at least `minimum` of the AI's units are in an engagement within `reach` of an enemy structure. The AI is the real one (`AiPlayer`), driven by hand as in aiHack.test.ts.
import { describe, expect, it } from 'vitest';
import type { AiScriptDef, Command, ControllerCtx } from '../../src';
import { createReadonlyView } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from '../aiplayer/harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1;
const ENEMY = 2;
const POWER = 'u2050.Power_Blackout';
const step = (kind: string, ...args: unknown[]) => ({ kind, args: args as never });

function game() {
  const w = u2050World(1);
  const ai = new AiPlayer(ME, 'normal', def({ faction: 'u2050.FactionNullDirective' }));
  const view = createReadonlyView(w.world);
  const issued: Command[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  return {
    ...w, ai, issued,
    act(...actions: AiScriptDef['then']): Command[] {
      ai.ctx = ctx();
      (ai as unknown as { scan(): void }).scan();
      const before = issued.length;
      ai.rules.runActions(actions);
      return issued.slice(before);
    },
  };
}

/** A Blackout that has stood 4600 ticks (ready after 4500), an enemy Command Bunker 400 away and `n` Stalkers of the AI next to the Reactor, ordered to attack it (so they are engaged). */
function fight(n: number, attack = true, at = { x: 700, y: 800 }) {
  const g = game();
  const bo = g.make('u2050.Blackout', ME, 300, 300);
  for (let i = 0; i < 4; i++) g.make('u2050.Reactor', ME, 400 + i * 60, 300);
  const reactor = g.make('u2050.CommandBunker', ENEMY, 800, 800);
  const stalkers = Array.from({ length: n }, (_, i) => g.make('u2050.Stalker', ME, at.x + i * 12, at.y));
  g.run(4600);
  if (attack && n > 0) g.world.enqueue({ type: 'attackObject', player: ME, objects: stalkers.map((s) => s.id), target: reactor.id });
  g.run(30);
  return { g, bo, reactor, stalkers };
}

describe('skirmishFireBlackout', () => {
  it('fires the Blackout, no target, when enough units are fighting near an enemy structure; the enemy then loses its power for 300 ticks', () => {
    const { g, bo } = fight(4);
    expect(g.act(step('skirmishFireBlackout', POWER, 4, 350))).toEqual([{ type: 'specialPower', player: ME, objects: [bo.id], power: POWER }]);
    const events = g.run(2);
    expect(events.find((e) => e.type === 'blackoutStarted')).toMatchObject({ by: ME, victims: [ENEMY, 3], durationTicks: 300 });
    expect(g.world.players[ENEMY]!.brownOut).toBe(true);
    expect(g.world.players[ME]!.brownOut).toBe(false);
  });

  it('holds while too few units are fighting, and while the army stands far from any enemy', () => {
    const three = fight(3);
    expect(three.g.act(step('skirmishFireBlackout', POWER, 4, 350))).toEqual([]); // 3 engaged, 4 wanted
    expect(three.g.act(step('skirmishFireBlackout', POWER, 3, 10))).toEqual([]); // fighting 100 from the Bunker's centre, reach 10
    const away = fight(4, false, { x: 200, y: 2200 });
    expect(away.g.act(step('skirmishFireBlackout', POWER, 1, 350))).toEqual([]); // standing 1500 from the Bunker: nobody has a victim
  });

  it('holds before the module is ready (150 s after it stands), and fires only once a tick', () => {
    const g = game();
    g.make('u2050.Blackout', ME, 300, 300);
    const reactor = g.make('u2050.CommandBunker', ENEMY, 800, 800);
    const stalkers = Array.from({ length: 3 }, (_, i) => g.make('u2050.Stalker', ME, 700 + i * 12, 800));
    g.run(4400);
    g.world.enqueue({ type: 'attackObject', player: ME, objects: stalkers.map((s) => s.id), target: reactor.id });
    g.run(30);
    expect(g.act(step('skirmishFireBlackout', POWER, 1, 350))).toEqual([]); // tick 4430, ready at 4500
    g.run(100);
    expect(g.act(step('skirmishFireBlackout', POWER, 1, 350), step('skirmishFireBlackout', POWER, 1, 350))).toHaveLength(1);
  });
});
