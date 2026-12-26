import type { ShakeKind } from '@threat-command/client/look/contracts';
export type { ShakeKind };

// RTS camera state (plan 11.1 `camera.ts`): pan, zoom with a pitch curve, rotate, clamped to the map. Pure maths; the
// Babylon camera is placed from `cameraPlacement`. Ground coordinates are the sim's (x, y); Babylon's y is up, so a sim
// point (x, y, z) is the Babylon point (x, z, -y).

export interface CameraState {
  /** Ground point the camera looks at (sim x, y). */
  x: number; y: number;
  /** Distance along the view ray. */
  zoom: number;
  /** Rotation about the vertical axis, radians (0: looking toward +y). */
  yaw: number;
  /** Look QA (`?cam=`): a fixed pitch in degrees instead of the zoom's pitch curve (the viewer's `game` preset is 37.5). */
  pitchDeg?: number;
}

export interface CameraBounds { minX: number; minY: number; maxX: number; maxY: number }
export const ZOOM_MIN = 120;
export const ZOOM_MAX = 2600;

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Pitch from the horizon: EA's fixed `CameraPitch` (37.5 degrees) at every zoom. `W3DView::buildCameraTransform` places the camera at `m_cameraOffset * zoom`, where the offset is
 * (0, -CameraHeight / tan(CameraPitch), CameraHeight) (W3DView.cpp:165-167), so zooming moves along one ray and never tilts. The plan's curve (45 to 70 degrees, steeper as you zoom out)
 * put the camera 417 units from its target at the 310 height limit where EA's sits 509 away: both games drew about 20 percent closer than Zero Hour (solar.io, 2026-10-21).
 */
export function pitchFor(_zoom: number): number {
  return (EA_CAMERA.pitchDeg * Math.PI) / 180;
}

export interface PanInput { left: boolean; right: boolean; up: boolean; down: boolean }

/** Pans in the camera's own frame at a speed proportional to zoom (px/s equivalent), clamped to the bounds. `scale` is the player's scroll speed against the default (see `scrollScale`). */
export function pan(s: CameraState, input: PanInput, dt: number, bounds: CameraBounds, scale = 1): CameraState {
  const speed = s.zoom * 1.1 * scale;
  const fx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const fy = (input.up ? 1 : 0) - (input.down ? 1 : 0);
  // camera forward on the ground is (sin yaw, cos yaw)
  const dx = (fx * Math.cos(s.yaw) + fy * Math.sin(s.yaw)) * speed * dt;
  const dy = (-fx * Math.sin(s.yaw) + fy * Math.cos(s.yaw)) * speed * dt;
  return { ...s, x: clamp(s.x + dx, bounds.minX, bounds.maxX), y: clamp(s.y + dy, bounds.minY, bounds.maxY) };
}

/** Wheel zoom: each notch scales the distance by 10 percent. */
export const zoomBy = (s: CameraState, wheelDelta: number): CameraState => ({ ...s, zoom: clamp(s.zoom * Math.pow(1.1, Math.sign(wheelDelta)), ZOOM_MIN, ZOOM_MAX) });
export const rotateBy = (s: CameraState, dYaw: number): CameraState => ({ ...s, yaw: s.yaw + dYaw });

/** Screen-edge scrolling: which pan directions an edge-hugging pointer asks for. */
export function edgePan(px: number, py: number, width: number, height: number, margin = 6): PanInput {
  return { left: px <= margin, right: px >= width - margin, up: py <= margin, down: py >= height - margin };
}

// ---- EA's camera limits (Look milestone, controls fixes 2026-10-21) ----
// The original keeps the camera's HEIGHT above the ground between `MinCameraHeight` and `MaxCameraHeight` (GameData.ini 120 and 310; `View::setHeightAboveGround` clamps it when the zoom is
// limited, W3DView.cpp:1926-1941) and keeps the camera's ground point `calcCameraConstraints` away from the playable edge (W3DView.cpp:473-536): the scroll bounds are the map's extent
// pulled in by the ground distance between the screen centre and a point 95 percent of the way down the screen, so the bottom of the view never leaves the map. Here the whole footprint
// is kept inside (`viewInsets`). Both follow the zoom, so they hold zoomed out and at the map edges alike.

/** The stock GameData.ini values (`CameraPitch`, `CameraHeight`, `MinCameraHeight`, `MaxCameraHeight`); pinned to the install by `tests/cameraData.real.test.ts`. */
export const EA_CAMERA = { pitchDeg: 37.5, height: 232, minHeight: 120, maxHeight: 310 } as const;

/** How far below the centre of the screen the constraint looks (EA: 0.95 of the screen height). */
const CONSTRAINT_SCREEN_Y = 0.95;

const heightOfZoom = (zoom: number, pitchDeg?: number): number => zoom * Math.sin(pitchDeg !== undefined ? (pitchDeg * Math.PI) / 180 : pitchFor(zoom));

/** The zoom (distance along the view ray) that puts the camera `height` above the ground target, on the zoom's pitch curve; clamped to the hard zoom range. */
export function zoomForHeight(height: number): number {
  let lo = ZOOM_MIN;
  let hi = ZOOM_MAX;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (heightOfZoom(mid) < height) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface ZoomLimits { min: number; max: number }
/** The zoom range for a height range (default: EA's). Height grows with zoom on the pitch curve, so the smaller height is the smaller zoom. */
export function zoomLimits(minHeight: number = EA_CAMERA.minHeight, maxHeight: number = EA_CAMERA.maxHeight): ZoomLimits {
  return { min: zoomForHeight(minHeight), max: zoomForHeight(maxHeight) };
}

/**
 * How far the ground the screen shows reaches from the camera's target, per side of the map: the extremes of the view's footprint (top and bottom rows of the screen, both side edges)
 * turned by the camera's yaw. `fovY` is the vertical field of view in radians, `aspect` width over height. EA's `calcCameraConstraints` pulls the scroll bounds in by the ground distance to a
 * point 95 percent of the way down the screen (the bottom row used here) and notes that it "may show boundaries" otherwise; the top and the sides are taken from the footprint too, so the
 * view never reaches past the map (solar.io, 2026-10-21: "prevented from zooming out so far that they see past the map"). A ray that would meet the horizon is cut at a grazing angle.
 */
export function viewInsets(zoom: number, pitchRad: number, yaw: number, fovY: number, aspect: number): { left: number; right: number; down: number; up: number } {
  const tanY = Math.tan(fovY / 2);
  const tanX = tanY * aspect;
  const sin = Math.sin(pitchRad);
  const cos = Math.cos(pitchRad);
  const height = zoom * sin;
  const targetForward = zoom * cos;
  const fy = Math.sin(yaw);
  const fx = Math.cos(yaw);
  let minX = 0, maxX = 0, minY = 0, maxY = 0;
  for (const ny of [1, -(CONSTRAINT_SCREEN_Y - 0.5) * 2]) {
    const drop = Math.max(0.02, sin - ny * tanY * cos); // how steeply the ray falls: small near the horizon
    const t = height / drop;
    const forward = t * (cos + ny * tanY * sin) - targetForward;
    for (const nx of [-1, 1]) {
      const lateral = t * nx * tanX;
      // forward is (sin yaw, cos yaw) on the ground, right is (cos yaw, -sin yaw) (`pan`)
      const x = forward * fy + lateral * fx;
      const y = forward * fx - lateral * fy;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  return { left: -minX, right: maxX, down: -minY, up: maxY };
}

/**
 * How much of the view's footprint the 2050 camera keeps inside the map (the rest may hang over the edge, onto the terrain's border ring). EA keeps all of it (1), so a unit or building within
 * about half a screen of the map's edge can never be centred, and on a start near an edge the ground behind the base is squeezed against the top of the view, under the HUD, or off it (solar.io, reports
 * 20261113-214701 "the map needs to extend past the starting point", 20261113-214935 "I can't see them at all": a start 570 from the edge, camera turned 0.5 rad, at zoom 718, stopped 520 short of it).
 * 0.35 lets the target reach within a third of the footprint of the edge: at the highest zoom that is 190 units from the top edge, so the edge itself sits in the upper half of the view, clear of
 * the bottom bar, and the part that hangs over (about 350 units) is the 300-unit border ring a generated map carries.
 */
export const REACH_2050 = 0.35;

/** Keeps `v` within [lo, hi]; a range that closed up (a view bigger than the map) takes the middle. */
const within = (v: number, lo: number, hi: number): number => (lo > hi ? (lo + hi) / 2 : clamp(v, lo, hi));

/** The camera inside EA's limits: the zoom within `limits`, the ground point where the view stays inside the map (`viewInsets` at that zoom). */
export function limitCamera(s: CameraState, region: CameraBounds, fovY: number, aspect: number, limits: ZoomLimits = zoomLimits(), reach = 1): CameraState {
  const zoom = clamp(s.zoom, limits.min, limits.max);
  const pitch = s.pitchDeg !== undefined ? (s.pitchDeg * Math.PI) / 180 : pitchFor(zoom);
  const i = viewInsets(zoom, pitch, s.yaw, fovY, aspect);
  return { ...s, zoom, x: within(s.x, region.minX + i.left * reach, region.maxX - i.right * reach), y: within(s.y, region.minY + i.down * reach, region.maxY - i.up * reach) };
}

/**
 * The camera a game opens with: on `at` (the player's start), at the highest zoom the limits allow there. EA opens at the highest camera, but its scroll constraint is the bottom row of the
 * view only; ours keeps the whole footprint inside the map, so at the highest zoom a start near an edge cannot be centred and `limitCamera` slides the view along the map, leaving the base
 * at the screen's edge and the unexplored shroud filling the rest (2050 audit re-run: a start 390 from the edge opened 480 units off it). The reach of the clamp only shrinks as the zoom
 * grows, so the largest zoom that keeps `at` is found by bisection; when even the lowest zoom cannot hold it the lowest is used and the clamp does what it can.
 */
export function openingCamera(at: { x: number; y: number }, region: CameraBounds, fovY: number, aspect: number, limits: ZoomLimits = zoomLimits(), yaw = 0, reach = 1): CameraState {
  const holds = (zoom: number): boolean => {
    const c = limitCamera({ x: at.x, y: at.y, zoom, yaw }, region, fovY, aspect, limits, reach);
    return Math.hypot(c.x - at.x, c.y - at.y) < 1e-3;
  };
  if (holds(limits.max)) return { x: at.x, y: at.y, zoom: limits.max, yaw };
  if (!holds(limits.min)) return limitCamera({ x: at.x, y: at.y, zoom: limits.min, yaw }, region, fovY, aspect, limits, reach);
  let lo = limits.min;
  let hi = limits.max;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (holds(mid)) lo = mid; else hi = mid;
  }
  return { x: at.x, y: at.y, zoom: lo, yaw };
}

/** The scroll speed option (the slider's 10 to 145; EA `m_keyboardScrollFactor` = value / 100, default 0.5) against the default the pan speed was tuned at. */
export const DEFAULT_SCROLL = 50;
export const scrollScale = (value: number): number => clamp(value, 0, 145) / DEFAULT_SCROLL;

/** Babylon position and target for a state. */
export function cameraPlacement(s: CameraState, groundZ = 0): { position: [number, number, number]; target: [number, number, number] } {
  const pitch = s.pitchDeg !== undefined ? (s.pitchDeg * Math.PI) / 180 : pitchFor(s.zoom);
  const back = s.zoom * Math.cos(pitch);
  const height = s.zoom * Math.sin(pitch);
  // sim ground position of the camera is behind the target along -(sin yaw, cos yaw)
  const cx = s.x - Math.sin(s.yaw) * back;
  const cy = s.y - Math.cos(s.yaw) * back;
  return { position: [cx, groundZ + height, -cy], target: [s.x, groundZ, -s.y] };
}

// ---- view shake (Look milestone phase 0; WP-A drives it from `viewShake` FX nuggets through `LookHost`) ----
// EA's `W3DView::shake` (W3DView.cpp:3248) and the per-frame processing at W3DView.cpp:1297: a shake adds an impulse in a random direction, scaled by a table per kind and by the
// distance from the view (nothing beyond `MAX_SHAKE_RANGE`); each step the camera is offset by the impulse, the impulse decays by 0.75 and its direction flips (a stiff spring/damper).
// EA steps it once per render frame ("@todo make this framerate-independent"); here it steps at the logic rate, so it looks the same at any frame rate.
// Values are GameData.ini's (ShakeSubtleIntensity ... ShakeCineInsaneIntensity, MaxShakeIntensity, MaxShakeRange).
export const SHAKE_INTENSITY: Readonly<Record<ShakeKind, number>> = { subtle: 0.5, normal: 1, strong: 2.5, severe: 5, cineExtreme: 7.5, cineInsane: 10 };
export const MAX_SHAKE_INTENSITY = 10;
export const MAX_SHAKE_RANGE = 150;
/** The value `m_shakeIntensity` is reset to when a shake pushes it past the maximum (EA's `maxIntensity` local, 3.0; the INI maximum is only the threshold). */
export const SHAKE_CLAMP_TO = 3;
export const SHAKE_DAMPING = 0.75;
export const SHAKE_STEP_SECONDS = 1 / 30;

export class CameraShaker {
  private intensity = 0;
  private cos = 1;
  private sin = 0;
  private acc = 0;
  private seed = 0x2545f491;
  /** The offset to add to the camera's ground point (sim units). */
  offset = { x: 0, y: 0 };

  /** `view` is the ground point the camera looks at. `at` is where the shake happened; without it the shake is at the view (full strength). */
  shake(kind: ShakeKind, view: { x: number; y: number }, at?: { x: number; y: number }): void {
    const angle = this.random() * Math.PI * 2;
    this.cos = Math.cos(angle);
    this.sin = Math.sin(angle);
    let intensity = SHAKE_INTENSITY[kind];
    if (at !== undefined) {
      const dist = Math.hypot(at.x - view.x, at.y - view.y);
      if (dist > MAX_SHAKE_RANGE) return;
      intensity *= 1 - dist / MAX_SHAKE_RANGE;
    }
    this.intensity += intensity;
    if (this.intensity > MAX_SHAKE_INTENSITY) this.intensity = SHAKE_CLAMP_TO;
  }

  /** Advances by `dtSeconds` (whole steps of 1/30 s) and returns the offset. */
  update(dtSeconds: number): { x: number; y: number } {
    this.acc += Math.max(0, dtSeconds);
    while (this.acc >= SHAKE_STEP_SECONDS) {
      this.acc -= SHAKE_STEP_SECONDS;
      if (this.intensity > 0.01) {
        this.offset = { x: this.intensity * this.cos, y: this.intensity * this.sin };
        this.intensity *= SHAKE_DAMPING;
        this.cos = -this.cos;
        this.sin = -this.sin;
      } else {
        this.intensity = 0;
        this.offset = { x: 0, y: 0 };
      }
    }
    return this.offset;
  }

  get active(): boolean { return this.intensity > 0.01; }

  /** A deterministic direction source (a small LCG): the same game shakes the same way, so captures repeat. */
  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
}
