// The clarity slice's anisotropic filtering (render/anisoLayer.ts): the level asked is the wanted one capped by the GPU, textures are raised and never lowered, and new ones are caught.
import { describe, expect, it } from 'vitest';
import { anisoLevelFor, AnisoLayer } from '../src/render/anisoLayer';

type Tex = { anisotropicFilteringLevel: number; isRenderTarget?: boolean };
function rig(max: number, textures: Tex[]) {
  const subs: ((t: Tex) => void)[] = [];
  const scene = { textures, onNewTextureAddedObservable: { add: (f: (t: Tex) => void) => { subs.push(f); return f; }, remove: (f: (t: Tex) => void) => { subs.splice(subs.indexOf(f), 1); } } };
  const engine = { getCaps: () => ({ maxAnisotropy: max }) };
  return { layer: new AnisoLayer(scene as never, engine as never, 16), subs };
}

describe('anisotropic filtering', () => {
  it('asks for 16x where the GPU allows and for what it offers where it does not', () => {
    expect(anisoLevelFor(16, 16)).toBe(16);
    expect(anisoLevelFor(16, 8)).toBe(8);
    expect(anisoLevelFor(16, 0)).toBe(1);
  });

  it('raises the textures there are, never lowers one, leaves render targets alone, and catches the ones that come later', () => {
    const a: Tex = { anisotropicFilteringLevel: 4 };
    const b: Tex = { anisotropicFilteringLevel: 16 };
    const rt: Tex = { anisotropicFilteringLevel: 1, isRenderTarget: true };
    const { layer, subs } = rig(8, [a, b, rt]);
    layer.start();
    layer.start(); // twice is once
    expect(subs).toHaveLength(1);
    expect([a.anisotropicFilteringLevel, b.anisotropicFilteringLevel, rt.anisotropicFilteringLevel]).toEqual([8, 16, 1]);
    const late: Tex = { anisotropicFilteringLevel: 4 };
    subs[0]!(late);
    expect(late.anisotropicFilteringLevel).toBe(8);
    layer.stop();
    expect(subs).toHaveLength(0);
  });
});
