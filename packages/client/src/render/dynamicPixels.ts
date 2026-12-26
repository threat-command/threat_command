// Owner: render. Canvas-drawn textures (`DynamicTexture`) that survive a lost graphics context.
//
// A `DynamicTexture` is a 2D canvas whose pixels are uploaded to the GPU. Babylon's own context restore re-uploads from that canvas, which is right only while the canvas still holds
// what was drawn. Chrome keeps a canvas in GPU memory too: when the GPU process is reset (the loss in solar.io's 2050 reports) the canvas's backing store goes with it and comes back
// blank, so the re-upload is a black or transparent texture: the supply crates (`gatherRig.ts`) drawn black after the recovery, and the same for every other painted texture.
//
// So every painted texture keeps a CPU copy of its pixels (`keepPixels`, called once after the painting is done) and the recovery puts them back (`restoreDynamicTextures`). Nothing
// here names a game or a look.

/** What a `DynamicTexture` offers; structural, so a test can stand a fake in. */
export interface PaintedTexture {
  readonly name: string;
  getContext(): { getImageData(x: number, y: number, w: number, h: number): ImageData; putImageData(d: ImageData, x: number, y: number): void } | object;
  getSize(): { width: number; height: number };
  update(invertY?: boolean): void;
}

const kept = new WeakMap<object, { width: number; height: number; data: ImageData; invertY: boolean | undefined }>();

function isPainted(t: unknown): t is PaintedTexture {
  const x = t as Partial<PaintedTexture> | null;
  return x !== null && typeof x === 'object' && typeof x.getContext === 'function' && typeof x.getSize === 'function' && typeof x.update === 'function';
}

type Ctx2d = { getImageData(x: number, y: number, w: number, h: number): ImageData; putImageData(d: ImageData, x: number, y: number): void };
const pixels = (t: PaintedTexture): Ctx2d => t.getContext() as Ctx2d;

/** Copies the canvas's pixels now. Call after the last drawing and its `update()`; returns the texture. `invertY` is what its `update` was given. A texture painted again later calls it again. */
export function keepPixels<T extends PaintedTexture>(tex: T, invertY?: boolean): T {
  const { width, height } = tex.getSize();
  kept.set(tex, { width, height, data: pixels(tex).getImageData(0, 0, width, height), invertY });
  return tex;
}

export interface DynamicRestore {
  /** Textures whose canvas was repainted from the kept pixels and uploaded again. */
  restored: number;
  /** Painted textures in the scene with no kept copy: nothing can bring these back, and the recovery says so. */
  unkept: string[];
}

/** Puts every kept copy back on its canvas and uploads it. The textures are the scene's (`scene.textures`). */
export function restoreDynamicTextures(textures: Iterable<unknown>): DynamicRestore {
  const out: DynamicRestore = { restored: 0, unkept: [] };
  for (const t of textures) {
    if (!isPainted(t)) continue;
    const k = kept.get(t);
    if (k === undefined) { out.unkept.push(t.name); continue; }
    pixels(t).putImageData(k.data, 0, 0);
    t.update(k.invertY);
    out.restored++;
  }
  return out;
}
