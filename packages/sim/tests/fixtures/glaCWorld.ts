// A live world of `fixture:glaC` for WP-C's tests. Player 1 is GLA, player 2 USA (enemies of each other), player 3 China (an enemy of USA and GLA), player 4 an ally of GLA, player 5 a civilian (neutral to all);
// relations to any other player are neutral. Object owner 0 is the neutral player (unmanned and unowned objects).
import type { MapSource, PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim, flat } from '../../src';
import { glaCParts, glaCRuleset } from './glaCEngine';

export interface CWorldOptions {
  seed?: number;
  money?: number;
  players?: readonly PlayerSetup[];
  ruleset?: ReturnType<typeof glaCRuleset>;
  cells?: number;
  /** A map with waypoints and areas (the AI's area conditions read them); default a flat map without. */
  map?: MapSource;
}

export interface CWorld {
  world: World;
  /** A finished object; its power modules are ready now (EA starts their recharge at creation; tests that are not about the recharge want them ready). */
  spawn(template: string, owner: number, x: number, y: number, z?: number): SimObject;
  step(n?: number): SimEvent[];
  /** Steps until `done()` or `max` ticks; returns the events seen. */
  until(done: () => boolean, max: number): SimEvent[];
}

export function cWorld(opts: CWorldOptions = {}): CWorld {
  const content = compileContent(opts.ruleset ?? glaCRuleset());
  const map = opts.map ?? flat(opts.cells ?? 120, opts.cells ?? 120);
  const parts = glaCParts(map, content);
  const players: readonly PlayerSetup[] = opts.players ?? [
    { index: 1, faction: 'fxg.FactionGla', color: 1, money: opts.money ?? 5000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }, { with: 4, relation: 'allies' }] },
    { index: 2, faction: 'fx.FactionUsa', color: 2, money: opts.money ?? 5000, relations: [{ with: 3, relation: 'enemies' }] },
    { index: 3, faction: 'fx.FactionChina', color: 3, money: opts.money ?? 5000 },
    { index: 4, faction: 'fx.FactionUsa', color: 4, money: 0 },
    { index: 5, faction: 'fx.FactionUsa', color: 5, money: 0 }, // a civilian: neutral to everybody
  ];
  const world = createSim({ seed: opts.seed ?? 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const w: CWorld = {
    world,
    spawn(template, owner, x, y, z = 0) {
      const o = world.create(template, owner, { x, y, z }, 0);
      world.buildComplete(o);
      for (const slot of world.powers.slotsOf(o)) slot.setReadyTick(world.tick);
      return o;
    },
    step(n = 1) {
      const out: SimEvent[] = [];
      for (let i = 0; i < n; i++) out.push(...world.step().events);
      return out;
    },
    until(done, max) {
      const out: SimEvent[] = [];
      for (let i = 0; i < max && !done(); i++) out.push(...world.step().events);
      return out;
    },
  };
  return w;
}
