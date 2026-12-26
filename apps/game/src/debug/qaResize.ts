// QA hook of the live-resize work (decision "Live resize", docs/decisions.md): `__game.resizeState()` measures what scripts/resize-check.mjs asserts after each window step.
// Dev server only, like `__game`. It reads; it changes nothing.
import { projectToScreen } from '../input/selection';
import type { App } from '../app';
import type { ShroudLayer } from '../render/shroudLayer';

export interface ResizeState {
  css: { width: number; height: number };
  dpr: number;
  /** The canvas backing store. */
  backing: { width: number; height: number };
  /** The engine's render size (equal to the backing size once fitted). */
  render: { width: number; height: number };
  hardwareScaling: number;
  /** The aspect the camera projects with (render width over height) against the CSS aspect it must equal. */
  cameraAspect: number;
  cssAspect: number;
  /** The camera's vertical field of view and the horizontal one it implies, in degrees. */
  fovY: number;
  fovXDeg: number;
  /** The shroud's depth map size, null when the game has none yet. */
  depth: { width: number; height: number } | null;
  /** Share of a grid of samples over the battlefield (above the control bar) that is not black (red, green and blue summing over 12 of 765: the dark 2050 maps sit well above it, an unlit or unpainted frame at it or below), and the centre sample. */
  battlefield: { samples: number; nonBlack: number; center: [number, number, number, number] };
  /** The ground point at the canvas centre projected back to the screen: where it lands against where it was asked, CSS pixels. */
  roundTrip: { dx: number; dy: number } | null;
  /** An own unit clear of the HUD to click, its position in CSS pixels. */
  unit: { id: number; sx: number; sy: number } | null;
  resizeCount: number;
  selected: number[];
}

export function resizeState(app: App): ResizeState {
  const gs = app.gs;
  app.renderNow(); // no drawing buffer is kept between frames: this reads the frame drawn in this task
  const canvas = gs.canvas;
  const engine = gs.engine;
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  const fovY = gs.camera.fov;
  const aspect = engine.getRenderWidth() / Math.max(1, engine.getRenderHeight());
  const shroud = (app as unknown as { shroud: ShroudLayer | null }).shroud;
  const depth = shroud === null ? null : (shroud as unknown as { depth: { getDepthMap(): { getSize(): { width: number; height: number } } } }).depth.getDepthMap().getSize();

  // the battlefield: a 96 x 54 reduction of the canvas, the sampled part being the top 60 percent (the control bar is DOM, not canvas, but its footprint hides the ground)
  const small = document.createElement('canvas');
  small.width = 96;
  small.height = 54;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  let samples = 0;
  let nonBlack = 0;
  let center: [number, number, number, number] = [0, 0, 0, 0];
  if (ctx !== null) {
    ctx.drawImage(canvas, 0, 0, 96, 54);
    const data = ctx.getImageData(0, 0, 96, 54).data;
    for (let y = 3; y < 32; y++) {
      for (let x = 3; x < 93; x++) {
        const i = (y * 96 + x) * 4;
        samples++;
        if ((data[i] as number) + (data[i + 1] as number) + (data[i + 2] as number) > 12) nonBlack++;
      }
    }
    const c = (24 * 96 + 48) * 4;
    center = [data[c] as number, data[c + 1] as number, data[c + 2] as number, data[c + 3] as number];
  }

  const m = gs.transform();
  const g = gs.groundAt(cssW / 2, cssH * 0.4);
  let roundTrip: ResizeState['roundTrip'] = null;
  if (g !== null) {
    const s = projectToScreen(m, g.x, gs.groundHeight(g.x, g.y), -g.y, gs.width, gs.height);
    if (s !== null) roundTrip = { dx: s.x - cssW / 2, dy: s.y - cssH * 0.4 };
  }

  const own = app.pickables().filter((p) => p.owner === 1 && !p.structure && p.sx > 40 && p.sx < cssW - 80 && p.sy > 60 && p.sy < cssH - 280);
  const u = own[0];
  return {
    css: { width: cssW, height: cssH },
    dpr: window.devicePixelRatio,
    backing: { width: canvas.width, height: canvas.height },
    render: { width: engine.getRenderWidth(), height: engine.getRenderHeight() },
    hardwareScaling: engine.getHardwareScalingLevel(),
    cameraAspect: aspect,
    cssAspect: cssW / Math.max(1, cssH),
    fovY,
    fovXDeg: (2 * Math.atan(Math.tan(fovY / 2) * aspect) * 180) / Math.PI,
    depth,
    battlefield: { samples, nonBlack, center },
    roundTrip,
    unit: u === undefined ? null : { id: u.id, sx: u.sx, sy: u.sy },
    resizeCount: gs.resizeCount,
    selected: [...app.selected],
  };
}
