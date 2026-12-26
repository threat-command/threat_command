// The ground relief of the 2050 game (apps/game/src/render/envGroundAssets.ts, packages/client/src/map/envGround.ts and the detail and macro taps of the terrain shader): every photographed type of the
// world pack has a normal and height picture, Calder Ford's three town and path surfaces get a relief layer each, and the shader reads the relief array twice (base and close-range detail).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodePng } from '@threat-command/formats';
import { reliefLayerOfSlots } from '@threat-command/client/map/envGround';
import { terrainFragmentSource } from '@threat-command/client/map/terrainMaterial';
import { RELIEF_TYPES } from '../../src/render/envGroundAssets';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const types = (JSON.parse(readFileSync(join(ROOT, 'content/packs/u2050-world/terrain/types.json'), 'utf8')) as { types: { id: string }[] }).types.map((t) => t.id);
const calder = JSON.parse(readFileSync(join(ROOT, 'content/maps/core/calder-ford/map.json'), 'utf8')) as { textures: { type: string; tilesAcross: number }[] };
// the two farm-field tiles are drawn by the tool from several sources and have no photographed normal
const FIELDS = ['u2050.terrain.CropRows', 'u2050.terrain.Stubble'];

describe('the relief pictures', () => {
  it('cover every terrain type of the world pack but the two drawn field tiles', () => {
    expect(RELIEF_TYPES).toHaveLength(18);
    expect(RELIEF_TYPES.map((r) => r.type).sort()).toEqual(types.filter((t) => !FIELDS.includes(t)).sort());
  });

  it.each(RELIEF_TYPES.map((r) => [r.key, r.type]))('%s is a 512 px RGBA picture of unit normals pointing up, with a height that varies', async (key) => {
    const img = await decodePng(new Uint8Array(readFileSync(join(ROOT, `apps/game/src/render/envlook/ground-${key}.png`))));
    expect([img.width, img.height, img.channels, img.bitDepth]).toEqual([512, 512, 4, 8]);
    const d = img.data as Uint8Array;
    let lenOff = 0; let down = 0; let lo = 255; let hi = 0;
    for (let i = 0; i < 512 * 512; i += 37) {
      const x = ((d[i * 4] as number) / 255) * 2 - 1; const y = ((d[i * 4 + 1] as number) / 255) * 2 - 1; const z = ((d[i * 4 + 2] as number) / 255) * 2 - 1;
      lenOff = Math.max(lenOff, Math.abs(Math.hypot(x, y, z) - 1));
      if (z < 0) down++;
      lo = Math.min(lo, d[i * 4 + 3] as number); hi = Math.max(hi, d[i * 4 + 3] as number);
    }
    expect(lenOff).toBeLessThan(0.05);
    expect(down).toBe(0);
    expect(hi - lo).toBeGreaterThan(40);
  });
});

describe('Calder Ford', () => {
  it('lists the three town surfaces and every one of its slots but the fields has a relief layer', () => {
    const layers = reliefLayerOfSlots(calder.textures as never, RELIEF_TYPES.map((r) => r.type));
    for (const name of ['Cobble', 'Paving', 'Path']) {
      const slot = calder.textures.findIndex((t) => t.type === `u2050.terrain.${name}`);
      expect(slot, name).toBeGreaterThanOrEqual(9);
      expect(layers[slot], name).toBeGreaterThanOrEqual(0);
    }
    calder.textures.forEach((t, i) => expect(layers[i] >= 0, t.type).toBe(!FIELDS.includes(t.type)));
  });
});

describe('the terrain shader', () => {
  const src = terrainFragmentSource();
  it('samples the relief array for the base and again turned and finer for the close-range detail, which fades with its texel footprint', () => {
    expect(src.match(/textureGrad\(envNH,/g)).toHaveLength(2);
    expect(src).toContain('float fade = 1.0 - smoothstep(');
    expect(src).toContain('if (fade > 0.01)');
  });
  it('breaks the repeat of the tiles with a world-space macro variation, only where the relief is on', () => {
    expect(src).toContain('vec3 groundMacro(vec2 w)');
    expect(src).toContain('if (envGroundOn > 0.5) col *= groundMacro(vWorld.xy);');
  });
});
