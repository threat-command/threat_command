// The download chip: a small, quiet line in the top-right corner while content streams during a match ("Art 3/24 · 9.9 MB"). The match's own art is fetched on the load screen (content/preload.ts,
// the screen's bar), so this only ever shows the rare items that stream after the first frame. It never sits over the command bar, hides itself when the queue is empty or has not moved for
// `IDLE_MS`, and styles.css hides it on every shell screen (the menu, the setup, the load screen, the score screen: `html[data-shell]`).
import type { DownloadProgress } from '@threat-command/client/content/download';

const mb = (n: number): string => `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}`;

/** How long the chip stays after the last progress report before it hides itself. */
export const IDLE_MS = 2500;

export function progressText(p: DownloadProgress): string {
  return `Art ${p.filesDone}/${p.filesTotal} · ${mb(p.bytesTotal)} MB`;
}

/** Whether the chip is shown for a report: files are in flight. (Pure, so the rule is tested.) */
export const chipVisible = (p: DownloadProgress): boolean => p.active && p.filesTotal > 0;

/** Mounts the chip and returns the callback to give the downloader. Safe to call twice: one chip. */
export function mountDownloadProgress(parent: HTMLElement = document.body): (p: DownloadProgress) => void {
  let el = parent.querySelector<HTMLElement>('#content-progress');
  if (el === null) {
    el = document.createElement('div');
    el.id = 'content-progress';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'off');
    el.style.cssText = 'position:fixed;right:10px;top:10px;z-index:20;display:none;width:max-content;max-width:min(240px,40vw);padding:4px 8px;border-radius:4px;background:rgba(10,14,22,.6);color:rgba(207,227,255,.8);font:11px/1.3 system-ui,sans-serif;pointer-events:none';
    const text = document.createElement('div');
    text.className = 'text';
    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.style.cssText = 'height:2px;margin-top:3px;border-radius:1px;background:rgba(255,255,255,.18);overflow:hidden';
    const fill = document.createElement('div');
    fill.className = 'fill';
    fill.style.cssText = 'height:100%;width:0;background:#6fb1ff';
    bar.append(fill);
    el.append(text, bar);
    parent.append(el);
  }
  const root = el;
  let idle = 0;
  return (p) => {
    const show = chipVisible(p);
    root.dataset.active = show ? '1' : '0';
    root.style.display = show ? 'block' : 'none';
    window.clearTimeout(idle);
    if (show) idle = window.setTimeout(() => { root.style.display = 'none'; root.dataset.active = '0'; }, IDLE_MS);
    const text = root.querySelector<HTMLElement>('.text');
    const fill = root.querySelector<HTMLElement>('.fill');
    if (text !== null) text.textContent = progressText(p);
    if (fill !== null) fill.style.width = `${p.bytesTotal === 0 ? 0 : Math.min(100, (100 * p.bytesDone) / p.bytesTotal)}%`;
  };
}
