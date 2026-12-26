// Owner: WP-B. The arithmetic of `W3DLaserDraw::doDrawModule` / its constructor (W3DLaserDraw.cpp:116-220, :252-424), pure: the layers of a multi-beam laser, the arc of a segmented one and the
// width of the beam over its life (`LaserUpdate::getWidthScale`).
import type { LaserLook } from './partNotes';

export interface LaserLayer { width: number; color: [number, number, number, number] }

/**
 * The `NumBeams` overlapping beams, drawn outer first by the caller. One beam uses the inner width and the inner colour (premultiplied by its alpha). Several: layer i of n has scale
 * `i / (n - 1)` between inner (0) and outer (1): width, alpha, and colour = inner + scale * (outer - inner) * innerAlpha for red, green and blue.
 */
export function laserLayers(look: Pick<LaserLook, 'numBeams' | 'innerWidth' | 'outerWidth' | 'innerColor' | 'outerColor'>): LaserLayer[] {
  const out: LaserLayer[] = [];
  const ic = look.innerColor;
  const oc = look.outerColor;
  if (look.numBeams <= 1) return [{ width: look.innerWidth, color: [ic[0] * ic[3], ic[1] * ic[3], ic[2] * ic[3], ic[3]] }];
  for (let i = 0; i < look.numBeams; i++) {
    const s = i / (look.numBeams - 1);
    out.push({
      width: look.innerWidth + s * (look.outerWidth - look.innerWidth),
      color: [ic[0] + s * (oc[0] - ic[0]) * ic[3], ic[1] + s * (oc[1] - ic[1]) * ic[3], ic[2] + s * (oc[2] - ic[2]) * ic[3], ic[3] + s * (oc[3] - ic[3])],
    });
  }
  return out;
}

/** The beam holds full width for `maxIntensityFrames`, then thins to nothing over `fadeFrames`. A laser with neither stays at full width for its short life. */
export function laserWidthScale(look: Pick<LaserLook, 'maxIntensityFrames' | 'fadeFrames'>, ageFrames: number): number {
  if (look.fadeFrames <= 0) return 1;
  if (ageFrames <= look.maxIntensityFrames) return 1;
  return Math.max(0, 1 - (ageFrames - look.maxIntensityFrames) / look.fadeFrames);
}

/**
 * One end of segment `seg` of a laser from `a` to `b` with `segments` pieces: the point on the straight line at the segment's start (or end) ratio, widened by `segmentOverlapRatio` at the
 * inner joints, lifted by `arcHeight * cos(dist from the middle / half length * PI/2)` and kept 2 units over the ground. `heightAt` is the terrain.
 */
export function arcPoint(a: readonly [number, number, number], b: readonly [number, number, number], look: Pick<LaserLook, 'segments' | 'arcHeight' | 'segmentOverlapRatio'>, seg: number, end: boolean, heightAt: (x: number, y: number) => number): [number, number, number] {
  let ratio = end ? (seg + 1) / look.segments : seg / look.segments;
  if (!end && seg > 0) ratio -= look.segmentOverlapRatio;
  if (end && seg < look.segments - 1) ratio += look.segmentOverlapRatio;
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const length = Math.hypot(dx, dy, dz);
  const mid: [number, number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const p: [number, number, number] = [a[0] + dx * ratio, a[1] + dy * ratio, a[2] + dz * ratio];
  const half = Math.max(1e-6, length / 2);
  const dist = Math.hypot(mid[0] - p[0], mid[1] - p[1], mid[2] - p[2]);
  p[2] += Math.cos((dist / half) * Math.PI * 0.5) * look.arcHeight;
  p[2] = Math.max(p[2], 2 + heightAt(p[0], p[1]));
  return p;
}
