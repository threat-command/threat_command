// The skirmish AI's engine-extension actions for the 2050 plans, on the committed ruleset (content/packs/u2050-rules) with the real engine parts (decision "2050 AI sim limits"):
// `buildObjectUpgrade` (an object upgrade researched at the AI's own structures; EA's `buildUpgrade` ignores object upgrades). The old 2050 powers were removed in FI-7 F0, so the buff action
// (`skirmishFireSpecialPowerAtOwn`) is covered by the doctrine tests on the made-up faction and the worth-only flag of `skirmishFireSpecialPowerAtMostCost` by tests/aiplayer/m6b.test.ts. The AI is the real one (`AiPlayer`),
// driven by hand as in tests/aiplayer: its commands go into the world's queue as AI commands.
import { describe, expect, it } from 'vitest';
import type { AiScriptDef, Command, ControllerCtx, SimObject } from '../../src';
import { createReadonlyView } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from '../aiplayer/harness';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;

function game(player: number, faction: string) {
  const w = u2050World(1);
  const ai = new AiPlayer(player, 'normal', def({ faction }));
  const view = createReadonlyView(w.world);
  const issued: Command[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  return {
    ...w, ai, issued,
    /** Runs actions as a script's `then` would, after refreshing the AI's context and its scan of the world. */
    act(...actions: AiScriptDef['then']): Command[] {
      ai.ctx = ctx();
      (ai as unknown as { scan(): void }).scan();
      const before = issued.length;
      ai.rules.runActions(actions);
      return issued.slice(before);
    },
    /** A ready module of `power` on `o`, with the power's science owned. */
    arm(o: SimObject, power: string, science: string): void {
      w.world.players[o.owner]!.sciences.add(science);
      for (const s of w.world.powers.slotsOf(o)) if (s.def.id === power) s.setReadyTick(w.world.tick);
    },
  };
}
const step = (kind: string, ...args: unknown[]) => ({ kind, args: args as never });

describe('buildObjectUpgrade: an object upgrade bought at the AI\'s own structures', () => {
  it('researches Plasma Injectors at one Fusion Plant per call, then the next, and stops when both have it; buildUpgrade (EA) ignores it', () => {
    const g = game(ARGENT, 'u2050.FactionArgent');
    const b1 = g.make('u2050.FusionPlant', ARGENT, 300, 300);
    const b2 = g.make('u2050.FusionPlant', ARGENT, 600, 300);
    expect(g.act(step('buildUpgrade', 'u2050.Upgrade_PlasmaInjectors'))).toEqual([]); // AIPlayer.cpp:1762: "is an object, not a player upgrade. Ignoring request."
    expect(g.act(step('buildObjectUpgrade', 'u2050.Upgrade_PlasmaInjectors'))).toEqual([{ type: 'upgrade', player: ARGENT, objects: [b1.id], upgrade: 'u2050.Upgrade_PlasmaInjectors' }]);
    g.run(1);
    expect(g.act(step('buildObjectUpgrade', 'u2050.Upgrade_PlasmaInjectors')).map((c) => (c as { objects: number[] }).objects)).toEqual([[b2.id]]); // b1 has it queued
    expect(g.until(() => b1.upgrades.has('u2050.Upgrade_PlasmaInjectors') && b2.upgrades.has('u2050.Upgrade_PlasmaInjectors'), 3000)).toBe(true);
    expect(g.events.filter((e) => e.type === 'upgradeCompleted')).toHaveLength(2);
    expect(g.act(step('buildObjectUpgrade', 'u2050.Upgrade_PlasmaInjectors'))).toEqual([]);
  });

  it('a named template limits it to that structure type; a player upgrade or an unknown one is not its to buy', () => {
    const g = game(ARGENT, 'u2050.FactionArgent');
    g.make('u2050.FusionPlant', ARGENT, 300, 300);
    expect(g.act(step('buildObjectUpgrade', 'u2050.Upgrade_PlasmaInjectors', 'u2050.DrillYard'))).toEqual([]);
    expect(g.act(step('buildObjectUpgrade', 'u2050.Upgrade_PlasmaInjectors', 'u2050.FusionPlant'))).toHaveLength(1);
    expect(g.act(step('buildObjectUpgrade', 'u2050.Upgrade_MeshUplink'))).toEqual([]); // a player upgrade (the one the Command Hub researches), not an object one
    expect(g.act(step('buildObjectUpgrade', 'u2050.Upgrade_NoSuch'))).toEqual([]);
  });

  it('not without the money', () => {
    const g = game(ARGENT, 'u2050.FactionArgent');
    g.make('u2050.FusionPlant', ARGENT, 300, 300);
    g.world.players[ARGENT]!.money = 0;
    expect(g.act(step('buildObjectUpgrade', 'u2050.Upgrade_PlasmaInjectors'))).toEqual([]);
  });
});
