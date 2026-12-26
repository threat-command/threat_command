// The tools (docs/plans/maps-2050.md 5.2, the tool list of EA's WorldBuilder): each turns a pointer gesture into one command on the document. A brush stroke is one command (its
// samples merge while the button is held); a click is one; a polyline ends when the author commits it. The tools never touch the document directly: they call `doc.apply` or a stroke.

import { dmath } from '@threat-command/sim';
import type { MapDoc, Stroke } from './doc';
import { dist, distToSegment, round3 } from './geom';
import { pick } from './selection';
import type { EntityKind, EntityRef, PickOptions } from './selection';
import { EditError } from './types';
import type { EditCommand, Falloff, HeightMode, Pt, Shape } from './types';

export type ToolId =
  | 'select'
  | 'raise' | 'lower' | 'smooth' | 'flatten' | 'plateau' | 'noise' | 'ramp' | 'eyedropper'
  | 'paint' | 'fill' | 'replace' | 'autopaint'
  | 'pass-block' | 'pass-open' | 'pass-clear'
  | 'object-place' | 'object-move' | 'object-rotate' | 'object-delete' | 'object-duplicate' | 'object-scatter' | 'object-erase'
  | 'road' | 'bridge'
  | 'water-polygon' | 'water-river' | 'water-flood'
  | 'start-add' | 'start-move' | 'start-remove' | 'start-team'
  | 'ai-waypoint-add' | 'ai-waypoint-move' | 'ai-waypoint-remove' | 'ai-area' | 'ai-lane';

export const TOOL_GROUPS: Record<string, readonly ToolId[]> = {
  Select: ['select'],
  Height: ['raise', 'lower', 'smooth', 'flatten', 'plateau', 'noise', 'ramp', 'eyedropper'],
  Texture: ['paint', 'fill', 'replace', 'autopaint'],
  Passability: ['pass-block', 'pass-open', 'pass-clear'],
  Objects: ['object-place', 'object-move', 'object-rotate', 'object-delete', 'object-duplicate', 'object-scatter', 'object-erase'],
  Roads: ['road', 'bridge'],
  Water: ['water-polygon', 'water-river', 'water-flood'],
  Players: ['start-add', 'start-move', 'start-remove', 'start-team'],
  AI: ['ai-waypoint-add', 'ai-waypoint-move', 'ai-waypoint-remove', 'ai-area', 'ai-lane'],
};
export const ALL_TOOLS: readonly ToolId[] = Object.values(TOOL_GROUPS).flat();

export interface ToolOptions {
  // brush
  size: number; strength: number; falloff: Falloff; shape: Shape;
  /** Flatten: the height to flatten to (world units); null flattens to the height under the first click. Plateau: the level step. */
  flattenHeight: number | null; level: number;
  // texture
  texture: number; fillBy: 'type' | 'slope'; slopeMin: number; slopeMax: number; replaceInBrush: boolean;
  autoGround: number[]; autoRock: number; autoSlope: number;
  // passability brushes use `size`, `shape`
  // objects
  template: string; owner: string; angle: number; snap: number;
  scatterTemplates: string[]; scatterSpacing: number; scatterCount: number; seed: number;
  // roads
  roadType: string; bridgeTemplate: string;
  // water
  waterHeight: number; riverWidth: number;
  // players and AI
  team: number | null; aiLabel: string; aiTarget: number; areaName: string;
}

export function defaultToolOptions(): ToolOptions {
  return {
    size: 60, strength: 2, falloff: 'smooth', shape: 'circle', flattenHeight: null, level: 20,
    texture: 0, fillBy: 'type', slopeMin: 0, slopeMax: 1000, replaceInBrush: false, autoGround: [0], autoRock: 0, autoSlope: 6,
    template: '', owner: 'neutral', angle: 0, snap: 0,
    scatterTemplates: [], scatterSpacing: 40, scatterCount: 12, seed: 1,
    roadType: '', bridgeTemplate: '',
    waterHeight: 20, riverWidth: 60,
    team: null, aiLabel: 'center', aiTarget: 1, areaName: 'CombatZone',
  };
}

/** What the view draws for the tool in use. */
export type ToolPreview =
  | { kind: 'brush'; center: Pt; radius: number; shape: Shape }
  | { kind: 'polyline'; points: Pt[]; closed: boolean }
  | { kind: 'line'; a: Pt; b: Pt; width: number }
  | { kind: 'ghost'; at: Pt; angle: number; ref: EntityRef | null }
  | { kind: 'point'; at: Pt };

export interface ToolEnv {
  /** Paths the compiler derives (not stored in the source), so the waypoint tools can start from them. */
  derivedPaths?: () => PickOptions['derivedPaths'];
  /** Called with a message when a command is refused (the status line shows it). */
  onError?: (message: string) => void;
  /** Called with the thing the select tool picked. */
  onPick?: (ref: EntityRef | null, additive: boolean) => void;
  /** Called after a command went through, with what it made (a new object's uid, for example). */
  onApplied?: (cmd: EditCommand, uids: string[]) => void;
  /** Called by the eyedropper with what it read. */
  onSample?: (s: { height: number; texture: number }) => void;
}

export interface Tool {
  readonly id: ToolId;
  options: ToolOptions;
  /** A short hint for the status line. */
  readonly hint: string;
  readonly preview: ToolPreview | null;
  hover(p: Pt): void;
  down(p: Pt, modifiers?: { shift?: boolean }): void;
  move(p: Pt): void;
  up(p: Pt): void;
  /** Ends a polyline gesture (double click or Enter). */
  commit(): void;
  /** Throws away a gesture in progress (Escape). */
  cancel(): void;
}

const HEIGHT_MODES: Partial<Record<ToolId, HeightMode>> = { raise: 'raise', lower: 'lower', smooth: 'smooth', flatten: 'flatten', plateau: 'plateau', noise: 'noise' };
const PASS_VALUE: Partial<Record<ToolId, 0 | 1 | 2>> = { 'pass-block': 1, 'pass-open': 2, 'pass-clear': 0 };

const HINTS: Record<ToolId, string> = {
  select: 'Click to select; Shift adds', raise: 'Drag to raise the ground', lower: 'Drag to lower the ground', smooth: 'Drag to smooth', flatten: 'Drag to flatten to the clicked or typed height',
  plateau: 'Drag to snap the ground to levels', noise: 'Drag to roughen', ramp: 'Drag from the low end to the high end', eyedropper: 'Click to read the height and texture',
  paint: 'Drag to paint the texture', fill: 'Click to fill a connected area', replace: 'Click to replace the clicked texture with the chosen one', autopaint: 'Click to re-run the biome rules around the point',
  'pass-block': 'Drag to force cells impassable', 'pass-open': 'Drag to force cells passable (a ramp)', 'pass-clear': 'Drag to clear the override',
  'object-place': 'Click to place the template', 'object-move': 'Drag an object', 'object-rotate': 'Drag around an object to turn it', 'object-delete': 'Click an object to delete it',
  'object-duplicate': 'Click an object to duplicate it', 'object-scatter': 'Click to scatter the templates', 'object-erase': 'Click to erase the objects in the brush',
  road: 'Click points; Enter to finish', bridge: 'Click both ends', 'water-polygon': 'Click points; Enter to close the pond', 'water-river': 'Click the course; Enter to finish', 'water-flood': 'Click low ground to flood to the set height',
  'start-add': 'Click to add a start position', 'start-move': 'Drag a start', 'start-remove': 'Click a start to remove it', 'start-team': 'Click a start to set its team',
  'ai-waypoint-add': 'Click near a path to add a waypoint', 'ai-waypoint-move': 'Drag a waypoint', 'ai-waypoint-remove': 'Click a waypoint to remove it', 'ai-area': 'Click the corners; Enter to finish', 'ai-lane': 'Click the lane\'s control points; Enter to set it for the chosen role and start',
};

class BaseTool implements Tool {
  hoverAt: Pt | null = null;
  constructor(readonly id: ToolId, protected readonly doc: MapDoc, public options: ToolOptions, protected readonly env: ToolEnv = {}) {}
  get hint(): string { return HINTS[this.id]; }
  get preview(): ToolPreview | null { return null; }
  hover(p: Pt): void { this.hoverAt = p; }
  down(_p: Pt, _m?: { shift?: boolean }): void { /* a tool overrides what it uses */ }
  move(p: Pt): void { this.hoverAt = p; }
  up(_p: Pt): void { /* */ }
  commit(): void { /* */ }
  cancel(): void { /* */ }

  protected snapped(p: Pt): Pt {
    const s = this.options.snap;
    return s > 0 ? [round3(Math.round(p[0] / s) * s), round3(Math.round(p[1] / s) * s)] : [round3(p[0]), round3(p[1])];
  }

  protected run(cmd: EditCommand): string[] | null {
    try {
      const r = this.doc.apply(cmd);
      this.env.onApplied?.(cmd, r.uids);
      return r.uids;
    } catch (e) {
      if (!(e instanceof EditError)) throw e;
      this.env.onError?.(e.message);
      return null;
    }
  }

  protected pickAt(p: Pt, kinds: readonly EntityKind[], radius = Math.max(20, this.options.size * 0.3)): EntityRef | null {
    const d = this.env.derivedPaths?.();
    return pick(this.doc.folder.doc, p, radius, { kinds, ...(d === undefined ? {} : { derivedPaths: d }) });
  }
}

// ── brush strokes

class BrushTool extends BaseTool {
  private stroke: Stroke | null = null;
  private last: Pt | null = null;

  override get preview(): ToolPreview | null {
    return this.hoverAt === null ? null : { kind: 'brush', center: this.hoverAt, radius: this.options.size, shape: this.options.shape };
  }

  private header(p: Pt): Extract<EditCommand, { op: 'height.brush' | 'paint.brush' | 'pass.brush' }> {
    const o = this.options;
    const base = { size: o.size, shape: o.shape, falloff: o.falloff };
    const mode = HEIGHT_MODES[this.id];
    if (mode !== undefined) {
      return { op: 'height.brush', args: { ...base, strength: o.strength, mode, points: [], ...(mode === 'flatten' ? { target: o.flattenHeight ?? this.doc.heightAt(p[0], p[1]) } : {}), ...(mode === 'plateau' ? { level: o.level } : {}), ...(mode === 'noise' ? { seed: o.seed } : {}) } };
    }
    if (this.id === 'paint') return { op: 'paint.brush', args: { ...base, texture: o.texture, points: [] } };
    return { op: 'pass.brush', args: { ...base, value: PASS_VALUE[this.id] ?? 0, points: [] } };
  }

  override down(p: Pt): void {
    try {
      this.stroke = this.doc.beginStroke(this.header(p));
      this.stroke.add([p]);
      this.last = p;
    } catch (e) {
      this.stroke = null;
      if (!(e instanceof EditError)) throw e;
      this.env.onError?.(e.message);
    }
  }

  override move(p: Pt): void {
    this.hoverAt = p;
    if (this.stroke === null || this.last === null) return;
    // a quick drag skips pixels: fill the gap with points a quarter of the brush apart so the stroke has no beads
    const step = Math.max(5, this.options.size * 0.25);
    const d = dist(this.last, p);
    if (d < step) return;
    const n = Math.floor(d / step);
    const pts: Pt[] = [];
    for (let k = 1; k <= n; k++) pts.push([round3(this.last[0] + ((p[0] - this.last[0]) * k) / n), round3(this.last[1] + ((p[1] - this.last[1]) * k) / n)]);
    try { this.stroke.add(pts); } catch (e) { this.stroke = null; if (!(e instanceof EditError)) throw e; this.env.onError?.(e.message); return; }
    this.last = pts[pts.length - 1] as Pt;
  }

  override up(p: Pt): void {
    if (this.stroke === null) return;
    this.move(p);
    const s = this.stroke;
    this.stroke = null;
    this.last = null;
    const done = s.commit();
    if (done !== null) this.env.onApplied?.(done.cmd, []);
  }

  override cancel(): void {
    this.stroke?.cancel();
    this.stroke = null;
    this.last = null;
  }
}

// ── single clicks and drags

class ClickTool extends BaseTool {
  private dragRef: EntityRef | null = null;
  private dragFrom: Pt | null = null;
  private dragTo: Pt | null = null;
  private first: Pt | null = null;
  private poly: Pt[] = [];

  override get preview(): ToolPreview | null {
    const o = this.options;
    switch (this.id) {
      case 'ramp': return this.first !== null && this.hoverAt !== null ? { kind: 'line', a: this.first, b: this.hoverAt, width: o.size * 2 } : null;
      case 'bridge': return this.first !== null && this.hoverAt !== null ? { kind: 'line', a: this.first, b: this.hoverAt, width: 20 } : null;
      case 'road': case 'water-polygon': case 'water-river': case 'ai-area': case 'ai-lane':
        return this.poly.length === 0 ? null : { kind: 'polyline', points: this.hoverAt === null ? this.poly : [...this.poly, this.hoverAt], closed: this.id === 'water-polygon' || this.id === 'ai-area' };
      case 'object-move': case 'start-move': case 'ai-waypoint-move':
        return this.dragTo === null ? null : { kind: 'ghost', at: this.dragTo, angle: 0, ref: this.dragRef };
      case 'object-rotate': return this.dragTo !== null && this.dragFrom !== null ? { kind: 'line', a: this.dragFrom, b: this.dragTo, width: 4 } : null;
      case 'object-scatter': case 'object-erase': case 'autopaint': return this.hoverAt === null ? null : { kind: 'brush', center: this.hoverAt, radius: o.size, shape: 'circle' };
      case 'object-place': return this.hoverAt === null ? null : { kind: 'ghost', at: this.snapped(this.hoverAt), angle: o.angle, ref: null };
      default: return this.hoverAt === null ? null : { kind: 'point', at: this.hoverAt };
    }
  }

  override down(p: Pt, m: { shift?: boolean } = {}): void {
    const o = this.options;
    switch (this.id) {
      case 'select': this.env.onPick?.(this.pickAt(p, ['object', 'start', 'aiPath', 'road', 'bridge', 'water', 'aiArea']), m.shift === true); return;
      case 'ramp': this.first = p; return;
      case 'eyedropper': {
        const s = { height: this.doc.heightAt(p[0], p[1]), texture: this.doc.paintAt(p[0], p[1]) };
        o.flattenHeight = round3(s.height);
        if (s.texture !== 255) o.texture = s.texture;
        this.env.onSample?.(s);
        return;
      }
      case 'fill': this.run({ op: 'paint.fill', args: { at: p, texture: o.texture, by: o.fillBy, slopeMin: o.slopeMin, slopeMax: o.slopeMax } }); return;
      case 'replace': {
        const from = this.doc.paintAt(p[0], p[1]);
        this.run({ op: 'paint.replace', args: { from, to: o.texture, ...(o.replaceInBrush ? { center: p, radius: o.size } : {}) } });
        return;
      }
      case 'autopaint': this.run({ op: 'paint.auto', args: { ground: o.autoGround, rock: o.autoRock, slope: o.autoSlope, seed: o.seed, center: p, radius: o.size } }); return;
      case 'object-place': this.run({ op: 'object.place', args: { template: o.template, pos: this.snapped(p), angle: o.angle, owner: o.owner } }); return;
      case 'object-move': case 'object-rotate': {
        const r = this.pickAt(p, ['object']);
        if (r === null) return;
        this.dragRef = r;
        this.dragFrom = (this.doc.folder.doc.objects.find((x) => x.uid === (r as { uid: string }).uid)?.pos ?? p) as Pt;
        this.dragTo = this.id === 'object-move' ? this.dragFrom : p;
        return;
      }
      case 'object-delete': { const r = this.pickAt(p, ['object']); if (r?.kind === 'object') this.run({ op: 'object.remove', args: { uid: r.uid } }); return; }
      case 'object-duplicate': { const r = this.pickAt(p, ['object']); if (r?.kind === 'object') this.run({ op: 'object.duplicate', args: { uid: r.uid, offset: [20, 20] } }); return; }
      case 'object-scatter':
        this.run({ op: 'object.scatter', args: { center: p, radius: o.size, templates: o.scatterTemplates, minDistance: o.scatterSpacing, count: o.scatterCount, seed: o.seed, owner: o.owner } });
        o.seed++;
        return;
      case 'object-erase': this.run({ op: 'object.erase', args: { center: p, radius: o.size, ...(o.scatterTemplates.length > 0 ? { templates: o.scatterTemplates } : {}) } }); return;
      case 'road': case 'water-polygon': case 'water-river': case 'ai-area': case 'ai-lane': this.poly.push(this.snapped(p)); return;
      case 'bridge':
        if (this.first === null) this.first = this.snapped(p);
        else { this.run({ op: 'bridge.add', args: { template: o.bridgeTemplate, from: this.first, to: this.snapped(p) } }); this.first = null; }
        return;
      case 'water-flood': this.run({ op: 'water.flood', args: { at: p, height: o.waterHeight } }); return;
      case 'start-add': this.run({ op: 'player.add', args: { start: this.snapped(p), team: o.team } }); return;
      case 'start-move': {
        const r = this.pickAt(p, ['start'], 40);
        if (r?.kind === 'start') { this.dragRef = r; this.dragTo = this.doc.folder.doc.players[r.index - 1]?.start ?? p; }
        return;
      }
      case 'start-remove': { const r = this.pickAt(p, ['start'], 40); if (r?.kind === 'start') this.run({ op: 'player.remove', args: { index: r.index } }); return; }
      case 'start-team': { const r = this.pickAt(p, ['start'], 40); if (r?.kind === 'start') this.run({ op: 'player.team', args: { index: r.index, team: o.team } }); return; }
      case 'ai-waypoint-add': this.addWaypoint(p); return;
      case 'ai-waypoint-move': {
        const r = this.pickAt(p, ['aiPath'], 30);
        if (r?.kind === 'aiPath') { this.dragRef = r; this.dragTo = p; }
        return;
      }
      case 'ai-waypoint-remove': {
        const r = this.pickAt(p, ['aiPath'], 30);
        if (r?.kind === 'aiPath') this.run({ op: 'ai.waypoint.remove', args: { label: r.label, target: r.target, index: r.index } });
        return;
      }
      default: return;
    }
  }

  /** The points of the path the tool is set to: the hand-made one if there is one, else the derived one. */
  private pathPoints(label: string, target: number): { points: Pt[]; stored: boolean } | null {
    const mine = this.doc.folder.doc.ai.paths.find((x) => x.label === label && x.target === target);
    if (mine !== undefined) return { points: mine.points, stored: true };
    const d = this.env.derivedPaths?.()?.find((x) => x.label === label && x.target === target);
    return d === undefined ? null : { points: d.points.map((q) => [q[0], q[1]] as Pt), stored: false };
  }

  private addWaypoint(p: Pt): void {
    const o = this.options;
    const path = this.pathPoints(o.aiLabel, o.aiTarget);
    if (path === null) { this.env.onError?.(`There is no path ${o.aiLabel} for start ${o.aiTarget} to add to`); return; }
    // insert after the point whose segment is nearest to the click (or at the end when the click is past the last point)
    let best = path.points.length;
    let bestD = Infinity;
    for (let i = 0; i + 1 < path.points.length; i++) {
      const d = distToSegment(p, path.points[i] as Pt, path.points[i + 1] as Pt);
      if (d < bestD) { bestD = d; best = i + 1; }
    }
    this.run({ op: 'ai.waypoint.add', args: { label: o.aiLabel, target: o.aiTarget, index: best, point: this.snapped(p), ...(path.stored ? {} : { base: path.points }) } });
  }

  override move(p: Pt): void {
    this.hoverAt = p;
    if (this.dragRef !== null) this.dragTo = p;
  }

  override up(p: Pt): void {
    const o = this.options;
    if (this.id === 'ramp' && this.first !== null) {
      const a = this.first;
      this.first = null;
      if (dist(a, p) > 5) this.run({ op: 'height.ramp', args: { from: a, to: p, width: o.size * 2 } });
      return;
    }
    const ref = this.dragRef;
    if (ref === null) return;
    this.dragRef = null;
    const to = this.dragTo ?? p;
    this.dragTo = null;
    const from = this.dragFrom;
    this.dragFrom = null;
    if (this.id === 'object-move' && ref.kind === 'object') this.run({ op: 'object.move', args: { uid: ref.uid, pos: this.snapped(p) } });
    else if (this.id === 'object-rotate' && ref.kind === 'object' && from !== null) this.run({ op: 'object.rotate', args: { uid: ref.uid, angle: round3(dmath.atan2(to[1] - from[1], to[0] - from[0])) } });
    else if (this.id === 'start-move' && ref.kind === 'start') this.run({ op: 'player.move', args: { index: ref.index, pos: this.snapped(p) } });
    else if (this.id === 'ai-waypoint-move' && ref.kind === 'aiPath') {
      const path = this.pathPoints(ref.label, ref.target);
      this.run({ op: 'ai.waypoint.move', args: { label: ref.label, target: ref.target, index: ref.index, point: this.snapped(p) } });
      if (path !== null && !path.stored) this.env.onError?.(`${ref.label}${ref.target} is derived: add a waypoint first to take it by hand`);
    }
  }

  override commit(): void {
    const o = this.options;
    const pts = this.poly;
    this.poly = [];
    if (pts.length === 0) return;
    switch (this.id) {
      case 'road': this.run({ op: 'road.add', args: { type: o.roadType, points: pts } }); return;
      case 'water-polygon': this.run({ op: 'water.add', args: { kind: 'standing', height: o.waterHeight, points: pts } }); return;
      case 'water-river': {
        const poly = riverPolygon(pts, o.riverWidth);
        if (poly === null) { this.env.onError?.('A river needs at least 2 points'); return; }
        this.run({ op: 'water.add', args: { kind: 'river', height: o.waterHeight, points: poly, riverStart: 0 } });
        return;
      }
      case 'ai-area': this.run({ op: 'ai.area.set', args: { name: o.areaName, points: pts } }); return;
      case 'ai-lane': this.run({ op: 'ai.lane.set', args: { role: o.aiLabel, target: o.aiTarget, points: pts } }); return;
      default: return;
    }
  }

  override cancel(): void {
    this.poly = [];
    this.first = null;
    this.dragRef = null;
    this.dragTo = null;
    this.dragFrom = null;
  }
}

/** The outline of a river of `width` along a course: the left bank forward, the right bank back. Null for a course of fewer than 2 points. */
export function riverPolygon(course: readonly Pt[], width: number): Pt[] | null {
  if (course.length < 2) return null;
  const half = width / 2;
  const left: Pt[] = [];
  const right: Pt[] = [];
  course.forEach((p, i) => {
    const a = course[Math.max(0, i - 1)] as Pt;
    const b = course[Math.min(course.length - 1, i + 1)] as Pt;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    left.push([round3(p[0] + nx * half), round3(p[1] + ny * half)]);
    right.push([round3(p[0] - nx * half), round3(p[1] - ny * half)]);
  });
  return [...left, ...right.reverse()];
}

const BRUSH_TOOLS: readonly ToolId[] = ['raise', 'lower', 'smooth', 'flatten', 'plateau', 'noise', 'paint', 'pass-block', 'pass-open', 'pass-clear'];

export function createTool(id: ToolId, doc: MapDoc, options: ToolOptions = defaultToolOptions(), env: ToolEnv = {}): Tool {
  if (!ALL_TOOLS.includes(id)) throw new Error(`unknown tool "${id}"`);
  return BRUSH_TOOLS.includes(id) ? new BrushTool(id, doc, options, env) : new ClickTool(id, doc, options, env);
}
