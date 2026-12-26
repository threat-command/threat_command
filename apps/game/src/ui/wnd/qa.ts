// Owner: WP-D (The original UI and shell). QA hooks of the `.wnd` UI (dev server only, like `__game`): the browser halves of probes P12, P13 and P14 (plan 8.2) and a way to
// press a window by role for the shell walkthrough.
//   __wnd.report()                  what is shown (screen, overlay, views, scheme)
//   __wnd.probeLayout()             P12: DOM rectangles of ten control-bar roles against the layout's rectangles (the scheme's where it moves a window) times the scale, 1 px
//   __wnd.probeImage()              P13: command button 1's pixels against `cropAtlas` of its cameo on the atlas PNG decoded by `decodePng`, pixel equal (one allowed only where
//                                   the browser's own read-back is measured to add noise, as Brave's fingerprinting protection does)
//   __wnd.probeFont()               P14: the widths of "Skirmish" and "Custom Mission" (Solo Play panel) against Arial at EA's size squeezed to 0.907, 5 percent
//   __wnd.press(layout, role, b?)   pointer down and up on a window (b: 'left' | 'right')
//   __wnd.rect(layout, role)        a window's screen rectangle
import { decodePng } from '@threat-command/formats';
import type { RawImage } from '@threat-command/formats';
import type { UiLayoutV0 } from '@threat-command/packs';
import { cropAtlas } from '@threat-command/client/ui/atlas';
import { GENERALS_SQUEEZE } from '@threat-command/client/ui/wnd/fonts';
import { BOTTOM_CENTER } from '@threat-command/client/ui/wnd/layout';
import type { UiBox } from '@threat-command/client/ui/wnd/layout';
import { P12_ROLES, expectLayoutRects, expectPixelsEqual, expectWidthNear } from '@threat-command/client/ui/wnd/probes';
import { SCHEME_RECT_OF_ROLE } from '@threat-command/client/ui/wnd/scheme';
import { wideBox, wideCuts } from '@threat-command/client/ui/wnd/barLook';
import type { WndUi } from './ui';
import type { WndLayoutView } from './renderer';

function viewOf(ui: WndUi, layout: string): WndLayoutView | null {
  if (layout === 'controlbar') return ui.bar.barView;
  if (layout === 'generalsexppoints') return ui.bar.promoView;
  if (layout.startsWith('genpowersshortcutbar')) return ui.bar.shortcutView;
  return ui.shell.viewOf(layout as never);
}

/** RGBA bytes of a decoded 8-bit PNG (grey, grey and alpha, RGB or RGBA). */
function rgbaOf(raw: RawImage): Uint8Array {
  const n = raw.width * raw.height;
  const out = new Uint8Array(n * 4);
  const d = raw.data;
  for (let i = 0; i < n; i++) {
    const c = raw.channels;
    const v = (k: number): number => (raw.bitDepth === 16 ? (d[i * c + k] as number) >> 8 : (d[i * c + k] as number));
    const [r, g, b, a] = c === 4 ? [v(0), v(1), v(2), v(3)] : c === 3 ? [v(0), v(1), v(2), 255] : c === 2 ? [v(0), v(0), v(0), v(1)] : [v(0), v(0), v(0), 255];
    out.set([r, g, b, a], i * 4);
  }
  return out;
}

/** How many channels a canvas changes when a known pattern is put and read back (0 in Chrome; Brave's farbling changes some by one). */
function readbackNoise(): number {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 32;
  const ctx = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  const img = new ImageData(32, 32);
  for (let i = 0; i < img.data.length; i += 4) { img.data[i] = (i * 7) % 256; img.data[i + 1] = (i * 13) % 256; img.data[i + 2] = (i * 3) % 256; img.data[i + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  const back = ctx.getImageData(0, 0, 32, 32).data;
  let n = 0;
  for (let i = 0; i < back.length; i++) if (back[i] !== img.data[i]) n++;
  return n;
}

export function qaHooks(ui: WndUi): void {
  if (!import.meta.env.DEV) return;
  const hooks = {
    ui,
    report: () => ({ shell: ui.shell.report(), bar: { active: ui.bar.active }, loaded: ui.loader.loaded, error: ui.loader.error, art: ui.art.ready, mode: ui.host.scale }),
    rect: (layout: string, role: string): UiBox | null => {
      const w = viewOf(ui, layout)?.byRole(role);
      if (w === null || w === undefined) return null;
      const r = w.el.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    },
    press: (layout: string, role: string, button: 'left' | 'right' = 'left'): boolean => {
      const w = viewOf(ui, layout)?.byRole(role);
      if (w === null || w === undefined || w.el.hidden) return false;
      const r = w.el.getBoundingClientRect();
      const opts = { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: button === 'left' ? 0 : 2, pointerId: 1 };
      w.el.dispatchEvent(new PointerEvent('pointerenter', opts));
      w.el.dispatchEvent(new PointerEvent('pointerdown', opts));
      w.el.dispatchEvent(new PointerEvent('pointerup', opts));
      return true;
    },
    /**
     * The bar's stage (min-max button), its parent's screen rectangle, the widescreen art (pieces and the stretched gaps between them, barLook.ts `wideArt`), where the
     * radar, the grid's ends, the right HUD and the power meter are, and the screen's size (solar.io's items and HUD notes of 2026-10-21).
     */
    bar: () => {
      const rectOf = (el: Element): UiBox => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; };
      const v = ui.bar.barView;
      const parent = v?.byRole('controlBar');
      const at = (role: string): UiBox | null => { const w = v?.byRole(role); return w === null || w === undefined || w.el.hidden ? null : rectOf(w.el); };
      return {
        stage: ui.bar.stage, parent: parent === null || parent === undefined ? null : rectOf(parent.el), screen: { width: window.innerWidth, height: window.innerHeight },
        art: [...document.querySelectorAll<HTMLElement>('.wnd-controlbar canvas[data-wide]')].map((e) => ({ kind: e.dataset.wide, column: Number(e.dataset.column), ...rectOf(e) })),
        windows: Object.fromEntries(['radar', 'optionsButton', 'commandButton[0]', 'commandButton[13]', 'money', 'power', 'rightHud', 'generalButton', 'sizeButton.large'].map((r) => [r, at(r)])),
        quit: ui.shell.state.overlay, modal: ui.shell.root.classList.contains('modal'),
      };
    },
    /** Picks item `index` of a combo or list window. */
    pick: (layout: string, role: string, index: number): boolean => {
      const w = viewOf(ui, layout)?.byRole(role);
      if (w === null || w === undefined || w.onSelect === null) return false;
      w.selected = index;
      w.onSelect(index);
      w.paint();
      return true;
    },
    probeLayout: () => {
      const bar = ui.bar.barView;
      if (bar === null) return { ok: false, measured: 'no control bar', expected: '' };
      // the scheme moves some of the bar's own windows (ControlBarScheme::init): their expected rectangle is the scheme's
      const scheme = (ui.bar as unknown as { scheme: { rects: { role: string; rect: [number, number, number, number] }[] } | null }).scheme;
      const layout: UiLayoutV0 = { ...bar.layout, windows: bar.layout.windows.map((w) => {
        const rr = w.role === null ? undefined : SCHEME_RECT_OF_ROLE[w.role];
        const r = rr === undefined ? undefined : scheme?.rects.find((x) => x.role === rr)?.rect;
        return r === undefined ? w : { ...w, rect: r };
      }) };
      const measured = new Map<string, UiBox>();
      for (const role of P12_ROLES) {
        const w = bar.byRole(role);
        if (w === null || w.el.hidden) continue;
        const r = w.el.getBoundingClientRect();
        measured.set(role, { x: r.left, y: r.top, width: r.width, height: r.height });
      }
      // on a wide screen the bar's modules move apart (barLook.ts `wideBox`): the expected rectangles come from the same rule, with the grid's extent as the cuts
      const cuts = wideCuts(bar.layout.windows.filter((w) => w.role?.startsWith('commandButton[') === true).map((w) => w.rect));
      return expectLayoutRects(layout, measured, { width: window.innerWidth, height: window.innerHeight }, ui.host.scale, BOTTOM_CENTER, undefined, 1, (rect, t) => wideBox(rect, t, cuts));
    },
    probeImage: async () => {
      const bar = ui.bar.barView;
      const w = bar?.byRole('commandButton[0]');
      const ref = (ui.bar as unknown as { cells: ({ image: { atlas: string; rect: readonly [number, number, number, number]; rotated: boolean } | null } | null)[] }).cells[0]?.image ?? null;
      const canvas = w?.el.querySelector<HTMLCanvasElement>(':scope > canvas.wnd-img');
      const images = ui.art.images;
      if (w === null || w === undefined || ref === null || canvas === null || canvas === undefined || images === null) return { ok: false, measured: 'no cameo on command button 1 (select a unit with a command set)', expected: 'pixel equal' };
      const bytes = images.atlasBytes(ref.atlas);
      if (bytes === null) return { ok: false, measured: `atlas ${ref.atlas} missing`, expected: 'pixel equal' };
      // the reference is decoded here from the PNG bytes (the formats package), not by the browser that drew the canvas
      const raw = await decodePng(bytes);
      const want = cropAtlas({ width: raw.width, height: raw.height, data: rgbaOf(raw) }, ref);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const got = (canvas.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, canvas.width, canvas.height);
      // Brave's fingerprinting protection nudges canvas read-back by one on some channels: measured on a known pattern, and only then is one allowed
      const noise = readbackNoise();
      const allowed = noise > 0 ? 1 : 0;
      return { ...expectPixelsEqual(got, want, allowed), exactDiffering: expectPixelsEqual(got, want).differing, readbackNoise: noise, allowed, image: canvas.dataset.image, size: `${canvas.width}x${canvas.height}` };
    },
    probeFont: () => {
      // "SKIRMISH" (all capitals) is about as wide in Arial, Times and Courier, so the mixed-case "Custom Mission" of the same panel is measured too: it tells the families apart
      const mm = ui.shell.viewOf('mainmenu');
      if (mm === null) return { ok: false, measured: 'no main menu', expected: '' };
      const ctx = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
      const one = (role: string): (ReturnType<typeof expectWidthNear> & { role: string; text: string | null; font: string }) | null => {
        const w = mm.byRole(role);
        const span = w?.el.querySelector<HTMLSpanElement>('.wnd-text');
        if (w === null || w === undefined || span === null || span === undefined || span.getBoundingClientRect().width === 0) return null;
        const font = w.w.font ?? { face: 'Generals', size: 15, bold: false };
        const points = Math.floor(font.size * mm.growth);
        ctx.font = `${font.bold ? 700 : 400} ${(points * 96) / 72}px Arial`;
        const expected = ctx.measureText(span.textContent ?? '').width * (font.face.toLowerCase() === 'generals' ? GENERALS_SQUEEZE : 1);
        return { ...expectWidthNear(span.getBoundingClientRect().width, expected), role, text: span.textContent, font: span.style.font };
      };
      const checks = [one('menu.skirmish'), one('menu.customMission')];
      const done = checks.filter((c) => c !== null);
      if (done.length === 0) return { ok: false, measured: 'open Solo Play first (Skirmish and Custom Mission are on that panel)', expected: '' };
      return { ok: done.every((c) => c.ok), measured: done.map((c) => `${c.text}: ${c.measured}`).join(', '), expected: done.map((c) => c.expected).join(', '), checks: done };
    },
  };
  (window as unknown as { __wnd: unknown }).__wnd = hooks;
}
