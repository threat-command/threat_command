// WP-D: picking a side's control bar scheme and its layer order (ControlBarScheme.cpp:766-834, :1102-1161).
import { describe, expect, it } from 'vitest';
import { schemeButton, schemeButtonImage, schemeColor, schemeFor, schemeImage, schemeLayers, schemeRect, schemeSideOf } from '../../../src/ui/wnd/scheme';
import { schemes } from '../../fixtures/lookD';

describe('schemeFor', () => {
  it('takes the side case-insensitively and the largest creation resolution of it', () => {
    expect(schemeFor(schemes(), 'America')?.id).toBe('America8x6');
    expect(schemeFor(schemes(), 'china')?.id).toBe('China8x6');
    expect(schemeFor(schemes(), 'GLA')?.id).toBe('GLA8x6');
  });
  it('falls back to Default for a side with no scheme, and an empty side is Observer', () => {
    expect(schemeFor(schemes(), 'AmericaLaserGeneral')?.id).toBe('Default');
    expect(schemeFor({ schema: 'gen.ui-schemes/0', schemes: [] }, '')).toBeNull();
  });
});

describe('schemeSideOf', () => {
  it('is the faction name less Faction', () => {
    expect(schemeSideOf('zh.FactionAmericaAirForceGeneral')).toBe('AmericaAirForceGeneral');
    expect(schemeSideOf('zh.FactionGLA')).toBe('GLA');
    expect(schemeSideOf(null)).toBe('Observer');
    expect(schemeSideOf('fx.AiUsa')).toBe('AiUsa');
  });
});

describe('scheme parts', () => {
  it('draws the background deepest first (5, 4, 3) and the foreground over it (2, 1, 0)', () => {
    const l = schemeLayers(schemeFor(schemes(), 'America') as NonNullable<ReturnType<typeof schemeFor>>);
    expect(l.background.map((p) => p.image)).toEqual(['SAUnder', 'SABase']);
    expect(l.foreground.map((p) => p.image)).toEqual(['SATop', 'SAGlass']);
    expect(l.background[1]).toEqual({ image: 'SABase', x: 0, y: 408, width: 800, height: 191, layer: 4 });
  });

  it('reads images, colours, rectangles and button states', () => {
    const s = schemeFor(schemes(), 'America');
    expect(schemeImage(s, 'rightHud')).toBe('SALogo');
    expect(schemeColor(s, 'buttonBorderBuild')).toEqual([67, 108, 190, 255]);
    expect(schemeRect(s, 'money')).toEqual([362, 440, 78, 18]);
    const b = schemeButton(s, 'options');
    expect(schemeButtonImage(b, { enabled: true, hover: false, pushed: false })).toBe('SAOptions');
    expect(schemeButtonImage(b, { enabled: true, hover: true, pushed: false })).toBe('SAOptionsH');
    expect(schemeButtonImage(b, { enabled: true, hover: true, pushed: true })).toBe('SAOptionsP');
    // no disabled image: the enabled one stands in
    expect(schemeButtonImage(b, { enabled: false, hover: false, pushed: false })).toBe('SAOptions');
    expect(schemeButton(s, 'beacon')).toBeNull();
  });
});
