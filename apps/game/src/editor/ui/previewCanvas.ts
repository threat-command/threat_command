// Draws a map preview into a canvas (MK-9): the shaded ground from `previewImage.ts`, then the starts as numbered badges in their colours and the supply sites as small diamonds,
// drawn at the canvas's own resolution so they stay sharp. Texture colours are the swatch images' averages, measured once.
import type { EditorApi, MapPreview } from '../api';
import { averageRgb, previewPixels } from './previewImage';
import type { Rgb } from './previewImage';
import { markCanvas } from '../../flight/canvasRegistry';

const swatchRgb = new Map<string, Rgb>();

/** Measures the average colour of each texture swatch (once per type). */
export async function learnSwatches(swatches: Readonly<Record<string, string>>): Promise<void> {
  await Promise.all(Object.entries(swatches).filter(([id]) => !swatchRgb.has(id)).map(([id, url]) => new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = markCanvas(document.createElement('canvas'), 'editor-swatch');
        c.width = 16; c.height = 16;
        const g = c.getContext('2d');
        if (g !== null) { g.drawImage(img, 0, 0, 16, 16); swatchRgb.set(id, averageRgb(g.getImageData(0, 0, 16, 16).data)); }
      } catch { /* a tainted or broken image keeps the fallback colour */ }
      resolve();
    };
    img.onerror = () => resolve();
    img.src = url;
  })));
}

const cssVar = (name: string, fallback: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
const hexRgb = (hex: string): Rgb => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (m === null) return [80, 160, 230];
  const n = parseInt(m[1] as string, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Paints `p` into `canvas` (sized by CSS; drawn at the device's pixel ratio). */
export function drawPreview(canvas: HTMLCanvasElement, p: MapPreview): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const hgt = Math.max(1, Math.round(canvas.clientHeight * dpr));
  canvas.width = w;
  canvas.height = hgt;
  const g = canvas.getContext('2d');
  if (g === null) return;
  const textures: Record<string, Rgb> = {};
  for (const [id, rgb] of swatchRgb) textures[id] = rgb;
  const px = previewPixels(p, { textures, fallback: [120, 116, 104], water: hexRgb(cssVar('--ed-3d-water', '#4fa3e8')) });
  const img = new ImageData(new Uint8ClampedArray(px), p.width, p.height);
  const off = markCanvas(document.createElement('canvas'), 'editor-preview');
  off.width = p.width; off.height = p.height;
  off.getContext('2d')?.putImageData(img, 0, 0);
  // fit the map, keeping its shape, centred
  const k = Math.min(w / p.width, hgt / p.height);
  const ox = (w - p.width * k) / 2;
  const oy = (hgt - p.height * k) / 2;
  g.fillStyle = cssVar('--ed-canvas-surround', '#0d0c0b');
  g.fillRect(0, 0, w, hgt);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(off, ox, oy, p.width * k, p.height * k);
  const supply = cssVar('--ed-3d-supply', '#f0b43c');
  const d = Math.max(3, 3.2 * dpr);
  for (const [x, y] of p.supplies) {
    const cx = ox + x * k;
    const cy = oy + y * k;
    g.beginPath();
    g.moveTo(cx, cy - d); g.lineTo(cx + d, cy); g.lineTo(cx, cy + d); g.lineTo(cx - d, cy); g.closePath();
    g.fillStyle = supply; g.fill();
    g.lineWidth = Math.max(1, dpr); g.strokeStyle = 'rgba(0,0,0,0.55)'; g.stroke();
  }
  const r = Math.max(7, 7.5 * dpr);
  p.starts.forEach(([x, y], i) => {
    const cx = ox + x * k;
    const cy = oy + y * k;
    g.beginPath(); g.arc(cx, cy, r + Math.max(1.5, dpr * 1.5), 0, Math.PI * 2); g.fillStyle = 'rgba(14,13,12,0.75)'; g.fill();
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fillStyle = cssVar(`--ed-3d-player-${i + 1}`, '#cccccc'); g.fill();
    g.fillStyle = '#fff';
    g.font = `700 ${Math.round(r * 1.25)}px ${cssVar('--ed-font', 'system-ui')}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(i + 1), cx, cy + r * 0.08);
  });
}

/** Loads and draws previews one at a time (a library of maps should not decode them all at once), cached by a key that changes when the map does. */
export class PreviewQueue {
  private readonly cache = new Map<string, MapPreview | null>();
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly api: Pick<EditorApi, 'preview'>, private readonly size = 192) {}

  draw(canvas: HTMLCanvasElement, ref: string, key: string): void {
    const hit = this.cache.get(key);
    if (hit !== undefined) { if (hit !== null) drawPreview(canvas, hit); else canvas.dataset['empty'] = 'true'; return; }
    canvas.dataset['loading'] = 'true';
    this.chain = this.chain.then(async () => {
      const p = await this.api.preview(ref, this.size);
      this.cache.set(key, p);
      delete canvas.dataset['loading'];
      if (!canvas.isConnected) return;
      if (p === null) canvas.dataset['empty'] = 'true'; else drawPreview(canvas, p);
    }).catch(() => undefined);
  }

  forget(prefix: string): void { for (const k of [...this.cache.keys()]) if (k.startsWith(prefix)) this.cache.delete(k); }
}
