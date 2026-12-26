// Owner: WP-C. The object creation list runtime and the two components that call it by themselves.
import type { ComponentFactory } from '../contracts';
import { deathSpawnFactory } from './deathSpawn';
import { spawnFactory } from './spawn';

export { createOclRuntime, calcRandomForce, forceVector, groundHeight, isSignificantlyAboveTerrain, placeObject } from './runtime';
export const oclFactories: readonly ComponentFactory[] = [deathSpawnFactory, spawnFactory];
