// The minimap (Milestone 6 plan 7.4 item 3), replacing the dot panel. Paints what `minimapModel` returns onto the control bar's radar canvas: the baked terrain,
// the shroud and fog, owner-coloured marks (structures larger, ghosts faded), the camera's footprint and the "under attack" pings; for an Argent player, the Mesh's cover under the marks; in a campaign mission, its shown areas' rings. Left click or drag moves
// the camera (with a power or an order armed, a click gives it at that point instead), right click orders the selection to that point. Nothing shows while the player has no radar (the M5 state).
import type { ShroudGrid } from '@threat-command/sim';
import type { MinimapImage } from '@threat-command/client/map/minimapBake';
import { MARK_LIFE_TICKS, cameraOutline, layoutOf, livePings, miniToWorld, worldToMini } from '@threat-command/client/ui/minimapModel';
import type { MinimapMark, Ping, WorldExtent } from '@threat-command/client/ui/minimapModel';
import { NEUTRAL_COLOR } from '@threat-command/client/ui/colorVision';
import { markCanvas } from '../flight/canvasRegistry';
import { MINIMAP_SHIELD, minimapShieldPixels, type ShieldMark } from '@threat-command/client/render/shieldLook';
import { OBJECTIVE_GLYPH, objectiveGlyphStyle } from './objectiveModel';
import { DOCK_GLYPH, DOCK_LINE, drawCrate } from './dockMark';
import { MESH_CYAN, meshOutline, type MeshMinimapLayer, type Pt } from '@threat-command/client/ui/meshModel';
import { AREA_COLOR, AREA_HALO, AREA_RADAR, type ShownArea, AREA_NAME, radarName } from './theme2050/campaign/areas';

/**
 * The Mesh on the minimap: the wash's opacity and the outline's, faint (always) and full (a node in hand), and the outline and the dark halo under it that keeps it off the terrain,
 * in CSS pixels: the 2050 radar is drawn at 384 pixels and shown at about 140, so a width in canvas pixels would come out a third of a pixel thin.
 */
export const MINIMAP_MESH = { washFaint: 0.16, washFull: 0.26, lineFaint: 0.8, lineFull: 1, halo: 'rgba(5, 7, 10, 0.55)', linePx: 1.25, haloPx: 2.75 } as const;

export interface MinimapHandlers {
  /** Left button, pressed or dragged: look at this world point. */
  onLook(x: number, y: number): void;
  /** Right button: order the selection to this world point. */
  onOrder(x: number, y: number): void;
  /** Left button pressed while a power or an order is armed: true when the press gave it at this world point (nothing is looked at); false leaves it to `onLook`. */
  onAim?(x: number, y: number, shift: boolean): boolean;
  /** True where a dark radar still takes a left press as a look (the 2050 game); absent, a dark radar takes nothing. */
  looksWhenDark?(): boolean;
}

export interface MinimapFrame {
  radarOn: boolean;
  marks: readonly MinimapMark[];
  shroud: ShroudGrid | null;
  /** The camera's ground footprint in world points (up to four, in order). */
  camera: readonly { x: number; y: number }[];
  pings: readonly Ping[];
  tick: number;
  colorOf(owner: number): string;
  /** Relation colours (2050 review step 6, K7): each mark in its relation's colour (you, ally, enemy, neutral) instead of its owner's. */
  relations?: Readonly<Record<MinimapMark['relation'], string>> | null;
  /** 2050 open map (docs/plans/base-shield.md): the standing shields. Set, the map has no fog: obscured ground gets a frost tint, each shield its rim. Absent or null: the fog of war as ever. */
  shields?: readonly ShieldMark[] | null;
  /** 2050 Argent (docs/components/mesh.md): the person's Mesh cover (`meshMinimapLayer`); absent or null for a side with no Mesh. */
  mesh?: MeshMinimapLayer | null;
  /** 2050 map structures (objectives O11): the marks that are capturable structures, by id (the value is the role). Drawn as a ringed diamond over the other marks: the holder's colour, or hollow while unheld. */
  objectives?: ReadonlyMap<number, string> | null;
  /** 2050 supply docks with boxes left, by id: drawn as a pale crate under the unit marks, so the trucks working one still show. Absent, null or empty (Zero Hour): plain squares as ever. */
  docks?: ReadonlySet<number> | null;
  /** The guided first game's rings (ui/theme2050/firstGame), in world units: drawn as rings in the 2050 signal on a dark halo, over the marks, so "also shown on the radar" holds. */
  coach?: readonly { x: number; y: number; radius: number }[] | null;
  /** A campaign mission's shown areas (docs/plans/campaign-act2.md R1), in world units: the ground's rings again, under the marks; absent or empty outside such a mission. */
  areas?: readonly ShownArea[] | null;
}

/** The baked terrain canvas is read back (blank check, QA sum), so its 2D context is created for readback: Chrome otherwise warns and copies from the GPU on every call. Only the first getContext call's attributes count. */
const READ_BACK: CanvasRenderingContext2DSettings = { willReadFrequently: true };

export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private terrain: HTMLCanvasElement | null = null;
  private image: MinimapImage | null = null;
  private fog: HTMLCanvasElement | null = null;
  private fogRev = -1;
  /** The fog picture's alpha over unexplored and remembered ground: 255 and 120 (black, half dark) as ever; the lit map of the 2050 environment look proof lowers them (`setLitFog`). */
  private unexploredAlpha = 255;
  private foggedAlpha = 120;
  private draws = 0;
  /** Pixels of the baked terrain that are not transparent: the canvas is blank when every one of them reads back as zero (`healBlankTerrain`). */
  private probes: { x: number; y: number }[] = [];
  private world: WorldExtent = { width: 1, height: 1 };
  private dragging = false;
  private unbind: () => void = () => undefined;
  radarOn = false;
  /** The last frame's mark count and layout, for QA hooks. */
  lastMarks = 0;
  /** The last frame's shield rims (QA): -1 on a map with the fog of war. */
  lastShields = -1;
  /** The last frame's Mesh (QA): its joined circles, the outline's runs and the strength; null when none was drawn. */
  lastMesh: { cover: number; edge: number; strength: 'faint' | 'full' } | null = null;
  /** The Mesh outline in world points, kept until the cover moves (a Kite in flight moves it every tick; a base does not). */
  private meshEdge: { key: string; runs: Pt[][] } = { key: '', runs: [] };
  /** Canvas pixels per CSS pixel of the radar as shown, read now and then (`cssScale`); 0 until first read. */
  private pxPerCss = 0;
  /** Reduced motion holds a mission mark's closing ring still. */
  private readonly motionQuery: MediaQueryList | null = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  constructor(private canvas: HTMLCanvasElement, private readonly h: MinimapHandlers) {
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    this.bind(canvas);
  }

  /** The canvas it draws into and takes clicks on: the HTML bar's radar panel, or the radar window of the original `.wnd` bar (WP-D). */
  setCanvas(canvas: HTMLCanvasElement): void {
    if (canvas === this.canvas) return;
    this.unbind();
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    this.fog = null;
    this.fogRev = -1;
    this.bind(canvas);
  }

  get canvasEl(): HTMLCanvasElement { return this.canvas; }

  private bind(canvas: HTMLCanvasElement): void {
    const menu = (e: Event): void => e.preventDefault();
    const down = (e: PointerEvent): void => {
      // a dark radar orders and aims nothing; where the game says so, a left press still moves the camera (Kaiya's 1.1: an order given after a dead press landed somewhere else)
      if (!this.radarOn && !(e.button === 0 && this.h.looksWhenDark?.() === true)) return;
      const p = this.at(e);
      if (p === null) return;
      if (e.button === 2) { this.h.onOrder(p.x, p.y); e.preventDefault(); return; }
      if (e.button === 0 && this.radarOn && this.h.onAim?.(p.x, p.y, e.shiftKey) === true) { e.preventDefault(); return; }
      if (e.button === 0) { this.dragging = true; canvas.setPointerCapture(e.pointerId); this.h.onLook(p.x, p.y); }
    };
    const move = (e: PointerEvent): void => {
      if (!this.dragging) return;
      const p = this.at(e);
      if (p !== null) this.h.onLook(p.x, p.y);
    };
    const up = (): void => { this.dragging = false; };
    canvas.addEventListener('contextmenu', menu);
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    this.unbind = () => {
      canvas.removeEventListener('contextmenu', menu);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
    };
  }

  private get box(): { w: number; h: number } { return { w: this.canvas.width, h: this.canvas.height }; }

  private at(e: PointerEvent): { x: number; y: number } | null {
    const r = this.canvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) / Math.max(1, r.width)) * this.canvas.width;
    const py = ((e.clientY - r.top) / Math.max(1, r.height)) * this.canvas.height;
    return miniToWorld(layoutOf(this.world, this.box), this.world, px, py);
  }

  /** A new map: its terrain picture (or none) and size. */
  setMap(image: MinimapImage | null, world: WorldExtent): void {
    this.world = world;
    this.fogRev = -1;
    this.image = image;
    if (image === null) { this.terrain = null; return; }
    const c = markCanvas(document.createElement('canvas'), 'minimap-terrain');
    c.width = image.width;
    c.height = image.height;
    this.paintTerrain(c, image);
    this.terrain = c;
  }

  private paintTerrain(c: HTMLCanvasElement, image: MinimapImage): void {
    (c.getContext('2d', READ_BACK) as CanvasRenderingContext2D).putImageData(new ImageData(image.data as Uint8ClampedArray<ArrayBuffer>, image.width, image.height), 0, 0);
    this.probes = [];
    const step = Math.max(1, Math.floor((image.width * image.height) / 16));
    for (let i = 0; i < image.width * image.height && this.probes.length < 8; i += step) {
      if ((image.data[i * 4 + 3] as number) > 0) this.probes.push({ x: i % image.width, y: Math.floor(i / image.width) });
    }
  }

  /**
   * The baked terrain read back blank although it was painted: a GPU reset after the recovery's own repaint blanks a canvas Chrome holds in GPU memory (report 20261103-200546: the radar
   * showed no terrain after two losses in a row). Checked every half second of drawing on a few pixels; blank means paint it again.
   */
  private healBlankTerrain(): void {
    if (this.terrain === null || this.image === null || this.probes.length === 0) return;
    const ctx = this.terrain.getContext('2d', READ_BACK) as CanvasRenderingContext2D;
    for (const p of this.probes) {
      const d = ctx.getImageData(p.x, p.y, 1, 1).data;
      for (let i = 0; i < d.length; i++) if ((d[i] as number) !== 0) return;
    }
    this.paintTerrain(this.terrain, this.image);
  }

  /**
   * After a WebGL context loss. The baked terrain and the fog picture are canvases drawn once and kept (the fog only when the shroud changes), and Chrome blanks a canvas it holds in GPU
   * memory when the GPU process is reset (`@threat-command/client/render/dynamicPixels`): the radar then draws its dark backdrop with nothing on it ("the minimap was black" after the 2026-10-25
   * recovery). The baked image stays on the CPU, so the terrain is painted from it again and the fog is rebuilt on the next frame.
   */
  repaintAfterLoss(): void {
    if (this.terrain !== null && this.image !== null) this.paintTerrain(this.terrain, this.image);
    this.fogRev = -1;
  }

  /** QA: blank both kept canvases, as a GPU reset does. */
  blankKeptCanvases(): void {
    for (const c of [this.terrain, this.fog]) c?.getContext('2d', c === this.terrain ? READ_BACK : undefined)?.clearRect(0, 0, c.width, c.height);
  }

  /** QA: the sum of the bytes of the terrain canvas (0: blank). */
  terrainSum(): number {
    if (this.terrain === null) return -1;
    const px = (this.terrain.getContext('2d', READ_BACK) as CanvasRenderingContext2D).getImageData(0, 0, this.terrain.width, this.terrain.height).data;
    let s = 0;
    for (let i = 0; i < px.length; i++) s += px[i] as number;
    return s;
  }

  /** The lit map on the minimap too: unexplored ground is dimmed to `unexplored` of full light instead of black, remembered ground to `fogged`; null puts the black back. Marks are filtered by the shroud as before. */
  setLitFog(lit: { unexplored: number; fogged: number } | null): void {
    const u = lit === null ? 255 : Math.round(255 * (1 - lit.unexplored));
    const f = lit === null ? 120 : Math.round(255 * (1 - lit.fogged));
    if (u === this.unexploredAlpha && f === this.foggedAlpha) return;
    this.unexploredAlpha = u;
    this.foggedAlpha = f;
    this.fogRev = -1; // the fog picture is drawn again on the next frame
  }

  /** The fog picture, or on an open map (`open`) the frost over obscured ground; one kept canvas either way, rebuilt when the grid or the kind changed. */
  private fogLayer(grid: ShroudGrid, rev: number, open = false): HTMLCanvasElement {
    const key = open ? -2 - rev : rev;
    if (this.fog !== null && this.fogRev === key && this.fog.width === grid.cellsX && this.fog.height === grid.cellsY) return this.fog;
    const c = this.fog ?? markCanvas(document.createElement('canvas'), 'minimap-fog');
    c.width = grid.cellsX;
    c.height = grid.cellsY;
    let data: Uint8ClampedArray;
    if (open) data = minimapShieldPixels(grid.cells, grid.cellsX, grid.cellsY);
    else {
      data = new Uint8ClampedArray(grid.cellsX * grid.cellsY * 4);
      for (let cy = 0; cy < grid.cellsY; cy++) {
        for (let cx = 0; cx < grid.cellsX; cx++) {
          const s = grid.cells[cy * grid.cellsX + cx] as number;
          const o = ((grid.cellsY - 1 - cy) * grid.cellsX + cx) * 4; // north up
          data[o + 3] = s === 2 ? this.unexploredAlpha : s === 1 ? this.foggedAlpha : 0;
        }
      }
    }
    (c.getContext('2d') as CanvasRenderingContext2D).putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, grid.cellsX, grid.cellsY), 0, 0);
    this.fog = c;
    this.fogRev = key;
    return c;
  }

  /** The open map's shield rims: an enemy's solid, one a scan cleared dashed, one's own or an ally's faint. */
  private drawShieldRims(ctx: CanvasRenderingContext2D, layout: ReturnType<typeof layoutOf>, shields: readonly ShieldMark[], cellSize: number): void {
    for (const sh of shields) {
      const p = worldToMini(layout, (sh.cx + 0.5) * cellSize, (sh.cy + 0.5) * cellSize);
      const r = (sh.r + 0.5) * cellSize * layout.scale;
      ctx.strokeStyle = sh.kind === 'enemy' ? MINIMAP_SHIELD.enemyRim : sh.kind === 'cleared' ? MINIMAP_SHIELD.clearedRim : MINIMAP_SHIELD.friendRim;
      ctx.lineWidth = sh.kind === 'enemy' ? 1.25 : 1;
      ctx.setLineDash(sh.kind === 'cleared' ? [3, 3] : []);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  /**
   * The Mesh's cover: one cyan wash over the union of the joined circles (a single path, filled once, so overlaps do not darken), and one outline round the union over a dark
   * halo, as the ground overlay draws it (ui/meshOverlay.ts). Under the marks, so a unit standing in it keeps its colour.
   */
  /** Canvas pixels per CSS pixel as the radar is shown (1 when it is not laid out), read on the first draw and every 30th after, so a resize of the bar is caught without a layout read each frame. */
  private cssScale(): number {
    if (this.pxPerCss === 0 || this.draws % 30 === 0) {
      const w = this.canvas.getBoundingClientRect?.().width ?? 0;
      this.pxPerCss = w > 0 ? Math.max(1, this.canvas.width / w) : 1;
    }
    return this.pxPerCss;
  }

  private drawMesh(ctx: CanvasRenderingContext2D, layout: ReturnType<typeof layoutOf>, mesh: MeshMinimapLayer): void {
    const key = mesh.cover.map((c) => `${Math.round(c.x)},${Math.round(c.y)},${Math.round(c.r)}`).join(';');
    if (key !== this.meshEdge.key) this.meshEdge = { key, runs: meshOutline(mesh.cover, 64) };
    const full = mesh.strength === 'full';
    ctx.beginPath();
    for (const c of mesh.cover) {
      const p = worldToMini(layout, c.x, c.y);
      const r = c.r * layout.scale;
      ctx.moveTo(p.x + r, p.y);
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    }
    ctx.globalAlpha = full ? MINIMAP_MESH.washFull : MINIMAP_MESH.washFaint;
    ctx.fillStyle = MESH_CYAN;
    ctx.fill();
    const runs = this.meshEdge.runs.map((run) => run.map((q) => worldToMini(layout, q.x, q.y)));
    const stroke = (style: string, width: number, alpha: number): void => {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (const run of runs) run.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    };
    const k = this.cssScale();
    stroke(MINIMAP_MESH.halo, MINIMAP_MESH.haloPx * k, 1);
    stroke(MESH_CYAN, MINIMAP_MESH.linePx * k, full ? MINIMAP_MESH.lineFull : MINIMAP_MESH.lineFaint);
    ctx.globalAlpha = 1;
    this.lastMesh = { cover: mesh.cover.length, edge: runs.length, strength: mesh.strength };
  }

  /**
   * A mission's mark (`missionPing`): a ring in the 2050 signal on a dark halo, as the guided game's rings, so it reads as "the mission points here" and not as the red
   * "under attack" pulse; a second ring closes in on it once a second to catch the eye (held still under reduced motion), and it fades over its last two seconds.
   */
  private drawMark(ctx: CanvasRenderingContext2D, p: { x: number; y: number }, age: number): void {
    const k = this.cssScale();
    const fade = Math.min(1, Math.max(0, (MARK_LIFE_TICKS - age) / 60));
    const ring = (r: number, halo: number, line: number, alpha: number): void => {
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      if (halo > 0) { ctx.strokeStyle = 'rgba(8, 9, 10, 0.85)'; ctx.lineWidth = halo; ctx.stroke(); }
      ctx.strokeStyle = '#ffa24d';
      ctx.lineWidth = line;
      ctx.stroke();
    };
    ring(6 * k, 4 * k, 2 * k, fade);
    if (this.motionQuery?.matches !== true) {
      const phase = (age % 30) / 30;
      ring((6 + 12 * (1 - phase)) * k, 3 * k, 1.5 * k, phase * fade);
    }
    ctx.globalAlpha = 1;
  }

  /** The map structures (objectives O11): a diamond, ringed in the HUD's pale ink so it reads as a structure to take, filled with its holder's colour (hollow while nobody holds it). */
  private drawObjectives(ctx: CanvasRenderingContext2D, layout: ReturnType<typeof layoutOf>, marks: readonly MinimapMark[], f: MinimapFrame): void {
    const k = this.cssScale();
    const r = OBJECTIVE_GLYPH.radiusPx * k;
    for (const m of marks) {
      const p = worldToMini(layout, m.x, m.y);
      const style = objectiveGlyphStyle(m.owner !== 0, f.relations != null ? f.relations[m.relation] : f.colorOf(m.owner));
      ctx.globalAlpha = m.ghost ? 0.6 : 1;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - r);
      ctx.lineTo(p.x + r, p.y);
      ctx.lineTo(p.x, p.y + r);
      ctx.lineTo(p.x - r, p.y);
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.lineWidth = OBJECTIVE_GLYPH.haloPx * k;
      ctx.strokeStyle = OBJECTIVE_GLYPH.halo;
      ctx.stroke();
      ctx.fillStyle = style.fill;
      ctx.fill();
      ctx.lineWidth = OBJECTIVE_GLYPH.ringPx * k;
      ctx.strokeStyle = style.ring;
      ctx.stroke();
      this.lastMarks++;
      this.lastObjectives++;
    }
    ctx.globalAlpha = 1;
  }

  /** The supply docks (ui/dockMark.ts): a pale crate each, on a dark edge. */
  private drawDocks(ctx: CanvasRenderingContext2D, layout: ReturnType<typeof layoutOf>, marks: readonly MinimapMark[]): void {
    const k = this.cssScale();
    const half = DOCK_GLYPH.halfPx * k;
    const edge = half + DOCK_GLYPH.edgePx * k;
    for (const m of marks) {
      const p = worldToMini(layout, m.x, m.y);
      ctx.globalAlpha = m.ghost ? 0.6 : 1;
      ctx.fillStyle = DOCK_LINE;
      ctx.fillRect(p.x - edge, p.y - edge, edge * 2, edge * 2);
      drawCrate(ctx, p.x, p.y, half, DOCK_GLYPH.linePx * k);
      this.lastMarks++;
      this.lastDocks++;
    }
    ctx.globalAlpha = 1;
  }

  /** The dock crates drawn by the last frame (QA). */
  lastDocks = 0;
  /** The map-structure glyphs drawn by the last frame (QA). */
  lastObjectives = 0;
  /** The mission areas drawn by the last frame (QA). */
  lastAreas = 0;

  /**
   * A mission's shown areas (ui/theme2050/campaign/areas.ts): one faint wash under all of them, then each ring's dark halo and its edge in the 2050 signal, at the map's scale (a
   * small area keeps a few pixels so it stays a ring), under the unit marks so a unit inside still reads.
   */
  private drawAreas(ctx: CanvasRenderingContext2D, layout: ReturnType<typeof layoutOf>, areas: readonly ShownArea[]): void {
    const k = this.cssScale();
    const rings = areas.map((a) => {
      const p = worldToMini(layout, a.x, a.y);
      return { x: p.x, y: p.y, r: Math.max(AREA_RADAR.minRadiusPx * k, Math.abs(worldToMini(layout, a.x + a.r, a.y).x - p.x)) };
    });
    const path = (): void => {
      ctx.beginPath();
      for (const c of rings) { ctx.moveTo(c.x + c.r, c.y); ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2); }
    };
    path();
    ctx.globalAlpha = AREA_RADAR.wash;
    ctx.fillStyle = AREA_COLOR;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = AREA_RADAR.haloPx * k;
    ctx.strokeStyle = AREA_HALO;
    ctx.stroke();
    ctx.lineWidth = AREA_RADAR.linePx * k;
    ctx.strokeStyle = AREA_COLOR;
    ctx.stroke();
    this.lastAreas = rings.length;
  }

  /** The named areas' names on the radar, over the marks and the pings so a name always reads; a dark halo under each. Over a dock's ring the name stands clear of the crate. */
  private drawAreaNames(ctx: CanvasRenderingContext2D, layout: ReturnType<typeof layoutOf>, areas: readonly ShownArea[], docks: readonly MinimapMark[]): void {
    const k = this.cssScale();
    const crate = (DOCK_GLYPH.halfPx + DOCK_GLYPH.edgePx) * k;
    ctx.font = `700 ${AREA_NAME.radarPx * k}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineJoin = 'round';
    ctx.lineWidth = AREA_NAME.haloPx * k;
    ctx.strokeStyle = AREA_HALO;
    ctx.fillStyle = AREA_NAME.color;
    for (const a of areas) {
      if (a.name === undefined) continue;
      const p = worldToMini(layout, a.x, a.y);
      const onDock = docks.some((m) => { const d = worldToMini(layout, m.x, m.y); return Math.hypot(d.x - p.x, d.y - p.y) < crate; });
      const y = p.y - (onDock ? crate : AREA_RADAR.minRadiusPx * k);
      ctx.strokeText(radarName(a.name), p.x, y);
      ctx.fillText(radarName(a.name), p.x, y);
    }
  }

  /** `shroudRev` changes whenever the grid does, so the fog picture is rebuilt only then. */
  draw(f: MinimapFrame, shroudRev: number): void {
    this.radarOn = f.radarOn;
    const ctx = this.ctx;
    const { w, h } = this.box;
    ctx.clearRect(0, 0, w, h);
    this.lastMarks = 0;
    this.lastObjectives = 0;
    this.lastDocks = 0;
    this.lastAreas = 0;
    this.lastMesh = null;
    if (!f.radarOn) return;
    if (++this.draws % 30 === 0) this.healBlankTerrain();
    const layout = layoutOf(this.world, this.box);
    ctx.fillStyle = '#05070a';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    if (this.terrain !== null) ctx.drawImage(this.terrain, layout.ox, layout.oy, layout.w, layout.h);
    else { ctx.fillStyle = '#2b3a2b'; ctx.fillRect(layout.ox, layout.oy, layout.w, layout.h); }
    const open = f.shields != null;
    if (f.shroud !== null) ctx.drawImage(this.fogLayer(f.shroud, shroudRev, open), layout.ox, layout.oy, layout.w, layout.h);
    if (open && f.shroud !== null) this.drawShieldRims(ctx, layout, f.shields as readonly ShieldMark[], f.shroud.cellSize);
    this.lastShields = open ? (f.shields as readonly ShieldMark[]).length : -1;
    if (f.mesh != null && f.mesh.cover.length > 0) this.drawMesh(ctx, layout, f.mesh);
    if (f.areas != null && f.areas.length > 0) this.drawAreas(ctx, layout, f.areas);
    const isDock = (m: MinimapMark): boolean => f.docks?.has(m.id) === true && m.obscured !== true;
    const docks = f.docks != null && f.docks.size > 0 ? f.marks.filter(isDock) : [];
    if (docks.length > 0) this.drawDocks(ctx, layout, docks);
    const objectiveMarks: MinimapMark[] = [];
    for (const m of f.marks) {
      if (isDock(m)) continue;
      if (f.objectives?.has(m.id) === true && m.obscured !== true) { objectiveMarks.push(m); continue; }
      const p = worldToMini(layout, m.x, m.y);
      const size = m.obscured === true ? 2.5 : m.structure ? 4 : 2.5;
      ctx.globalAlpha = m.ghost ? 0.5 : 1;
      ctx.fillStyle = f.relations != null ? f.relations[m.relation] : m.relation === 'neutral' ? NEUTRAL_COLOR : f.colorOf(m.owner);
      ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
      // a dark hairline round friendly marks, and round the dots under a shield, which sit on the pale frost
      if (m.relation === 'own' || m.relation === 'ally' || m.obscured === true) { ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 0.5; ctx.strokeRect(p.x - size / 2, p.y - size / 2, size, size); }
      this.lastMarks++;
    }
    ctx.globalAlpha = 1;
    if (objectiveMarks.length > 0) this.drawObjectives(ctx, layout, objectiveMarks, f);
    // pings: a pulse that grows over its three seconds; a mission's mark is drawn after the marks below
    const marks: Ping[] = [];
    for (const ping of livePings(f.pings, f.tick)) {
      if (ping.kind === 'mark') { marks.push(ping); continue; }
      const p = worldToMini(layout, ping.x, ping.y);
      const age = (f.tick - ping.tick) / 90;
      ctx.strokeStyle = `rgba(255, 70, 50, ${1 - age})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3 + age * 9, 0, Math.PI * 2);
      ctx.stroke();
    }
    // the guided game's rings: never smaller than a structure mark's reach, so the enemy base's ring and a unit's both read
    for (const c of f.coach ?? []) {
      const p = worldToMini(layout, c.x, c.y);
      const r = Math.max(7, Math.abs(worldToMini(layout, c.x + c.radius, c.y).x - p.x));
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(8, 9, 10, 0.85)';
      ctx.lineWidth = 4.5;
      ctx.stroke();
      ctx.strokeStyle = '#ffa24d';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    for (const m of marks) this.drawMark(ctx, worldToMini(layout, m.x, m.y), f.tick - m.tick);
    if (f.areas != null) this.drawAreaNames(ctx, layout, f.areas, docks);
    // the camera
    const outline = cameraOutline(layout, f.camera);
    if (outline.length >= 3) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      outline.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
    }
  }
}
