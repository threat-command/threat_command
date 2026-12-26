// The stranded invariant's one exception (cli/balance/factionUse.ts `strandedScan`): a Hush that stands where `hushForward` wants it is escorting its army, not stranded. The AI is the real Argent
// controller with the `abilities` doctrine (player 1, no money); the Hub is at (300,300) and the army is four Sabres. The world is stepped until the Hush stands at its place, then held still while the
// minute of the invariant is sampled.
import { describe, expect, it } from 'vitest';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, HushForwardPass, realParts, rulesetFromFiles } from '@threat-command/sim';
import type { PlayerSetup, SimObject } from '@threat-command/sim';
import { loadU2050Files } from '../../sim/tests/fixtures/u2050';
import { STRANDED_TICKS, strandedScan } from '../cli/balance/factionUse';

/** `armyX` places the army: 1200 is 900 from the Hub (out), 400 is at home. */
function game(armyX: number, hushX: number) {
  const map = flat(200, 160, 0);
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0 },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(1, { difficulty: 'normal', doctrine: ['abilities'] }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  const make = (template: string, x: number, y: number): SimObject => {
    const o = world.create(template, 1, { x, y, z: 0 }, 0);
    world.buildComplete(o);
    return o;
  };
  make('u2050.CommandHub', 300, 300);
  const hush = make('u2050.Hush', hushX, 320);
  for (const [dx, dy] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) make('u2050.Sabre', armyX + dx!, 300 + dy!);
  for (let i = 0; i < 900; i++) world.step();
  const controllerNow = aiControllerOf(createReadonlyView(world), 1)!;
  const pass = controllerNow.doctrine.abilities.passes.find((p) => p instanceof HushForwardPass) as HushForwardPass;
  /** The stranded messages of the Hush over one minute and a half second of samples of the held world. */
  const minute = (): string[] => {
    const since = new Map<number, number>();
    const out: string[] = [];
    for (let t = 0; t <= STRANDED_TICKS + 15; t += 15) out.push(...strandedScan(controllerNow, [...world.objects()], 1, since, world.tick, t));
    return out.filter((m) => m.startsWith(`#${hush.id} `));
  };
  return { world, hush, pass, minute };
}

describe('the stranded invariant and the Hush', () => {
  it('a Hush less than 60 from the place it is wanted is not flagged', () => {
    const { world, hush, pass, minute } = game(1200, 320);
    const at = pass.wantedPlace(hush.id, world.tick)!;
    expect(hush.slots.ai!.isIdle()).toBe(true);
    expect(minute()).toEqual([]);
    hush.pos = { x: at.x + 59, y: at.y, z: hush.pos.z };
    expect(minute()).toEqual([]);
  });

  it('a Hush 60 or more from the place it is wanted is flagged', () => {
    const { world, hush, pass, minute } = game(1200, 320);
    const at = pass.wantedPlace(hush.id, world.tick)!;
    hush.pos = { x: at.x + 60, y: at.y, z: hush.pos.z };
    expect(minute()).toEqual([`#${hush.id} Hush idle at (${Math.round(at.x + 60)}, ${Math.round(at.y)}) from tick 0`]);
  });

  it('a Hush left in the field with no army out has no place and is flagged', () => {
    const { world, hush, pass, minute } = game(400, 1200);
    expect(pass.wantedPlace(hush.id, world.tick)).toBeNull();
    expect(minute()).toEqual([`#${hush.id} Hush idle at (1200, 320) from tick 0`]);
  });

  it('a place older than a scan is no place', () => {
    const { world, hush, pass } = game(1200, 320);
    expect(pass.wantedPlace(hush.id, world.tick)).not.toBeNull();
    expect(pass.wantedPlace(hush.id, world.tick + 16)).toBeNull();
  });
});
