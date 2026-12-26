// WP-D: `layoutFor` (decision L-S4) and the font growth. Expected boxes are worked out by hand from the rule (uniform scale min(w/800, h/600), bottom-centre or centred, edges
// rounded), never from the function under test; mutation D-1 (the scale uses the width only) fails the `fit` vectors.
import { describe, expect, it } from 'vitest';
import { BOTTOM_CENTER, BOTTOM_RIGHT, CENTERED, boxOf, fontGrowth, layoutFor, layoutTransform, shellScaleMode } from '../../../src/ui/wnd/layout';
import type { UiLayoutV0 } from '@threat-command/packs';
import { rolesOf } from '../../../src/ui/wnd/roles';
import { fullControlBar, mainMenu } from '../../fixtures/lookD';

const boxOfRole = (layout: ReturnType<typeof fullControlBar>, role: string, screen: { width: number; height: number }, mode: 'fit' | 'stretch', anchor = BOTTOM_CENTER) => {
  const i = rolesOf(layout).get(role);
  if (i === undefined) throw new Error(role);
  return layoutFor(layout, screen, mode, anchor)[i];
};

describe('layoutFor fit (L-S4: uniform scale, bar bottom-centre)', () => {
  const bar = fullControlBar();

  it('scales uniformly at 1920 x 1080 and centres the 1440 px wide frame', () => {
    // commandButton[0] at [210, 494, 50, 44]: scale 1.8, x offset (1920 - 1440) / 2 = 240, y offset 0
    expect(boxOfRole(bar, 'commandButton[0]', { width: 1920, height: 1080 }, 'fit')).toEqual({ x: 618, y: 889, width: 90, height: 79 });
    // the radar at [8, 444, 166, 150]
    expect(boxOfRole(bar, 'radar', { width: 1920, height: 1080 }, 'fit')).toEqual({ x: 254, y: 799, width: 299, height: 270 });
  });

  it('holds at 2560 x 1440 and 3840 x 2160', () => {
    expect(boxOfRole(bar, 'commandButton[0]', { width: 2560, height: 1440 }, 'fit')).toEqual({ x: 824, y: 1186, width: 120, height: 105 });
    expect(boxOfRole(bar, 'commandButton[0]', { width: 3840, height: 2160 }, 'fit')).toEqual({ x: 1236, y: 1778, width: 180, height: 159 });
  });

  it('anchors the bar to the bottom of a tall screen and centres the shell', () => {
    // 800 x 1000: scale 1, the bar's frame starts 400 px down; centred it starts 200 px down
    expect(boxOfRole(bar, 'money', { width: 800, height: 1000 }, 'fit')).toEqual({ x: 360, y: 838, width: 80, height: 18 });
    expect(boxOfRole(bar, 'money', { width: 800, height: 1000 }, 'fit', CENTERED)).toEqual({ x: 360, y: 638, width: 80, height: 18 });
    // the main menu's Skirmish button at [540, 276, 208, 36], centred at 1920 x 1080
    const mm = mainMenu();
    const i = rolesOf(mm).get('menu.skirmish') as number;
    expect(layoutFor(mm, { width: 1920, height: 1080 }, 'fit')[i]).toEqual({ x: 1212, y: 497, width: 374, height: 65 });
  });

  it('puts a right-anchored layout against the right edge', () => {
    expect(layoutTransform([800, 600], { width: 1920, height: 1080 }, 'fit', BOTTOM_RIGHT)).toEqual({ sx: 1.8, sy: 1.8, ox: 480, oy: 0 });
  });

  it('neighbouring windows share their edges after rounding', () => {
    const t = layoutTransform([800, 600], { width: 1366, height: 768 }, 'fit', BOTTOM_CENTER);
    const a = boxOf([100, 100, 33, 10], t);
    const b = boxOf([133, 100, 33, 10], t);
    expect(a.x + a.width).toBe(b.x);
  });
});

describe('layoutFor stretch (EA literal)', () => {
  it('stretches x and y independently with no offset', () => {
    expect(boxOfRole(fullControlBar(), 'commandButton[0]', { width: 1920, height: 1080 }, 'stretch')).toEqual({ x: 504, y: 889, width: 120, height: 79 });
    expect(layoutTransform([800, 600], { width: 3840, height: 2160 }, 'stretch')).toEqual({ sx: 4.8, sy: 3.6, ox: 0, oy: 0 });
  });
});

describe('fontGrowth (GlobalLanguage::adjustFontSize)', () => {
  it('grows by 0.7 of the scale growth, clamped to 1..2', () => {
    expect(fontGrowth({ sx: 1.8, sy: 1.8, ox: 0, oy: 0 }, 0.7)).toBeCloseTo(1.56, 10);
    expect(fontGrowth({ sx: 1, sy: 1, ox: 0, oy: 0 }, 0.7)).toBe(1);
    expect(fontGrowth({ sx: 0.8, sy: 0.8, ox: 0, oy: 0 }, 0.7)).toBe(1);
    expect(fontGrowth({ sx: 4.8, sy: 3.6, ox: 0, oy: 0 }, 0.7)).toBe(2);
  });
});

describe('shell scale (EA GameWindowManagerScript.cpp:533-538)', () => {
  const layout = { creationRes: [800, 600], windows: [{ rect: [0, 0, 800, 600] }, { rect: [100, 50, 200, 100] }] } as unknown as UiLayoutV0;
  it('stretches an 800 x 600 shell over a 2274 x 1299 window, whatever the host asks', () => {
    for (const hostScale of ['fit', 'stretch'] as const) {
      expect(layoutFor(layout, { width: 2274, height: 1299 }, shellScaleMode(hostScale), CENTERED)).toEqual([
        { x: 0, y: 0, width: 2274, height: 1299 },
        { x: 284, y: 108, width: 569, height: 217 },
      ]);
    }
  });
  it('stays 1:1 at 800 x 600 and fills a 16:10 and a 4:3 window edge to edge', () => {
    expect(layoutFor(layout, { width: 800, height: 600 }, shellScaleMode('fit'))[1]).toEqual({ x: 100, y: 50, width: 200, height: 100 });
    expect(layoutFor(layout, { width: 1920, height: 1200 }, shellScaleMode('fit'))[0]).toEqual({ x: 0, y: 0, width: 1920, height: 1200 });
    expect(layoutFor(layout, { width: 1024, height: 768 }, shellScaleMode('fit'))[0]).toEqual({ x: 0, y: 0, width: 1024, height: 768 });
  });
});
