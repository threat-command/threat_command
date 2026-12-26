// F14: Ghost Cell's army attacks once it holds stolen units (build-order `mass.stolenAtLeast`, condition `stolenUnits`). The AI is the real Fray Ghost Cell plan of the 2050 rules.
// With the wave flag up and no army yet, nothing launches; one enemy unit taken (the owner change the Jack's Override and the Turncoat card both make) raise the launch flag. The state
// that remembers the taken units is saved and restored.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { loadU2050Files } from '../fixtures/u2050';

const ME = 2;
const TICKS = 900; // thirty seconds: before the AI has built an army that would launch on its own mass

function build(upgrade: string): { world: World; make: (template: string, owner: number, x: number, y: number) => SimObject } {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const map = flat(600, 600, 0);
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
    { index: ME, faction: 'u2050.FactionFray', color: 2, money: 100000, upgrades: [upgrade] },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(ME, { difficulty: 'normal' }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  const make = (template: string, owner: number, x: number, y: number): SimObject => {
    const o = world.create(template, owner, { x, y, z: 0 }, 0);
    world.buildComplete(o);
    return o;
  };
  return { world, make };
}

/** Whether the launch flag rose in `TICKS` ticks, with the wave flag up and `steal` enemy units taken at tick 1. */
function launches(upgrade: string, steal: number): boolean {
  const { world, make } = build(upgrade);
  make('u2050.Dart', 1, 100, 100);
  const targets = [make('u2050.Dart', 1, 400, 300), make('u2050.Dart', 1, 410, 300)];
  world.step();
  const ai = aiControllerOf(createReadonlyView(world), ME)!;
  ai.rules.setFlag('_ATTACK_WAVE', true);
  for (const t of targets.slice(0, steal)) world.changeOwner(t, ME, 'capture');
  for (let i = 0; i < TICKS; i++) {
    world.step();
    if (ai.rules.flags.get('_LAUNCH_ATTACK') === true) return true;
  }
  return false;
}

const GHOST = 'u2050.Upgrade_GeneralGhostCell';

describe('Ghost Cell attacks once it holds stolen units (F14)', () => {
  it('launches with one enemy unit taken', () => {
    expect(launches(GHOST, 1)).toBe(true);
  });

  it('does not launch with none taken', () => {
    expect(launches(GHOST, 0)).toBe(false);
  });

  it('Standard Fray does not launch on stolen units', () => {
    expect(launches('u2050.Upgrade_GeneralWreckers', 2)).toBe(false);
  });

  it('the taken units are saved and restored', () => {
    const a = build(GHOST);
    const t = a.make('u2050.Dart', 1, 400, 300);
    a.world.step();
    a.world.changeOwner(t, ME, 'capture');
    for (let i = 0; i < 5; i++) a.world.step();
    expect([...aiControllerOf(createReadonlyView(a.world), ME)!.stolen]).toEqual([t.id]);
    const cp = a.world.checkpoint();
    const b = build(GHOST);
    b.world.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
    expect([...aiControllerOf(createReadonlyView(b.world), ME)!.stolen]).toEqual([t.id]);
  });
});
