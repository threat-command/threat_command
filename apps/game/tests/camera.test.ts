import { describe, expect, it } from 'vitest';
import { CameraShaker, EA_CAMERA, MAX_SHAKE_INTENSITY, MAX_SHAKE_RANGE, SHAKE_CLAMP_TO, SHAKE_INTENSITY, ZOOM_MAX, ZOOM_MIN, cameraPlacement, edgePan, limitCamera, openingCamera, REACH_2050, pan, pitchFor, rotateBy, scrollScale, viewInsets, zoomBy, zoomForHeight, zoomLimits } from '../src/input/camera';

const bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 800 };
const s = { x: 500, y: 400, zoom: 500, yaw: 0 };
const none = { left: false, right: false, up: false, down: false };

describe('camera', () => {
  it('pans in the camera frame and clamps to the map', () => {
    const up = pan(s, { ...none, up: true }, 0.1, bounds);
    expect(up.x).toBe(500);
    expect(up.y).toBeCloseTo(400 + 500 * 1.1 * 0.1, 9);
    const turned = pan({ ...s, yaw: Math.PI / 2 }, { ...none, up: true }, 0.1, bounds); // facing +x
    expect(turned.x).toBeGreaterThan(500);
    expect(pan(s, { ...none, left: true }, 100, bounds).x).toBe(0);
  });
  it('zoom is multiplicative per notch and clamped', () => {
    expect(zoomBy(s, 1).zoom).toBeCloseTo(550, 9);
    expect(zoomBy(s, -1).zoom).toBeCloseTo(500 / 1.1, 9);
    expect(zoomBy({ ...s, zoom: ZOOM_MAX }, 1).zoom).toBe(ZOOM_MAX);
    expect(zoomBy({ ...s, zoom: ZOOM_MIN }, -1).zoom).toBe(ZOOM_MIN);
  });
  it('pitch is EA\'s fixed 37.5 degrees at every zoom (W3DView: the camera moves along one ray)', () => {
    expect(pitchFor(ZOOM_MIN) * (180 / Math.PI)).toBeCloseTo(37.5, 9);
    expect(pitchFor(ZOOM_MAX) * (180 / Math.PI)).toBeCloseTo(37.5, 9);
  });
  it('at EA\'s 310 height limit the camera is 509 from its target, as in Zero Hour (232 high, 302 back, times 310/232)', () => {
    expect(zoomLimits().max).toBeCloseTo(509.2, 0);
    expect(zoomLimits().min).toBeCloseTo(197.1, 0);
  });
  it('edge scrolling follows the pointer to the border', () => {
    expect(edgePan(2, 300, 800, 600)).toEqual({ left: true, right: false, up: false, down: false });
    expect(edgePan(799, 599, 800, 600)).toEqual({ left: false, right: true, up: false, down: true });
    expect(edgePan(400, 300, 800, 600)).toEqual(none);
  });
  it('places the Babylon camera behind the target: sim (x, y, z) is Babylon (x, z, -y)', () => {
    const { position, target } = cameraPlacement({ x: 100, y: 200, zoom: ZOOM_MIN, yaw: 0 });
    expect(target).toEqual([100, 0, -200]);
    expect(position[0]).toBeCloseTo(100, 9);
    const p = (37.5 * Math.PI) / 180;
    expect(position[1]).toBeCloseTo(ZOOM_MIN * Math.sin(p), 9);
    expect(position[2]).toBeCloseTo(-(200 - ZOOM_MIN * Math.cos(p)), 9);
    expect(rotateBy(s, 0.5).yaw).toBe(0.5);
  });
});

describe('view shake (EA W3DView::shake, GameData.ini intensities)', () => {
  const view = { x: 500, y: 400 };
  const step = 1 / 30;

  it('the intensity table is the stock GameData.ini one', () => {
    expect(SHAKE_INTENSITY).toEqual({ subtle: 0.5, normal: 1, strong: 2.5, severe: 5, cineExtreme: 7.5, cineInsane: 10 });
    expect([MAX_SHAKE_INTENSITY, MAX_SHAKE_RANGE]).toEqual([10, 150]);
  });

  it('a normal shake at the view moves the camera by 1 at first, then 0.75 the other way, then 0.5625 ...: a stiff spring that flips each step', () => {
    const shaker = new CameraShaker();
    shaker.shake('normal', view);
    const a = shaker.update(step);
    const b = shaker.update(step);
    const c = shaker.update(step);
    expect(Math.hypot(a.x, a.y)).toBeCloseTo(1, 12);
    expect(Math.hypot(b.x, b.y)).toBeCloseTo(0.75, 12);
    expect(Math.hypot(c.x, c.y)).toBeCloseTo(0.5625, 12);
    expect(b.x).toBeCloseTo(-0.75 * (a.x / 1), 12);
    expect(b.y).toBeCloseTo(-0.75 * (a.y / 1), 12);
    expect(c.x).toBeCloseTo(0.5625 * a.x, 12);
  });

  it('it dies out: after the intensity falls under 0.01 the offset is zero and the shaker is idle', () => {
    const shaker = new CameraShaker();
    shaker.shake('strong', view);
    expect(shaker.active).toBe(true);
    for (let i = 0; i < 60; i++) shaker.update(step);
    expect(shaker.active).toBe(false);
    expect(shaker.update(step)).toEqual({ x: 0, y: 0 });
  });

  it('strength falls off linearly with distance from the view and is nothing beyond the range', () => {
    const half = new CameraShaker();
    half.shake('severe', view, { x: view.x + MAX_SHAKE_RANGE / 2, y: view.y });
    const o = half.update(step);
    expect(Math.hypot(o.x, o.y)).toBeCloseTo(2.5, 12);
    const far = new CameraShaker();
    far.shake('severe', view, { x: view.x + MAX_SHAKE_RANGE + 1, y: view.y });
    expect(far.active).toBe(false);
  });

  it('impulses add, and a total past the maximum is reset to 3 (EA\'s quirk)', () => {
    const shaker = new CameraShaker();
    shaker.shake('severe', view);
    shaker.shake('severe', view); // 10 is not past 10
    expect(Math.hypot(shaker.update(step).x, shaker.update(0).y)).toBeGreaterThan(0);
    const over = new CameraShaker();
    over.shake('severe', view);
    over.shake('severe', view);
    over.shake('subtle', view); // 10.5 > 10
    const o = over.update(step);
    expect(Math.hypot(o.x, o.y)).toBeCloseTo(SHAKE_CLAMP_TO, 12);
  });

  it('is independent of the frame rate: 30 steps of 1/30 s and 3 steps of 1/3 s give the same state; the direction source is deterministic', () => {
    const a = new CameraShaker();
    const b = new CameraShaker();
    a.shake('normal', view);
    b.shake('normal', view);
    for (let i = 0; i < 5; i++) a.update(1 / 30);
    b.update(5 / 30 + 1e-9);
    expect(b.offset.x).toBeCloseTo(a.offset.x, 9);
    expect(b.offset.y).toBeCloseTo(a.offset.y, 9);
    const c = new CameraShaker();
    const d = new CameraShaker();
    c.shake('normal', view);
    d.shake('normal', view);
    expect(c.update(1 / 30)).toEqual(d.update(1 / 30));
    expect(Math.hypot(c.offset.x, c.offset.y)).toBeCloseTo(1, 12);
  });
});

describe('EA camera limits (GameData.ini heights, W3DView constraints)', () => {
  const map = { minX: 0, minY: 0, maxX: 2040, maxY: 2700 };
  const fov = 0.7;
  const aspect = 16 / 9;
  const heightOf = (zoom: number): number => zoom * Math.sin(pitchFor(zoom));

  /** The ground points the four screen corners (the bottom one at EA's 95 percent) look at, found from the camera placement alone (a ray against y = 0), not from `viewInsets`. */
  function footprint(s: { x: number; y: number; zoom: number; yaw: number; pitchDeg?: number }): { x: number; y: number }[] {
    const { position, target } = cameraPlacement(s);
    const norm = (v: number[]): number[] => { const l = Math.hypot(v[0]!, v[1]!, v[2]!); return v.map((c) => c / l); };
    const cross = (a: number[], b: number[]): number[] => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
    const f = norm(target.map((c, i) => c - position[i]!));
    const r = norm(cross(f, [0, 1, 0]));
    const u = cross(r, f);
    const tanY = Math.tan(fov / 2);
    const out: { x: number; y: number }[] = [];
    for (const ny of [1, -0.9]) for (const nx of [-1, 1]) {
      const d = [0, 1, 2].map((i) => f[i]! + nx * tanY * aspect * r[i]! + ny * tanY * u[i]!);
      const t = -position[1] / d[1]!;
      out.push({ x: position[0] + t * d[0]!, y: -(position[2] + t * d[2]!) });
    }
    return out;
  }

  it('the zoom range is the one whose camera height is 120 to 310 above the ground', () => {
    const l = zoomLimits();
    expect(heightOf(l.min)).toBeCloseTo(EA_CAMERA.minHeight, 3);
    expect(heightOf(l.max)).toBeCloseTo(EA_CAMERA.maxHeight, 3);
    expect(zoomForHeight(200)).toBeGreaterThan(l.min);
    expect(l.max).toBeLessThan(ZOOM_MAX / 4); // the old limit (2600) let the whole map float on the sky
  });

  it('zooming out stops at the maximum height, however far the wheel goes', () => {
    const l = zoomLimits();
    let s = { x: 800, y: 500, zoom: 400, yaw: 0 };
    for (let i = 0; i < 80; i++) s = limitCamera(zoomBy(s, 1), map, fov, aspect, l);
    expect(s.zoom).toBeCloseTo(l.max, 9);
    for (let i = 0; i < 80; i++) s = limitCamera(zoomBy(s, -1), map, fov, aspect, l);
    expect(s.zoom).toBeCloseTo(l.min, 9);
  });

  it('a camera that starts beyond the limits (the old 700 start, a QA 2600) is pulled in', () => {
    expect(limitCamera({ x: 800, y: 500, zoom: 2600, yaw: 0 }, map, fov, aspect).zoom).toBeCloseTo(zoomLimits().max, 9);
  });

  it('wherever the camera is sent, at the nearest and the farthest zoom and at any turn, the screen shows no ground outside the map', () => {
    const l = zoomLimits();
    let checked = 0;
    for (const zoom of [l.min, (l.min + l.max) / 2, l.max]) for (const yaw of [0, 0.7, Math.PI / 2, 2.4, -1.1]) for (const [x, y] of [[-900, -900], [-900, 4000], [5000, -900], [5000, 4000], [1000, 1300], [0, 1300], [2040, 1300]]) {
      const s = limitCamera({ x: x!, y: y!, zoom, yaw }, map, fov, aspect, l);
      for (const c of footprint(s)) {
        expect(c.x, `zoom ${zoom} yaw ${yaw} from ${x},${y}`).toBeGreaterThanOrEqual(map.minX - 1e-6);
        expect(c.x).toBeLessThanOrEqual(map.maxX + 1e-6);
        expect(c.y).toBeGreaterThanOrEqual(map.minY - 1e-6);
        expect(c.y).toBeLessThanOrEqual(map.maxY + 1e-6);
        checked++;
      }
    }
    expect(checked).toBe(3 * 5 * 7 * 4);
  });

  it('the old camera did show the outside: unclamped at the map corner the footprint leaves it', () => {
    const corner = footprint({ x: 0, y: 0, zoom: zoomLimits().max, yaw: 0 });
    expect(corner.some((c) => c.x < 0 || c.y < 0)).toBe(true);
  });

  it('the insets grow with the zoom, and the view can still reach every part of the map', () => {
    const l = zoomLimits();
    const near = viewInsets(l.min, pitchFor(l.min), 0, fov, aspect);
    const far = viewInsets(l.max, pitchFor(l.max), 0, fov, aspect);
    expect(far.up).toBeGreaterThan(near.up);
    expect(far.right).toBeGreaterThan(near.right);
    const bottomLeft = limitCamera({ x: -9999, y: -9999, zoom: l.max, yaw: 0 }, map, fov, aspect, l);
    expect(bottomLeft.x).toBeCloseTo(far.left, 9);
    expect(bottomLeft.y).toBeCloseTo(far.down, 9);
  });

  it('2050: the camera may go within a third of the footprint of the map edge, on every side and turned (solar.io, reports 20261113-214701 and -214935)', () => {
    const l = zoomLimits();
    const big = { minX: 0, minY: 0, maxX: 4800, maxY: 4800 };
    // the report's camera: zoom 718, turned 0.5 rad, wanting to go on north past the clamp
    const lim = { min: l.min, max: 800 };
    const ask = { x: 864, y: 4800, zoom: 718, yaw: 0.5 };
    const ea = limitCamera(ask, big, fov, aspect, lim);
    const own = limitCamera(ask, big, fov, aspect, lim, REACH_2050);
    expect(4800 - ea.y).toBeGreaterThan(900); // EA's rule stops the camera that far short of the edge
    expect(own.y - ea.y).toBeGreaterThan(500); // the report: the start (4230) lay beyond where the camera could reach, 3707
    expect(limitCamera({ ...ask, y: 4230 }, big, fov, aspect, lim, REACH_2050).y).toBe(4230);
    for (const yaw of [0, 1, 2, 3, 4, 5]) { // each of the four sides, turned
      for (const [x, y] of [[-9e3, 2400], [9e3, 2400], [2400, -9e3], [2400, 9e3]] as const) {
        const a = limitCamera({ x, y, zoom: 718, yaw }, big, fov, aspect, lim);
        const b = limitCamera({ x, y, zoom: 718, yaw }, big, fov, aspect, lim, REACH_2050);
        expect(Math.hypot(b.x - 2400, b.y - 2400)).toBeGreaterThan(Math.hypot(a.x - 2400, a.y - 2400));
      }
    }
  });

  it('a view bigger than the map balances between the sides instead of inverting the bounds', () => {
    const tiny = { minX: 0, minY: 0, maxX: 60, maxY: 60 };
    const s = limitCamera({ x: 5, y: 55, zoom: zoomLimits().max, yaw: 0 }, tiny, fov, aspect);
    const i = viewInsets(zoomLimits().max, pitchFor(zoomLimits().max), 0, fov, aspect);
    expect(s.x).toBeCloseTo((60 + i.left - i.right) / 2, 9); // balanced between the two sides it cannot satisfy
    expect(s.y).toBeCloseTo((60 + i.down - i.up) / 2, 9);
  });

  it('a fixed look pitch (?cam= presets) is honoured by the insets', () => {
    const s = limitCamera({ x: -1, y: 500, zoom: 400, yaw: 0, pitchDeg: 37.5 }, map, fov, aspect, zoomLimits());
    expect(s.x).toBeCloseTo(viewInsets(400, (37.5 * Math.PI) / 180, 0, fov, aspect).left, 9);
    for (const c of footprint(s)) expect(c.x).toBeGreaterThanOrEqual(-1e-6);
  });

  it('scroll speed: the default 50 is the old speed, 0 stops scrolling, the slider\'s top is 2.9 times as fast', () => {
    expect(scrollScale(50)).toBe(1);
    expect(scrollScale(0)).toBe(0);
    expect(scrollScale(145)).toBeCloseTo(2.9, 12);
    const none = { left: false, right: true, up: false, down: false };
    const base = pan(s, none, 0.1, bounds, scrollScale(50)).x - 500;
    expect(pan(s, none, 0.1, bounds, scrollScale(100)).x - 500).toBeCloseTo(2 * base, 9);
    expect(pan(s, none, 0.1, bounds, scrollScale(0)).x).toBe(500);
  });
});

describe('per-game camera heights (content set `camera`)', () => {
  it('2050 lets the camera rise to 500; Zero Hour keeps 310', async () => {
    const { readFileSync } = await import('node:fs');
    const { contentSetOf: contentSetFromManifest } = await import('@threat-command/client/content/contentSet');
    const read = (id: string): unknown => JSON.parse(readFileSync(new URL(`../../../content/games/${id}.json`, import.meta.url), 'utf8'));
    expect(contentSetFromManifest(read('2050')).camera).toEqual({ minHeight: null, maxHeight: 500 });
    expect(contentSetFromManifest(read('zh')).camera).toEqual({ minHeight: null, maxHeight: null });
    // at 500 the camera stands 821 from its target on EA's 37.5-degree ray, against 509 at Zero Hour's 310
    expect(zoomLimits(EA_CAMERA.minHeight, 500).max).toBeCloseTo(821.3, 0);
  });
});

describe('opening camera (2050 audit re-run: a start near the map edge opened with the base at the screen edge)', () => {
  const fov = 0.6728698543886661; // the game's camera at a 1054 x 640 view
  const aspect = 1054 / 640;
  const map = { minX: 0, minY: 0, maxX: 2000, maxY: 2000 };
  const lim2050 = zoomLimits(EA_CAMERA.minHeight, 500);
  const limZh = zoomLimits();

  it('the clamp alone drags a start 390 from the edge 480 units away at the highest zoom (the fault)', () => {
    const c = limitCamera({ x: 390, y: 1160, zoom: lim2050.max, yaw: 0 }, map, fov, aspect, lim2050);
    expect(c.x).toBeGreaterThan(850);
  });
  it('opens centred on the start, inside the zoom limits, for both games', () => {
    for (const lim of [lim2050, limZh]) {
      const c = openingCamera({ x: 390, y: 1160 }, map, fov, aspect, lim);
      expect(c.x).toBeCloseTo(390, 6);
      expect(c.y).toBeCloseTo(1160, 6);
      expect(c.zoom).toBeGreaterThanOrEqual(lim.min);
      expect(c.zoom).toBeLessThanOrEqual(lim.max);
      // what the limit clamp then does to it each frame leaves it where it is
      const again = limitCamera(c, map, fov, aspect, lim);
      expect(again.x).toBeCloseTo(390, 2);
      expect(again.zoom).toBeCloseTo(c.zoom, 6);
    }
  });
  it('is the highest zoom that can hold the start: a start in the middle keeps the highest zoom, an edge start opens lower', () => {
    expect(openingCamera({ x: 1000, y: 1000 }, map, fov, aspect, lim2050).zoom).toBeCloseTo(lim2050.max, 6);
    const edge = openingCamera({ x: 390, y: 1160 }, map, fov, aspect, lim2050);
    expect(edge.zoom).toBeLessThan(lim2050.max - 100);
    const up = limitCamera({ ...edge, zoom: edge.zoom + 20 }, map, fov, aspect, lim2050);
    expect(Math.hypot(up.x - 390, up.y - 1160)).toBeGreaterThan(0.5);
  });
  it('a start the lowest zoom cannot hold opens at the lowest zoom, clamped', () => {
    const c = openingCamera({ x: 5, y: 5 }, map, fov, aspect, lim2050);
    expect(c.zoom).toBeCloseTo(lim2050.min, 6);
    expect(c.x).toBeGreaterThan(5);
  });
});
