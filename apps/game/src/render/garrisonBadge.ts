// The 2050 badges over buildings (objectives slice O11). First the owner badge over an occupied building (the plan's the plan's "flag or banner, and occupancy pips"): one rounded dark plate floating over the roof, with a
// pennant in the occupants' colour, then a pip per seat (filled for each rider, an open ring for each free seat). It replaces Zero Hour's bare pip row in the 2050 game.
//
// Which buildings: the worker's list of occupied buildings the person sees (`sendGarrisons`: its own, and any other only while it is in sight, so a building in the fog has no badge),
// posted only when that list changes. The town buildings are drawn by the prop layer and have no unit view, so the badge is its own layer, not a part of a view.
// Cost: per frame, a look at the occupied buildings only (a few on a map), never at every object; a badge's mesh is made again only when its key (riders / seats / colour) changes,
// and its picture is a texture shared by every badge with the same key.
import { Color3, DynamicTexture, Mesh, MeshBuilder, StandardMaterial, type Scene } from '@babylonjs/core';
import { keepPixels } from '@threat-command/client/render/dynamicPixels';
import type { GarrisonPips } from '@threat-command/client/ui/garrisonModel';
import { CLAIM_STEPS } from '../sim/claimFacts';
import { drawCrate } from '../ui/dockMark';

/** The badge in texture pixels (drawn at `BADGE_DPR` times this for a crisp edge): height, padding, the pennant's box, the pip size and gap. */
export const BADGE = { h: 30, pad: 9, flagW: 15, flagGap: 8, pip: 11, pipGap: 5 } as const;
/** World units per badge pixel: a five-seat badge is about 57 world units wide, readable over a roof at the usual zoom. */
export const BADGE_WORLD_PER_PX = 0.5;
const BADGE_DPR = 2;
/** The plate: the near-black of the stealth cue, so the badge reads on grass, sand and snow alike. */
const PLATE = 'rgba(13, 13, 13, 0.86)';
const EMPTY_RING = 'rgba(236, 234, 228, 0.55)';

export interface BadgeLayout {
  /** Width and height in badge pixels. */
  w: number;
  h: number;
  /** The pennant's left edge. */
  flagX: number;
  /** Each seat's centre x, and whether a rider sits there. */
  seats: { x: number; filled: boolean }[];
}

/** Where everything sits on the badge (pure, for the drawing and the tests). */
export function badgeLayout(filled: number, capacity: number): BadgeLayout {
  const n = Math.max(1, capacity);
  const seatsW = n * BADGE.pip + (n - 1) * BADGE.pipGap;
  const w = BADGE.pad + BADGE.flagW + BADGE.flagGap + seatsW + BADGE.pad + 2;
  const x0 = BADGE.pad + BADGE.flagW + BADGE.flagGap + BADGE.pip / 2;
  const seats = Array.from({ length: n }, (_, i) => ({ x: x0 + i * (BADGE.pip + BADGE.pipGap), filled: i < filled }));
  return { w, h: BADGE.h, flagX: BADGE.pad, seats };
}

/** One occupied building to badge, in sim coordinates. */
export interface BadgeEntry { id: number; x: number; y: number; z: number; top: number; pips: GarrisonPips; hex: string }

/** The key a badge picture is shared by. */
export const badgeKey = (pips: GarrisonPips, hex: string): string => `${pips.filled}/${pips.capacity}/${hex}`;

export class GarrisonBadges {
  private readonly mats = new Map<string, StandardMaterial>();

  constructor(private readonly scene: Scene) {}

  private readonly shown = new Map<number, { mesh: Mesh; key: string }>();

  /**
   * Brings the badges in line with `entries` (one per occupied building to badge; sim coordinates, `top` = the height over the ground the badge floats at): makes the new ones, moves
   * the rest, takes down the ones whose building emptied or went out of sight.
   */
  sync(entries: readonly BadgeEntry[]): void {
    const live = new Set<number>();
    for (const e of entries) {
      live.add(e.id);
      const key = badgeKey(e.pips, e.hex);
      let s = this.shown.get(e.id);
      if (s !== undefined && s.key !== key) { s.mesh.dispose(); s = undefined; }
      if (s === undefined) { s = { mesh: this.make(`garrisonBadge${e.id}`, e.pips, e.hex), key }; this.shown.set(e.id, s); }
      s.mesh.position.set(e.x, e.z + e.top, -e.y);
    }
    for (const [id, s] of this.shown) if (!live.has(id)) { s.mesh.dispose(); this.shown.delete(id); }
  }

  /** Every badge down (a match ends). */
  clear(): void { this.sync([]); }

  /** The badges on screen, by building id, with their keys (QA and tests). */
  badges(): Map<number, string> { return new Map([...this.shown].map(([id, s]) => [id, s.key])); }

  /** How many badge pictures exist (QA and tests). */
  pictures(): number { return this.mats.size; }

  private make(name: string, pips: GarrisonPips, hex: string): Mesh {
    const lay = badgeLayout(pips.filled, pips.capacity);
    const m = MeshBuilder.CreatePlane(name, { width: lay.w * BADGE_WORLD_PER_PX, height: lay.h * BADGE_WORLD_PER_PX }, this.scene);
    m.billboardMode = Mesh.BILLBOARDMODE_ALL;
    m.isPickable = false;
    m.renderingGroupId = 2;
    m.material = this.material(pips, hex, lay);
    return m;
  }

  private material(pips: GarrisonPips, hex: string, lay: BadgeLayout): StandardMaterial {
    const key = badgeKey(pips, hex);
    const have = this.mats.get(key);
    if (have !== undefined) return have;
    const W = Math.ceil(lay.w * BADGE_DPR);
    const H = Math.ceil(lay.h * BADGE_DPR);
    const t = new DynamicTexture(`garrisonBadge_${key}`, { width: W, height: H }, this.scene, true);
    const ctx = t.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, W, H);
    ctx.scale(BADGE_DPR, BADGE_DPR);
    // the plate: a full pill with a hairline in the owner's colour
    const r = lay.h / 2 - 1;
    ctx.beginPath();
    ctx.roundRect(1, 1, lay.w - 2, lay.h - 2, r);
    ctx.fillStyle = PLATE;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = hex;
    ctx.globalAlpha = 0.9;
    ctx.stroke();
    ctx.globalAlpha = 1;
    // the pennant: a pole and a swallow-tailed flag, the occupants' colour
    const fx = lay.flagX + 2;
    const top = 7;
    const bottom = lay.h - 7;
    ctx.lineCap = 'round';
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#eceae4';
    ctx.beginPath();
    ctx.moveTo(fx, top);
    ctx.lineTo(fx, bottom);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(fx + 1, top);
    ctx.lineTo(fx + BADGE.flagW - 1, top + 1);
    ctx.lineTo(fx + BADGE.flagW - 5, top + 5);
    ctx.lineTo(fx + BADGE.flagW - 1, top + 9);
    ctx.lineTo(fx + 1, top + 10);
    ctx.closePath();
    ctx.fillStyle = hex;
    ctx.fill();
    // the seats
    const cy = lay.h / 2;
    for (const s of lay.seats) {
      ctx.beginPath();
      if (s.filled) {
        ctx.arc(s.x, cy, BADGE.pip / 2, 0, Math.PI * 2);
        ctx.fillStyle = hex;
        ctx.fill();
      } else {
        ctx.arc(s.x, cy, BADGE.pip / 2 - 1, 0, Math.PI * 2);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = EMPTY_RING;
        ctx.stroke();
      }
    }
    t.hasAlpha = true;
    t.update();
    keepPixels(t);
    const m = new StandardMaterial(`garrisonBadgeMat_${key}`, this.scene);
    m.diffuseTexture = t;
    m.useAlphaFromDiffuseTexture = true;
    m.disableLighting = true;
    m.emissiveColor = Color3.White();
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    this.mats.set(key, m);
    return m;
  }
}

// ── the map-structure badge ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Over each 2050 map structure (solar tower, war factory, cannon, drone tower): a dark disc with the structure's own glyph, ringed in its holder's colour (a pale neutral ring while
// nobody holds it), and, while a Levy's claim runs, an arc on the ring in the claimer's colour that fills clockwise from the top. A player reads what it is, who holds it and whether
// it is being taken from the badge alone; the model's own paint does not have to say it. The glyph comes from the structure's `objective` role in the rules, never a template name.
// The picture is drawn only when its key (glyph, holder colour, claimer colour and claim step) changes, and shared by every badge with the same key; per frame nothing is drawn.
// A supply dock with boxes left wears a badge of the same layer, on purpose not a disc: the radar's crate (ui/dockMark.ts) on a square plate, with no ring, since nobody holds a dock.

/**
 * The structure badge in texture pixels (drawn at `STRUCTURE_DPR` times this): the disc's diameter, the holder ring's width and the claim arc's width. 46 is about 32 screen pixels at
 * the opening zoom on a 1440-wide window, where the glyph still reads after the render scale's blur.
 */
export const STRUCTURE_BADGE = { d: 46, ring: 4, arc: 4.5 } as const;
/** The structure badge's texture is drawn at three times its size: it is seen close when the camera zooms in. */
const STRUCTURE_DPR = 3;

/** The dock badge's square plate and its crate, in the structure badge's pixels: half the plate's side, its corner, half the crate's side and its line. */
export const DOCK_BADGE = { half: 18, corner: 5, crate: 12.5, line: 2.6 } as const;

/** The glyph of a structure badge: one per map-structure role; `house` for any other structure (a town building); `dock` for a supply dock, which is no map structure. */
export type StructureGlyph = 'solar' | 'factory' | 'cannon' | 'droneTower' | 'house' | 'dock';
const ROLE_GLYPHS: ReadonlySet<string> = new Set(['solar', 'factory', 'cannon', 'droneTower']);
/** The glyph for an `objective` role (the rules' word, `ObjectiveFacts.role`). */
export const structureGlyphOf = (role: string): StructureGlyph => (ROLE_GLYPHS.has(role) ? (role as StructureGlyph) : 'house');

/** What a structure badge shows: its glyph, the holder's colour (null: nobody holds it) and the claim running on it (the claimer's colour, and the step 1..CLAIM_STEPS). */
export interface StructureBadgeLook { glyph: StructureGlyph; holder: string | null; claim: { hex: string; step: number } | null }
/** The key a structure badge picture is shared by. */
export const structureBadgeKey = (l: StructureBadgeLook): string => `${l.glyph}/${l.holder ?? 'none'}/${l.claim === null ? '-' : `${l.claim.hex}@${l.claim.step}`}`;

/** What every dock's badge shows: it has no holder and no claim, so one picture serves them all. */
export const DOCK_LOOK: StructureBadgeLook = { glyph: 'dock', holder: null, claim: null };

/** One structure to badge, in sim coordinates (`top`: the height over the ground the badge floats at). */
export interface StructureBadgeEntry { id: number; x: number; y: number; z: number; top: number; look: StructureBadgeLook }

/** The neutral ring of a structure nobody holds: the HUD's pale ink, a little dimmed so a held ring reads stronger. */
const UNHELD_RING = 'rgba(226, 223, 214, 0.9)';
const GLYPH_INK = '#f2f1ec';

/** The glyph, drawn in a box of half-size `s` around (0, 0), white on the dark disc. */
function drawGlyph(ctx: CanvasRenderingContext2D, glyph: Exclude<StructureGlyph, 'dock'>, s: number): void {
  const k = s / 10; // glyphs are designed in a box from -10 to 10
  ctx.save();
  ctx.scale(k, k);
  ctx.fillStyle = GLYPH_INK;
  ctx.strokeStyle = GLYPH_INK;
  ctx.lineJoin = 'round';
  if (glyph === 'solar') {
    // a sun: a disc and eight rays
    ctx.beginPath(); ctx.arc(0, 0, 3.6, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 1.9; ctx.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * 6, Math.sin(a) * 6); ctx.lineTo(Math.cos(a) * 9.2, Math.sin(a) * 9.2); ctx.stroke();
    }
  } else if (glyph === 'factory') {
    // a sawtooth-roofed works with a stack, and a door
    ctx.beginPath();
    for (const [x, y] of [[-9, 8.5], [-9, -0.5], [-4.5, -4.5], [-4.5, -0.5], [0, -4.5], [0, -0.5], [4, -4], [4, -9], [8, -9], [8, 8.5]] as const) ctx.lineTo(x, y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = PLATE;
    ctx.fillRect(-2.2, 3, 4.4, 5.5);
  } else if (glyph === 'cannon') {
    // a gun on its mount: a base, a dome and a barrel raised to the right
    ctx.beginPath();
    for (const [x, y] of [[-9, 8.5], [9, 8.5], [6.5, 3.5], [-6.5, 3.5]] as const) ctx.lineTo(x, y);
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(-0.5, 3.5, 5.2, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.lineWidth = 3.4; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(0.5, 0); ctx.lineTo(8.8, -7.6); ctx.stroke();
  } else if (glyph === 'droneTower') {
    // a four-rotor drone seen from above
    ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-5.5, -5.5); ctx.lineTo(5.5, 5.5); ctx.moveTo(5.5, -5.5); ctx.lineTo(-5.5, 5.5); ctx.stroke();
    ctx.lineWidth = 1.7;
    for (const [x, y] of [[-6, -6], [6, -6], [-6, 6], [6, 6]] as const) { ctx.beginPath(); ctx.arc(x, y, 3.3, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(0, 0, 2.8, 0, Math.PI * 2); ctx.fill();
  } else {
    // a house: the town buildings' mark
    ctx.beginPath();
    for (const [x, y] of [[-9, -0.5], [0, -9], [9, -0.5], [6.5, -0.5], [6.5, 8.5], [-6.5, 8.5], [-6.5, -0.5]] as const) ctx.lineTo(x, y);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

/** Draws one structure badge picture into `ctx`, `STRUCTURE_BADGE.d` badge pixels across (pure canvas work, for the layer and the tests). */
export function drawStructureBadge(ctx: CanvasRenderingContext2D, look: StructureBadgeLook): void {
  const c = STRUCTURE_BADGE.d / 2;
  if (look.glyph === 'dock') {
    ctx.beginPath(); ctx.roundRect(c - DOCK_BADGE.half, c - DOCK_BADGE.half, DOCK_BADGE.half * 2, DOCK_BADGE.half * 2, DOCK_BADGE.corner);
    ctx.fillStyle = PLATE; ctx.fill();
    drawCrate(ctx, c, c, DOCK_BADGE.crate, DOCK_BADGE.line);
    return;
  }
  const ringR = c - STRUCTURE_BADGE.arc / 2 - 1;
  // the disc
  ctx.beginPath(); ctx.arc(c, c, c - 1, 0, Math.PI * 2);
  ctx.fillStyle = PLATE; ctx.fill();
  // the holder ring: the holder's colour, or the pale neutral ring
  ctx.beginPath(); ctx.arc(c, c, ringR, 0, Math.PI * 2);
  ctx.lineWidth = STRUCTURE_BADGE.ring;
  ctx.strokeStyle = look.holder ?? UNHELD_RING;
  ctx.stroke();
  // the claim: an arc in the claimer's colour from the top, clockwise, edged in the plate's black so it parts from the ring under it
  if (look.claim !== null && look.claim.step > 0) {
    const a0 = -Math.PI / 2;
    const a1 = a0 + (Math.PI * 2 * Math.min(look.claim.step, CLAIM_STEPS)) / CLAIM_STEPS;
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.arc(c, c, ringR, a0, a1);
    ctx.lineWidth = STRUCTURE_BADGE.arc + 2; ctx.strokeStyle = PLATE; ctx.stroke();
    ctx.beginPath(); ctx.arc(c, c, ringR, a0, a1);
    ctx.lineWidth = STRUCTURE_BADGE.arc; ctx.strokeStyle = look.claim.hex; ctx.stroke();
  }
  ctx.save();
  ctx.translate(c, c);
  drawGlyph(ctx, look.glyph, ringR - STRUCTURE_BADGE.ring / 2 - 2.5);
  ctx.restore();
}

export class StructureBadges {
  private readonly mats = new Map<string, StandardMaterial>();
  private readonly shown = new Map<number, { mesh: Mesh; key: string }>();
  /** How many pictures have been drawn (tests: a badge whose look did not change draws nothing). */
  drawn = 0;

  constructor(private readonly scene: Scene) {}

  /** Brings the badges in line with `entries` (one per map structure the person sees): new ones made, the rest moved, a changed look swaps the picture, the rest taken down. */
  sync(entries: readonly StructureBadgeEntry[]): void {
    const live = new Set<number>();
    for (const e of entries) {
      live.add(e.id);
      const key = structureBadgeKey(e.look);
      let s = this.shown.get(e.id);
      if (s === undefined) {
        const mesh = MeshBuilder.CreatePlane(`structureBadge${e.id}`, { size: STRUCTURE_BADGE.d * BADGE_WORLD_PER_PX }, this.scene);
        mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
        mesh.isPickable = false;
        mesh.renderingGroupId = 2;
        s = { mesh, key: '' };
        this.shown.set(e.id, s);
      }
      if (s.key !== key) { s.mesh.material = this.material(e.look, key); s.key = key; }
      s.mesh.position.set(e.x, e.z + e.top, -e.y);
    }
    for (const [id, s] of this.shown) if (!live.has(id)) { s.mesh.dispose(); this.shown.delete(id); }
  }

  /** Every badge down (a match ends). The pictures stay for the next match. */
  clear(): void { this.sync([]); }

  /** The badges on screen, by structure id, with their keys (QA and tests). */
  badges(): Map<number, string> { return new Map([...this.shown].map(([id, s]) => [id, s.key])); }

  /** Where each badge is on the screen, through `project` (a scene point to pixels): its middle and its half-size, whichever way the camera is turned. */
  onScreen(project: (x: number, y: number, z: number) => { x: number; y: number } | null): { id: number; x: number; y: number; r: number }[] {
    const half = (STRUCTURE_BADGE.d * BADGE_WORLD_PER_PX) / 2;
    return [...this.shown].flatMap(([id, { mesh: { position: p } }]) => {
      const c = project(p.x, p.y, p.z);
      const a = project(p.x + half, p.y, p.z);
      const b = project(p.x, p.y, p.z + half);
      return c === null || a === null || b === null ? [] : [{ id, x: c.x, y: c.y, r: Math.hypot(a.x - c.x, b.x - c.x) }];
    });
  }

  /** The structure whose badge covers the screen point (`x`, `y`), or null. A badge is drawn over everything, so a click on it is a click on its structure. */
  at(x: number, y: number, project: (x: number, y: number, z: number) => { x: number; y: number } | null): number | null {
    return this.onScreen(project).find((s) => Math.hypot(s.x - x, s.y - y) <= s.r)?.id ?? null;
  }

  private material(look: StructureBadgeLook, key: string): StandardMaterial {
    const have = this.mats.get(key);
    if (have !== undefined) return have;
    const W = Math.ceil(STRUCTURE_BADGE.d * STRUCTURE_DPR);
    const t = new DynamicTexture(`structureBadge_${key}`, { width: W, height: W }, this.scene, true);
    const ctx = t.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.scale(STRUCTURE_DPR, STRUCTURE_DPR);
    drawStructureBadge(ctx, look);
    ctx.restore();
    t.hasAlpha = true;
    t.update();
    keepPixels(t);
    this.drawn++;
    const m = new StandardMaterial(`structureBadgeMat_${key}`, this.scene);
    m.diffuseTexture = t;
    m.useAlphaFromDiffuseTexture = true;
    m.disableLighting = true;
    m.emissiveColor = Color3.White();
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    this.mats.set(key, m);
    return m;
  }
}
