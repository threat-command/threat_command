// Small presentation rules of the unit layer (Milestone 6 plan 7.4 item 6), pure so they are tested: who gets a health bar, how many veterancy chevrons,
// how far an aircraft banks, how long a muzzle flash lasts, and what a projectile or ghost is allowed to carry.

export interface BarFacts {
  selected: boolean;
  hovered: boolean;
  /** Owned by the viewer (or an ally). */
  own: boolean;
  /** 0..1. */
  health: number;
  ghost: boolean;
  dead: boolean;
  projectile: boolean;
}

/**
 * EA's `ShowObjectHealth`: a health bar shows for selected and hovered objects, and for the viewer's own objects that are hurt. Projectiles, ghosts (frozen
 * pictures) and the dead never get one.
 */
export function showHealthBar(f: BarFacts): boolean {
  if (f.projectile || f.ghost || f.dead) return false;
  return f.selected || f.hovered || (f.own && f.health < 0.999);
}

/**
 * Kiln's heat bar (docs/plans/2050-faction-identity.md 4.2): a second thin line under the health bar, for an object that carries heat and has some. It shows wherever the health bar
 * shows, and on the viewer's own object whenever it is overheated, health bar or not, since it is burning itself and the units next to it. A cold unit draws no second line.
 */
export function showHeatBar(f: { healthBar: boolean; own: boolean; heat: { fill: number; over: boolean } | undefined; ghost: boolean; dead: boolean }): boolean {
  if (f.heat === undefined || f.ghost || f.dead) return false;
  if (f.own && f.heat.over) return true;
  return f.healthBar && (f.heat.fill > 0 || f.heat.over);
}

/**
 * Argent's Mesh mark (docs/components/mesh.md): a small cyan diamond standing on the left end of the health bar of the viewer's own unit that has the Mesh's range bonus. It rides
 * the health bar, so it shows exactly where the bar does (selected, hovered, hurt) and an idle army in the base is not covered in diamonds.
 */
export function showMeshMark(f: { healthBar: boolean; inMesh: boolean; ghost: boolean; dead: boolean }): boolean {
  return f.healthBar && f.inMesh && !f.ghost && !f.dead;
}

/** The Mesh mark's size on screen, CSS pixels (both diagonals of the diamond), and the gap between it and the top of the health bar. */
export const MESH_MARK_PX = 8;
export const MESH_MARK_GAP_PX = 1;

/**
 * Where the Mesh mark's centre sits from the health bar's centre, in world units: `along` the camera's right (negative: towards the bar's left end) and `up`. The diamond's left
 * tip lines up with the left end of the bar's back plane (`outerWidth` wide), so it never reaches past the bar into a neighbour's in a packed row, and it stands one pixel above the bar.
 */
export function meshMarkPlace(outerWidth: number, wppCss: number): { along: number; up: number } {
  const half = (MESH_MARK_PX / 2) * wppCss;
  return { along: Math.min(0, -outerWidth / 2 + half), up: (BAR_OUTER_PX / 2 + MESH_MARK_GAP_PX) * wppCss + half };
}

export interface BarColors {
  /** 0..1 channels of the filled part and of the outline. */
  fill: [number, number, number];
  outline: [number, number, number];
}

/**
 * The colour of a health bar, as EA's `Drawable::drawHealthBar` computes it (`Drawable.cpp:3895-3935`): green at full health, through yellow at half, to red at
 * none; averaged with red for a really damaged body and with green for an undamaged one; blue to cyan while under construction or disabled. The outline is half
 * of the fill (the blue pair uses 0.5 of the green channel). Never blue otherwise.
 */
export function healthBarColors(ratio: number, f: { damaged: boolean; reallyDamaged: boolean; building: boolean }): BarColors {
  const r = Math.max(0, Math.min(1, ratio));
  if (f.building) return { fill: [0, r, 1], outline: [0, r * 0.5, 0.5] };
  let red: number;
  let green: number;
  if (r >= 0.5) { red = 1 - (r - 0.5) / 0.5; green = 1; } else { red = 1; green = 1 - (0.5 - r) / 0.5; }
  const outline: [number, number, number] = [red * 0.5, green * 0.5, 0];
  if (f.reallyDamaged) { red = (1 + red) * 0.5; green *= 0.5; } else if (!f.damaged) { green = (1 + green) * 0.5; red *= 0.5; }
  return { fill: [red, green, 0], outline };
}

/** How far left of the bar's centre (along the screen's right vector, world units) a fill of `ratio` is centred so its left edge stays on the bar's left edge. */
export function barFillOffset(width: number, ratio: number): number {
  return (width / 2) * (Math.max(0.001, Math.min(1, ratio)) - 1);
}

/** World width of a health bar: wide enough to read over a structure, never smaller than a small unit's. */
export function healthBarWidth(radius: number): number {
  return Math.max(24, Math.min(90, radius * 1.5));
}

/**
 * EA sizes a health bar from the geometry (`Object::getHealthBoxDimensions`, `Object.cpp:3434-3437`: twice the major plus minor radius, 20..150, as a width in screen pixels), which
 * Zero Hour's soldiers and vehicles fill. The 2050 ruleset's radii are footprints that do not match the drawn figure (a Wraith's is seven times its width), so for art with a model
 * the bar and ring follow what is drawn: a bar 1.2 x the model's widest horizontal extent, a ring 1.15 x it. A bar is never narrower than `MODEL_BAR_MIN` world units nor wider than
 * `MODEL_BAR_MAX`, and never narrower than `MODEL_BAR_MIN_PX` screen pixels, so an infantry bar stays readable when zoomed out.
 */
export const MODEL_BAR_MIN = 10;
export const MODEL_BAR_MAX = 90;
export const MODEL_BAR_MIN_PX = 14;
export const MODEL_BAR_HEIGHT = 3;
export const MODEL_RING_MIN_PX = 14;
export const MODEL_RING_FIT = 1.15;
export const MODEL_BAR_FIT = 1.2;

/** World width of a health bar over a drawn model `modelWidth` wide, at `wpp` world units per screen pixel (0 for no screen minimum). */
export function modelBarWidth(modelWidth: number, wpp = 0): number {
  const fit = Math.max(MODEL_BAR_MIN, Math.min(MODEL_BAR_MAX, modelWidth * MODEL_BAR_FIT));
  return Math.max(fit, Math.min(MODEL_BAR_MAX, MODEL_BAR_MIN_PX * wpp));
}

/** World height over an object's base of its health bar and marks: 16 above its rules height, or 8 above the top of the model drawn there (`top`, 0 for none) where that is higher. */
export function overheadY(height: number, top = 0): number {
  return Math.max(height + 16, top > 0 ? top + 8 : 0);
}

/** World diameter of a selection ring around a drawn model `modelWidth` wide, never smaller than `MODEL_RING_MIN_PX` screen pixels at `wpp`. */
export function modelRingDiameter(modelWidth: number, wpp = 0): number {
  return Math.max(modelWidth * MODEL_RING_FIT, MODEL_RING_MIN_PX * wpp);
}

/**
 * Health bars and selection rings are thin lines in screen pixels, whatever the zoom or the screen's pixel density (solar.io, 2026-10-23: "health bars are too large, they should be a
 * thin line"; "rings should be thinner"). EA draws a bar as a 3 pixel box: a 1 pixel outline round a 1 pixel fill (`Drawable::drawHealthBar`, `healthBoxHeight = max(3, ...)`,
 * outline size 1.0, fill inset by 1). The sizes here are CSS pixels; `wppCss` is the world units one CSS pixel spans at the object.
 */
export const BAR_OUTER_PX = 3;
/** How far below the health bar's centre the heat bar's centre sits, in CSS pixels: the health bar's half height, a pixel of gap, and the heat bar's half height. */
export const HEAT_BAR_DROP_PX = BAR_OUTER_PX + 1;
export const BAR_INNER_PX = 1;
export const RING_PX = 2;
/** The ring's opacity: enough to notice, not as bright as the first cut (which was opaque). */
export const RING_ALPHA = 0.7;

/** World heights of a health bar's back plane (the outline) and of its fill, for `wppCss` world units per CSS pixel. */
export function barThickness(wppCss: number): { outer: number; inner: number } {
  return { outer: BAR_OUTER_PX * wppCss, inner: BAR_INNER_PX * wppCss };
}

/** World thickness of a selection ring's line, for `wppCss` world units per CSS pixel. */
export function ringThickness(wppCss: number): number {
  return RING_PX * wppCss;
}

/** How far a rules-geometry ring stands outside the footprint it marks: 20%, so the line clears the object's own sides instead of hiding behind them. */
export const RING_CLEARANCE = 1.2;

/**
 * World diameter of a selection ring round or spherical rules geometry (Zero Hour's own art): the footprint's diameter plus `RING_CLEARANCE`, never under `MODEL_RING_MIN_PX`
 * screen pixels at `wpp`. It was 2.6 x the radius, 30% beyond the footprint all round.
 */
export function rulesRingDiameter(majorRadius: number, minorRadius: number, wpp = 0): number {
  return Math.max(Math.max(majorRadius, minorRadius) * 2 * RING_CLEARANCE, MODEL_RING_MIN_PX * wpp);
}

/** The rectangle a selection ring draws round a box footprint (a building): its own sides plus `RING_CLEARANCE`, each side at least `MODEL_RING_MIN_PX` screen pixels at `wpp`. `w` runs along the heading's major axis. */
export function rulesRingRect(majorRadius: number, minorRadius: number, wpp = 0): { w: number; d: number } {
  const min = MODEL_RING_MIN_PX * wpp;
  return { w: Math.max(majorRadius * 2 * RING_CLEARANCE, min), d: Math.max(minorRadius * 2 * RING_CLEARANCE, min) };
}

/** Whether two ring diameters are in the same step (12% wide): a model-fit ring is rebuilt only when its wanted size leaves the step it was built at. */
export function ringSameStep(built: number, wanted: number): boolean {
  if (!(built > 0) || !(wanted > 0)) return false;
  const r = wanted / built;
  return r < 1.12 && r > 1 / 1.12;
}

/**
 * Selection rings are for real objects the viewer may select; projectiles and ghosts have none. `rings` is whether the game draws them at all: Zero Hour does not
 * (solar.io, 2026-10-23: "the health indicator is the sign they have been selected, like in the original"). EA's `Drawable` has no selection decal or box, only the health
 * bar of `drawHealthBar` (shown for selected and hovered objects: `showHealthBar`); the 2050 game keeps its thin ring.
 */
export function showSelectionRing(f: Pick<BarFacts, 'selected' | 'ghost' | 'projectile' | 'dead'> & { rings: boolean }): boolean {
  return f.rings && f.selected && !f.ghost && !f.projectile && !f.dead;
}

/** Chevrons above a unit: veteran one, elite two, heroic three (`SCVeter1..3`). */
export function chevronCount(veterancy: string): number {
  return veterancy === 'veteran' ? 1 : veterancy === 'elite' ? 2 : veterancy === 'heroic' ? 3 : 0;
}

/**
 * The 2050 veteran marker (solar.io, 2026-12-14: "flags ... for the kiln and fray and then do the slanted bars ... for the argent and null directive"; picked "Battle flag" and "Plates").
 * One picture per faction and rank, drawn as finished art (`apps/game/src/render/vetmarks/<art>-rank<n>[@2x|@3x].png`); `w` x `h` is its size in CSS pixels at game size. The
 * faction is the template's maker (`TemplateInfo.veteranFaction`), so Argent's three generals are Argent; neutral and capturable objects have none.
 */
export type VetMarkerArt = 'kiln' | 'fray' | 'argent' | 'null-directive';
export interface VetMarker { art: VetMarkerArt; rank: 1 | 2 | 3; w: number; h: number }

const VET_MARKER_ART: Readonly<Record<string, VetMarkerArt>> = {
  'u2050.FactionKiln': 'kiln',
  'u2050.FactionFray': 'fray',
  'u2050.FactionArgent': 'argent',
  'u2050.FactionNullDirective': 'null-directive',
};

/** CSS pixel sizes of ranks 1..3, from the art's `markers.json` (flag-a for Kiln and Fray, bar-a for Argent and Null Directive). */
export const VET_MARKER_PX: Readonly<Record<VetMarkerArt, readonly [{ w: number; h: number }, { w: number; h: number }, { w: number; h: number }]>> = {
  kiln: [{ w: 20, h: 22 }, { w: 32, h: 22 }, { w: 47, h: 22 }],
  fray: [{ w: 19, h: 22 }, { w: 30, h: 22 }, { w: 42, h: 22 }],
  argent: [{ w: 10, h: 15 }, { w: 15, h: 15 }, { w: 21, h: 15 }],
  'null-directive': [{ w: 14, h: 15 }, { w: 19, h: 15 }, { w: 23, h: 15 }],
};

/** The marker a 2050 object of `faction` wears at `veterancy`, or null: no rank, or a maker with no marker (neutral). */
export function vetMarkerFor(faction: string | undefined, veterancy: string): VetMarker | null {
  const rank = chevronCount(veterancy);
  const art = faction === undefined ? undefined : VET_MARKER_ART[faction];
  if (rank === 0 || art === undefined) return null;
  const px = VET_MARKER_PX[art][rank - 1] as { w: number; h: number };
  return { art, rank: rank as 1 | 2 | 3, w: px.w, h: px.h };
}

/** Which density of the art fills the screen pixel for pixel: render pixels per CSS pixel (`1 / hardwareScalingLevel`), rounded, 1..3. */
export function vetMarkerDensity(renderPxPerCss: number): 1 | 2 | 3 {
  if (!(renderPxPerCss > 0)) return 1;
  return Math.max(1, Math.min(3, Math.round(renderPxPerCss))) as 1 | 2 | 3;
}

/** The art file of a marker at a density: `kiln-rank2@2x.png`. */
export function vetMarkerFile(m: Pick<VetMarker, 'art' | 'rank'>, density: 1 | 2 | 3): string {
  return `${m.art}-rank${m.rank}${density === 1 ? '' : `@${density}x`}.png`;
}

/**
 * Where a marker's centre sits from the health bar's centre, in world units along the camera's right and up: its left edge one CSS pixel right of the end of the bar's back plane
 * (`outerWidth` wide), its vertical centre on the bar's centre (the approved page's rule).
 */
export function vetMarkerPlace(outerWidth: number, wPx: number, wppCss: number): { along: number; up: number } {
  return { along: outerWidth / 2 + (1 + wPx / 2) * wppCss, up: 0 };
}

/** Frames, as seconds at the draw rate, a muzzle flash stays on after a shot (about three frames at 60 fps). */
export const MUZZLE_FLASH_MS = 60;

/** The flash is on until `firedAtMs + MUZZLE_FLASH_MS`. */
export function flashOn(firedAtMs: number | undefined, nowMs: number): boolean {
  return firedAtMs !== undefined && nowMs - firedAtMs < MUZZLE_FLASH_MS && nowMs >= firedAtMs;
}

/**
 * An aircraft banks into its turns: roll proportional to the yaw change between two snapshots (radians per tick), limited to 35 degrees, and pitches up when
 * it climbs. The sim's snapshot carries only yaw and position (the wings locomotor's own roll is another package's), so the bank is derived.
 */
export function bankOf(prevYaw: number, yaw: number, climbPerTick: number, speedPerTick: number): { roll: number; pitch: number } {
  let d = (yaw - prevYaw) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d < -Math.PI) d += 2 * Math.PI;
  const MAX_ROLL = (35 * Math.PI) / 180;
  const roll = Math.max(-MAX_ROLL, Math.min(MAX_ROLL, d * 14));
  const pitch = speedPerTick > 0.01 ? Math.max(-0.5, Math.min(0.5, Math.atan2(climbPerTick, speedPerTick))) : 0;
  return { roll, pitch };
}

/** Seconds the drawn bank takes to close most of the way to its target. */
export const BANK_EASE_SECONDS = 0.12;

/** One frame of easing from the drawn bank angle toward the target; frame-rate independent, and never overshoots. */
export function smoothBank(current: number, target: number, dtSeconds: number): number {
  if (!(dtSeconds > 0)) return current;
  return current + (target - current) * (1 - Math.exp(-dtSeconds / BANK_EASE_SECONDS));
}

/** The kinds that make an object a projectile for drawing: no bar, no ring, no portrait. */
export const isProjectileKinds = (kinds: readonly string[]): boolean => kinds.includes('projectile') || kinds.includes('smallMissile') || kinds.includes('ballisticMissile');

/**
 * Screen pixels per source pixel of a veterancy icon. EA's `Drawable::drawVeterancy` draws the `SCVeter` mapped image at its own size, one image pixel per screen
 * pixel (`objScale` is 1 without SCALE_ICONS_WITH_ZOOM_ML), on a UI laid out for 800 x 600. The same icon on a taller render is kept in proportion by whole
 * steps of that height, never below one.
 */
export function veteranIconScale(renderHeightPx: number): number {
  return Math.max(1, Math.round(renderHeightPx / 600));
}

/**
 * Gives the fully transparent pixels of an RGBA picture the colour of their opaque neighbours (in place). The pixels of a picture that went through a canvas
 * come back as (0, 0, 0, 0); a texture sampled with bilinear filtering then blends that black into the edge of every shape, a dark fringe (the checkered look of
 * the veteran chevrons). Each transparent pixel takes the alpha-weighted mean of the pixels around it, and keeps alpha 0.
 */
export function bleedTransparentColors(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): void {
  const out = new Uint8Array(rgba.length);
  out.set(rgba);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (rgba[i + 3] !== 0) continue;
      let r = 0, g = 0, b = 0, wsum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if ((dx === 0 && dy === 0) || nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const j = (ny * width + nx) * 4;
          const a = rgba[j + 3] as number;
          r += (rgba[j] as number) * a; g += (rgba[j + 1] as number) * a; b += (rgba[j + 2] as number) * a; wsum += a;
        }
      }
      if (wsum > 0) { out[i] = Math.round(r / wsum); out[i + 1] = Math.round(g / wsum); out[i + 2] = Math.round(b / wsum); }
    }
  }
  rgba.set(out);
}

/** World units one screen pixel spans at a distance from a perspective camera with a vertical field of view (radians) and a render height in pixels. */
export function worldPerPixel(distance: number, fov: number, renderHeightPx: number): number {
  if (!(renderHeightPx > 0) || !(distance > 0)) return 1;
  return (2 * distance * Math.tan(fov / 2)) / renderHeightPx;
}

/** How long each click marker lives: a move or attack-move hint 40 frames of the original's 30 per second (`W3DInGameUI::drawMoveHints`), an attack flash shorter. */
export const MARKER_MS = { move: 1333, attackMove: 1333, attack: 700 } as const;

/**
 * A click marker's look at an age: null once it is gone, else its opacity and its size relative to the full ring. It lands large and closes in on the spot
 * (so the eye finds it), holds, then fades; an attack flash pulses twice.
 */
export function markerPhase(kind: keyof typeof MARKER_MS, ageMs: number): { alpha: number; scale: number } | null {
  const life = MARKER_MS[kind];
  if (!(ageMs >= 0) || ageMs >= life) return null;
  const t = ageMs / life;
  const settle = Math.min(1, t / 0.25);
  const scale = 1 + (1 - settle) * (1 - settle) * 0.9;
  if (kind === 'attack') return { alpha: 0.35 + 0.65 * Math.abs(Math.cos(t * Math.PI * 2)) * (1 - t * 0.5), scale: scale * (1 + 0.12 * Math.sin(t * Math.PI * 4)) };
  return { alpha: t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45, scale };
}

/**
 * The rally flag's size in world units (both games draw the same flag). solar.io, 2026-10-23: "the rally point flags are way too big": the first flag was a 38 unit pole
 * with a 20 x 12 cloth, taller than a tank and about 1.6 x a soldier (a soldier stands about 23 units). The flag now stands a little under a soldier's height, so it reads
 * as a marker on the ground, not as a building.
 */
export const RALLY_FLAG = { poleHeight: 18, poleDiameter: 1, clothWidth: 10, clothHeight: 6 } as const;
