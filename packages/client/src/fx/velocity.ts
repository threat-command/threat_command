// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1): the emission velocity types (ORTHO, SPHERICAL, HEMISPHERICAL, CYLINDRICAL, OUTWARD); mutation A-4.
// Filled by WP-A. `ParticleSystem::computeParticleVelocity` (ParticleSys.cpp:1395-1547), in the system's own frame: the caller rotates the result by the system's transform.
import type { FxRangeV0, FxVec3V0, ParticleVelocityV0, ParticleVolumeV0 } from '@threat-command/packs';
import type { FxRng } from './rng';

/** `TheGlobalData->m_particleScale` (GameData.ini `ParticleScale = 1.0`): velocities, positions and sizes scale by `0.5 + scale / 2`, which is 1 at the stock value. */
export const PARTICLE_SCALE = 1;
export const SCALE_FACTOR = 0.5 + PARTICLE_SCALE / 2;

/** `GameClientRandomVariable::getValue()` for the uniform distribution (the importer rejects another): `GameClientRandomValueReal(low, high)`. */
export const draw = (r: FxRange, rng: FxRng): number => rng.real(r[0], r[1]);
export type FxRange = FxRangeV0;

/** `computePointOnUnitSphere`: a random direction, the cube sample normalised (not uniform on the sphere, as in EA). */
export function pointOnUnitSphere(rng: FxRng): FxVec3V0 {
  let x = 0;
  let y = 0;
  let z = 0;
  do {
    x = rng.real(-1, 1);
    y = rng.real(-1, 1);
    z = rng.real(-1, 1);
  } while (x === 0 && y === 0 && z === 0);
  const len = Math.hypot(x, y, z);
  return [x / len, y / len, z / len];
}

/**
 * The initial velocity of a particle emitted at `pos` (the position `emitPosition` gave, in the system's frame) before the system's transform and the velocity multiplier.
 * `volume` is the system's emission volume: OUTWARD points along its surface normal.
 */
export function emitVelocity(velocity: ParticleVelocityV0, volume: ParticleVolumeV0, pos: FxVec3V0, rng: FxRng): FxVec3V0 {
  let v: FxVec3V0 = [0, 0, 0];
  switch (velocity.kind) {
    case 'ortho':
      v = [draw(velocity.x, rng), draw(velocity.y, rng), draw(velocity.z, rng)];
      break;
    case 'cylindrical': {
      const radial = draw(velocity.radial, rng);
      const angle = rng.real(0, 2 * Math.PI);
      v = [radial * Math.cos(angle), radial * Math.sin(angle), draw(velocity.normal, rng)];
      break;
    }
    case 'outward': {
      const speed = draw(velocity.speed, rng);
      const other = draw(velocity.otherSpeed, rng);
      switch (volume.kind) {
        case 'cylinder': {
          // the unit vector of the disk part of the position; a position on the axis normalises to NaN in EA, and to rest here
          const len = Math.hypot(pos[0], pos[1]);
          const dx = len === 0 ? 0 : pos[0] / len;
          const dy = len === 0 ? 0 : pos[1] / len;
          v = [speed * dx, speed * dy, other];
          break;
        }
        case 'box':
        case 'sphere': {
          const len = Math.hypot(pos[0], pos[1], pos[2]);
          v = len === 0 ? [0, 0, 0] : [(pos[0] / len) * speed, (pos[1] / len) * speed, (pos[2] / len) * speed];
          break;
        }
        case 'line': {
          // `speed` along the horizontal normal of the line, `otherSpeed` along the "up" normal (ParticleSys.cpp:1464)
          const a = normalize([volume.end[0] - volume.start[0], volume.end[1] - volume.start[1], volume.end[2] - volume.start[2]]);
          const perp = cross([0, 0, 1], a);
          const up = cross(a, perp);
          v = [speed * perp[0] + other * up[0], speed * perp[1] + other * up[1], speed * perp[2] + other * up[2]];
          break;
        }
        case 'point': {
          const d = pointOnUnitSphere(rng);
          v = [speed * d[0], speed * d[1], speed * d[2]];
          break;
        }
        default:
          break;
      }
      break;
    }
    case 'spherical': {
      const speed = draw(velocity.speed, rng);
      const d = pointOnUnitSphere(rng);
      v = [speed * d[0], speed * d[1], speed * d[2]];
      break;
    }
    case 'hemispherical': {
      const speed = draw(velocity.speed, rng);
      let x = 0;
      let y = 0;
      let z = 0;
      do {
        x = rng.real(-1, 1);
        y = rng.real(-1, 1);
        z = rng.real(0, 1);
      } while (x === 0 && y === 0 && z === 0);
      const len = Math.hypot(x, y, z);
      v = [(speed * x) / len, (speed * y) / len, (speed * z) / len];
      break;
    }
    default:
      break;
  }
  return [v[0] * SCALE_FACTOR, v[1] * SCALE_FACTOR, v[2] * SCALE_FACTOR];
}

function normalize(a: FxVec3V0): FxVec3V0 {
  const len = Math.hypot(a[0], a[1], a[2]);
  return len === 0 ? [0, 0, 0] : [a[0] / len, a[1] / len, a[2] / len];
}
function cross(a: FxVec3V0, b: FxVec3V0): FxVec3V0 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
