// The held map cannon's accurate shell follows the game's rule that a blast hurts everything in it (`radiusDamageAffects` lists allies, enemies and neutrals, like every 2050 weapon but the few
// named in tools/content/tests/runningGear.test.ts). What the cannon aims at is unchanged: only the enemies of its holder. So a unit of the holder that stands beside the target is caught in the
// blast when the friendly-fire switch is absent (the rule Zero Hour keeps), and spared while 2050's `gameData.friendlyFire: false` is in force (the shipped setting, combat/friendlyFire.ts).
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const CANNON = 'u2050.obj.MisfireCannon';
const HOLDER = 1;
const FOE = 3;
const AT = { x: 1500, y: 1500 };

const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionKiln', color: 1, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 3, faction: 'u2050.FactionArgent', color: 3, money: 100000 },
];
const world = (switchOff: boolean): U2050World =>
  u2050World(1, (f: RulesFiles) => {
    if (!switchOff) delete (f.gameData!.entries[0] as { friendlyFire?: boolean }).friendlyFire;
  }, 300, undefined, PLAYERS);
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;

interface Scene { g: U2050World; foe: SimObject; beside: SimObject; far: SimObject }
/** The cannon held by player 1 at the centre; player 3's Tinker 300 away (inside its 480 range, outside its 120 minimum); a Tinker of player 1 beside that Tinker; another of player 1 far from it. */
function scene(switchOff: boolean): Scene {
  const g = world(switchOff);
  g.world.create(CANNON, HOLDER, { x: AT.x, y: AT.y, z: 0 }, 0);
  const foe = g.world.create('u2050.Tinker', FOE, { x: AT.x + 300, y: AT.y, z: 0 }, 0);
  const beside = g.world.create('u2050.Tinker', HOLDER, { x: AT.x + 310, y: AT.y, z: 0 }, 0);
  const far = g.world.create('u2050.Tinker', HOLDER, { x: AT.x, y: AT.y + 400, z: 0 }, 0);
  return { g, foe, beside, far };
}

describe('the held cannon\'s blast hurts what is in it', () => {
  it('with the friendly-fire switch absent, a unit of the holder beside the target is hurt with it, and a holder\'s unit alone is never aimed at', () => {
    const { g, foe, beside, far } = scene(false);
    const fullHp = hp(far);
    g.run(600);
    expect(hp(foe), 'the enemy is the target').toBeLessThan(fullHp);
    expect(hp(beside), 'the holder\'s unit beside it is caught in the blast').toBeLessThan(fullHp);
    expect(hp(far), 'the holder\'s unit out of every blast is not aimed at').toBe(fullHp);
  });

  it('with 2050\'s friendly fire off (the shipped setting) the same unit beside the target is spared', () => {
    const { g, foe, beside } = scene(true);
    const fullHp = hp(beside);
    g.run(600);
    expect(hp(foe)).toBeLessThan(fullHp);
    expect(hp(beside)).toBe(fullHp);
  });
});
