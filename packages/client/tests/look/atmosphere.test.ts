// The 2050 atmosphere look (look/atmosphere.ts): the flag, the presets, the light override and the fog arithmetic the shroud shader mirrors.
import { describe, expect, it } from 'vitest';
import type { MapLookV0 } from '@threat-command/packs';
import { ATMOSPHERES, ATMOS_IDS, atmosphereLook, cloudTameFor, fogAmount, parseAtmosphere, sunElevationDeg, sunTowardBabylon } from '../../src/look/atmosphere';
import type { AtmosId } from '../../src/look/atmosphere';
import { LOOK_SUBSYSTEM_IDS } from '../../src/look/contracts';
import { doTheLight, terrainLighting } from '../../src/map/lighting';

const rad = (d: number): number => (d * Math.PI) / 180;
/** The default game camera: 232 high, 37.5 degrees down, 38.6 degrees of vertical view; the ray to the ground at `angleDeg` below the horizon has this length. */
const CAM_H = 232;
const rayLength = (angleDeg: number, groundY = 0): number => (CAM_H - groundY) / Math.sin(rad(angleDeg));
const TOP = 37.5 - 38.6 / 2;
const BOTTOM = 37.5 + 38.6 / 2;

describe('?atmos=', () => {
  it('selects by content id across starts, ignoring unrelated session parameters', () => {
    expect(parseAtmosphere('', 'u2050.ridge')?.id).toBe('clear');
    expect(parseAtmosphere('', 'u2050.seed-1-b2d48c4f')?.id).toBe('golden');
    expect(parseAtmosphere('', 'u2050.harbor')?.id).toBe('haze');
    expect(parseAtmosphere('?seed=64&atmos=unknown', 'u2050.ridge')?.id).toBe('clear');
    expect(parseAtmosphere('?atmos=haze', 'u2050.ridge')?.id).toBe('haze');
    expect(parseAtmosphere('?atmos=off', 'u2050.ridge')).toBeNull();
    expect(parseAtmosphere('?look=-atmos&atmos=golden', 'u2050.harbor')).toBeNull();
  });

  it('keeps most of the scene contrast even at the far fog limit', () => {
    expect(ATMOS_IDS.map(id => fogAmount(ATMOSPHERES[id].fog, 232, 0, 10000))).toEqual([0.25, 0.35, 0.38]);
  });

  it('without a map, no flag or a bad value defaults to golden; ?atmos=off is none', () => {
    expect(parseAtmosphere('')?.id).toBe('golden');
    expect(parseAtmosphere('?atmos=off')).toBeNull();
    expect(parseAtmosphere('?game=2050&mapseed=7&envlook=proof')?.id).toBe('golden');
    expect(parseAtmosphere('?atmos=')?.id).toBe('golden');
    expect(parseAtmosphere('?atmos=foggy')?.id).toBe('golden');
    expect(parseAtmosphere('?atmos=Golden')?.id).toBe('golden');
  });

  it('the three names give their presets', () => {
    expect(parseAtmosphere('?atmos=clear')?.id).toBe('clear');
    expect(parseAtmosphere('?game=2050&atmos=golden&mapseed=7')?.id).toBe('golden');
    expect(parseAtmosphere('?atmos=haze')).toBe(ATMOSPHERES.haze);
    expect(ATMOS_IDS).toEqual(['clear', 'golden', 'haze']);
  });

  it('?look=-atmos switches it off, like every look subsystem; other ids do not', () => {
    expect(LOOK_SUBSYSTEM_IDS).toContain('atmos');
    expect(parseAtmosphere('?atmos=haze&look=-atmos')).toBeNull();
    expect(parseAtmosphere('?atmos=haze&look=-all')).toBeNull();
    expect(parseAtmosphere('?atmos=haze&look=-envLit')?.id).toBe('haze');
    expect(parseAtmosphere('?atmos=haze&look=-atmos,%2Batmos')?.id).toBe('haze');
  });
});

describe('the presets', () => {
  it('the sun elevations are the brief\'s (32, 22, 45) and the fog colours the starting values', () => {
    expect(ATMOS_IDS.map((i) => ATMOSPHERES[i].sun.elevationDeg)).toEqual([32, 22, 45]);
    expect(ATMOSPHERES.clear.fog.color).toEqual([0.70, 0.78, 0.86]);
    expect(ATMOSPHERES.golden.fog.color).toEqual([1.0, 0.65, 0.43]);
    expect(ATMOSPHERES.haze.fog.color).toEqual([0.60, 0.66, 0.68]);
  });

  it('the sky melts into the fog at the horizon, in every preset', () => {
    for (const id of ATMOS_IDS) expect(ATMOSPHERES[id].sky.horizon).toEqual(ATMOSPHERES[id].fog.color);
  });

  it('the fog share at the top and bottom of the default screen is what the brief asked for', () => {
    const top = (id: AtmosId): number => fogAmount(ATMOSPHERES[id].fog, CAM_H, 0, rayLength(TOP));
    const bottom = (id: AtmosId): number => fogAmount(ATMOSPHERES[id].fog, CAM_H, 0, rayLength(BOTTOM));
    expect(top('clear')).toBeGreaterThan(0.12);
    expect(top('clear')).toBeLessThan(0.18);
    expect(bottom('clear')).toBeLessThan(0.02);
    expect(top('golden')).toBeGreaterThan(0.20);
    expect(top('golden')).toBeLessThan(0.25);
    expect(top('haze')).toBeGreaterThan(0.35);
    expect(top('haze')).toBeLessThan(0.45);
    for (const id of ATMOS_IDS) expect(top(id)).toBeGreaterThan(bottom(id) * 2);
  });

  it('the sun and sky lights take the preset: golden is amber, the shade of golden is bluer than its sun, haze is dim with weak cloud shadows', () => {
    expect(ATMOSPHERES.golden.sun.color[0]).toBeGreaterThan(ATMOSPHERES.golden.sun.color[2]);
    expect(ATMOSPHERES.golden.hemi.color[2]).toBeGreaterThan(ATMOSPHERES.golden.hemi.color[0]);
    expect(ATMOSPHERES.haze.sun.intensity).toBeLessThan(ATMOSPHERES.clear.sun.intensity);
    expect(ATMOSPHERES.haze.cloudShadow).toBeLessThan(ATMOSPHERES.clear.cloudShadow);
  });
});

describe('fogAmount', () => {
  const f = ATMOSPHERES.golden.fog;

  it('hardcoded values at the default camera', () => {
    expect(fogAmount(ATMOSPHERES.clear.fog, CAM_H, 0, rayLength(TOP))).toBeCloseTo(0.147, 2);
    expect(fogAmount(ATMOSPHERES.clear.fog, CAM_H, 0, rayLength(BOTTOM))).toBeCloseTo(0.012, 2);
    expect(fogAmount(f, CAM_H, 0, rayLength(TOP))).toBeCloseTo(0.227, 2);
    expect(fogAmount(ATMOSPHERES.haze.fog, CAM_H, 0, rayLength(TOP))).toBeCloseTo(0.367, 2);
    expect(fogAmount(ATMOSPHERES.haze.fog, CAM_H, 0, rayLength(BOTTOM))).toBeCloseTo(0.076, 2);
  });

  it('is the integral of the density along the ray: the closed form agrees with a numeric sum', () => {
    for (const [camY, pointY, dist] of [[232, 0, 743], [232, 40, 600], [120, 0, 500], [60, 30, 900]] as const) {
      let tau = 0;
      const n = 20000;
      const dt = (dist - f.start) / n;
      for (let i = 0; i < n; i++) {
        const t = f.start + (i + 0.5) * dt;
        const y = camY + ((pointY - camY) * t) / dist;
        tau += f.density * Math.exp(-f.falloff * (y - f.base)) * dt;
      }
      expect(fogAmount({ ...f, max: 1 }, camY, pointY, dist)).toBeCloseTo(1 - Math.exp(-tau), 5);
    }
  });

  it('nothing before the fog starts', () => {
    expect(fogAmount(f, CAM_H, 0, f.start)).toBe(0);
    expect(fogAmount(f, CAM_H, 0, f.start - 50)).toBe(0);
    expect(fogAmount(f, CAM_H, 0, f.start + 1)).toBeGreaterThan(0);
  });

  it('grows with distance, and low ground is hazier than high ground at the same distance', () => {
    expect(fogAmount(f, CAM_H, 0, 800)).toBeGreaterThan(fogAmount(f, CAM_H, 0, 400));
    expect(fogAmount(f, 100, 0, 600)).toBeGreaterThan(fogAmount(f, 100, 60, 600));
  });

  it('never passes the preset\'s maximum', () => {
    expect(fogAmount({ ...f, density: 1 }, CAM_H, 0, 5000)).toBe(f.max);
  });

  it('a level ray (no height change) is plain exponential and continuous with the sloped case', () => {
    const level = fogAmount({ ...f, max: 1 }, 50, 50, 700);
    expect(level).toBeCloseTo(1 - Math.exp(-f.density * Math.exp(-f.falloff * 50) * (700 - f.start)), 8);
    expect(fogAmount({ ...f, max: 1 }, 50, 50.0001, 700)).toBeCloseTo(level, 4);
  });

  it('a ray going up (a hill above the camera) stays finite and inside 0..1', () => {
    const v = fogAmount({ ...f, max: 1 }, 10, 400, 800);
    expect(Number.isFinite(v)).toBe(true);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(1);
  });
});

describe('the sun, the ground light and the clouds', () => {
  it('sunElevationDeg: the preset wins; without it 30 with the shadows slice, else 40 (the frame without ?atmos= is what it was)', () => {
    expect(sunElevationDeg(null, false)).toBe(40);
    expect(sunElevationDeg(null, true)).toBe(30);
    expect(sunElevationDeg(ATMOSPHERES.golden, true)).toBe(22);
    expect(sunElevationDeg(ATMOSPHERES.haze, false)).toBe(45);
  });

  it('sunTowardBabylon is a unit vector, up by sin(elevation), at bearing 155 (right-handed scene)', () => {
    const v = sunTowardBabylon(22);
    expect(Math.hypot(...v)).toBeCloseTo(1, 10);
    expect(v[1]).toBeCloseTo(Math.sin(rad(22)), 10);
    expect(v[0]).toBeCloseTo(Math.sin(rad(155)) * Math.cos(rad(22)), 10);
    expect(v[2]).toBeCloseTo(Math.cos(rad(155)) * Math.cos(rad(22)), 10);
  });

  const look = {
    timeOfDay: 'afternoon',
    lighting: {
      morning: { terrain: [{ ambient: [1, 0, 0], diffuse: [0, 1, 0], direction: [0, 0, -1] }], objects: [] },
      afternoon: {
        terrain: [{ ambient: [0.3, 0.3, 0.3], diffuse: [0.6, 0.6, 0.6], direction: [-0.3, -0.5, -0.8] }, { ambient: [0, 0, 0], diffuse: [0.2, 0.2, 0.2], direction: [0, 0, -1] }],
        objects: [{ ambient: [0.1, 0.1, 0.1], diffuse: [0.1, 0.1, 0.1], direction: [0, 0, -1] }],
      },
    },
  } as unknown as MapLookV0;

  it('atmosphereLook replaces the terrain light of the current time of day only, with one light along the sun', () => {
    const out = atmosphereLook(look, ATMOSPHERES.golden);
    expect(out.lighting.afternoon.terrain).toHaveLength(1);
    const l = out.lighting.afternoon.terrain[0]!;
    expect(l.ambient).toEqual([0.38, 0.42, 0.54]);
    expect(l.diffuse).toEqual([1.54, 1.01, 0.50]);
    expect(Math.hypot(...l.direction)).toBeCloseTo(1, 10);
    expect(l.direction[2]).toBeCloseTo(-Math.sin(rad(22)), 10); // travels down
    expect(out.lighting.afternoon.objects).toBe(look.lighting.afternoon.objects);
    expect(out.lighting.morning).toBe(look.lighting.morning);
    expect(look.lighting.afternoon.terrain).toHaveLength(2); // the original is untouched
  });

  it('the baked ground is warm in the sun and blue in the shade with golden, brighter facing the sun', () => {
    const lighting = terrainLighting(atmosphereLook(look, ATMOSPHERES.golden).lighting.afternoon.terrain);
    const toward = [Math.sin(rad(155)) * Math.cos(rad(22)), -Math.cos(rad(155)) * Math.cos(rad(22)), Math.sin(rad(22))] as const;
    const flat = doTheLight([0, 0, 1], lighting);
    const away = doTheLight([-toward[0] * 0.9, -toward[1] * 0.9, 0.2], lighting);
    const facing = doTheLight([toward[0] * 0.5, toward[1] * 0.5, 0.85], lighting);
    expect(flat[0]).toBeGreaterThan(flat[2]); // warm on flat ground in the sun
        expect(away[2]).toBeGreaterThan(away[0]); // blue in the shade
    expect(facing[0]).toBeGreaterThan(flat[0]);
    expect(flat[0]).toBeGreaterThan(away[0]);
  });

  it('cloudTameFor keeps the stated share of the proof\'s cloud contrast: 1 is the proof as it is, less is flatter', () => {
    expect(cloudTameFor(1)).toBeCloseTo(1, 10);
    expect(cloudTameFor(0)).toBeCloseTo(1 / 0.7, 10);
    expect(cloudTameFor(0.4)).toBeGreaterThan(1);
    expect(1 - 0.7 * cloudTameFor(0.4)).toBeCloseTo(0.3 * 0.4, 10);
  });
});
