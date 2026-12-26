// Object construction (plan 5.1): the empty shell of a `SimObject`. Components are attached by the world afterwards, in
// ruleset order, and fill the object's slots themselves.

import { DISABLED_WORDS, MAX_OBJECT_SCALE, MIN_OBJECT_SCALE } from '@threat-command/packs/sim';
import type { Component, Geometry, ObjectId, PlayerIndex, SimObject, TemplateDef, Vec3 } from '../contracts';
import { CONSTRUCTION_COMPLETE } from '../contracts';
import { newConditionBits, newStatusBits } from './status';

/** A `SimObject` whose component lists the world may still append to while it builds the object. */
export type BuildingObject = SimObject & { components: Component[] };

/** The geometry of an object made at `scale` (a map object's own multiplier; clamped to MIN_OBJECT_SCALE..MAX_OBJECT_SCALE): the radii and the height times it, the shape as it is. Absent or 1: a copy of the template's. */
export function scaledGeometry(g: Geometry, scale?: number): Geometry {
  if (scale === undefined || !Number.isFinite(scale) || scale === 1) return { ...g };
  const k = Math.min(MAX_OBJECT_SCALE, Math.max(MIN_OBJECT_SCALE, scale));
  return { ...g, majorRadius: g.majorRadius * k, minorRadius: g.minorRadius * k, height: g.height * k };
}

export function newSimObject(id: ObjectId, template: TemplateDef, owner: PlayerIndex, pos: Vec3, yaw: number, name?: string, scale?: number): BuildingObject {
  const components: Component[] = [];
  return {
    id,
    template,
    owner,
    pos: { x: pos.x, y: pos.y, z: pos.z },
    yaw,
    geometry: scaledGeometry(template.geometry, scale),
    status: newStatusBits(),
    conditions: newConditionBits(),
    layer: template.layer,
    pathLayer: 0,
    components,
    nextCallTick: [],
    slots: {},
    disabled: new Uint32Array(DISABLED_WORDS),
    constructionPercent: CONSTRUCTION_COMPLETE,
    producer: null,
    builder: null,
    containedBy: null,
    upgrades: new Set<string>(),
    commandSet: template.commandSet,
    ...(name === undefined || name === '' ? {} : { name }),
  };
}

/**
 * Save/load stage 2 (decision SL-D9): per-object state of a module that is not one of the object's components (what a module-level `WeakMap<SimObject, ...>`
 * used to hold: the container a unit walks to, a death claimed once). It lives on the object (`SimObject.ext`), so a checkpoint saves it with the object.
 * Values must be what a checkpoint can hold: data, ids, objects of the world.
 */
export function objectExt<T>(obj: SimObject, key: string): T | undefined {
  return obj.ext?.[key] as T | undefined;
}

export function setObjectExt(obj: SimObject, key: string, value: unknown): void {
  const o = obj as { ext?: Record<string, unknown> };
  if (value === undefined) {
    if (o.ext !== undefined) delete o.ext[key];
    return;
  }
  (o.ext ??= {})[key] = value;
}
