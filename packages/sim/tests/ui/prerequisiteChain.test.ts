// Kaiya's playtest of 2.5: the Hailstorm button said "Requires Workshop" and she found the rest of the chain (Cache, Chop Shop) by hovering. The button's `missing` names the whole chain, deepest first,
// and each step drops off it as it is built.
import { describe, expect, it } from 'vitest';
import { commandButtons, compileContent, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import type { PlayerSetup, World } from '../../src';
import { loadU2050Files } from '../fixtures/u2050';

const players: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionFray', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0 },
];

function frayWorld() {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const map = flat(300, 300, 0);
  const parts = realParts(map, content);
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const make = (template: string, x: number) => { const o = world.create(template, 1, { x, y: 300, z: 0 }, 0); world.buildComplete(o); return o; };
  return { world, make };
}
const missingOf = (world: World, builder: number): string[][] => {
  const b = commandButtons(world, 1, [builder]).find((x) => x.command === 'u2050.Cmd_BuildHailstorm');
  expect(b?.reason).toBe('prerequisites');
  return (b?.missing ?? []).map((m) => (m.kind === 'objects' ? m.ids : [`${m.kind}:${'id' in m ? m.id : ''}`]));
};

describe('the Hailstorm button names every missing building', () => {
  it('with nothing built it lists Cache, Chop Shop and Workshop, deepest first', () => {
    const { world, make } = frayWorld();
    const tinker = make('u2050.Tinker', 100);
    expect(missingOf(world, tinker.id)).toEqual([['u2050.Cache'], ['u2050.ChopShop'], ['u2050.Workshop']]);
  });
  it('each step leaves the list once it stands', () => {
    const { world, make } = frayWorld();
    const tinker = make('u2050.Tinker', 100);
    make('u2050.Cache', 200);
    expect(missingOf(world, tinker.id)).toEqual([['u2050.ChopShop'], ['u2050.Workshop']]);
    make('u2050.ChopShop', 300);
    expect(missingOf(world, tinker.id)).toEqual([['u2050.Workshop']]);
  });
});
