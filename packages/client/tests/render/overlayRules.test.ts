// Presentation rules of the unit layer (Milestone 6 plan 7.4 item 6).
import { describe, expect, it } from 'vitest';
import type { BarFacts } from '../../src/render/overlayRules';
import { RALLY_FLAG, barThickness, ringThickness, RING_ALPHA, rulesRingDiameter, rulesRingRect, bleedTransparentColors, veteranIconScale, barFillOffset, MARKER_MS, MUZZLE_FLASH_MS, bankOf, chevronCount, flashOn, healthBarColors, healthBarWidth, isProjectileKinds, markerPhase, showHealthBar, showHeatBar, showMeshMark, meshMarkPlace, MESH_MARK_PX, showSelectionRing, worldPerPixel, HEAT_BAR_DROP_PX, BAR_OUTER_PX } from '../../src/render/overlayRules';

const f = (o: Partial<BarFacts> = {}): BarFacts => ({ selected: false, hovered: false, own: false, health: 1, ghost: false, dead: false, projectile: false, ...o });

describe('showHealthBar (EA ShowObjectHealth)', () => {
  it('nobody gets one by default: an untouched object, own or enemy, has no bar', () => {
    expect(showHealthBar(f())).toBe(false);
    expect(showHealthBar(f({ own: true }))).toBe(false);
  });

  it('selected and hovered objects have one, whoever owns them', () => {
    expect(showHealthBar(f({ selected: true }))).toBe(true);
    expect(showHealthBar(f({ hovered: true }))).toBe(true);
  });

  it('a hurt own object has one; a hurt enemy does not until it is hovered', () => {
    expect(showHealthBar(f({ own: true, health: 0.6 }))).toBe(true);
    expect(showHealthBar(f({ own: false, health: 0.2 }))).toBe(false);
    expect(showHealthBar(f({ own: true, health: 1 }))).toBe(false);
  });

  it('projectiles, ghosts and the dead never have one', () => {
    expect(showHealthBar(f({ selected: true, projectile: true }))).toBe(false);
    expect(showHealthBar(f({ hovered: true, ghost: true }))).toBe(false);
    expect(showHealthBar(f({ own: true, health: 0.1, dead: true }))).toBe(false);
  });
});

describe('showSelectionRing', () => {
  it('only a selected, live, real object', () => {
    expect(showSelectionRing({ rings: true, selected: true, ghost: false, projectile: false, dead: false })).toBe(true);
    expect(showSelectionRing({ rings: true, selected: false, ghost: false, projectile: false, dead: false })).toBe(false);
    expect(showSelectionRing({ rings: true, selected: true, ghost: true, projectile: false, dead: false })).toBe(false);
    expect(showSelectionRing({ rings: true, selected: true, ghost: false, projectile: true, dead: false })).toBe(false);
    expect(showSelectionRing({ rings: true, selected: true, ghost: false, projectile: false, dead: true })).toBe(false);
  });

  it('Zero Hour draws no ring or footprint box round a selected object: the health bar alone marks a selection, as EA does', () => {
    expect(showSelectionRing({ rings: false, selected: true, ghost: false, projectile: false, dead: false })).toBe(false);
    // the bar still shows for the selected and the hovered (the sign of selection), and a hover draws no ring either
    expect(showHealthBar({ selected: true, hovered: false, own: true, health: 1, ghost: false, dead: false, projectile: false })).toBe(true);
    expect(showHealthBar({ selected: false, hovered: true, own: false, health: 1, ghost: false, dead: false, projectile: false })).toBe(true);
    expect(showSelectionRing({ rings: false, selected: false, ghost: false, projectile: false, dead: false })).toBe(false);
  });
});

describe('the rally flag', () => {
  it('stands under a soldier\'s height (about 23 units) and is no taller than a few units wider than its pole: it was a 38 unit pole with a 20 x 12 cloth', () => {
    expect(RALLY_FLAG.poleHeight).toBeLessThanOrEqual(20);
    expect(RALLY_FLAG.clothWidth).toBeLessThanOrEqual(12);
    expect(RALLY_FLAG.clothHeight).toBeLessThan(RALLY_FLAG.poleHeight / 2);
  });
});

describe('chevrons, flashes, projectiles', () => {
  it('veteran one chevron, elite two, heroic three, regular none', () => {
    expect(['regular', 'veteran', 'elite', 'heroic'].map(chevronCount)).toEqual([0, 1, 2, 3]);
    expect(chevronCount('hero')).toBe(0);
  });

  it('a muzzle flash is on for 60 ms after the shot and not before it', () => {
    expect(MUZZLE_FLASH_MS).toBe(60);
    expect(flashOn(undefined, 100)).toBe(false);
    expect(flashOn(1000, 1000)).toBe(true);
    expect(flashOn(1000, 1059)).toBe(true);
    expect(flashOn(1000, 1060)).toBe(false);
    expect(flashOn(1000, 999)).toBe(false);
  });

  it('projectile kinds', () => {
    expect(isProjectileKinds(['projectile'])).toBe(true);
    expect(isProjectileKinds(['smallMissile'])).toBe(true);
    expect(isProjectileKinds(['vehicle'])).toBe(false);
  });
});

describe('bankOf', () => {
  it('rolls into the turn: positive yaw change one way, negative the other, limited to 35 degrees', () => {
    expect(bankOf(0, 0, 0, 1).roll).toBe(0);
    expect(bankOf(0, 0.02, 0, 1).roll).toBeCloseTo(0.28, 9);
    expect(bankOf(0.02, 0, 0, 1).roll).toBeCloseTo(-0.28, 9);
    expect(bankOf(0, 0.5, 0, 1).roll).toBeCloseTo((35 * Math.PI) / 180, 9);
    expect(bankOf(0.5, 0, 0, 1).roll).toBeCloseTo(-(35 * Math.PI) / 180, 9);
  });

  it('takes the short way round across plus and minus pi', () => {
    expect(bankOf(3.13, -3.13, 0, 1).roll).toBeGreaterThan(0);
    expect(bankOf(-3.13, 3.13, 0, 1).roll).toBeLessThan(0);
  });

  it('pitches up in a climb, down in a dive, and not at all when it hardly moves', () => {
    expect(bankOf(0, 0, 1, 2).pitch).toBeCloseTo(Math.atan2(1, 2), 9);
    expect(bankOf(0, 0, -1, 2).pitch).toBeLessThan(0);
    expect(bankOf(0, 0, 5, 0.001).pitch).toBe(0);
    expect(bankOf(0, 0, 100, 1).pitch).toBe(0.5);
  });
});

describe('healthBarColors (EA Drawable::drawHealthBar)', () => {
  const plain = { damaged: false, reallyDamaged: false, building: false };
  it('is green at full health, yellow at half, red at none (damaged body, so no green/red averaging)', () => {
    const hurt = { ...plain, damaged: true };
    expect(healthBarColors(1, hurt).fill).toEqual([0, 1, 0]);
    expect(healthBarColors(0.5, hurt).fill).toEqual([1, 1, 0]);
    expect(healthBarColors(0, hurt).fill).toEqual([1, 0, 0]);
  });
  it('an undamaged body averages with green, a really damaged one with red', () => {
    expect(healthBarColors(0.5, plain).fill).toEqual([0.5, 1, 0]);
    expect(healthBarColors(0.5, { ...plain, reallyDamaged: true }).fill).toEqual([1, 0.5, 0]);
  });
  it('the outline is half the colour, and a structure under construction is blue to cyan', () => {
    expect(healthBarColors(0.5, { ...plain, damaged: true }).outline).toEqual([0.5, 0.5, 0]);
    expect(healthBarColors(1, { ...plain, building: true })).toEqual({ fill: [0, 1, 1], outline: [0, 0.5, 0.5] });
    expect(healthBarColors(0, { ...plain, building: true }).fill).toEqual([0, 0, 1]);
  });
  it('never blue outside construction, and a ratio outside 0..1 is clamped', () => {
    for (const r of [0, 0.2, 0.5, 0.8, 1]) expect(healthBarColors(r, plain).fill[2]).toBe(0);
    expect(healthBarColors(2, { ...plain, damaged: true }).fill).toEqual([0, 1, 0]);
  });
  it('a partial fill is centred left of the bar so that its left edge stays put', () => {
    expect(barFillOffset(24, 1)).toBe(0);
    expect(barFillOffset(24, 0.5)).toBe(-6);
    expect(barFillOffset(24, 0.25)).toBe(-9);
    expect(barFillOffset(24, -3)).toBeCloseTo(-12 * 0.999, 6);
  });
  it('a bar is wider over a big structure than over a unit, within limits', () => {
    expect(healthBarWidth(5)).toBe(24);
    expect(healthBarWidth(40)).toBe(60);
    expect(healthBarWidth(500)).toBe(90);
  });
});

describe('click markers and the veterancy icon size', () => {
  it('a move hint lasts 40 frames of 30 a second and is gone after that', () => {
    expect(MARKER_MS.move).toBe(1333);
    expect(markerPhase('move', 0)).not.toBeNull();
    expect(markerPhase('move', 1332)).not.toBeNull();
    expect(markerPhase('move', 1333)).toBeNull();
    expect(markerPhase('attack', 700)).toBeNull();
    expect(markerPhase('move', -1)).toBeNull();
  });
  it('a marker lands large, settles to full size, holds opaque, then fades out', () => {
    expect(markerPhase('move', 0)!.scale).toBeGreaterThan(1.5);
    expect(markerPhase('move', 400)!.scale).toBe(1);
    expect(markerPhase('move', 400)!.alpha).toBe(1);
    expect(markerPhase('move', 1300)!.alpha).toBeLessThan(0.2);
  });
  it('an attack flash pulses (its opacity moves) but stays visible', () => {
    const a = [0, 100, 200, 300, 400, 500, 600].map((t) => markerPhase('attack', t)!.alpha);
    expect(Math.min(...a)).toBeGreaterThan(0.3);
    expect(Math.max(...a) - Math.min(...a)).toBeGreaterThan(0.3);
  });
  it('worldPerPixel grows with distance and shrinks with render height, so an icon sized in pixels stays the same size on screen', () => {
    expect(worldPerPixel(1000, Math.PI / 2, 1000)).toBeCloseTo(2, 6);
    expect(worldPerPixel(2000, Math.PI / 2, 1000)).toBeCloseTo(4, 6);
    expect(worldPerPixel(1000, Math.PI / 2, 2000)).toBeCloseTo(1, 6);
    expect(worldPerPixel(0, 1, 100)).toBe(1);
  });
});

describe('veteran icon drawing', () => {
  it('is one screen pixel per image pixel at the 600-line UI of the original, in whole steps above it, never below one', () => {
    expect([300, 600, 899, 900, 1200, 1500, 2400].map(veteranIconScale)).toEqual([1, 1, 1, 2, 2, 3, 4]);
    expect(veteranIconScale(0)).toBe(1);
  });

  it('bleeds the colour of opaque neighbours into transparent pixels, keeping alpha 0 and leaving opaque pixels alone', () => {
    // 3 x 1: opaque yellow, transparent black (what a canvas returns), opaque black outline
    const px = new Uint8Array([249, 244, 0, 255, 0, 0, 0, 0, 0, 0, 0, 255]);
    bleedTransparentColors(px, 3, 1);
    // the middle pixel: mean of yellow (249,244,0) and black (0,0,0), equal alpha
    expect([...px.slice(4, 8)]).toEqual([125, 122, 0, 0]);
    expect([...px.slice(0, 4)]).toEqual([249, 244, 0, 255]);
    expect([...px.slice(8, 12)]).toEqual([0, 0, 0, 255]);
  });

  it('a transparent pixel with no opaque neighbour stays as it was', () => {
    const px = new Uint8Array(4 * 4); // 2 x 2 all transparent black
    bleedTransparentColors(px, 2, 2);
    expect([...px]).toEqual(new Array(16).fill(0));
  });

  it('one opaque pixel colours all eight transparent pixels around it (the fringe of an icon edge)', () => {
    const w = 3, h = 3;
    const px = new Uint8Array(w * h * 4);
    px.set([249, 244, 0, 255], (1 * w + 1) * 4); // centre yellow, the eight around it transparent black
    bleedTransparentColors(px, w, h);
    for (let i = 0; i < w * h; i++) {
      if (i === 4) continue;
      expect([px[i * 4], px[i * 4 + 1], px[i * 4 + 2], px[i * 4 + 3]]).toEqual([249, 244, 0, 0]);
    }
  });
});

describe('thin health bars and rings (solar.io, 2026-10-23)', () => {
  it('TB1: a bar is EA`s 3 pixel box with a 1 pixel fill, in CSS pixels scaled by the world size of a pixel', () => {
    expect(barThickness(1)).toEqual({ outer: 3, inner: 1 });
    expect(barThickness(2.5)).toEqual({ outer: 7.5, inner: 2.5 });
    expect(barThickness(0.5)).toEqual({ outer: 1.5, inner: 0.5 });
  });

  it('TB2: a ring line is 2 CSS pixels and 70% opaque', () => {
    expect(ringThickness(1)).toBe(2);
    expect(ringThickness(4)).toBe(8);
    expect(RING_ALPHA).toBe(0.7);
  });

  it('TB3: a rules-geometry ring stands 20% outside the footprint (it was 2.6 x the radius); a box gets a rectangle of its own sides', () => {
    expect(rulesRingDiameter(60, 60)).toBeCloseTo(144, 6);
    expect(rulesRingDiameter(4, 4, 2)).toBe(28); // never under 14 screen pixels
    const r = rulesRingRect(60, 20);
    expect(r.w).toBeCloseTo(144, 6);
    expect(r.d).toBeCloseTo(48, 6);
    expect(rulesRingRect(4, 2, 2)).toEqual({ w: 28, d: 28 });
  });
});

describe('showHeatBar (Kiln heat, docs/components/heat.md)', () => {
  const h = (o: Partial<Parameters<typeof showHeatBar>[0]> = {}): boolean => showHeatBar({ healthBar: true, own: true, heat: { fill: 0.5, over: false }, ghost: false, dead: false, ...o });

  it('rides under the health bar: shown with it while there is heat, and not for a cold unit or one with no heat at all', () => {
    expect(h()).toBe(true);
    expect(h({ healthBar: false })).toBe(false);
    expect(h({ heat: { fill: 0, over: false } })).toBe(false);
    expect(h({ heat: undefined })).toBe(false);
  });

  it('an overheated own unit shows it even with no health bar up, since it is burning; an enemy one only with its bar', () => {
    expect(h({ healthBar: false, heat: { fill: 0.9, over: true } })).toBe(true);
    expect(h({ healthBar: false, own: false, heat: { fill: 0.9, over: true } })).toBe(false);
    expect(h({ own: false, heat: { fill: 0.9, over: true } })).toBe(true);
  });

  it('never on a fogged picture or a dead unit', () => {
    expect(h({ ghost: true })).toBe(false);
    expect(h({ dead: true, heat: { fill: 1, over: true } })).toBe(false);
  });

  it('sits one pixel clear under the health bar', () => expect(HEAT_BAR_DROP_PX).toBe(BAR_OUTER_PX + 1));
});

describe('the Mesh mark (Argent, docs/components/mesh.md)', () => {
  const m = (o: Partial<Parameters<typeof showMeshMark>[0]> = {}) => showMeshMark({ healthBar: true, inMesh: true, ghost: false, dead: false, ...o });

  it('rides the health bar: a unit inside the Mesh wears it while its bar shows, and not otherwise', () => {
    expect(m()).toBe(true);
    expect(m({ healthBar: false })).toBe(false);
    expect(m({ inMesh: false })).toBe(false);
  });

  it('never on a ghost or the dead', () => {
    expect(m({ ghost: true })).toBe(false);
    expect(m({ dead: true })).toBe(false);
  });

  it('stands on the left end of the bar: its left tip at the back plane\'s left end, one pixel above the bar\'s top', () => {
    // a 40-unit back plane at 0.5 world units per CSS pixel: the 8-pixel diamond is 4 units across
    const p = meshMarkPlace(40, 0.5);
    expect(MESH_MARK_PX).toBe(8);
    expect(p.along).toBeCloseTo(-20 + 2, 9);
    expect(p.up).toBeCloseTo((1.5 + 1 + 4) * 0.5, 9);
    // zoomed far out, on a bar narrower than the diamond, it is centred on the bar rather than hanging past its right end
    expect(meshMarkPlace(2, 1).along).toBe(0);
  });
});
