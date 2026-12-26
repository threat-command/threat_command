// Owner: 2050 (docs/plans/base-shield-strike-hole.md, D6). `strikeSight`: an object that is a superweapon's strike says where the strike lands, so the base shield can clear there for its owner and
// allies (vision/index.ts `computeShields`).
//
//   strikeSight   on the Nanite Cloud's swarm and the Contagion seed: while the object lives, one circle of `radius` round it (the swarm moves, so the circle follows it). It has no state.
//   bore          the Fusion Silo's Deep Bore answers the same question itself (combat/bore.ts `strikeSight`): circles along the drawn line for as long as a run is under way.
//
// Anything with a `strikeSight()` method counts. Both exist only for content that configures them (parts/u2050.ts), so no other world is touched. The hole's width and how long it outlives the
// object (`gameData.vision.strikeHoleScale`, `unlookPersistDurationMs`) are the vision service's.

import type { StrikeSightConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject } from '../contracts';
import { moduleKey } from '../combat/slots';
import { persistClasses } from '../persist/registry';

/** One circle of a strike: the ground it lands on and the radius of what it affects, in world units (before the hole's scale). */
export interface StrikeCircle { x: number; y: number; r: number }

/** What a component says to be a strike: the circles now, or null when it is not striking. */
export interface StrikeSighted { strikeSight(): readonly StrikeCircle[] | null }

export class StrikeSight implements Component, StrikeSighted {
  readonly type = 'strikeSight';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: StrikeSightConfig) {}

  strikeSight(): readonly StrikeCircle[] {
    return [{ x: this.obj.pos.x, y: this.obj.pos.y, r: this.cfg.radius }];
  }

  writeHash(_h: HashWriter): void {}
}

/** The circles an object's strike covers now (its `strikeSight` or `bore` component), or null when it declares none or is not striking. */
export function strikeCirclesOf(o: SimObject): readonly StrikeCircle[] | null {
  for (const c of o.components) {
    const s = (c as Partial<StrikeSighted>).strikeSight;
    if (typeof s === 'function') return s.call(c) as readonly StrikeCircle[] | null;
  }
  return null;
}

export const strikeSightFactories: readonly ComponentFactory[] = [
  {
    type: 'strikeSight',
    phase: 'normal',
    status: 'ported',
    create: (obj, config, ctx): Component => new StrikeSight(moduleKey(obj, ctx, 'strikeSight'), obj, config as StrikeSightConfig),
  },
];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(StrikeSight);
