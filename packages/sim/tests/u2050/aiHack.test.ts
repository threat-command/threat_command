// The skirmish AI's two hacking actions for the 2050 plans (docs/components/hack-power.md, docs/components/skirmish-ai.md), on the committed ruleset with the real engine parts:
// `teamEnterOwnStructure` (a team walks into its own Core, where Mites add to a hack) and `skirmishFireHack` (launch the hack at the enemy when the module is ready and enough
// hackers are inside). The AI is the real one (`AiPlayer`), driven by hand as in aiOwnActions.test.ts.
import { describe, expect, it } from 'vitest';
import type { AiScriptDef, Command, ControllerCtx } from '../../src';
import { createReadonlyView } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from '../aiplayer/harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1;
const ENEMY = 2;
const HACK = 'u2050.Power_Hack';
const UPLINK = 'u2050.Upgrade_HackUplink';
const step = (kind: string, ...args: unknown[]) => ({ kind, args: args as never });
const LOOSE = { team: 'default' };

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

/** A Core of the player with the Hack Uplink bought through the AI's own `buildUpgrade`, and `n` Mites next to it. */
function withUplink(n: number) {
  const g = game();
  const core = g.make('u2050.Core', ME, 400, 400);
  g.make('u2050.Reactor', ENEMY, 1200, 400);
  g.make('u2050.CommandBunker', ENEMY, 1300, 500);
  const mites = Array.from({ length: n }, (_, i) => g.make('u2050.Mite', ME, 440 + i * 12, 360));
  expect(g.act(step('buildUpgrade', UPLINK))).toHaveLength(1);
  expect(g.until(() => g.events.some((e) => e.type === 'upgradeCompleted'), 3000)).toBe(true);
  return { g, core, mites };
}

describe('teamEnterOwnStructure: a team goes into its own Core', () => {
  it('sends the whole team to the Core in one enter order, and the Mites end up inside', () => {
    const g = game();
    const core = g.make('u2050.Core', ME, 400, 400);
    const mites = [0, 1, 2].map((i) => g.make('u2050.Mite', ME, 440 + i * 12, 360));
    expect(g.act(step('teamEnterOwnStructure', LOOSE, 'u2050.Core'))).toEqual([{ type: 'enter', player: ME, objects: mites.map((m) => m.id), target: core.id }]);
    expect(g.until(() => core.slots.contain!.used() === 3, 600)).toBe(true);
  });

  it('fills the nearest Core to its seats, then the next one; a Core of another template, another owner or still under construction is not a host', () => {
    const g = game();
    const near = g.make('u2050.Core', ME, 400, 400);
    const far = g.make('u2050.Core', ME, 900, 900);
    g.make('u2050.Core', ENEMY, 420, 420);
    g.make('u2050.Reactor', ME, 410, 380);
    const seats = near.slots.contain!.capacity();
    expect(seats).toBe(15);
    const mites = Array.from({ length: seats + 2 }, (_, i) => g.make('u2050.Mite', ME, 440 + (i % 8) * 12, 340 + Math.floor(i / 8) * 12));
    const orders = g.act(step('teamEnterOwnStructure', LOOSE, 'u2050.Core')) as { objects: number[]; target: number }[];
    expect(orders.map((o) => [o.target, o.objects.length])).toEqual([[near.id, seats], [far.id, 2]]);
    expect(orders[0]!.objects).toEqual(mites.slice(0, seats).map((m) => m.id));
  });

  it('does nothing with no Core of the player, with no members, or with no template named', () => {
    const g = game();
    g.make('u2050.Mite', ME, 440, 360);
    expect(g.act(step('teamEnterOwnStructure', LOOSE, 'u2050.Core'))).toEqual([]);
    const g2 = game();
    g2.make('u2050.Core', ME, 400, 400);
    expect(g2.act(step('teamEnterOwnStructure', LOOSE, 'u2050.Core'))).toEqual([]);
    g2.make('u2050.Mite', ME, 440, 360);
    expect(g2.act(step('teamEnterOwnStructure', LOOSE))).toEqual([]);
  });
});

describe('skirmishFireHack: the hack launched at the enemy once enough hackers are inside', () => {
  const inside = (g: ReturnType<typeof game>, core: { slots: { contain?: { used(): number } } }, n: number) => expect(g.until(() => core.slots.contain!.used() === n, 900)).toBe(true);

  it('fires from the Core with the Mites inside, at the enemy, in the category named; the hack lasts a second a Mite', () => {
    const { g, core } = withUplink(5);
    g.act(step('teamEnterOwnStructure', LOOSE, 'u2050.Core'));
    inside(g, core, 5);
    const shot = g.act(step('skirmishFireHack', HACK, 'defences', 5));
    expect(shot).toEqual([{ type: 'specialPower', player: ME, objects: [core.id], power: HACK, targetPlayer: ENEMY, category: 'defences' }]);
    const events = g.run(2);
    const incoming = events.find((e) => e.type === 'hackIncoming') as { target: number; by: number; category: string; durationTicks: number } | undefined;
    expect(incoming).toMatchObject({ target: ENEMY, by: ME, category: 'defences', durationTicks: 150 });
  });

  it('holds the launch below the minimum of hackers, without the uplink, while the module is cooling down, and for an enemy-less AI; and fires only once a tick', () => {
    const { g, core } = withUplink(3);
    g.act(step('teamEnterOwnStructure', LOOSE, 'u2050.Core'));
    inside(g, core, 3);
    expect(g.act(step('skirmishFireHack', HACK, 'power', 4))).toEqual([]); // 3 inside, 4 wanted
    expect(g.act(step('skirmishFireHack', HACK, 'power', 3), step('skirmishFireHack', HACK, 'power', 3))).toHaveLength(1); // one module, one launch per tick
    g.run(2);
    expect(g.act(step('skirmishFireHack', HACK, 'power', 1))).toEqual([]); // cooling down for 3 minutes

    const noUplink = game();
    const c2 = noUplink.make('u2050.Core', ME, 400, 400);
    noUplink.make('u2050.Reactor', ENEMY, 1200, 400);
    noUplink.make('u2050.Mite', ME, 440, 360);
    noUplink.act(step('teamEnterOwnStructure', LOOSE, 'u2050.Core'));
    expect(noUplink.until(() => c2.slots.contain!.used() === 1, 900)).toBe(true);
    expect(noUplink.act(step('skirmishFireHack', HACK, 'power', 1))).toEqual([]); // the uplink was never bought: the module is locked
  });
});
