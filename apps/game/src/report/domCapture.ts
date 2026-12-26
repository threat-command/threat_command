// Screenshot of the page without a screen-capture prompt and without a dependency: the 3D view is read back from the WebGL canvas (the engine keeps no drawing
// buffer between frames, render/scene.ts, so the caller draws one frame in the same task first: `ReporterApp.renderNow`), and the DOM UI (the `.wnd` bar, the 2050 HUD, menus) is drawn by the browser itself from an SVG `foreignObject`
// holding a copy of the page: its styles, its images and canvases turned into data URLs, its fonts embedded. Both are laid on one canvas at device-pixel size.
//
// Everything that reads the live page happens synchronously inside `startCapture`, in the key event, so the picture is the moment of the keypress; only decoding the
// copy (images, fonts) is asynchronous, and it works from what was copied.
//
// Limits (also in docs/formats/report.md): no `:hover`/`:focus` look, no pseudo-element images that are not in a stylesheet, no scroll offsets inside panels, no other
// WebGL canvas than `#scene` (a second one cannot be read after its frame), no cross-origin images, and Safari taints a canvas that has drawn a `foreignObject` image, so there
// the report gets the 3D view alone and says so (`capture.dom: 'failed'`).

import { markCanvas } from '../flight/canvasRegistry';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XHTML_NS = 'http://www.w3.org/1999/xhtml';
const SKIP_TAGS = new Set(['script', 'style', 'link', 'noscript', 'template', 'meta', 'title', 'iframe', 'object', 'embed', 'audio', 'video', 'source']);
const MAX_RESOURCE_BYTES = 2_500_000;
const MAX_TOTAL_RESOURCE_BYTES = 40_000_000;
const RENDER_TIMEOUT_MS = 15_000;

export interface CaptureResult {
  canvas: HTMLCanvasElement;
  /** `ok`: the DOM layer is on the canvas; `failed`: only the 3D view (see `problem`); `none`: nothing to draw over it. */
  dom: 'ok' | 'failed' | 'none';
  problem: string | null;
  /** Whether a WebGL canvas was read. */
  webgl: boolean;
}

export interface ScreenCapture {
  width: number;
  height: number;
  dpr: number;
  /** Resolves when the copy has been drawn. Never rejects: a failure is `dom: 'failed'` with the 3D view. */
  done: Promise<CaptureResult>;
}

const isOpaque = (c: string): boolean => c !== '' && c !== 'transparent' && !/^rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)$/.test(c);

function visible(el: Element, win: Window): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  const cs = win.getComputedStyle(el);
  return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0;
}

/** One resource to inline: its text is patched once the data URL is known. */
class Inliner {
  private cache = new Map<string, Promise<string | null>>();
  total = 0;
  failed: string[] = [];
  constructor(private readonly win: Window) {}

  /** A data URL for an absolute `url` (data:, blob: or same-origin), or null when it cannot be read or is too big. */
  dataUrl(url: string): Promise<string | null> {
    if (url.startsWith('data:')) return Promise.resolve(url);
    const hit = this.cache.get(url);
    if (hit) return hit;
    const p = (async (): Promise<string | null> => {
      try {
        const u = new URL(url, this.win.location.href);
        if (u.protocol !== 'blob:' && u.origin !== this.win.location.origin) throw new Error('cross-origin');
        const res = await this.win.fetch(u.href);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (blob.size > MAX_RESOURCE_BYTES || this.total + blob.size > MAX_TOTAL_RESOURCE_BYTES) throw new Error('too large');
        this.total += blob.size;
        return await new Promise<string>((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(String(fr.result));
          fr.onerror = () => reject(fr.error);
          fr.readAsDataURL(blob);
        });
      } catch (e) {
        if (this.failed.length < 8) this.failed.push(`${url.slice(0, 80)}: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }
    })();
    this.cache.set(url, p);
    return p;
  }

  /** `css` with every `url(...)` it holds replaced by a data URL where one can be made. `base` resolves relative urls (the stylesheet's own address). */
  async inlineCssUrls(css: string, base: string): Promise<string> {
    const found = new Map<string, string>();
    for (const m of css.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)) {
      const raw = m[2] ?? '';
      if (raw === '' || raw.startsWith('#') || raw.startsWith('data:')) continue;
      try { found.set(raw, new URL(raw, base).href); } catch { /* not a url */ }
    }
    const resolved = new Map<string, string>();
    await Promise.all([...found].map(async ([raw, abs]) => { const d = await this.dataUrl(abs); if (d !== null) resolved.set(raw, d); }));
    return css.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/g, (whole, _q: string, raw: string) => { const d = resolved.get(raw); return d === undefined ? whole : `url("${d}")`; });
  }
}

/** The text of the document's stylesheets with `html` selectors turned into `svg` (the copy's root is the SVG element, which carries the page root's attributes). */
function stylesheetText(doc: Document): { sheets: { text: string; base: string }[] } {
  const rewrite = (sel: string): string => sel.replace(/(^|[\s,>+~(])html(?![\w-])/g, '$1svg');
  const ruleText = (r: CSSRule): string => {
    const t = r.constructor.name;
    if (r.type === 1 /* STYLE */) {
      const sr = r as CSSStyleRule;
      if (sr.cssRules && sr.cssRules.length > 0) return r.cssText; // CSS nesting: keep the browser's own serialization
      return `${rewrite(sr.selectorText)}{${sr.style.cssText}}`;
    }
    if (r.type === 4 /* MEDIA */ || t === 'CSSSupportsRule' || t === 'CSSLayerBlockRule') {
      const g = r as CSSGroupingRule & { conditionText?: string; name?: string };
      const head = r.type === 4 ? `@media ${(r as CSSMediaRule).media.mediaText}` : t === 'CSSSupportsRule' ? `@supports ${g.conditionText ?? ''}` : `@layer ${g.name ?? ''}`;
      return `${head}{${[...g.cssRules].map(ruleText).join('\n')}}`;
    }
    return r.cssText;
  };
  const sheets: { text: string; base: string }[] = [];
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; } // a cross-origin sheet cannot be read
    sheets.push({ text: [...rules].map(ruleText).join('\n'), base: sheet.href ?? doc.baseURI });
  }
  return { sheets };
}

const BG_PROPS = ['background-image', 'mask-image', '-webkit-mask-image', 'border-image-source', 'list-style-image'] as const;

/** Starts a capture. Everything that reads the live page runs before this returns. */
export function startCapture(doc: Document, win: Window): ScreenCapture {
  const w = Math.max(1, doc.documentElement.clientWidth || win.innerWidth);
  const h = Math.max(1, win.innerHeight);
  const dpr = win.devicePixelRatio || 1;
  const W = Math.max(1, Math.round(w * dpr));
  const H = Math.max(1, Math.round(h * dpr));
  const base = markCanvas(doc.createElement('canvas'), 'report-capture');
  base.width = W;
  base.height = H;
  const ctx = base.getContext('2d');
  if (ctx === null) throw new Error('report: no 2d canvas');
  const body = doc.body;
  const root = doc.documentElement;

  // 1. the 3D view, at the moment of the keypress
  const scene = doc.getElementById('scene') instanceof HTMLCanvasElement ? (doc.getElementById('scene') as HTMLCanvasElement) : null;
  const sceneVisible = scene !== null && visible(scene, win);
  const bodyBg = win.getComputedStyle(body).backgroundColor;
  const rootBg = win.getComputedStyle(root).backgroundColor;
  ctx.fillStyle = isOpaque(bodyBg) ? bodyBg : isOpaque(rootBg) ? rootBg : '#000';
  ctx.fillRect(0, 0, W, H);
  let webgl = false;
  if (scene !== null && sceneVisible) {
    try {
      const r = scene.getBoundingClientRect();
      ctx.drawImage(scene, r.left * dpr, r.top * dpr, r.width * dpr, r.height * dpr);
      webgl = true;
    } catch { /* an unreadable canvas leaves the background */ }
  }
  const sceneAncestors = new Set<Element>();
  if (scene !== null && sceneVisible && webgl) for (let e: Element | null = scene.parentElement; e !== null; e = e.parentElement) sceneAncestors.add(e);

  // 2. the copy of the page
  const inl = new Inliner(win);
  const jobs: Promise<void>[] = [];
  const imgCache = new Map<string, string | null>();
  let nodes = 0;

  const imgToData = (img: HTMLImageElement): string | null => {
    const key = img.currentSrc || img.src;
    if (imgCache.has(key)) return imgCache.get(key) ?? null;
    let out: string | null = null;
    if (key.startsWith('data:')) out = key;
    else if (img.complete && img.naturalWidth > 0) {
      try {
        const c = doc.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d')?.drawImage(img, 0, 0);
        out = c.toDataURL('image/png');
      } catch { out = null; }
    }
    imgCache.set(key, out);
    return out;
  };

  const inlineStyleUrls = (src: Element, copy: Element): void => {
    const raw = src.getAttribute('style');
    if (raw === null || !raw.includes('url(')) return;
    const cs = win.getComputedStyle(src);
    for (const prop of BG_PROPS) {
      const v = cs.getPropertyValue(prop);
      if (!v.includes('url(')) continue;
      jobs.push(inl.inlineCssUrls(v, doc.baseURI).then((nv) => { (copy as HTMLElement).style.setProperty(prop, nv); }));
    }
  };

  const cloneEl = (src: Element): Element | null => {
    const tag = src.localName;
    if (SKIP_TAGS.has(tag)) return null;
    nodes++;
    let copy: Element;
    if (src instanceof HTMLCanvasElement) {
      // a 2D canvas (minimap, cameo, preview) becomes an image of its pixels; the 3D canvas is already on the base and stays an empty box that keeps the layout
      copy = doc.createElementNS(XHTML_NS, src.id === 'scene' ? 'canvas' : 'img');
      for (const a of Array.from(src.attributes)) if (a.name !== 'width' && a.name !== 'height' || src.id === 'scene') copy.setAttribute(a.name, a.value);
      if (src.id !== 'scene') {
        try { if (src.width > 0 && src.height > 0) copy.setAttribute('src', src.toDataURL('image/png')); } catch { /* tainted or lost context: an empty box */ }
        const r = src.getBoundingClientRect();
        const st = (copy as HTMLElement).style;
        if (!st.width) st.width = `${r.width}px`;
        if (!st.height) st.height = `${r.height}px`;
      } else (copy as HTMLElement).style.setProperty('visibility', 'hidden');
      return copy;
    }
    copy = src.cloneNode(false) as Element;
    if (sceneAncestors.has(src)) {
      // the page's own backgrounds on the 3D canvas's ancestors lie under it; the base canvas already holds the 3D view, so they must not cover it
      const st = (copy as HTMLElement).style;
      st.setProperty('background', 'transparent', 'important');
      st.setProperty('background-image', 'none', 'important');
    }
    if (src instanceof HTMLImageElement) {
      const d = imgToData(src);
      if (d !== null) copy.setAttribute('src', d);
      copy.removeAttribute('srcset');
      copy.removeAttribute('loading');
    } else if (src instanceof HTMLTextAreaElement) {
      copy.textContent = src.value;
    } else if (src instanceof HTMLInputElement) {
      copy.setAttribute('value', src.value);
      if (src.checked) copy.setAttribute('checked', 'checked'); else copy.removeAttribute('checked');
    } else if (src instanceof HTMLOptionElement) {
      if (src.selected) copy.setAttribute('selected', 'selected'); else copy.removeAttribute('selected');
    } else if (tag === 'image') {
      const href = src.getAttribute('href') ?? src.getAttribute('xlink:href');
      if (href !== null && !href.startsWith('data:')) {
        jobs.push(inl.dataUrl(new URL(href, doc.baseURI).href).then((d) => { if (d !== null) { copy.setAttribute('href', d); copy.removeAttribute('xlink:href'); } }));
      }
    }
    inlineStyleUrls(src, copy);
    for (const child of Array.from(src.childNodes)) {
      if (child.nodeType === 1) {
        const c = cloneEl(child as Element);
        if (c !== null) copy.appendChild(c);
      } else if (child.nodeType === 3) copy.appendChild(child.cloneNode(false));
    }
    return copy;
  };

  const cloneBody = doc.createElementNS(XHTML_NS, 'body');
  for (const a of Array.from(body.attributes)) cloneBody.setAttribute(a.name, a.value);
  if (sceneAncestors.has(body)) cloneBody.style.setProperty('background', 'transparent', 'important');
  for (const child of Array.from(body.childNodes)) {
    if (child.nodeType === 1) {
      const c = cloneEl(child as Element);
      if (c !== null) cloneBody.appendChild(c);
    } else if (child.nodeType === 3) cloneBody.appendChild(child.cloneNode(false));
  }
  const css = stylesheetText(doc);
  const rootAttrs = Array.from(root.attributes).filter((a) => a.name === 'class' || a.name === 'style' || a.name.startsWith('data-') || a.name === 'lang' || a.name === 'dir');

  const done = (async (): Promise<CaptureResult> => {
    const fallback = (problem: string): CaptureResult => ({ canvas: base, dom: 'failed', problem, webgl });
    try {
      if (nodes === 0) return { canvas: base, dom: 'none', problem: null, webgl };
      const cssTexts = await Promise.all(css.sheets.map((s) => inl.inlineCssUrls(s.text, s.base)));
      await Promise.all(jobs);
      const svg = doc.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('xmlns', SVG_NS);
      svg.setAttribute('width', String(w));
      svg.setAttribute('height', String(h));
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      for (const a of rootAttrs) svg.setAttribute(a.name, a.value);
      const style = doc.createElementNS(SVG_NS, 'style');
      // the root and the body are transparent when the 3D view lies under the copy; the box sizes are the page's, in CSS pixels
      style.textContent = `${cssTexts.join('\n')}\nsvg{background:${sceneAncestors.has(root) ? 'transparent' : 'none'} !important}`.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
      svg.appendChild(style);
      const fo = doc.createElementNS(SVG_NS, 'foreignObject');
      fo.setAttribute('x', '0'); fo.setAttribute('y', '0'); fo.setAttribute('width', String(w)); fo.setAttribute('height', String(h));
      const wrap = doc.createElementNS(XHTML_NS, 'div');
      wrap.setAttribute('style', `width:${w}px;height:${h}px;overflow:hidden;position:relative;margin:0;padding:0`);
      wrap.setAttribute('xmlns', XHTML_NS);
      wrap.appendChild(cloneBody);
      fo.appendChild(wrap);
      svg.appendChild(fo);
      const text = new XMLSerializer().serializeToString(svg).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
      // QA (dev server only): the copy that was drawn, to look at when it is not what the page shows
      if (import.meta.env.DEV) (win as unknown as { __reportCapture?: unknown }).__reportCapture = { svg: text, notInlined: [...inl.failed] };
      // a data: URL, not a blob: one: Chromium taints a canvas that has drawn a foreignObject image loaded from a blob URL
      const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
      {
        const img = doc.createElement('img');
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('the page copy did not load in time')), RENDER_TIMEOUT_MS);
          img.onload = () => { clearTimeout(timer); resolve(); };
          img.onerror = () => { clearTimeout(timer); reject(new Error('the browser could not render the page copy')); };
          img.src = url;
        });
        const out = doc.createElement('canvas');
        out.width = W;
        out.height = H;
        const octx = out.getContext('2d');
        if (octx === null) return fallback('no 2d canvas');
        octx.drawImage(base, 0, 0);
        octx.drawImage(img, 0, 0, W, H);
        // a tainted canvas (Safari, with foreignObject) throws here, before the picture is trusted
        octx.getImageData(0, 0, 1, 1);
        return { canvas: out, dom: 'ok', problem: inl.failed.length > 0 ? `not inlined: ${inl.failed.join('; ')}` : null, webgl };
      }
    } catch (e) {
      return fallback(e instanceof Error ? e.message : String(e));
    }
  })();

  return { width: W, height: H, dpr, done };
}

/** A canvas as PNG bytes. */
export function canvasPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b === null) { reject(new Error('could not encode the screenshot')); return; }
      void b.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
    }, 'image/png');
  });
}
