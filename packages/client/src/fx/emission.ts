// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1): the emission volumes (POINT, LINE, BOX, SPHERE, CYLINDER, hollow or not) and the burst schedule.
// Filled by WP-A. `ParticleSystem::computeParticlePosition` (ParticleSys.cpp:1552-1672), in the system's own frame; the caller transforms the result by the system's matrix.
import type { FxVec3V0, ParticleVolumeV0 } from '@threat-command/packs';
import { SCALE_FACTOR, pointOnUnitSphere } from './velocity';
import type { FxRng } from './rng';

/** A position inside (or, hollow, on the boundary of) the volume. The order of the draws is EA's, so a seeded stream gives EA's sequence of draws. */
export function emitPosition(volume: ParticleVolumeV0, hollow: boolean, rng: FxRng): FxVec3V0 {
  let p: FxVec3V0 = [0, 0, 0];
  switch (volume.kind) {
    case 'cylinder': {
      const angle = rng.real(0, 2 * Math.PI);
      const radius = hollow ? volume.radius : rng.real(0, volume.radius);
      const half = volume.length / 2;
      p = [radius * Math.cos(angle), radius * Math.sin(angle), rng.real(-half, half)];
      break;
    }
    case 'sphere': {
      const radius = hollow ? volume.radius : rng.real(0, volume.radius);
      const d = pointOnUnitSphere(rng);
      p = [d[0] * radius, d[1] * radius, d[2] * radius];
      break;
    }
    case 'box': {
      const [hx, hy, hz] = volume.halfSize;
      if (hollow) {
        // one of the six faces (0 bottom, 3 top, 1 left, 4 right, 2 front, 5 back); EA's right face uses halfSize.y for x, which is not ported (no stock system is a hollow box)
        const side = rng.int(0, 5);
        if (side % 3 === 0) p = [rng.real(-hx, hx), rng.real(-hy, hy), side === 0 ? -hz : hz];
        else if (side % 3 === 1) p = [side === 1 ? -hx : hx, rng.real(-hy, hy), rng.real(-hz, hz)];
        else p = [rng.real(-hx, hx), side === 2 ? -hy : hy, rng.real(-hz, hz)];
      } else p = [rng.real(-hx, hx), rng.real(-hy, hy), rng.real(-hz, hz)];
      break;
    }
    case 'line': {
      const t = rng.real(0, 1);
      p = [volume.start[0] + t * (volume.end[0] - volume.start[0]), volume.start[1] + t * (volume.end[1] - volume.start[1]), volume.start[2] + t * (volume.end[2] - volume.start[2])];
      break;
    }
    default:
      break;
  }
  return [p[0] * SCALE_FACTOR, p[1] * SCALE_FACTOR, p[2] * SCALE_FACTOR];
}
