// Camera presets for map mode. Pure; no Babylon.
// `game` is EA's default RTS view: GameData.ini CameraPitch 37.5, CameraYaw 0, CameraHeight 232; the camera stands at
// offset (z = height, y = -height / tan(pitch)) from the point it looks at (W3DView.cpp:165-167). The horizontal field of view is 50 degrees
// (View.cpp:77 `m_FOV = 50 * PI / 180`; W3DView.cpp:612 passes it to Set_View_Plane as the horizontal angle).
// `overview` looks straight down at the playable area, north up, fitted to the window.
//
// ArcRotateCamera pose in the SCENE's Y-up space: position = target + radius * (cos a sin b, cos b, sin a sin b). The map is Z-up
// (x east, y north), so scene = (x, z, -y): south is +scene z, which is alpha = pi/2.
export const GAME_CAMERA = { pitchDeg: 37.5, yawDeg: 0, height: 232, hfovDeg: 50 } as const;

export interface CameraPose {
  /** Look-at point in scene coordinates. */
  target: [number, number, number];
  alpha: number;
  beta: number;
  radius: number;
  /** Horizontal field of view, radians. */
  hfov: number;
}

/** EA world (x east, y north, z up) to scene (Y up, right-handed): the `mapRoot` rotation of -90 degrees about X. */
export function eaToScene(p: readonly [number, number, number]): [number, number, number] { return [p[0], p[2], -p[1]]; }

/** The game view looking at `look` (EA coordinates; z is the ground height there). Only yaw 0 is supported (the stock default). */
export function gamePose(look: readonly [number, number, number]): CameraPose {
  const pitch = (GAME_CAMERA.pitchDeg * Math.PI) / 180;
  return {
    target: eaToScene(look),
    alpha: Math.PI / 2,
    beta: Math.PI / 2 - pitch,
    radius: GAME_CAMERA.height / Math.sin(pitch),
    hfov: (GAME_CAMERA.hfovDeg * Math.PI) / 180,
  };
}

/**
 * Top-down view of an area `width` x `height` world units whose south-west corner is the origin, as seen in a window of `aspect` (= width / height of
 * the window). `groundZ` is a representative terrain height. The area fills the window with a 4 percent margin.
 */
export function overviewPose(width: number, height: number, aspect: number, groundZ = 0): CameraPose {
  const hfov = (GAME_CAMERA.hfovDeg * Math.PI) / 180;
  const tanH = Math.tan(hfov / 2);
  const tanV = tanH / aspect;
  const radius = Math.max(width / 2 / tanH, height / 2 / tanV) * 1.04;
  return { target: eaToScene([width / 2, height / 2, groundZ]), alpha: Math.PI / 2, beta: 0.01, radius, hfov };
}

/** `overview`, `game` (= start1), `start1`..`start8`; null for anything else. */
export function parsePreset(name: string): { kind: 'overview' } | { kind: 'start'; index: number } | null {
  if (name === 'overview') return { kind: 'overview' };
  if (name === 'game') return { kind: 'start', index: 0 };
  const m = /^start([1-8])$/.exec(name);
  return m ? { kind: 'start', index: Number(m[1]) - 1 } : null;
}
