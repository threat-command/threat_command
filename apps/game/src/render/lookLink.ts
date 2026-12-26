// Owner: WP-B. The few things WP-B's pieces share inside the game: the look context (set by whichever of B's subsystem factories the host creates first), the latest look frame (the camera's
// height function, the detail preset) and the unit layer. `app.ts`, the worker protocol and `registry.ts` are frozen, so the unit layer (created by `app.ts`, which knows nothing of the look
// pass) reaches the look context through here, and the subsystems reach the unit layer.
import { isLookOn, parseLookParam } from '@threat-command/client/look/params';
import type { FxDebrisNuggetV0 } from '@threat-command/packs';
import type { LookFrame, LookSubsystemId } from '@threat-command/client/look/contracts';
import type { LookSceneContext } from '@threat-command/client/look/worldLook';
import type { Surface } from '@threat-command/client/render/groundMarks';
import type { UnitLayer } from './units';

class LookLink {
  ctx: LookSceneContext | null = null;
  frame: LookFrame | null = null;
  units: UnitLayer | null = null;
  /**
   * The map's sun-shadow casters (the trees and buildings of the prop layer, the bridge kit; map-props-art.md 2 and 3), set by the map layer while a map is shown: appends at most `max`
   * meshes near (x, y) to `out` and returns how many could have cast.
   */
  mapShadows: ((out: import('@babylonjs/core').AbstractMesh[], x: number, y: number, radius: number, max: number) => number) | null = null;
  /** What the ground is made of and how it is lit (the terrain's own baked light) at a map point, set by the map layer while a map is shown: the marks units leave are coloured by it (`groundMarks.ts`). */
  ground: { surface(x: number, y: number): Surface; light(x: number, y: number): readonly [number, number, number] } | null = null;
  /** The condition words every drawable carries on this map (night, snow): set by the app when a map is shown, read by the unit layer. */
  forcedConditions: Uint32Array | null = null;
  /** The debris nuggets of an object creation list (WP-A's `fx/objects.json`); set by the integration. Absent: no debris. */
  debrisSource: ((ocl: string) => readonly FxDebrisNuggetV0[]) | null = null;
  /** QA: `?modelook=on` draws the Defensive mode's tells on every Relay Pylon, Fusion Furnace and Tinker whatever their mode (FI-5d, modeLook.ts). */
  readonly forceModeLooks = typeof location !== 'undefined' && new URLSearchParams(location.search).get('modelook') === 'on';
  private urlToggles = parseLookParam(typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('look'));

  /** `?look=-id` for a switch; the context's answer when there is one (it reads the same parameter), else the address bar's. */
  isOn(id: LookSubsystemId): boolean {
    return this.ctx !== null ? this.ctx.isOn(id) : isLookOn(this.urlToggles, id);
  }

  /** Called by every B subsystem as it is created and on every frame, so they all reach the same context whichever `?look=-x` switched others off. */
  attach(ctx: LookSceneContext): void {
    this.ctx = ctx;
  }

  reset(): void {
    this.ctx = null;
    this.frame = null;
    this.units = null;
    this.mapShadows = null;
    this.ground = null;
    this.forcedConditions = null;
  }
}

export const lookLink = new LookLink();
