// Cameo pixels for the DOM (docs/formats/ui.md): the atlas pages decoded once, each image drawn onto its own small canvas. A page
// that has not decoded yet leaves the canvas blank and fills it when it arrives. Rotated images go through `cropAtlas` (pure, tested).
import { cropAtlas, imageSize } from '@threat-command/client/ui/atlas';
import type { ImageRef } from '@threat-command/client/ui/atlas';
import { markCanvas } from '../flight/canvasRegistry';

/** A canvas that has not been in the page is handed out again after this long (see `CameoImages.canvas`). */
const UNATTACHED_REUSE_MS = 5000;
const POOL_PER_KEY = 64;
interface PooledCanvas { canvas: HTMLCanvasElement; seen: boolean; handedAt: number }

export class CameoImages {
  /** Canvases by picture: a bar redraws its tiles on every refresh, and a new canvas each time ran Brave out of IOSurfaces (docs/client/context-loss.md, "Icon churn"). */
  private readonly cameoPool = new Map<string, PooledCanvas[]>();
  /** How many canvases `canvas` has ever made (what the churn tests read). */
  cameoMade = 0;

  private readonly pages = new Map<string, Promise<{ bitmap: ImageBitmap; data: () => ImageData } | null>>();
  private readonly failed = new Set<string>();

  /** `atlases`: atlas id to PNG bytes (from the rules worker). */
  constructor(private readonly atlases: Readonly<Record<string, Uint8Array>>) {}

  private page(id: string): Promise<{ bitmap: ImageBitmap; data: () => ImageData } | null> {
    let p = this.pages.get(id);
    if (p === undefined) {
      const bytes = this.atlases[id];
      p = bytes === undefined
        ? Promise.resolve(null)
        : createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/png' })).then((bitmap) => {
          let cached: ImageData | null = null;
          return {
            bitmap,
            data: (): ImageData => {
              if (cached === null) {
                const c = markCanvas(document.createElement('canvas'), 'cameo-decode');
                c.width = bitmap.width; c.height = bitmap.height;
                const ctx = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
                ctx.drawImage(bitmap, 0, 0);
                cached = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
              }
              return cached;
            },
          };
        }).catch(() => { this.failed.add(id); return null; });
      this.pages.set(id, p);
    }
    return p;
  }

  /** A canvas holding the picture at its natural size (CSS scales it); it fills in when the atlas page is ready. */
  canvas(ref: ImageRef): HTMLCanvasElement {
    const key = `${ref.atlas}|${ref.rect.join(',')}|${ref.rotated ? 'r' : ''}`;
    let list = this.cameoPool.get(key);
    if (list === undefined) { list = []; this.cameoPool.set(key, list); }
    const now = Date.now();
    for (const e of list) if (e.canvas.isConnected) e.seen = true;
    // reusable once it was seen in the page and has left it (or was never attached for a while); never one still in the page or handed out this pass
    const free = list.find((e) => !e.canvas.isConnected && (e.seen || now - e.handedAt > UNATTACHED_REUSE_MS));
    if (free !== undefined) {
      free.seen = false;
      free.handedAt = now;
      // the last user (the .wnd renderer) added classes and a style of its own: hand it out as made
      free.canvas.className = 'cameo-img';
      free.canvas.removeAttribute('style');
      delete free.canvas.dataset.image;
      return free.canvas;
    }
    const canvas = this.makeCanvas(ref);
    if (list.length < POOL_PER_KEY) list.push({ canvas, seen: false, handedAt: now });
    return canvas;
  }

  private makeCanvas(ref: ImageRef): HTMLCanvasElement {
    this.cameoMade++;
    const size = imageSize(ref);
    const canvas = markCanvas(document.createElement('canvas'), 'cameo');
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.className = 'cameo-img';
    void this.page(ref.atlas).then((page) => {
      if (page === null) return;
      const draw = (): void => {
        // a software canvas: a GPU reset (several WebGL games in one browser) cannot wipe it
        const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
        if (!ref.rotated) {
          ctx.drawImage(page.bitmap, ref.rect[0], ref.rect[1], ref.rect[2], ref.rect[3], 0, 0, size.width, size.height);
        } else {
          const img = cropAtlas(page.data(), ref);
          ctx.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
        }
      };
      draw();
      // a GPU reset under load loses every accelerated 2D canvas; the browser restores it blank, so it is drawn again (WP-D saw a whole score screen go blank)
      canvas.addEventListener('contextrestored', draw);
    });
    return canvas;
  }

  /** The picture cropped out of its atlas page at its natural size, or null when the page is missing. Resolves once the page is decoded. */
  async crop(ref: ImageRef): Promise<HTMLCanvasElement | null> {
    const page = await this.page(ref.atlas);
    if (page === null) return null;
    const size = imageSize(ref);
    const canvas = markCanvas(document.createElement('canvas'), 'cameo');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    if (!ref.rotated) ctx.drawImage(page.bitmap, ref.rect[0], ref.rect[1], ref.rect[2], ref.rect[3], 0, 0, size.width, size.height);
    else {
      const img = cropAtlas(page.data(), ref);
      ctx.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    }
    return canvas;
  }

  /** Atlas pages that could not be decoded (reported once in the diagnostics). */
  get failedPages(): string[] { return [...this.failed]; }

  /** An atlas page's PNG bytes, or null when the pack has none: probe P13 decodes them itself (`decodePng`), independently of the browser's decoder and canvases. */
  atlasBytes(id: string): Uint8Array | null {
    return this.atlases[id] ?? null;
  }

  /** Whether the page of an atlas id has decoded (a canvas from `canvas` is filled once it has). */
  async ready(id: string): Promise<boolean> {
    return (await this.page(id)) !== null;
  }
}
