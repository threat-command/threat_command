// The 2050 pictures for the page (WP-4F): the unit renders' 256 px icons, their 512 px versions for portraits, and the full renders, bundled by Vite as asset URLs and fetched only
// when a picture is first drawn; and `IconImages`, the bar's picture source (a `CameoImages` the bar already takes), which draws an `icon:` / `portrait:` image from those files and
// a `glyph:` image from the theme's own symbols.
import { CameoImages } from '../cameoImages';
import type { ImageRef } from '@threat-command/client/ui/atlas';
import { GLYPHS } from './glyphs';
import type { GlyphName } from './glyphs';
import { markCanvas } from '../../flight/canvasRegistry';

const indexDoc = Object.values(import.meta.glob('./iconIndex.json', { eager: true, import: 'default' }))[0] as { icons: Record<string, string> } | undefined;

// docs/skins/2050 is outside this app's rootDir: a lazy glob bundles the files and fetches each one only when it is drawn
const ICON_FILES = import.meta.glob('../../../../../docs/skins/2050/*/icon/*.webp', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;
const PORTRAIT_FILES = import.meta.glob('../../../../../docs/skins/2050/*/icon512/*.webp', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;
const RENDER_FILES = import.meta.glob('../../../../../docs/skins/2050/*/art/*.webp', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;

/** Ruleset id to `<faction>/<slug>` (scripts/make-2050-icon-index.ts). */
export const ICONS: Readonly<Record<string, string>> = indexDoc?.icons ?? {};

function find(files: Record<string, () => Promise<string>>, folder: string, art: string): (() => Promise<string>) | null {
  const [faction, slug] = art.split('/');
  const tail = `/2050/${faction}/${folder}/${slug}.webp`;
  const key = Object.keys(files).find((k) => k.endsWith(tail));
  return key === undefined ? null : (files[key] as () => Promise<string>);
}

/** The URL of a picture: icon (256 px), portrait (512 px) or render (1024 px). Neutral structure art uses its existing render when there is no sized picture. */
export async function artUrl(kind: 'icon' | 'portrait' | 'render', art: string): Promise<string | null> {
  const load = find(kind === 'icon' ? ICON_FILES : kind === 'portrait' ? PORTRAIT_FILES : RENDER_FILES, kind === 'icon' ? 'icon' : kind === 'portrait' ? 'icon512' : 'art', art)
    ?? (kind !== 'render' && art.startsWith('neutral/') ? find(RENDER_FILES, 'art', art) : null);
  return load === null ? null : load();
}

/** How many pictures of each kind the build carries (QA and the tests). */
export const artCounts = (): { icons: number; portraits: number; renders: number } => ({ icons: Object.keys(ICON_FILES).length, portraits: Object.keys(PORTRAIT_FILES).length, renders: Object.keys(RENDER_FILES).length });

/** An `<img>` of a render or icon, filled in when its URL resolves (decorative unless `alt` says otherwise). */
export function artImg(kind: 'icon' | 'portrait' | 'render', art: string, cls: string, alt = ''): HTMLImageElement {
  const img = document.createElement('img');
  img.className = cls;
  img.alt = alt;
  img.decoding = 'async';
  img.draggable = false;
  void artUrl(kind, art).then((u) => { if (u !== null) img.src = u; else img.dataset.missing = 'true'; });
  return img;
}

/** `'missing'`: the build has no such picture (final). `null`: it has one and this attempt failed (a fetch that timed out, a chunk that did not arrive): worth another try. */
export type PictureResult = HTMLImageElement | 'missing' | null;
export type PictureLoader = (kind: 'icon' | 'portrait', art: string) => Promise<PictureResult>;

/** Waits before each new attempt at a picture that failed to load; after the last one the tile stays blank until the bar asks again after a reload. */
export const PICTURE_RETRY_MS: readonly number[] = [1500, 4000, 10000, 30000, 60000, 60000, 60000, 60000];

// Only a picture that loaded (or that the build does not have) is remembered. A failure used to be kept too, so one slow answer from a busy server left that button blank for the whole game.
const pictures = new Map<string, Promise<PictureResult>>();

const loadPicture: PictureLoader = (kind, art) => {
  const key = `${kind}:${art}`;
  let p = pictures.get(key);
  if (p === undefined) {
    p = artUrl(kind, art).then((url): Promise<PictureResult> => (url === null ? Promise.resolve('missing') : new Promise<PictureResult>((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    }))).catch((): PictureResult => null);
    pictures.set(key, p);
    void p.then((r) => { if (r === null && pictures.get(key) === p) pictures.delete(key); });
  }
  return p;
};

/** Draws a glyph tile: the panel colour with a soft light from above, the symbol in the ink colour, centred at half the tile. */
export function drawGlyphTile(canvas: HTMLCanvasElement, name: GlyphName, colors: { panel: string; light: string; ink: string }, badge: string | null = null): void {
  const ctx = canvas.getContext('2d');
  if (ctx === null) return;
  const w = canvas.width;
  const h = canvas.height;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, colors.light);
  g.addColorStop(1, colors.panel);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const spec = GLYPHS[name];
  // a badge (an upgrade's placeholder until its art exists): the glyph smaller and higher, the letters below, so two upgrades never look alike
  const k = (w * (badge === null ? 0.46 : 0.34)) / 24;
  ctx.save();
  ctx.translate(w / 2 - 12 * k, h * (badge === null ? 0.42 : 0.34) - 12 * k);
  ctx.scale(k, k);
  ctx.strokeStyle = colors.ink;
  ctx.fillStyle = colors.ink;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (spec.d !== '') ctx.stroke(new Path2D(spec.d));
  if (spec.fill !== '') ctx.fill(new Path2D(spec.fill));
  ctx.restore();
  if (badge !== null) {
    ctx.fillStyle = colors.ink;
    ctx.font = `700 ${Math.round(h * 0.26)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge, w / 2, h * 0.74, w * 0.9);
  }
}

const cssVar = (name: string, fallback: string): string => {
  try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback; } catch { return fallback; }
};

const UNATTACHED_REUSE_MS = 5000;
const POOL_PER_KEY = 64;
interface PooledCanvas { canvas: HTMLCanvasElement; seen: boolean; handedAt: number }

/**
 * The bar's pictures for the 2050 game. `icon:<id>` and `portrait:<id>` are the render icons of the ruleset id (iconIndex.json); `glyph:<name>` is a theme symbol. Everything else
 * stays blank, as an atlas page that never arrived does in `CameoImages`.
 */
export class IconImages extends CameoImages {
  constructor(
    private readonly icons: Readonly<Record<string, string>> = ICONS,
    private readonly loader: PictureLoader = loadPicture,
    private readonly retryMs: readonly number[] = PICTURE_RETRY_MS,
  ) { super({}); }

  private sourceOf(ref: ImageRef): { kind: 'icon' | 'portrait'; art: string } | { kind: 'glyph'; glyph: GlyphName; badge: string | null } | null {
    const [kind, ...rest] = ref.atlas.split(':');
    const id = rest.join(':');
    if (kind === 'badge') return { kind: 'glyph', glyph: 'upgrade', badge: id };
    if (kind === 'glyph' && id in GLYPHS) return { kind: 'glyph', glyph: id as GlyphName, badge: null };
    if (kind !== 'icon' && kind !== 'portrait') return null;
    const art = this.icons[id];
    return art === undefined ? null : { kind, art };
  }

  /**
   * Canvases already made, by picture and size. A bar rebuilds its tiles on every refresh and asks for the same icons again: a new canvas each time made ~58 a second, and Brave backs
   * each accelerated 2D canvas with an IOSurface, so the churn ran the browser out of them and the game's WebGL context went with them (docs/client/context-loss.md, "Icon churn").
   * A canvas is handed out again once it is no longer in the page (it was seen attached and has left, or it was never attached for `UNATTACHED_REUSE_MS`).
   */
  private readonly pool = new Map<string, PooledCanvas[]>();
  /** How many canvases this source has ever made (the churn counter the tests read). */
  made = 0;

  private make(ref: ImageRef): HTMLCanvasElement {
    const canvas = markCanvas(document.createElement('canvas'), 'icon');
    canvas.width = ref.rect[2];
    canvas.height = ref.rect[3];
    canvas.className = 'cameo-img';
    // a software canvas: no IOSurface behind it, and a GPU reset cannot wipe it
    canvas.getContext('2d', { willReadFrequently: true });
    this.made++;
    return canvas;
  }

  override canvas(ref: ImageRef): HTMLCanvasElement {
    const key = `${ref.atlas}|${ref.rect[2]}x${ref.rect[3]}`;
    let list = this.pool.get(key);
    if (list === undefined) { list = []; this.pool.set(key, list); }
    const now = Date.now();
    for (const e of list) if (e.canvas.isConnected) e.seen = true;
    const free = list.find((e) => !e.canvas.isConnected && (e.seen || now - e.handedAt > UNATTACHED_REUSE_MS));
    if (free !== undefined) {
      free.seen = false;
      free.handedAt = now;
      return free.canvas; // already painted; a restored context repaints it (`contextrestored`)
    }
    const canvas = this.make(ref);
    if (list.length < POOL_PER_KEY) list.push({ canvas, seen: false, handedAt: now });
    void this.paint(canvas, ref);
    return canvas;
  }

  override async crop(ref: ImageRef): Promise<HTMLCanvasElement | null> {
    const canvas = this.make(ref); // the caller owns a crop: never shared
    return (await this.paint(canvas, ref, false)) ? canvas : null; // the caller is waiting: no pause for a retry
  }

  override async ready(id: string): Promise<boolean> {
    return this.sourceOf({ atlas: id, rect: [0, 0, 1, 1], rotated: false }) !== null;
  }

  private async paint(canvas: HTMLCanvasElement, ref: ImageRef, retry = true): Promise<boolean> {
    const src = this.sourceOf(ref);
    if (src === null) return false;
    if (src.kind === 'glyph') {
      canvas.dataset.glyph = src.glyph;
      drawGlyphTile(canvas, src.glyph, { panel: cssVar('--ed-panel-2', '#1e2227'), light: cssVar('--ed-panel-3', '#272c32'), ink: cssVar('--ed-ink-2', '#b7bec7') }, src.badge);
      return true;
    }
    canvas.dataset.art = src.art;
    let img = await this.loader(src.kind, src.art);
    // a failed load is tried again after a pause: the canvas is pooled and handed out for the rest of the game, so giving up here would leave its tile blank
    for (let attempt = 0; img === null && attempt < (retry ? this.retryMs.length : 0); attempt++) {
      await new Promise<void>((resolve) => { setTimeout(resolve, this.retryMs[attempt]); });
      img = await this.loader(src.kind, src.art);
    }
    if (img === null || img === 'missing') return false;
    const loaded = img;
    const draw = (): void => { canvas.getContext('2d')?.drawImage(loaded, 0, 0, canvas.width, canvas.height); };
    draw();
    canvas.addEventListener('contextrestored', draw);
    return true;
  }
}
