// A live world of `fixture:m6bC` for WP-C's tests (same shape as `m6bWorld`): player 1 (USA-like) and player 2 (China-like) are enemies; player 3 is an ally of player 1.
import type { PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim, flat } from '../../src';
import { m6bCParts, m6bCRuleset } from './m6bCEngine';

export interface CWorldOptions { seed?: number; money?: number; players?: readonly PlayerSetup[]; ruleset?: ReturnType<typeof m6bCRuleset>; cells?: number }

export interface CWorld {
  world: World;
  spawn(template: string, owner: number, x: number, y: number, z?: number): SimObject;
  step(n?: number): SimEvent[];
  /** Runs until `done()` or `max` ticks; returns the tick it stopped at. */
  until(done: () => boolean, max: number): number;
}

export function cWorld(opts: CWorldOptions = {}): CWorld {
  const content = compileContent(opts.ruleset ?? m6bCRuleset());
  const map = flat(opts.cells ?? 120, opts.cells ?? 120);
  const parts = m6bCParts(map, content);
  const players: readonly PlayerSetup[] = opts.players ?? [
    { index: 1, faction: 'fx.FactionUsa', color: 1, money: opts.money ?? 5000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'allies' }] },
    { index: 2, faction: 'fx.FactionChina', color: 2, money: opts.money ?? 5000 },
    { index: 3, faction: 'fx.FactionUsa', color: 3, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
  ];
  const world = createSim({ seed: opts.seed ?? 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const self: CWorld = {
    world,
    spawn(template, owner, x, y, z = 0) {
      const o = world.create(template, owner, { x, y, z }, 0);
      world.buildComplete(o);
      // a power module starts recharging when its object is finished (EA); the tests that are not about the recharge want it ready now
      for (const slot of world.powers.slotsOf(o)) slot.setReadyTick(world.tick);
      return o;
    },
    step(n = 1) {
      const out: SimEvent[] = [];
      for (let i = 0; i < n; i++) out.push(...world.step().events);
      return out;
    },
    until(done, max) {
      for (let i = 0; i < max && !done(); i++) world.step();
      return world.tick;
    },
  };
  return self;
}
