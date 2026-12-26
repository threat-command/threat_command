// Owner: WP-C. death.dropCrate (EA `CreateCrateDie`, CreateCrateDie.cpp:75-260; plan 6.11, docs/components/crates.md R1-R8):
// on a death the die filter accepts, each listed crate data may make one crate where the object died.

import type { DeathDropCrateConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, CrateDef, Ctx, DeathInfo, HashWriter, SimObject, Vec3, World } from '../contracts';
import { isDieApplicable } from '../combat/death/common';
import { moduleKey, veterancyOf } from '../combat/slots';
import { TWO_PI } from '../math/dmath';
import { groundHeight, placeObject } from '../ocl/runtime';
import { findPositionAround } from '../spatial/findPosition';

/** EA `testKillerType`: the killer's template must have every listed kind (`isKindOfMulti(mask, NONE)`). */
const killerHasKinds = (killer: SimObject | undefined, kinds: readonly string[]): boolean =>
  killer !== undefined && kinds.every((k) => killer.template.kinds.includes(k));

/** The crate chosen from a data's weighted list by one draw (EA `createCrate`): the first entry whose running total passes the draw. */
export function pickCrate(world: World, def: CrateDef): string | null {
  const pick = world.rng.real(0, 1);
  let total = 0;
  for (const c of def.crates) {
    total += c.weight;
    if (total > pick) return c.object;
  }
  return null; // the weights summed below the draw: no crate, as in the original
}

/** Where the crate goes: within 5 of the death (the dead guy and allies do not block), then anywhere within 125. Aircraft drop it in place. */
function crateSpot(world: World, dead: SimObject): Vec3 | null {
  const center = { x: dead.pos.x, y: dead.pos.y, z: dead.pos.z };
  if (dead.layer !== 'ground') return center;
  return findPositionAround(world, center, { minRadius: 0, maxRadius: 5, ignore: dead.id })
    ?? findPositionAround(world, center, { minRadius: 0, maxRadius: 125 });
}

function dropOne(world: World, dead: SimObject, def: CrateDef, killer: SimObject | undefined): void {
  if (world.rng.real(0, 1) >= def.creationChance) return; // testCreationChance: always drawn
  if (def.veterancyLevel !== null && veterancyOf(dead) !== def.veterancyLevel) return;
  if (def.killedByType.length > 0 && !killerHasKinds(killer, def.killedByType)) return;
  if (def.killerScience !== null) {
    const owner = killer === undefined ? undefined : world.players[killer.owner];
    if (owner === undefined || !owner.sciences.has(def.killerScience)) return;
  }
  const id = pickCrate(world, def);
  if (id === null || world.content.template(id) === undefined) return;
  const spot = crateSpot(world, dead);
  if (spot === null) return;
  const crate = world.create(id, def.ownedByMaker ? dead.owner : 0, { x: spot.x, y: spot.y, z: dead.layer === 'ground' ? groundHeight(world, spot.x, spot.y) : spot.z }, 0);
  world.buildComplete(crate);
  crate.yaw = world.rng.real(0, TWO_PI);
  crate.layer = dead.layer;
  placeObject(world, crate, crate.pos.x, crate.pos.y, crate.pos.z);
}

export const deathDropCrateFactory: ComponentFactory = {
  type: 'death.dropCrate',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as DeathDropCrateConfig;
    return {
      type: 'death.dropCrate',
      key: moduleKey(obj, ctx, 'death.dropCrate'),
      onDie(c: Ctx, info: DeathInfo): void {
        if (!isDieApplicable(cfg, c.self, info.damage)) return;
        const killer = info.killer === null ? undefined : c.world.get(info.killer);
        if (killer !== undefined && c.world.relationship(killer.owner, c.self.owner) === 'allies') return; // no crate for killing an ally
        for (const id of cfg.crateData) {
          const def = c.world.content.crates.get(id);
          if (def !== undefined) dropOne(c.world, c.self, def, killer);
        }
      },
      writeHash(_h: HashWriter): void {},
    };
  },
};
