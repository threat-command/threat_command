// Where a view ray meets the ground when the ground has hills: a march along the ray, then a bisection of the last step.
// Pure. Coordinates are the scene's (Y up); a scene point (x, y, z) is the sim point (x, -z) at height y.

export interface Ray { origin: readonly [number, number, number]; direction: readonly [number, number, number] }

/**
 * The sim ground point (x, y) and height under the first place the ray goes below the terrain, or null when it never does
 * within `maxDist` (above the horizon, or past the map). `heightAt(simX, simY)` is the terrain height.
 */
export function rayTerrain(ray: Ray, heightAt: (x: number, y: number) => number, maxDist = 12000, step = 6): { x: number; y: number; z: number } | null {
  const [ox, oy, oz] = ray.origin;
  const [dx, dy, dz] = ray.direction;
  const len = Math.hypot(dx, dy, dz);
  if (len === 0) return null;
  const ux = dx / len, uy = dy / len, uz = dz / len;
  const below = (t: number): boolean => oy + uy * t < heightAt(ox + ux * t, -(oz + uz * t));
  if (below(0)) return null; // the camera is under the ground
  let prev = 0;
  for (let t = step; t <= maxDist; t += step) {
    if (below(t)) {
      let lo = prev, hi = t;
      for (let i = 0; i < 18; i++) {
        const mid = (lo + hi) / 2;
        if (below(mid)) hi = mid; else lo = mid;
      }
      const x = ox + ux * hi, y = -(oz + uz * hi);
      return { x, y, z: heightAt(x, y) };
    }
    prev = t;
  }
  return null;
}
