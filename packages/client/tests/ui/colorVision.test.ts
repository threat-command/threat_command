// Colour vision (2050 review step 6, K7): the safe player colours and the relation colours stay apart under simulated deuteranopia, protanopia and tritanopia. The measure is
// checked against published values first, so a broken ΔE2000 or simulation cannot pass the palette test by accident.
import { describe, expect, it } from 'vitest';
import {
  NEUTRAL_COLOR, RELATION_COLORS, SAFE_MIN_DELTA_E, SAFE_PLAYER_COLORS, VISIONS, closestPair, deltaE2000, labOfLinear, paletteIdOf, playerPalette, simulate,
} from '../../src/ui/colorVision';
import { PLAYER_COLORS } from '../../src/ui/skirmishSetup';

describe('the measure', () => {
  it('CIEDE2000 matches Sharma, Wu and Dalal\'s published test pairs', () => {
    // pairs 1, 7, 17 and 25 of the 2005 paper's table
    expect(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 4);
    expect(deltaE2000([50, 0, 0], [50, -1, 2])).toBeCloseTo(2.3669, 4);
    expect(deltaE2000([50, 2.5, 0], [73, 25, -18])).toBeCloseTo(27.1492, 4);
    expect(deltaE2000([60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387])).toBeCloseTo(1.2644, 4);
  });

  it('sRGB white is L* 100 and stays white under every simulation; red and green fall together under deuteranopia', () => {
    for (const v of VISIONS) {
      const [l, a, b] = labOfLinear(simulate('#ffffff', v));
      expect(l, v).toBeCloseTo(100, 0);
      expect(Math.hypot(a, b), v).toBeLessThan(1.5);
    }
    const seen = (hex: string, v: 'normal' | 'deuteranopia'): [number, number, number] => labOfLinear(simulate(hex, v));
    expect(deltaE2000(seen('#d62728', 'normal'), seen('#2ca02c', 'normal'))).toBeGreaterThan(60);
    expect(deltaE2000(seen('#d62728', 'deuteranopia'), seen('#2ca02c', 'deuteranopia'))).toBeLessThan(25);
  });

  it('the standard colours are not safe: Blue and Purple nearly meet under deuteranopia', () => {
    const worst = closestPair(PLAYER_COLORS.map((c) => c.hex), 'deuteranopia');
    expect(worst.deltaE).toBeLessThan(3);
    expect([worst.a, worst.b].sort()).toEqual(['#2f6de0', '#8a45c8']);
  });
});

describe('the colour-vision-safe player colours', () => {
  it(`keep every two of the eight (and the neutral grey) at least ΔE2000 ${SAFE_MIN_DELTA_E} apart, with any of the three deficiencies or none`, () => {
    const set = [...SAFE_PLAYER_COLORS.map((c) => c.hex), NEUTRAL_COLOR];
    expect(set).toHaveLength(9);
    for (const v of VISIONS) {
      const worst = closestPair(set, v);
      expect(worst.deltaE, `${v}: ${worst.a} / ${worst.b}`).toBeGreaterThanOrEqual(SAFE_MIN_DELTA_E);
    }
  });

  it('the bar is 15, and the closest pairs sit just above it', () => {
    expect(SAFE_MIN_DELTA_E).toBe(15);
    const hexes = [...SAFE_PLAYER_COLORS.map((c) => c.hex), NEUTRAL_COLOR];
    expect(closestPair(hexes, 'deuteranopia').deltaE).toBeCloseTo(15.5, 0);
    expect(closestPair(hexes, 'protanopia').deltaE).toBeCloseTo(15.5, 0);
    expect(closestPair(hexes, 'tritanopia').deltaE).toBeCloseTo(15.5, 0);
    expect(closestPair(hexes, 'normal').deltaE).toBeCloseTo(21.5, 0);
  });

  it('are slot for slot with the standard colours: same count, same names, so a slot keeps its colour', () => {
    expect(SAFE_PLAYER_COLORS.map((c) => c.name)).toEqual(['Gold', 'Red', 'Blue', 'Green', 'Orange', 'Cyan', 'Purple', 'Pink']);
    expect(SAFE_PLAYER_COLORS.map((c) => c.name)).toEqual(PLAYER_COLORS.map((c) => c.name));
    expect(playerPalette('safe')).toBe(SAFE_PLAYER_COLORS);
    expect(playerPalette('standard')).toBe(PLAYER_COLORS);
    expect(paletteIdOf('safe')).toBe('safe');
    expect(paletteIdOf('bogus')).toBe('standard');
    expect(paletteIdOf(null)).toBe('standard');
  });
});

describe('the relation colours', () => {
  it(`keep you, allies, enemies and neutral at least ΔE2000 ${SAFE_MIN_DELTA_E} apart with any of the three deficiencies or none`, () => {
    expect(RELATION_COLORS).toEqual({ own: '#4da3ff', ally: '#f5d53a', enemy: '#e8402c', neutral: '#9aa49a' });
    for (const v of VISIONS) {
      const worst = closestPair(Object.values(RELATION_COLORS), v);
      expect(worst.deltaE, `${v}: ${worst.a} / ${worst.b}`).toBeGreaterThanOrEqual(SAFE_MIN_DELTA_E);
    }
  });
});
