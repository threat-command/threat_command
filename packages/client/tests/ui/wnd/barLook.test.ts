// WP-D, solar.io's five control-bar items and his HUD notes of 2026-10-21: the widescreen bar, the min-max button's stage, the selection grid, the no-draw windows and Escape
// (src/ui/wnd/barLook.ts). Expected numbers are worked out by hand from EA's rules and the stock rectangles quoted in each test, never from the function under test.
import { describe, expect, it } from 'vitest';
import { NO_DRAW_ROLES, commandBarGrid, escapeAction, stageOffset, stretchColumn, toggleImageRoles, toggleStage, wideArt, wideArtRange, wideBox, wideCuts, wideRegion } from '../../../src/ui/wnd/barLook';
import type { EscapeContext } from '../../../src/ui/wnd/barLook';
import { boxOf, layoutTransform } from '../../../src/ui/wnd/layout';
import { BOTTOM_CENTER } from '../../../src/ui/wnd/layout';

// the stock America scheme's one part (ControlBarScheme.ini: Position 0 408, Size 800 191, InGameUIAmericaBase 799 x 191 from SACommandBar.tga)
const base = { image: 'InGameUIAmericaBase', x: 0, y: 408, width: 800, height: 191, layer: 4 };
const RES = [800, 600] as const;
const fit = (width: number, height: number) => layoutTransform(RES, { width, height }, 'fit', BOTTOM_CENTER);

type R = readonly [number, number, number, number];
// ControlBar.wnd's 14 ButtonCommand windows: 7 columns from x 223, 55 apart, 50 wide; rows at y 494 and 545
const GRID: R[] = [223, 278, 333, 388, 443, 498, 553].flatMap((x) => [[x, 494, 50, 44] as R, [x, 545, 50, 44] as R]);
// stock rectangles: ControlBar.wnd and the America8x6 scheme's (ControlBarScheme.ini)
const RADAR: R = [7, 443, 167, 152];
const OPTIONS: R = [184, 490, 36, 24];
const UATTACK: R = [140, 412, 35, 18];
const MONEY: R = [360, 438, 79, 19];
const POWER: R = [260, 470, 278, 6];
const BUTTON1: R = [223, 494, 50, 44];
const RIGHT_HUD: R = [621, 483, 139, 109];
const GENERAL: R = [719, 432, 80, 31];
const MIN_MAX: R = [646, 432, 72, 31];
const PARENT: R = [0, 416, 799, 183];
const COMMAND_WINDOW: R = [189, 492, 417, 100];
const SMALL: R = [592, 436, 31, 21];

describe('the bar on a screen wider than 4:3: the radar to the left edge, the right HUD to the right edge, the command panel between', () => {
  const cuts = wideCuts(GRID);

  it('cuts at the command grid\'s extent, x 223 to 603 in stock', () => {
    expect(cuts).toEqual({ left: 223, right: 603 });
    expect(wideCuts([])).toBeNull();
  });

  it('sends the radar side left and the right HUD side right, keeps the grid, the money and the meter, and stretches the parent and the panel across', () => {
    const c = cuts as NonNullable<typeof cuts>;
    for (const r of [RADAR, OPTIONS, UATTACK]) expect(wideRegion(r, c)).toBe('left');
    for (const r of [MONEY, POWER, BUTTON1]) expect(wideRegion(r, c)).toBe('center');
    for (const r of [RIGHT_HUD, GENERAL, MIN_MAX]) expect(wideRegion(r, c)).toBe('right');
    for (const r of [PARENT, COMMAND_WINDOW]) expect(wideRegion(r, c)).toBe('span');
    // across one cut only: by its middle (592 + 31 / 2 = 607.5, right of 603)
    expect(wideRegion(SMALL, c)).toBe('right');
  });

  it('at 1920 x 1080 (scale 1.8, 240 px each side) the radar meets the left edge and the general\'s button the right edge; the grid, money and meter keep their 4:3 place', () => {
    const t = fit(1920, 1080);
    // radar: x 7 * 1.8 = 12.6 -> 13 to 174 * 1.8 = 313.2 -> 313; y 443 * 1.8 = 797.4 -> 797 to 595 * 1.8 = 1071
    expect(wideBox(RADAR, t, cuts)).toEqual({ x: 13, y: 797, width: 300, height: 274 });
    // options column: 184 * 1.8 = 331.2 -> 331 to 220 * 1.8 = 396; y 882 to 514 * 1.8 = 925.2 -> 925
    expect(wideBox(OPTIONS, t, cuts)).toEqual({ x: 331, y: 882, width: 65, height: 43 });
    // money: 240 + 360 * 1.8 = 888 to 240 + 439 * 1.8 = 1030.2 -> 1030; y 438 * 1.8 = 788.4 -> 788 to 457 * 1.8 = 822.6 -> 823
    expect(wideBox(MONEY, t, cuts)).toEqual({ x: 888, y: 788, width: 142, height: 35 });
    // power meter: 240 + 468 = 708 to 240 + 538 * 1.8 = 1208.4 -> 1208; y 846 to 476 * 1.8 = 856.8 -> 857
    expect(wideBox(POWER, t, cuts)).toEqual({ x: 708, y: 846, width: 500, height: 11 });
    // right HUD: 480 + 621 * 1.8 = 1597.8 -> 1598 to 480 + 760 * 1.8 = 1848; y 483 * 1.8 = 869.4 -> 869 to 592 * 1.8 = 1065.6 -> 1066
    expect(wideBox(RIGHT_HUD, t, cuts)).toEqual({ x: 1598, y: 869, width: 250, height: 197 });
    // general's button: 480 + 719 * 1.8 = 1774.2 -> 1774 to 480 + 799 * 1.8 = 1918.2 -> 1918
    expect(wideBox(GENERAL, t, cuts)).toEqual({ x: 1774, y: 778, width: 144, height: 55 });
    // the parent spans: from 0 to 1918
    expect(wideBox(PARENT, t, cuts)).toEqual({ x: 0, y: 749, width: 1918, height: 329 });
  });

  it('at 21:9 (2560 x 1080) and 4K the outer modules still meet the screen edges; the grid stays centred', () => {
    const w = fit(2560, 1080);
    expect(wideBox(RADAR, w, cuts).x).toBe(13);
    // 1120 + 760 * 1.8 = 2488
    expect(wideBox(RIGHT_HUD, w, cuts).x + wideBox(RIGHT_HUD, w, cuts).width).toBe(2488);
    // the grid's first button: 560 + 223 * 1.8 = 961.4 -> 961
    expect(wideBox(BUTTON1, w, cuts).x).toBe(961);
    const k = fit(3840, 2160);
    // scale 3.6, 480 px each side: 7 * 3.6 = 25.2 -> 25; 960 + 799 * 3.6 = 3836.4 -> 3836
    expect(wideBox(RADAR, k, cuts).x).toBe(25);
    expect(wideBox(GENERAL, k, cuts).x + wideBox(GENERAL, k, cuts).width).toBe(3836);
  });

  it('moves nothing in stretch mode, on a 4:3 screen, or without a grid', () => {
    const s = layoutTransform(RES, { width: 1920, height: 1080 }, 'stretch');
    for (const r of [RADAR, MONEY, RIGHT_HUD, PARENT]) {
      expect(wideBox(r, s, cuts)).toEqual(boxOf(r, s));
      expect(wideBox(r, fit(1024, 768), cuts)).toEqual(boxOf(r, fit(1024, 768)));
      expect(wideBox(r, fit(1920, 1080), null)).toEqual(boxOf(r, fit(1920, 1080)));
    }
  });
});

describe('wideArt: the scheme art cut into three pieces with the command panel stretched across the gaps', () => {
  const cuts = wideCuts(GRID);

  it('looks for each cut column inside the command panel, between the grid\'s edge and the power meter\'s end', () => {
    // image columns of the 799-wide part: 223 * 799 / 800 = 222.7 -> 223, 260 -> 259.7 -> 260; 538 -> 537.3 -> 537, 603 -> 602.2 -> 602
    expect(wideArtRange(base, 799, cuts as NonNullable<typeof cuts>, POWER)).toEqual({ left: [223, 260], right: [537, 602] });
  });

  it('at 1920 x 1080 with the columns 240 and 558: left piece, 240 px gap, centre piece, 240 px gap, right piece, edge to edge', () => {
    const a = wideArt(base, 799, fit(1920, 1080), cuts, { left: 240, right: 558 });
    // column c is at x c * 800 / 799; y 408 * 1.8 = 734.4 -> 734 to 599 * 1.8 = 1078.2 -> 1078
    // left: 0 to 240.3 * 1.8 = 432.5 -> 433; centre: 240 + 432.5 = 672.5 -> 673 to 240 + 558.7 * 1.8 = 1245.7 -> 1246; right: 480 + 1005.7 -> 1486 to 480 + 1440 = 1920
    expect(a).toEqual([
      { src: 0, width: 240, box: { x: 0, y: 734, width: 433, height: 344 } },
      { src: 240, width: 1, box: { x: 433, y: 734, width: 240, height: 344 } },
      { src: 240, width: 318, box: { x: 673, y: 734, width: 573, height: 344 } },
      { src: 558, width: 1, box: { x: 1246, y: 734, width: 240, height: 344 } },
      { src: 558, width: 241, box: { x: 1486, y: 734, width: 434, height: 344 } },
    ]);
  });

  it('leaves no gap and no overlap from the left edge to the right edge, and uses every image column once, on every wide screen', () => {
    for (const [w, h] of [[1440, 900], [1920, 1080], [1920, 1200], [2560, 1080], [3440, 1440], [3840, 2160], [1366, 768]] as const) {
      const a = wideArt(base, 799, fit(w, h), cuts, { left: 236, right: 566 });
      expect(a, `${w}x${h}`).toHaveLength(5);
      expect(a[0]?.box.x).toBe(0);
      for (let i = 1; i < a.length; i++) expect((a[i - 1] as (typeof a)[0]).box.x + (a[i - 1] as (typeof a)[0]).box.width, `${w}x${h} slice ${i}`).toBe((a[i] as (typeof a)[0]).box.x);
      const last = a[4] as (typeof a)[0];
      expect(last.box.x + last.box.width).toBe(w);
      expect([a[0], a[2], a[4]].reduce((n, s) => n + (s?.width ?? 0), 0)).toBe(799);
    }
  });

  it('is the one 4:3 piece in stretch mode, on a 4:3 screen, or before the cut columns are read', () => {
    const s = layoutTransform(RES, { width: 1920, height: 1080 }, 'stretch');
    expect(wideArt(base, 799, s, cuts, { left: 240, right: 558 })).toEqual([{ src: 0, width: 799, box: boxOf([0, 408, 800, 191], s) }]);
    expect(wideArt(base, 799, fit(1024, 768), cuts, { left: 240, right: 558 })).toHaveLength(1);
    expect(wideArt(base, 799, fit(1920, 1080), cuts, null)).toHaveLength(1);
  });
});

describe('stretchColumn: the column the art already runs through horizontally', () => {
  /** A grey RGBA image from a value per pixel. */
  const image = (w: number, h: number, v: (x: number, y: number) => number): Uint8Array => {
    const d = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; d.set([v(x, y), v(x, y), v(x, y), 255], i); }
    return d;
  };

  it('picks the first column whose neighbours on both sides equal it (a frame interior), not one on a vertical rim', () => {
    // columns 0..9: a rim, every column different; from 10 on: horizontal scan lines (each row its own grey, the same along the row)
    const px = image(24, 6, (x, y) => (x < 10 ? (x * 37) % 256 : 40 + y * 20));
    // reach 4: column 14 is the first whose 4 neighbours on each side (10..18) are all interior
    expect(stretchColumn(px, 24, 6, 4, 20)).toBe(14);
  });

  it('keeps to the range it is given', () => {
    const px = image(24, 6, (x, y) => (x < 10 ? (x * 37) % 256 : 40 + y * 20));
    expect(stretchColumn(px, 24, 6, 4, 9)).toBeGreaterThanOrEqual(4);
    expect(stretchColumn(px, 24, 6, 4, 9)).toBeLessThan(9);
  });

});

describe('the min-max button (toggleControlBarStage)', () => {
  it('toggles DEFAULT and LOW', () => {
    expect(toggleStage('default')).toBe('low');
    expect(toggleStage('low')).toBe('default');
  });

  it('LOW puts the parent (ControlBarParent, top 416) at 90 % of the 600 creation rows, 124 rows down; DEFAULT leaves it', () => {
    expect(stageOffset('low', 416, RES)).toBe(124);
    expect(stageOffset('default', 416, RES)).toBe(0);
  });

  it('shows the scheme\'s up arrow while low and its down arrow while up (setUpDownImages)', () => {
    expect(toggleImageRoles('low')).toEqual({ on: 'toggleUpOn', hover: 'toggleUpIn', pushed: 'toggleUpPushed' });
    expect(toggleImageRoles('default')).toEqual({ on: 'toggleDownOn', hover: 'toggleDownIn', pushed: 'toggleDownPushed' });
  });
});

describe('outlines', () => {
  it('W3DCommandBarGridDraw draws a border and four lines at a third and two thirds (the 1.8x selection window, 254 x 196)', () => {
    const g = commandBarGrid({ width: 254, height: 196 });
    expect(g.border).toBe(true);
    // 196 * 0.33 = 64.68 -> 64, 196 * 0.66 = 129.36 -> 129; 254 * 0.33 = 83.82 -> 83, 254 * 0.66 = 167.64 -> 167
    expect(g.lines).toEqual([
      { x: 0, y: 64, width: 254, height: 1 }, { x: 0, y: 129, width: 254, height: 1 },
      { x: 83, y: 0, width: 1, height: 196 }, { x: 167, y: 0, width: 1, height: 196 },
    ]);
  });

  it('the windows EA never draws keep their .wnd colours off the screen (OnTopDraw is W3DCommandBarTopDraw, CenterBackground W3DNoDraw)', () => {
    for (const role of ['onTopDraw', 'centerBackground', 'beacon', 'commandWindow', 'underConstruction', 'oclTimer']) expect(NO_DRAW_ROLES.has(role), role).toBe(true);
    for (const role of ['radar', 'power', 'portrait', 'money']) expect(NO_DRAW_ROLES.has(role), role).toBe(false);
  });
});

describe('escapeAction (MSG_META_OPTIONS -> ToggleQuitMenu)', () => {
  const at = (p: Partial<EscapeContext>): EscapeContext => ({ inGame: true, ending: false, overlay: null, modeActive: false, ...p });

  it('opens the quit menu over a running game, and closes it again', () => {
    expect(escapeAction(at({}))).toBe('openQuit');
    expect(escapeAction(at({ overlay: 'quit' }))).toBe('closeQuit');
  });

  it('backs out of the options menu instead of toggling the quit menu (QuitMenu.cpp:304-312)', () => {
    expect(escapeAction(at({ overlay: 'options' }))).toBe('closeOptions');
    expect(escapeAction(at({ overlay: 'saveLoad', modeActive: true }))).toBe('closeSaveLoad'); // the save/load window's Back, before an armed mode
  });

  it('an armed placement, aim or guard click is cancelled first and the menu stays shut', () => {
    expect(escapeAction(at({ modeActive: true }))).toBe('cancelMode');
    // with the menu up the mode does not matter: the menu closes
    expect(escapeAction(at({ modeActive: true, overlay: 'quit' }))).toBe('closeQuit');
  });

  it('does nothing in the shell or while the game is ending', () => {
    expect(escapeAction(at({ inGame: false }))).toBe('none');
    expect(escapeAction(at({ ending: true }))).toBe('none');
  });
});
