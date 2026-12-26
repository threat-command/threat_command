// Builds a world from the `fixture:mini` ruleset with the stand-in engine parts (aiFakes.ts), for AI and runner tests.

import type { ComponentFactory, MapSource, PlayerSetup, RulesetInput, SimObject, World } from '../../src';
import { compileContent, createSim, flat } from '../../src';
import { fakeParts, fakeTurretFactory } from './aiFakes';
import { miniStubRuleset as miniRuleset } from './mini';

export interface MiniSimOptions {
  map?: MapSource;
  seed?: number;
  ruleset?: RulesetInput;
  extraFactories?: readonly ComponentFactory[];
  turrets?: boolean;
  players?: readonly PlayerSetup[];
}

export const MINI_PLAYERS: readonly PlayerSetup[] = [
  { index: 1, faction: 'fx.A', color: 1, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.B', color: 2 },
];

/** `extra` factories replace same-typed ones in `base`. */
function mergeByType(base: readonly ComponentFactory[], extra: readonly ComponentFactory[]): ComponentFactory[] {
  const replaced = new Set(extra.map((f) => f.type));
  return [...base.filter((f) => !replaced.has(f.type)), ...extra];
}

export interface MiniSim {
  world: World;
  spawn(template: string, owner: number, x: number, y: number, yaw?: number): SimObject;
  run(ticks: number): void;
}

export function miniSim(opts: MiniSimOptions = {}): MiniSim {
  const map = opts.map ?? flat(120, 80);
  const parts = fakeParts(map);
  const world = createSim({
    seed: opts.seed ?? 1,
    content: compileContent(opts.ruleset ?? miniRuleset()),
    map,
    players: opts.players ?? MINI_PLAYERS,
    factories: mergeByType([...parts.factories, ...(opts.turrets === true ? [fakeTurretFactory()] : [])], opts.extraFactories ?? []),
    services: parts.services,
    debugCommands: true,
  });
  parts.engine.bind(world);
  return {
    world,
    spawn: (template, owner, x, y, yaw = 0) => world.create(template, owner, { x, y, z: 0 }, yaw),
    run(ticks: number) {
      for (let i = 0; i < ticks; i++) world.step();
    },
  };
}

/** A ruleset where Crusaders also carry a fixture turret. */
export function rulesetWithTurrets(): RulesetInput {
  const base = miniRuleset();
  return {
    ...base,
    objects: base.objects.map((o) =>
      o.id === 'fx.Crusader' ? { ...o, components: [...(o.components ?? []), { key: 'turret', type: 'fixture.turret', config: {} }] } : o,
    ),
  };
}
