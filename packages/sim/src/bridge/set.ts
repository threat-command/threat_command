// The bridges of a world (Milestone 3b; EA `TerrainLogic`'s bridge list, `Bridge`, `BridgeInfo`). A bridge is a pathfinding layer: layer 0 is the ground and
// bridge k (1-based, in the order they were added) is layer k. The set answers the terrain questions that depend on the layer (the deck height under
// a point, which layer a point is on, whether an object touches a bridge) and keeps each bridge's damage state, which the pathfinder reads to open or
// close the layer. Pure: the world and the pathfinder drive it.

import type { Vec3 } from '../contracts';
import { BridgeGeometry, LAYER_Z_CLOSE_ENOUGH, CELL, BRIDGE_FLOAT_AMOUNT, cornersFromBox, cornersFromEndpoints } from './geometry';
import type { BridgeCorners, Region2 } from './geometry';
import { persistClasses } from '../persist/registry';

export { BRIDGE_FLOAT_AMOUNT, LAYER_Z_CLOSE_ENOUGH };

/** EA `BodyDamageType`: the states a bridge's body goes through. */
export type BridgeDamageState = 'pristine' | 'damaged' | 'reallyDamaged' | 'rubble';
export const BRIDGE_DAMAGE_ORDER: readonly BridgeDamageState[] = ['pristine', 'damaged', 'reallyDamaged', 'rubble'];

export const LAYER_GROUND = 0;
/** Layers a world can hold (one byte per object). */
export const MAX_LAYERS = 255;

export class Bridge {
  readonly layer: number;
  readonly geometry: BridgeGeometry;
  /** `zh.<BridgeTemplate>` of roads.json for a map-placed bridge, the object's template id for a landmark bridge. */
  readonly template: string;
  /** The object that stands for the bridge (the GenericBridge of a map bridge, the landmark object itself); 0 until it exists. */
  objectId = 0;
  damage: BridgeDamageState = 'pristine';
  /** Set when the damage state changed this tick (EA `damageStateChanged`, read by scripts and the AI). */
  damageStateChanged = false;
  /** A scaffold is up over the bridge: it is not usable until the scaffold is gone even when repaired. */
  scaffoldPresent = false;
  /** The pathfinder layer is closed (EA `PathfindLayer::m_destroyed`): rubble, or repaired under a scaffold. */
  closed = false;

  constructor(layer: number, geometry: BridgeGeometry, template: string) {
    this.layer = layer;
    this.geometry = geometry;
    this.template = template;
  }

  get corners(): BridgeCorners {
    return this.geometry.corners;
  }
}

export class BridgeSet {
  private readonly list: Bridge[] = [];
  /** The bridge whose stand-in object is being created right now (the map code sets it, the `bridge` module's `onCreate` takes it). */
  pendingObject: Bridge | null = null;

  get bridges(): readonly Bridge[] {
    return this.list;
  }

  get size(): number {
    return this.list.length;
  }

  /** The bridge of a layer (1-based), or undefined for the ground and a layer that does not exist. */
  forLayer(layer: number): Bridge | undefined {
    return layer >= 1 ? this.list[layer - 1] : undefined;
  }

  forObject(id: number): Bridge | undefined {
    return this.list.find((b) => b.objectId === id);
  }

  /** A map-placed bridge from its end points (z already terrain plus `BRIDGE_FLOAT_AMOUNT`) and its template facts. */
  addPlaced(template: string, from: Vec3, to: Vec3, minY: number, maxY: number, scale: number): Bridge {
    return this.push(template, cornersFromEndpoints(from, to, minY, maxY, scale));
  }

  /** A landmark bridge from its object's box (EA `Bridge::Bridge(Object*)`). */
  addLandmark(template: string, pos: Vec3, cos: number, sin: number, halfX: number, halfY: number): Bridge {
    return this.push(template, cornersFromBox(pos, cos, sin, halfX, halfY));
  }

  private push(template: string, corners: BridgeCorners): Bridge {
    if (this.list.length >= MAX_LAYERS) throw new Error('too many bridges');
    const b = new Bridge(this.list.length + 1, new BridgeGeometry(corners), template);
    this.list.push(b);
    return b;
  }

  /** `TerrainLogic::findBridgeAt`: the first bridge whose deck covers the point, whatever its height. */
  findAt(x: number, y: number): Bridge | undefined {
    return this.list.find((b) => b.geometry.isPointOnBridge(x, y));
  }

  /** `TerrainLogic::findBridgeLayerAt`: the bridge of `layer`, only when the point is on it if `clip`. */
  findOnLayer(x: number, y: number, layer: number, clip: boolean): Bridge | undefined {
    const b = this.forLayer(layer);
    if (b === undefined) return undefined;
    return !clip || b.geometry.isPointOnBridge(x, y) ? b : undefined;
  }

  /**
   * `W3DTerrainLogic::getLayerHeight`: the terrain height, or the deck height of the layer's bridge when that is higher. `clip` false returns the deck
   * plane's height even off the deck (the plane extended), as the z behaviour of an aircraft over a bridge wants.
   */
  layerHeight(x: number, y: number, layer: number, groundHeight: number, clip = true): number {
    if (layer === LAYER_GROUND) return groundHeight;
    const b = this.findOnLayer(x, y, layer, clip);
    if (b === undefined) return groundHeight;
    const h = b.geometry.heightAt(x, y);
    return h > groundHeight ? h : groundHeight;
  }

  /** The deck normal when the point is on the layer's deck, else null. */
  layerNormal(x: number, y: number, layer: number): Vec3 | null {
    const b = this.findOnLayer(x, y, layer, true);
    return b === undefined ? null : b.geometry.normal();
  }

  /** `TerrainLogic::getLayerForDestination`: the layer whose surface is nearest the point's z (the ground wins ties). */
  layerForDestination(x: number, y: number, z: number, groundHeight: number): number {
    let best = LAYER_GROUND;
    let bestDistance = Math.abs(z - groundHeight);
    for (const b of this.list) {
      if (!b.geometry.isPointOnBridge(x, y)) continue;
      const delta = Math.abs(z - b.geometry.heightAt(x, y));
      if (delta < bestDistance) {
        best = b.layer;
        bestDistance = delta;
      }
    }
    return best;
  }

  /**
   * `TerrainLogic::getHighestLayerForDestination`: the highest surface at or below the point's z (a bridge only when the point is above or on its deck).
   * With `onlyHealthy` a bridge in rubble does not count.
   */
  highestLayerForDestination(x: number, y: number, z: number, groundHeight: number, onlyHealthy = false): number {
    let best = LAYER_GROUND;
    let bestDistance = z - groundHeight;
    for (const b of this.list) {
      if (onlyHealthy && b.damage === 'rubble') continue;
      if (!b.geometry.isPointOnBridge(x, y)) continue;
      const delta = z - b.geometry.heightAt(x, y);
      if (delta >= 0 && Math.abs(delta) < Math.abs(bestDistance)) {
        best = b.layer;
        bestDistance = delta;
      }
    }
    return best;
  }

  /**
   * `TerrainLogic::objectInteractsWithBridgeLayer`: the object is over the deck (or the cell-sized end zone around it) of this layer's bridge and within
   * `LAYER_Z_CLOSE_ENOUGH` of its surface, and, with `considerHealth`, the bridge is not rubble.
   */
  interacts(x: number, y: number, z: number, minorRadius: number, layer: number, considerHealth = true): boolean {
    if (layer === LAYER_GROUND) return false;
    const b = this.forLayer(layer);
    if (b === undefined) return false;
    let match = b.geometry.isPointOnBridge(x, y);
    const r = minorRadius + CELL / 2;
    const bounds: Region2 = { lo: { x: x - r, y: y - r }, hi: { x: x + r, y: y + r } };
    if (b.geometry.isCellOnEnd(bounds)) match = true;
    if (!match) return false;
    if (Math.abs(z - b.geometry.heightAt(x, y)) > LAYER_Z_CLOSE_ENOUGH) return false;
    if (considerHealth && b.damage === 'rubble') return false;
    return true;
  }

  /** `TerrainLogic::objectInteractsWithBridgeEnd`: as `interacts` but only the end zone counts. */
  interactsWithEnd(x: number, y: number, z: number, minorRadius: number, layer: number): boolean {
    const b = this.forLayer(layer);
    if (b === undefined) return false;
    const r = minorRadius + CELL / 2;
    if (!b.geometry.isCellOnEnd({ lo: { x: x - r, y: y - r }, hi: { x: x + r, y: y + r } })) return false;
    return Math.abs(z - b.geometry.heightAt(x, y)) <= LAYER_Z_CLOSE_ENOUGH;
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Bridge, BridgeSet);
