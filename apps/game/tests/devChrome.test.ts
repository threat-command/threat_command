// Audit root cause 18: the live build showed the development bar (Vanilla, Pause, Step, speed, the scenario list, Diagnostics), the 2050 group slots overlapped the cash and power plate, and the
// download toast sat over the command bar and the score screen.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { devRequested, installDevChrome, nextDev } from '../src/ui/devChrome';
import { chipVisible, IDLE_MS, progressText } from '../src/content/downloadProgress';

const SRC = join(import.meta.dirname, '../src');
const css = (p: string): string => readFileSync(join(SRC, p), 'utf8');

describe('the development bar is off unless asked for', () => {
  it('?dev, ?dev=1, ?dev=true turn it on; no parameter and ?dev=0 do not', () => {
    expect(devRequested('')).toBe(false);
    expect(devRequested('?game=2050&mapseed=1')).toBe(false);
    expect(devRequested('?dev')).toBe(true);
    expect(devRequested('?game=2050&dev=1')).toBe(true);
    expect(devRequested('?dev=true')).toBe(true);
    expect(devRequested('?dev=0')).toBe(false);
    expect(devRequested('?dev=off')).toBe(false);
    expect(devRequested('?developer=1')).toBe(false);
  });

  it('the backquote key flips it', () => {
    expect(nextDev(false)).toBe(true);
    expect(nextDev(true)).toBe(false);
  });

  it('marks the root element only when the URL asks', () => {
    const listeners: ((e: { key: string }) => void)[] = [];
    const win = { addEventListener: (_t: string, f: (e: { key: string }) => void) => { listeners.push(f); } } as unknown as Window;
    const plain = { documentElement: { dataset: {} as Record<string, string | undefined> } } as unknown as Document;
    installDevChrome('?game=2050', plain, win);
    expect(plain.documentElement.dataset.dev).toBeUndefined();
    const asked = { documentElement: { dataset: {} as Record<string, string | undefined> } } as unknown as Document;
    installDevChrome('?dev=1', asked, win);
    expect(asked.documentElement.dataset.dev).toBe('1');
  });

  it('the stylesheets hide every piece of the bar below data-dev, in every UI', () => {
    const all = css('styles.css');
    for (const piece of ['.bar', '.selection', '.status', '.help', '.drawer', '.scenario']) expect(all).toContain(`html:not([data-dev]) .hud > ${piece}`);
    expect(all).toMatch(/html:not\(\[data-dev\]\)[^{]*\{ display: none; \}/);
    // the 2050 theme's own rule reads the same switch (it used a second, theme-only one)
    expect(css('ui/theme2050/hud.css')).toContain(':root[data-game-theme="u2050"]:not([data-dev]) .hud > .bar');
    expect(css('ui/theme2050/hud.css')).not.toContain('data-sh-dev');
    expect(all).not.toContain('data-wnd-dev');
  });
});

describe('the 2050 group slots never overlap the economy plate', () => {
  const hud = css('ui/theme2050/hud.css');
  it('the selection plate clips what does not fit, and the groups can shrink to nothing instead of holding a minimum width', () => {
    const mid = hud.split('\n').find((l) => l.includes('.controlbar .cb-mid {'))!;
    expect(mid).toContain('overflow: hidden');
    expect(mid).toContain('min-width: 0');
    const groups = hud.slice(hud.indexOf('\n.sh-groups {'), hud.indexOf('}', hud.indexOf('\n.sh-groups {')));
    expect(groups).toContain('min-width: 0');
    expect(groups).not.toMatch(/min-width: calc/);
    expect(groups).toContain('repeat(5, minmax(0, 1fr))');
  });

  it('a plate too narrow for the slots drops them', () => {
    expect(hud).toMatch(/@container \(max-width: \d+px\) \{ \.cb-mid > \.sh-groups \{ display: none; \} \}/);
    expect(hud.split('\n').find((l) => l.includes('.controlbar .cb-mid {'))).toContain('container-type: inline-size');
  });
});

describe('the download chip', () => {
  const p = (over: Partial<Parameters<typeof chipVisible>[0]> = {}): Parameters<typeof chipVisible>[0] => ({ active: true, label: 'x', filesDone: 3, filesTotal: 24, bytesDone: 2e6, bytesTotal: 9.9e6, ...over });
  it('shows while files are in flight and not when the queue is empty', () => {
    expect(chipVisible(p())).toBe(true);
    expect(chipVisible(p({ active: false }))).toBe(false);
    expect(chipVisible(p({ filesTotal: 0 }))).toBe(false);
  });
  it('is short, and sits top-right where the command bar is not', () => {
    expect(progressText(p())).toBe('Art 3/24 · 9.9 MB');
    const src = readFileSync(join(SRC, 'content/downloadProgress.ts'), 'utf8');
    expect(src).toContain('right:10px;top:10px');
    expect(src).not.toContain('bottom:12px');
    expect(IDLE_MS).toBeLessThanOrEqual(5000);
  });
  it('never shows over a shell screen (the menu, the setup, the load screen, the score screen)', () => {
    expect(css('styles.css')).toContain('html[data-shell] #content-progress { display: none !important; }');
  });
});
