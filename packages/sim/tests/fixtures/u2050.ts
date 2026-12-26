// A flat-map world on the committed 2050 ruleset (content/packs/u2050-rules), the real engine parts, for tests that pin 2050 behaviour.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MapSource, PlayerSetup, SimEvent, SimObject, VictoryMode, VictoryRules, VictoryService, World } from '../../src';
import { compileContent, createSim, createVictoryService, flat, realParts, rulesetFromFiles } from '../../src';

const REPO = fileURLToPath(new URL('../../../..', import.meta.url));
export const U2050_RULES = join(REPO, 'content/packs/u2050-rules/rules');

const KINDS = ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'specialPowers', 'skirmishAi'];

export type RulesFiles = Record<string, { entries: unknown[] }>;

export function loadU2050Files(): RulesFiles {
  const files: RulesFiles = {};
  for (const kind of KINDS) {
    const f = join(U2050_RULES, `${kind}.json`);
    if (existsSync(f)) files[kind] = JSON.parse(readFileSync(f, 'utf8')) as { entries: unknown[] };
  }
  return files;
}

export interface U2050World {
  world: World;
  events: SimEvent[];
  make(template: string, owner: number, x: number, y: number, z?: number): SimObject;
  run(n: number): SimEvent[];
  until(done: () => boolean, max: number): boolean;
}

/** Player 1 (Argent), player 2 (Kiln) and player 3 (Fray) are all enemies of one another. `edit` may change the rules files before they compile. */
/** `playerSetups` replaces the three players above (a test that needs the Null Directive). */
/** `mapOf` replaces the flat plane with a map of `size` x `size` cells (a test that needs water, a cliff or a wall beside a point). */
/** `win` (ways to win): the match's `victoryMode`, and `rules` to play it with shorter holds than the shipped constants (the victory service is then made over the finished world). */
export interface WinOptions { victoryMode?: VictoryMode; rules?: VictoryRules }

export function u2050World(seed = 1, edit?: (files: RulesFiles) => void, size = 300, noRushTicks?: number, playerSetups?: PlayerSetup[], mapOf?: (size: number) => MapSource, win: WinOptions = {}): U2050World {
  const files = loadU2050Files();
  edit?.(files);
  const content = compileContent(rulesetFromFiles(files));
  const map = mapOf === undefined ? flat(size, size, 0) : mapOf(size);
  const parts = realParts(map, content);
  const players: PlayerSetup[] = playerSetups ?? [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
    { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000 },
  ];
  // a victory service with other rules needs the world, which needs the service: the world gets a stand-in that hands every call to the real one once it exists
  // persist: transient - a test fixture's hand-off to the real service, which holds the saved record
  let real: VictoryService | null = null;
  const lateVictory: VictoryService | undefined = win.rules === undefined ? undefined : {
    isDefeated: (p) => (real as VictoryService).isDefeated(p),
    winners: () => (real as VictoryService).winners(),
    step: () => (real as VictoryService).step(),
    writeHash: (h) => (real as VictoryService).writeHash(h),
    surrender: (p) => (real as VictoryService).surrender?.(p),
    domination: () => (real as VictoryService).domination?.() ?? null,
    followReplaced: (a, b) => (real as VictoryService).followReplaced?.(a, b),
  };
  const world = createSim({
    seed, content: parts.content ?? content, map, players, factories: parts.factories, services: lateVictory === undefined ? parts.services : { ...parts.services, victory: lateVictory }, debugCommands: true,
    ...(noRushTicks === undefined ? {} : { noRushTicks }),
    ...(win.victoryMode === undefined ? {} : { victoryMode: win.victoryMode }),
  });
  if (win.rules !== undefined) {
    real = createVictoryService(world, win.rules);
    Object.defineProperty(lateVictory, '$state', { value: (real as unknown as { $state: object }).$state, enumerable: true, writable: true, configurable: true }); // a checkpoint saves the real service's record
  }
  parts.bind?.(world);
  const events: SimEvent[] = [];
  const run = (n: number): SimEvent[] => {
    const out: SimEvent[] = [];
    for (let i = 0; i < n; i++) {
      const r = world.step();
      events.push(...r.events);
      out.push(...r.events);
    }
    return out;
  };
  return {
    world,
    events,
    make(template, owner, x, y, z = 0) {
      const o = world.create(template, owner, { x, y, z }, 0);
      world.buildComplete(o);
      return o;
    },
    run,
    until(done, max) {
      for (let i = 0; i < max; i++) {
        run(1);
        if (done()) return true;
      }
      return false;
    },
  };
}
