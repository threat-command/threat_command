// The mission and challenge panel stays above the bar at the foot of the screen (a tester on Landfall at 1280 x 800: with Hold the landing and both capture goals open,
// the comms log's foot lay over the radar at x 84, y 660-700). The panel's cap is worked out here from the stylesheets themselves, at real window sizes, with the screen
// unit and the bar height the theme defines; and the built panel is checked to keep its head and foot outside the one part that scrolls (the objectives). The browser
// screenshots are the proof that it looks right; this fails by name if the cap, the bar height or the scrolling part is dropped or moved.
// The panel also stands clear of the power column at the left edge (Pine Recon at 2560 x 1297: its four objectives hid six of the seven power tiles), which is worked out the
// same way: where the column ends and where the panel starts, both from the stylesheets.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { MissionPanel } from '../../src/ui/theme2050/campaign/panel';
import type { CommsLine, MissionPanelState } from '../../src/ui/theme2050/campaign/panel';
import { FakeElement, installFakeDom } from './fakeDom';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../../src/ui/theme2050');
const flat = (file: string): string => readFileSync(join(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ');
const theme = flat('theme.css');
const hud = flat('hud.css');
const challenges = flat('challenges/challenges.css');
const campaign = flat('campaign/campaign.css');

/** The declarations of the rule whose whole selector is `sel`. */
const rule = (css: string, sel: string): string => {
  const m = css.match(new RegExp(`(?:^|[};])\\s*${sel.replace(/[.[\]()>"=:]/g, (c) => `\\${c}`)}\\s*\\{([^}]*)\\}`));
  if (m === null) throw new Error(`no rule for ${sel}`);
  return m[1] as string;
};
const decl = (body: string, prop: string): string => {
  const m = body.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`));
  if (m === null) throw new Error(`no ${prop}`);
  return (m[1] as string).trim();
};
/** The custom properties a declaration block sets. */
const customProps = (body: string): Map<string, string> => new Map([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)].map((m) => [m[1] as string, (m[2] as string).trim()]));

/**
 * Evaluates a CSS length (calc, min, max, clamp, var with a fallback, px, %, vw, vh, plain numbers) to CSS pixels in a window of `w` x `h`, where `%` is of the panel's
 * containing block: the shell's fixed layer, the whole window (`.sh { position: fixed; inset: 0 }`).
 */
function evaluate(src: string, vars: ReadonlyMap<string, string>, w: number, h: number): number {
  const toks = src.match(/-?\d*\.?\d+(?:px|vw|vh|%)?|[a-z-]+\(|--[\w-]+|[-+*/(),]/g) ?? [];
  let i = 0;
  const peek = (): string | undefined => toks[i];
  const take = (t?: string): string => { const x = toks[i++]; if (x === undefined || (t !== undefined && x !== t)) throw new Error(`css: expected ${t ?? 'a token'} in ${src}`); return x; };
  const args = (): number[] => { const out = [expr()]; while (peek() === ',') { take(','); out.push(expr()); } take(')'); return out; };
  function factor(): number {
    const t = take();
    if (t === '(' || t === 'calc(') { const v = expr(); take(')'); return v; }
    if (t === 'min(') return Math.min(...args());
    if (t === 'max(') return Math.max(...args());
    if (t === 'clamp(') { const [lo, v, hi] = args() as [number, number, number]; return Math.max(lo, Math.min(v, hi)); }
    if (t === 'var(') {
      const name = take();
      if (peek() === ',') {
        take(',');
        const start = i;
        let depth = 0;
        while (!(depth === 0 && peek() === ')')) { const x = take(); if (x.endsWith('(')) depth++; else if (x === ')') depth--; }
        const fallback = toks.slice(start, i).join(' ');
        take(')');
        return evaluate(vars.get(name) ?? fallback, vars, w, h);
      }
      take(')');
      const v = vars.get(name);
      if (v === undefined) throw new Error(`css: ${name} is not defined`);
      return evaluate(v, vars, w, h);
    }
    if (t === '-') return -factor();
    const n = parseFloat(t);
    if (t.endsWith('vw')) return (n * w) / 100;
    if (t.endsWith('vh') || t.endsWith('%')) return (n * h) / 100;
    return n;
  }
  function term(): number {
    let v = factor();
    while (peek() === '*' || peek() === '/') v = take() === '*' ? v * factor() : v / factor();
    return v;
  }
  function expr(): number {
    let v = term();
    while (peek() === '+' || peek() === '-') v = take() === '+' ? v + term() : v - term();
    return v;
  }
  const v = expr();
  if (i !== toks.length) throw new Error(`css: left over in ${src}`);
  return v;
}

const panel = rule(challenges, '.ch-panel');
/** The theme's own properties (theme.css `:root`), and the panel's. */
const vars = new Map([...customProps(rule(theme, ':root')), ...customProps(panel)]);
const at = (src: string, w: number, h: number): number => evaluate(src, vars, w, h);

describe('the panel is capped above the bar', () => {
  // 1280 x 800 is the tester's window; the rest are the common desktop sizes the bar's own layout covers (960 wide and up)
  for (const [w, h] of [[1280, 800], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440], [3840, 2160]] as const) {
    it(`at ${w} x ${h} the panel's lowest edge stays above the bar's top edge`, () => {
      const top = at(decl(panel, 'top'), w, h);
      const cap = at(decl(panel, 'max-height'), w, h);
      const bar = at('var(--hud-h)', w, h);
      expect(top + cap).toBeLessThanOrEqual(h - bar - 8);
      // and still leaves the objectives real room under the head, a comms line, a timer and the foot
      expect(cap).toBeGreaterThan(0.45 * h);
    });
  }

  it('at 1280 x 800 the bar starts at y 630.5 and the panel ends at y 621.5, above the radar the tester saw covered (y 660-700)', () => {
    expect(800 - at('var(--hud-h)', 1280, 800)).toBeCloseTo(630.5, 5);
    expect(at(decl(panel, 'top'), 1280, 800) + at(decl(panel, 'max-height'), 1280, 800)).toBeCloseTo(621.5, 5);
  });

  it('the panel and its plate are columns, so the cap reaches the part that scrolls', () => {
    expect(decl(panel, 'display')).toBe('flex');
    expect(decl(panel, 'flex-direction')).toBe('column');
    const plate = rule(challenges, '.ch-panel > .ch-panel__plate');
    expect(decl(plate, 'display')).toBe('flex');
    expect(decl(plate, 'flex-direction')).toBe('column');
    expect(decl(plate, 'min-height')).toBe('0');
    // a result card that does not fit scrolls whole rather than spilling over the bar
    expect(decl(rule(challenges, '.ch-panel[data-view="result"] > .ch-panel__plate'), 'overflow-y')).toBe('auto');
  });

  it('a mission\'s objectives and a challenge\'s body are the parts that give way: they scroll and force no minimum height', () => {
    for (const body of [rule(campaign, '.cp-body'), rule(challenges, '.ch-panel__body')]) {
      expect(decl(body, 'overflow-y')).toBe('auto');
      expect(decl(body, 'min-height')).toBe('0');
    }
  });
});

describe('the panel stands beside the power column, never over it', () => {
  const U2050 = ':root[data-game-theme="u2050"]';
  /** A length while the column is up: the HUD drops the column's `hidden` when the player has a power tile (ui/powerUi.ts), and the theme moves the panel's edge. */
  const withColumn = (src: string, w: number, h: number): number =>
    evaluate(src, new Map([...vars, ...customProps(rule(hud, `${U2050}:has(.hud > .pw-shortcuts:not([hidden]))`))]), w, h);

  // the owner's window, the common desktop sizes, a small window and a phone held upright
  for (const [w, h] of [[2560, 1297], [3840, 2160], [1920, 1080], [1440, 900], [1280, 720], [900, 700], [390, 844]] as const) {
    it(`at ${w} x ${h} the panel starts right of the tiles, however long its list is, and still ends inside the window`, () => {
      const tilesEnd = withColumn(decl(rule(hud, `${U2050} .pw-shortcuts`), 'left'), w, h) + withColumn(decl(rule(hud, `${U2050} .pw-sc`), 'width'), w, h);
      const left = withColumn(decl(panel, 'left'), w, h);
      expect(left).toBeGreaterThanOrEqual(tilesEnd + 8);
      // the objectives keep the width they had wherever the window has it
      const width = withColumn(decl(panel, 'width'), w, h);
      expect(left + width).toBeLessThanOrEqual(w - 16);
      if (w >= 900) expect(width).toBe(at('max(340px, calc(var(--sh-u) * 440))', w, h));
    });
  }

  it('the pill and the result card take the same room', () => {
    for (const [view, prop] of [['pill', 'max-width'], ['result', 'width']] as const) {
      const size = withColumn(decl(rule(challenges, `.ch-panel[data-view="${view}"]`), prop), 390, 844);
      expect(withColumn(decl(panel, 'left'), 390, 844) + size, view).toBeLessThanOrEqual(390 - 16);
    }
  });

  it('with no power tile up the panel keeps to the left edge, in line with the Menu button', () => {
    expect(at(decl(panel, 'left'), 1920, 1080)).toBe(16);
  });
});

describe('a finished mission\'s result card has the screen to itself', () => {
  const U2050 = ':root[data-game-theme="u2050"]';
  it('the control bar, the power column and the Rank button are hidden while the card is up, by its view alone (Keep watching brings them back)', () => {
    const parts = rule(campaign, `${U2050}:has(.cp-panel[data-view="result"]:not([hidden])) .hud > :is(.controlbar, .pw-shortcuts, .pw-promo-btn, .pw-promo)`);
    expect(decl(parts, 'visibility')).toBe('hidden');
  });
  it('the card takes the column\'s place at the left edge, in line with the Menu button, though the column still has tiles', () => {
    const card = new Map([...vars, ...customProps(rule(hud, `${U2050}:has(.hud > .pw-shortcuts:not([hidden]))`)), ...customProps(rule(campaign, `${U2050}:has(.ch-panel.cp-panel[data-view="result"]:not([hidden]))`))]);
    expect(evaluate(decl(panel, 'left'), card, 1920, 1080)).toBe(16);
  });
});

describe('in play, what is to do now leads the objectives', () => {
  it('an optional objective to do sits after the primaries to do, and the finished ones after both; the result card keeps the mission\'s order', () => {
    expect(decl(rule(campaign, '.cp-objs:not(.cp-objs--final) > .cp-obj[data-kind="optional"][data-state="active"]'), 'order')).toBe('1');
    expect(decl(rule(campaign, '.cp-objs:not(.cp-objs--final) > .cp-obj:is([data-state="complete"], [data-state="failed"])'), 'order')).toBe('2');
    // the rows are parted by the list's gaps, not their own bottom edges, so a moved row never leaves two hairlines or none
    expect(decl(rule(campaign, '.cp-objs:not(.cp-objs--final)'), 'gap')).toBe('1px');
    expect(decl(rule(campaign, '.cp-objs:not(.cp-objs--final) > .cp-obj'), 'border-bottom')).toBe('0');
  });
});

describe('the built panel keeps its head and foot outside the scrolling objectives', () => {
  const dom = installFakeDom();
  Object.assign(document, { createTextNode: (text: string) => Object.assign(new FakeElement('#text'), { textContent: text }) });
  afterAll(() => dom.restore());
  const inside = (e: FakeElement, root: FakeElement): boolean => { for (let p: FakeElement | null = e; p !== null; p = p.parent) if (p === root) return true; return false; };

  it('Hide, the comms line, the timers and the Comms log button are outside `.cp-body`; every objective row is inside it', () => {
    const speaker = { id: 'varga', name: 'Teo Varga', full: 'Teo Varga', about: '', faction: 'argent' as const, initials: 'TV' };
    const line = (n: number): CommsLine => ({ key: `${n}`, tick: n, clock: '0:01', speaker, text: `Line ${n}` });
    const hint = [{ kind: 'text' as const, text: 'A hint long enough to wrap over several lines in the panel.' }];
    const s: MissionPanelState = {
      id: 'landfall', number: '1.1', name: 'Landfall', faction: 'argent', marker: 'establish:complete,cannon:active,factory:active,hold:active',
      objectives: [
        { id: 'establish', kind: 'primary', state: 'complete', title: 'Establish the landing', hint: [] },
        { id: 'cannon', kind: 'optional', state: 'active', title: 'Take the quarry cannon', hint },
        { id: 'factory', kind: 'optional', state: 'active', title: 'Take the War Factory', hint },
        { id: 'hold', kind: 'primary', state: 'active', title: 'Hold the landing', hint },
      ],
      comms: [line(3), line(2), line(1)], fresh: line(3), flash: null, timers: [{ id: 'surge', label: 'Power surge in', seconds: 30 }],
    };
    const p = new MissionPanel({ onRestart: vi.fn(), onCampaign: vi.fn(), onEnd: vi.fn(), onManual: vi.fn() });
    p.show(s);
    const el = p.el as unknown as FakeElement;
    const body = el.querySelector('.cp-body') as FakeElement;
    expect(body).toBeTruthy();
    const rows = el.querySelectorAll('.cp-obj');
    expect(rows).toHaveLength(4);
    for (const r of rows) expect(inside(r, body)).toBe(true);
    for (const sel of ['[data-act="mission-hide"]', '.cp-comms', '.cp-timers', '[data-act="mission-log"]']) {
      const part = el.querySelector(sel);
      expect(part, sel).toBeTruthy();
      expect(inside(part as FakeElement, body), sel).toBe(false);
    }
  });
});
