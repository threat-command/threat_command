// The main menu's backdrop (WP-4F): a generated 2050 map drawn by the game's own renderer with no game running. Restaged 2026-11-19 (solar.io: "the background on the start screen looks really
// bad"): the old flight circled the map under a flat noon light, over the camo greens of the temperate paint and the toy stand-ins of its props, and the menu's grade then darkened all of it to
// murk. Now it is a highland at dusk: one meadow green, loam and rock, a low warm sun from behind the camera's right shoulder, and a camera that keeps one heading (north) and drifts east and
// back across the plateaus, so the light always reads the same way and the ridges stand against the sky. `poseAt` and the map edits are pure; `Backdrop` drives the App.
import type { CameraPose } from '../../app';
import type { GeneratedMapResult } from '../../maps/protocol';
import type { LightV0, MapLookV1, MapObjectV0 } from '@threat-command/packs';
import { PROP_ENTRIES } from '../../render/propStandIns';

/**
 * The flight: the camera's target slides between `from` and `to` (shares of the map's width) along the row `row` (a share of its height), one way and back in `periodS` seconds, eased at
 * the ends; the heading stays `yaw` (0 looks north, input/camera.ts), at `zoom` along the view ray and `pitchDeg` down. The row and the span are the seed-2050 map's: the plateau rims of its
 * south-west quarter, clear of the middle (a 4-player map is mirrored there, and the seam shows).
 */
export const FLIGHT = { row: 0.325, from: 0.175, to: 0.4, periodS: 200, yaw: 0, zoom: 950, pitchDeg: 19 } as const;

/** Where the camera is `t` seconds into the flight over a map `w` x `h` world units. At `t` 0 it is at the span's west end, the view a still backdrop keeps. */
export function poseAt(t: number, w: number, h: number): CameraPose {
  const s = (1 - Math.cos((2 * Math.PI * t) / FLIGHT.periodS)) / 2; // 0 → 1 → 0, slow at the ends
  const x = w * (FLIGHT.from + (FLIGHT.to - FLIGHT.from) * s);
  return { x, y: h * FLIGHT.row, zoom: FLIGHT.zoom, yaw: FLIGHT.yaw, pitchDeg: FLIGHT.pitchDeg };
}

/** The backdrop's time of day: its light is the one below, and the sky and the objects follow the map's time of day (app.ts `syncLookMap`). */
export const BACKDROP_TIME = 'evening' as const;

/**
 * The light baked into the backdrop's ground (EA lightPos: the way the light travels, z up): a warm key low in the south-east, behind the north-looking camera and to its right, so the
 * plateaus' faces toward the camera are lit and their east sides fall into cool shade; a faint cool fill from the other side; no third light.
 */
export const BACKDROP_LIGHT: readonly Readonly<LightV0>[] = [
  { ambient: [0.3, 0.31, 0.38], diffuse: [1.1, 0.84, 0.6], direction: [-0.87, 0.32, -0.37] },
  { ambient: [0, 0, 0], diffuse: [0.1, 0.12, 0.18], direction: [0.6, -0.3, -0.75] },
  { ambient: [0, 0, 0], diffuse: [0, 0, 0], direction: [0, 0, -1] },
];

/**
 * The backdrop's ground, by terrain type: from the menu's low camera the temperate paint's three greens read as camouflage and its dark slate cliffs as holes, so the grasses are one meadow,
 * the dirt is loam and the cliffs are rock. Types not listed keep their own.
 */
export const BACKDROP_TERRAIN: Readonly<Record<string, string>> = {
  'u2050.terrain.Grass': 'u2050.terrain.Meadow',
  'u2050.terrain.MossyGrass': 'u2050.terrain.Meadow',
  'u2050.terrain.Dirt': 'u2050.terrain.Loam',
  'u2050.terrain.Cliff': 'u2050.terrain.Rock',
};

/** The backdrop's look: the map's own, with the ground's types swapped (`BACKDROP_TERRAIN`) and its evening lit by `BACKDROP_LIGHT`. Pure: the map's own look is not touched. */
export function backdropLook(look: MapLookV1): MapLookV1 {
  const terrain = BACKDROP_LIGHT.map((l): LightV0 => ({ ambient: [...l.ambient], diffuse: [...l.diffuse], direction: [...l.direction] }));
  return {
    ...look,
    textures: look.textures.map((t) => ({ ...t, type: BACKDROP_TERRAIN[t.type] ?? t.type })),
    timeOfDay: BACKDROP_TIME,
    lighting: { ...look.lighting, [BACKDROP_TIME]: { ...look.lighting[BACKDROP_TIME], terrain } },
  };
}

/**
 * The backdrop's objects: the map's own, less the props that read badly from the menu: the cars and wrecks (parked in rows with no traffic, toy-like at this distance) and any prop the
 * release has no art for (`hasArt` false: it would draw as a stand-in block). With the built-in pack only, that leaves a bare highland, which reads as a place; a stand-in forest does not.
 */
export function backdropObjects(objects: readonly MapObjectV0[], hasArt: (template: string) => boolean): MapObjectV0[] {
  return objects.filter((o) => {
    const prop = PROP_ENTRIES[o.object];
    if (prop === undefined) return true;
    return prop.family !== 'vehicles' && hasArt(o.object);
  });
}

/** The backdrop's map: a copy of the generated one with the backdrop's look and objects (the generator's own result, which a skirmish on the same settings may reuse, is not touched). */
export function backdropResult(result: GeneratedMapResult, hasArt: (template: string) => boolean): GeneratedMapResult {
  return { ...result, look: backdropLook(result.look), map: { ...result.map, objects: backdropObjects(result.map.objects, hasArt) } };
}

export interface BackdropHost { setCameraPose(pose: CameraPose | null): void }

/** Whether the player asked for less motion (the backdrop then holds its first view). */
const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Backdrop {
  private raf = 0;
  private t0 = 0;
  private size: { width: number; height: number } | null = null;
  running = false;

  constructor(private readonly host: BackdropHost, private readonly now: () => number = () => performance.now(), private readonly still: () => boolean = reducedMotion) {}

  /** Starts (or restarts) the flight over a map of this size; with reduced motion, poses the camera at the flight's start and holds it there. */
  fly(size: { width: number; height: number }): void {
    this.size = size;
    this.t0 = this.now();
    this.running = true;
    cancelAnimationFrame(this.raf);
    if (this.still()) { this.host.setCameraPose(poseAt(0, size.width, size.height)); return; }
    const tick = (): void => {
      if (!this.running || this.size === null) return;
      this.host.setCameraPose(poseAt((this.now() - this.t0) / 1000, this.size.width, this.size.height));
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  /** Stops the flight and gives the camera back (a game takes it next). */
  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.host.setCameraPose(null);
  }
}
