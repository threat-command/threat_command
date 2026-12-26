// The Fray AI's Sling fires its bunker-buster (docs/components/scrap.md "scrap as ammunition"): at a non-wreck structure, with 40 scrap in hand, the Sling's shell is Weapon_SlingBunkerBuster.
// Bug (Buzz item 0mt0teze0wp2): across 21 aiFray matches the AI built 23 Slings and none fired one, because nothing sent a Sling at a structure: auto-acquire takes the nearest unit first.
// The AI is the real Fray controller with the `abilities` doctrine (player 1). Fixed layouts, hard-coded expected values, seed 1.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { loadU2050Files } from '../fixtures/u2050';

const ME = 1;
const FOE = 2;
const BUSTER = 'u2050.Weapon_SlingBunkerBuster';

interface Game { world: World; events: SimEvent[]; make(template: string, owner: number, x: number, y: number): SimObject; run(n: number): void }

function game(scrap: number): Game {
  const map = flat(200, 160, 0);
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: ME, faction: 'u2050.FactionFray', color: 1, money: 0, relations: [{ with: FOE, relation: 'enemies' }] },
    { index: FOE, faction: 'u2050.FactionKiln', color: 2, money: 0 },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(ME, { difficulty: 'normal', doctrine: ['abilities'] }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  (world.players[ME] as { scrap?: number }).scrap = scrap;
  const events: SimEvent[] = [];
  return {
    world,
    events,
    make(template, owner, x, y) {
      const o = world.create(template, owner, { x, y, z: 0 }, 0);
      world.buildComplete(o);
      return o;
    },
    run(n) {
      for (let i = 0; i < n; i++) events.push(...world.step().events);
    },
  };
}

const shots = (g: Game, weapon: string): number => g.events.filter((e) => e.type === 'weaponFired' && (e as { weapon?: string }).weapon === weapon).length;
const rejected = (g: Game): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');

describe('the Sling rule: a Sling with scrap shoots an enemy structure with the bunker-buster', () => {
  it('a Fray Sling with 724 scrap, an enemy Hub 250 away and and a fresh enemy Stalker every 150 ticks fires the bunker-buster (seed 1)', () => {
    const g = game(724);
    g.make('u2050.CommandHub', ME, 300, 300);
    g.make('u2050.Sling', ME, 600, 300);
    g.make('u2050.CommandHub', FOE, 850, 300);
    g.make('u2050.Stalker', FOE, 760, 330);
    for (let i = 0; i < 6; i++) { g.run(150); g.make('u2050.Stalker', FOE, 700, 330); }
    expect(shots(g, BUSTER), 'the buster is fired').toBeGreaterThan(0);
    expect(rejected(g)).toEqual([]);
  });
});
