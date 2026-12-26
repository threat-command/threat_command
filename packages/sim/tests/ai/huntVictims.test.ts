// `findVictims` (ai/states/hunt.ts) walks the objects of the hunter's enemies instead of querying the whole map (A6). It must return what the whole-map range query returned: the same members,
// in the same (distance squared, id) order, with the same distance, and it must collect the same objects as hidden. This file keeps that query as the reference and compares the two on
// a small world with allies, neutrals, an enemy hand-over, a shielded object, a tie on distance and an object the partition does not hold.
import { describe, expect, it } from 'vitest';
import type { AiBehaviourEnv, PlayerSetup, SimObject, Vec2 } from '../../src';
import { findVictims } from '../../src/ai/states/hunt';
import { weaponsOf } from '../../src/combat/slots';
import { hasStatus } from '../../src/core/status';
import { pointInPolygon } from '../../src/map/areas';
import { aiWorld } from '../aiplayer/helpers';
import type { AiWorld } from '../aiplayer/helpers';

// player 1 (the hunter's) is enemies with 2 and 4, allies with 3, neutral to 5; 2 is a computer player in one run
const players = (hunterType: 'human' | 'computer'): PlayerSetup[] => [
  { index: 1, faction: 'fx.AiUsa', color: 1, money: 0, ...(hunterType === 'computer' ? { type: 'computer' as const, difficulty: 'normal' as const } : {}), relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'allies' }, { with: 4, relation: 'enemies' }] },
  { index: 2, faction: 'fx.AiChina', color: 2, money: 0 },
  { index: 3, faction: 'fx.AiUsa', color: 3, money: 0 },
  { index: 4, faction: 'fx.AiChina', color: 4, money: 0 },
  { index: 5, faction: 'fx.AiUsa', color: 5, money: 0 },
];

/** The range query the old `findVictims` made, with its filter, kept as the reference. */
function oldFindVictims(env: AiBehaviourEnv, polygon: readonly Vec2[] | null, hidden?: SimObject[]): { obj: SimObject; distance: number }[] {
  const weapons = env.weapons();
  if (weapons === undefined) return [];
  const world = env.world;
  const part = world.services.partition;
  const me = env.obj;
  const computer = world.players[me.owner]?.type === 'computer';
  const open = world.gameData.vision.mode === 'open';
  const alive = (o: SimObject): boolean => !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying');
  const list = part.inRange(me.pos, 9999.9, 'boundingCircle2d', (o) => {
    if (o === me || !alive(o)) return false;
    if (o.template.kinds.includes('unattackable') || o.template.kinds.includes('projectile') || o.template.kinds.includes('inert')) return false;
    if (world.relationship(me.owner, o.owner) !== 'enemies') return false;
    if (!computer && o.template.kinds.includes('structure') && !o.template.kinds.includes('canAttack')) return false;
    if (polygon !== null && !pointInPolygon(o.pos, polygon)) return false;
    if (weapons.chooseFor({ kind: 'object', id: o.id }) === null) return false;
    if (open && world.vision.sightOf(me.owner, o) === 'obscured') { hidden?.push(o); return false; }
    return true;
  });
  return list.map((o) => ({ obj: o, distance: part.distance(me, o, 'boundingCircle2d') }));
}

const envOf = (w: AiWorld, me: SimObject): AiBehaviourEnv => ({ world: w.world, obj: me, tick: w.world.tick, weapons: () => weaponsOf(me) } as unknown as AiBehaviourEnv);
const summary = (r: { obj: SimObject; distance: number }[]): [number, number][] => r.map((v) => [v.obj.id, v.distance]);

function scene(hunterType: 'human' | 'computer'): { w: AiWorld; me: SimObject; shielded: Set<number> } {
  const w = aiWorld({ controllers: false, players: players(hunterType) });
  const me = w.create('fx.Tank', 1, 200, 200);
  // enemies of both enemy players, at assorted distances; two of them the same distance away (a tie decided by id); allies and a neutral that must never be listed
  w.create('fx.Ranger', 2, 500, 200);
  w.create('fx.Ranger', 4, 200, 500); // 300 away, the same as the one above: the lower id comes first
  w.create('fx.Tank', 2, 900, 900);
  w.create('fx.ChinaCommandCenter', 2, 700, 300); // a structure that cannot shoot: only a computer player's unit hunts it
  w.create('fx.Ranger', 3, 260, 260); // an ally, nearest of all
  w.create('fx.Ranger', 5, 240, 240); // a neutral
  const hiddenOne = w.create('fx.Ranger', 4, 400, 600);
  const portless = w.create('fx.Ranger', 2, 1100, 1100);
  w.create('fx.Ranger', 2, 1150, 400);
  w.step();
  w.world.services.partition.remove(portless); // not held by the partition (a rider in a container): the range query never saw it
  return { w, me, shielded: new Set([hiddenOne.id]) };
}

function openMapWith(w: AiWorld, shielded: Set<number>): void {
  (w.world.gameData.vision as { mode?: string }).mode = 'open';
  (w.world.services.vision as { sightOf: unknown }).sightOf = (_p: number, o: SimObject) => (shielded.has(o.id) ? 'obscured' : 'visible');
}

describe('findVictims on the lists of the hunter\'s enemies', () => {
  for (const type of ['human', 'computer'] as const) {
    it(`a ${type} hunter gets the whole-map query's victims, order and distances: allies, neutrals and an untracked object left out, a distance tie by id`, () => {
      const { w, me } = scene(type);
      const env = envOf(w, me);
      const got = summary(findVictims(env, null));
      expect(got).toEqual(summary(oldFindVictims(env, null)));
      expect(got.length).toBeGreaterThanOrEqual(4);
      const owners = findVictims(env, null).map((v) => v.obj.owner);
      expect(new Set(owners)).toEqual(new Set([2, 4])); // never the ally (3) or the neutral (5)
      // the tie: the two Rangers 300 away are listed in id order
      const tied = findVictims(env, null).filter((v) => v.obj.pos.x === 500 || v.obj.pos.y === 500).map((v) => v.obj.id);
      expect(tied).toEqual([...tied].sort((a, b) => a - b));
      expect(tied).toHaveLength(2);
      expect(findVictims(env, null).some((v) => v.obj.template.id === 'fx.ChinaCommandCenter')).toBe(type === 'computer');
    });
  }

  it('a polygon limits the victims the same way', () => {
    const { w, me } = scene('computer');
    const env = envOf(w, me);
    const polygon: Vec2[] = [{ x: 400, y: 100 }, { x: 1000, y: 100 }, { x: 1000, y: 1000 }, { x: 400, y: 1000 }];
    expect(summary(findVictims(env, polygon))).toEqual(summary(oldFindVictims(env, polygon)));
    expect(findVictims(env, polygon).length).toBeGreaterThan(0);
    expect(findVictims(env, polygon).length).toBeLessThan(findVictims(env, null).length);
  });

  it('an enemy that is made neutral drops out and one handed over to the enemy comes in, as in the whole-map query', () => {
    const { w, me } = scene('human');
    const env = envOf(w, me);
    const ally = w.world.objectsOf(3)[0] as SimObject;
    expect(w.world.changeOwner(ally, 2, 'capture')).toBe(true);
    const enemy = w.world.objectsOf(2)[0] as SimObject;
    expect(w.world.changeOwner(enemy, 0, 'capture')).toBe(true);
    expect(w.world.changeOwner(w.world.objectsOf(5)[0] as SimObject, 4, 'capture')).toBe(true);
    const got = summary(findVictims(env, null));
    expect(got).toEqual(summary(oldFindVictims(env, null)));
    const listed = new Set(got.map(([id]) => id));
    expect(listed.has(ally.id)).toBe(true);
    expect(listed.has(enemy.id)).toBe(false);
    w.step(3);
    expect(summary(findVictims(env, null))).toEqual(summary(oldFindVictims(env, null)));
  });

  it('on an open map an object a base shield hides is not a victim and is collected as hidden: the same objects, in an order scoutTo does not read', () => {
    const { w, me, shielded } = scene('human');
    openMapWith(w, shielded);
    const env = envOf(w, me);
    const hiddenNew: SimObject[] = [];
    const hiddenOld: SimObject[] = [];
    const got = summary(findVictims(env, null, hiddenNew));
    expect(got).toEqual(summary(oldFindVictims(env, null, hiddenOld)));
    expect(hiddenNew.map((o) => o.id).sort((a, b) => a - b)).toEqual(hiddenOld.map((o) => o.id).sort((a, b) => a - b));
    expect(hiddenNew.length).toBe(1);
    expect(got.some(([id]) => shielded.has(id))).toBe(false);
  });

  // Choosing a weapon is not free of effects: the first choice after a temporary weapon lock was taken binds the lock to the AI's order. The whole-map query chose a weapon only for
  // objects the partition holds, so a hunter whose only enemy is a rider kept its lock unbound; the walk over the lists must leave the lock exactly as that query did.
  for (const tracked of [false, true]) {
    it(`a hunter's temporary weapon lock is left as the whole-map query left it when its only enemy is ${tracked ? 'held' : 'not held'} by the partition`, () => {
      const lockAfter = (find: typeof findVictims): { victims: number; lock: string } => {
        const w = aiWorld({ controllers: false, players: players('human') });
        const me = w.create('fx.Tank', 1, 200, 200);
        const enemy = w.create('fx.Ranger', 2, 500, 200);
        w.step();
        if (!tracked) w.world.services.partition.remove(enemy);
        const weapons = weaponsOf(me);
        expect(weapons?.lockWeapon('primary', 'temporary')).toBe(true);
        const victims = find(envOf(w, me), null).length;
        return { victims, lock: JSON.stringify((weapons as unknown as { lock: unknown }).lock) };
      };
      const was = lockAfter(oldFindVictims);
      expect(lockAfter(findVictims)).toEqual(was);
      expect(was.victims).toBe(tracked ? 1 : 0);
      expect(was.lock).toContain('"kind":"temporary"');
      expect(was.lock.includes('"unbound"')).toBe(!tracked); // the enemy the partition holds was asked about, which bound the lock; the rider was not
    });
  }
});
