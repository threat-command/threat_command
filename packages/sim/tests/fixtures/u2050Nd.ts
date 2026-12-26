// A flat-map world on the committed 2050 ruleset with the Null Directive as player 1 and Argent as player 2 (enemies), the real engine parts, for the tests of the Null Directive's power
// upkeep and cards (FI-7 N). `u2050World` (u2050.ts) has no Null Directive player and its players are shared by many tests, so this is its own fixture.
import type { PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import type { RulesFiles } from './u2050';
import { loadU2050Files } from './u2050';

export const ND = 1;
export const FOE = 2;

export interface NdWorld {
  world: World;
  make(template: string, owner: number, x: number, y: number): SimObject;
  /** An unfinished object: it draws and supplies nothing until `world.buildComplete`. */
  start(template: string, owner: number, x: number, y: number): SimObject;
  run(n: number): SimEvent[];
}

/** Player 1 the Null Directive (with its two level cards bought unless `cards` is false; `nullSetup` grants it upgrades and sciences at the start, as a general's lobby choice does), player 2 Argent. `edit` may change the rules files before they compile. */
export function ndWorld(seed = 1, edit?: (files: RulesFiles) => void, cards = true, nullSetup?: Pick<PlayerSetup, 'upgrades' | 'sciences'>): NdWorld {
  const files = loadU2050Files();
  edit?.(files);
  const content = compileContent(rulesetFromFiles(files));
  const map = flat(300, 300, 0);
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: ND, faction: 'u2050.FactionNullDirective', color: 1, money: 100000, relations: [{ with: FOE, relation: 'enemies' }], ...nullSetup },
    { index: FOE, faction: 'u2050.FactionArgent', color: 2, money: 100000 },
  ];
  const world = createSim({ seed, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  if (cards) world.services.economy.addSkillPoints(ND, 4000); // rank 3: a purchase point for each level
  return {
    world,
    make(template, owner, x, y) {
      const o = world.create(template, owner, { x, y, z: 0 }, 0);
      world.buildComplete(o);
      return o;
    },
    start(template, owner, x, y) {
      const o = world.create(template, owner, { x, y, z: 0 }, 0, { underConstruction: true });
      o.constructionPercent = 0;
      return o;
    },
    run(n) {
      const out: SimEvent[] = [];
      for (let i = 0; i < n; i++) out.push(...world.step().events);
      return out;
    },
  };
}
