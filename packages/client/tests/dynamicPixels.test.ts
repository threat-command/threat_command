// Canvas-drawn textures survive a lost graphics context (render/dynamicPixels.ts). The browser blanks a canvas held in GPU memory when the GPU process is reset, and Babylon's own restore
// re-uploads whatever the canvas holds, so the supply crates (a painted DynamicTexture) came back black in solar.io's report `20261023-220824`. The fakes here are a canvas that can be blanked.
import { describe, expect, it } from 'vitest';
import { keepPixels, restoreDynamicTextures } from '../src/render/dynamicPixels';
import type { PaintedTexture } from '../src/render/dynamicPixels';

/** A texture with a canvas that holds bytes, can be blanked like the browser does, and records what it uploads. */
function fakeTexture(name: string, w = 4, h = 2) {
  const data = new Uint8ClampedArray(w * h * 4);
  const uploads: { sum: number; invertY: boolean | undefined }[] = [];
  const sum = (): number => data.reduce((a, b) => a + b, 0);
  const ctx = {
    getImageData: () => ({ data: data.slice(), width: w, height: h }),
    putImageData: (img: { data: Uint8ClampedArray }) => data.set(img.data),
  };
  const tex = {
    name,
    getContext: () => ctx,
    getSize: () => ({ width: w, height: h }),
    update: (invertY?: boolean) => { uploads.push({ sum: sum(), invertY }); },
  };
  return { tex: tex as unknown as PaintedTexture, paint: (v: number) => data.fill(v), blank: () => data.fill(0), sum, uploads };
}

describe('painted textures after a lost context', () => {
  it('puts the pixels back on a blanked canvas and uploads them again', () => {
    const crate = fakeTexture('gatherCrateTex');
    crate.paint(120);
    crate.tex.update();
    keepPixels(crate.tex);
    crate.blank(); // the GPU process reset
    expect(crate.sum()).toBe(0);
    const r = restoreDynamicTextures([crate.tex]);
    expect(r).toEqual({ restored: 1, unkept: [] });
    expect(crate.sum()).toBe(120 * 4 * 2 * 4);
    expect(crate.uploads.at(-1)?.sum).toBe(120 * 4 * 2 * 4); // what reached the GPU is the picture, not zeros
  });

  it('uploads with the orientation the texture was first uploaded with', () => {
    const grid = fakeTexture('gridTex');
    grid.paint(9);
    keepPixels(grid.tex, false);
    grid.blank();
    restoreDynamicTextures([grid.tex]);
    expect(grid.uploads.at(-1)?.invertY).toBe(false);
  });

  it('names a painted texture with no kept pixels, which nothing can bring back, and skips textures that are not painted', () => {
    const kept = fakeTexture('kept'); kept.paint(1); keepPixels(kept.tex);
    const lost = fakeTexture('forgotten'); lost.paint(1);
    const raw = { name: 'raw' }; // a RawTexture or Texture: has no canvas, Babylon restores it from its own bytes
    const r = restoreDynamicTextures([kept.tex, lost.tex, raw, null]);
    expect(r).toEqual({ restored: 1, unkept: ['forgotten'] });
  });

  it('keeps a copy, not the live canvas: a later blanking does not blank the kept pixels', () => {
    const t = fakeTexture('t'); t.paint(7); keepPixels(t.tex);
    t.blank();
    t.paint(0);
    expect(restoreDynamicTextures([t.tex]).restored).toBe(1);
    expect(t.sum()).toBe(7 * 32);
  });
});
