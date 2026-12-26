// The line-target order (FI-6a-10), the client's half, as data. A power whose button says `needTargetLine:<max>` is aimed by pressing at A, dragging a line and releasing at B: the line is
// clamped to `max` long (the sim refuses a longer one, `lineVerdict`), and the release is one `specialPower` command carrying `pos: A` and `to: B`. Pure: the pointer handling and the
// drawing (apps/game/src/ui/lineCursor.ts) are the app's, and a designer may change them freely; this file only knows the geometry, the command and what the ruleset says lands on the
// line (`lineMarksFrom`), so the cursor can show it.
import type { Command, ObjectId, Vec2 } from '@threat-command/sim';
import type { TargetingState } from './targeting';

/** A drag shorter than this (world units) is a click, not a line: it issues nothing. */
export const LINE_MIN_LENGTH = 1;

/**
 * B, pulled back along the drag onto the circle of radius `max` about A when it lies farther out. Square roots and comparisons only. The result always passes the sim's own test
 * (`lineVerdict`: the squared length at most `max * max`): scaling by `max / length` in floating point lands a third of the time a hair outside it (1600.0000000000002), and the sim
 * refused those lines as an invalid target, so the factor is trimmed until the end is inside (a trim of 1e-12 of the line, far below anything the eye or the sim can tell apart).
 */
export function clampLineEnd(a: Vec2, b: Vec2, max: number): Vec2 {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d2 = dx * dx + dy * dy;
  const cap = max * max;
  if (d2 <= cap) return { x: b.x, y: b.y };
  const k = max / Math.sqrt(d2);
  for (let trim = 0; trim < 0.5; trim = trim === 0 ? 1e-12 : trim * 8) {
    const x = a.x + dx * k * (1 - trim);
    const y = a.y + dy * k * (1 - trim);
    const ex = x - a.x;
    const ey = y - a.y;
    if (ex * ex + ey * ey <= cap) return { x, y };
  }
  return { x: a.x, y: a.y };
}

/** The length of the line A to B. */
export function lineLength(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * The length rule a line power holds the drawn line to: at least `min` and at most `max` long. Past the cap the line is pulled back onto it (`clamp`: the Comet, Hardline) or refused
 * (`refuse`: the Strike Corridor, whose line is the aircraft's track and the bombed strip, so a longer line is not quietly shortened; the sim refuses it too, `invalidTarget`).
 */
export interface LineRule { min: number; max: number; overMax: 'clamp' | 'refuse' }

/** A power's rule from the button's maximum and what the ruleset says about its line (`lineMarksFrom`); a power with no word on it takes any line from a click's length up, clamped. */
export function lineRuleOf(max: number, marks: LineMarks | null | undefined): LineRule {
  const min = marks?.min !== undefined && marks.min > LINE_MIN_LENGTH ? marks.min : LINE_MIN_LENGTH;
  return { min, max, overMax: marks?.refuseLong === true ? 'refuse' : 'clamp' };
}

/** Why a drawn line would be refused: shorter than the rule's minimum, or (a `refuse` rule) longer than its maximum. */
export type LineFault = 'short' | 'long';

/** A drag held to its rule: the pointer's own length, the end the command would carry (clamped on a `clamp` rule; null when refused) and the fault, if any. The sim's own squared tests. */
export interface LineCheck { length: number; end: Vec2 | null; fault: LineFault | null }

export function lineCheck(rule: LineRule, a: Vec2, pointer: Vec2): LineCheck {
  const dx = pointer.x - a.x;
  const dy = pointer.y - a.y;
  const d2 = dx * dx + dy * dy;
  const length = Math.sqrt(d2);
  if (rule.overMax === 'refuse' && !(d2 <= rule.max * rule.max)) return { length, end: null, fault: 'long' };
  const end = clampLineEnd(a, pointer, rule.max);
  const ex = end.x - a.x;
  const ey = end.y - a.y;
  if (!(ex * ex + ey * ey >= rule.min * rule.min)) return { length, end: null, fault: 'short' };
  return { length, end, fault: null };
}

/** What the player is told when a release sends nothing: the line's fault in the words of what the cursor drew (the dashed circle of the shortest line, the arc of the longest). */
export function lineRefusal(rule: LineRule | undefined, a: Vec2, b: Vec2): string {
  const fault = rule === undefined ? null : lineCheck(rule, a, b).fault;
  if (fault === 'long') return 'Line too long: release inside the arc';
  if (fault === 'short' && rule !== undefined && rule.min > LINE_MIN_LENGTH) return 'Line too short: release outside the dashed circle';
  return 'Drag out a line';
}

/**
 * The command a released drag becomes, or null when the state is not a line aim, nothing can fire it, or the line breaks the power's rule (`rule`; by default any line longer than a
 * click, clamped to the button's maximum).
 */
export function lineCommand(state: TargetingState, player: number, a: Vec2, b: Vec2, rule?: LineRule): Command | null {
  if (state.target.kind !== 'line') return null;
  const check = lineCheck(rule ?? lineRuleOf(state.target.max, null), a, b);
  if (check.end === null) return null;
  const aim = { pos: { x: a.x, y: a.y }, to: check.end };
  if (state.shortcut) return { type: 'specialPowerShortcut', player, power: state.power, ...aim };
  const objects: ObjectId[] = [...state.sources];
  return objects.length === 0 ? null : { type: 'specialPower', player, objects, power: state.power, ...aim };
}

// ── what the cursor shows while the line is drawn (apps/game/src/ui/lineCursor.ts draws it) ─────────────────────────────────────────────────────────

/** The drag as the cursor needs it: B clamped to `max`, the pointer's own ground point, whether the pointer is past the cap, and how much of the cap the line uses (0..1). */
export interface LineAim { a: Vec2; b: Vec2; pointer: Vec2; clamped: boolean; reach: number }

export function lineAim(a: Vec2, pointer: Vec2, max: number): LineAim {
  const b = clampLineEnd(a, pointer, max);
  const dx = pointer.x - a.x;
  const dy = pointer.y - a.y;
  const clamped = dx * dx + dy * dy > max * max;
  return { a: { x: a.x, y: a.y }, b, pointer: { x: pointer.x, y: pointer.y }, clamped, reach: max > 0 ? Math.min(1, lineLength(a, b) / max) : 0 };
}

/** `count` points spread evenly from A to B, both ends included (point i is A + i/(count-1) of the line, as the Comet's run drops its bombs, docs/components/line-run.md). One point is A. */
export function lineDropPoints(a: Vec2, b: Vec2, count: number): Vec2[] {
  const n = Math.max(0, Math.floor(count));
  if (n === 0) return [];
  if (n === 1) return [{ x: a.x, y: a.y }];
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) { const t = i / (n - 1); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
  return out;
}

/** A piece of the circle of radius `max` about A, `halfAngle` radians either side of the direction A to `toward`, as `steps + 1` ground points: where the cap lies, drawn near B. Empty with no direction. */
export function reachArc(a: Vec2, toward: Vec2, max: number, halfAngle: number, steps: number): Vec2[] {
  const dx = toward.x - a.x;
  const dy = toward.y - a.y;
  if (dx === 0 && dy === 0) return [];
  const mid = Math.atan2(dy, dx);
  const n = Math.max(1, Math.floor(steps));
  const out: Vec2[] = [];
  for (let i = 0; i <= n; i++) { const ang = mid - halfAngle + (2 * halfAngle * i) / n; out.push({ x: a.x + Math.cos(ang) * max, y: a.y + Math.sin(ang) * max }); }
  return out;
}

/** What a line power marks along its line: `count` effects spread from A to B, each `radius` wide on the ground (0: drawn as a point). */
export interface LineMarks {
  count: number; radius: number;
  /** A power that makes one object every `spacing` (`power.lineSpawn`, the Strike Corridor's bombs) has no fixed count: `count` is then 0 and the line's length decides it (`lineMarkCount`). */
  spacing?: number;
  /** The marks overlap into one strip (the Strike Corridor's bombs, 40 apart and 45 wide): the cursor draws the strip, not each circle. */
  strip?: boolean;
  /** The shortest line the power takes (absent: any line longer than a click). */
  min?: number;
  /** A line longer than the button's maximum is refused, not clamped (`LineRule`). */
  refuseLong?: boolean;
  /** Aircraft fly the line in from behind A, this many: the cursor marks the approach. */
  approach?: number;
}

/** Where the marks of a line A to B land: one every `spacing` from A, the last at or before B (as the sim lays them, `lineSpawnLayout`, `strikePoints`), else the fixed count spread A to B. */
export function lineMarkPoints(marks: LineMarks, a: Vec2, b: Vec2): Vec2[] {
  const len = lineLength(a, b);
  const n = lineMarkCount(marks, len);
  if (marks.spacing === undefined || !(marks.spacing > 0) || n <= 1 || !(len > 0)) return lineDropPoints(a, b, n);
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) out.push({ x: a.x + ux * marks.spacing * i, y: a.y + uy * marks.spacing * i });
  return out;
}

/** The outline of the strip a run bombs: every ground point within `radius` of the segment A to B, as a closed loop (a capsule: the cap about B, then the cap about A). */
export function stripOutline(a: Vec2, b: Vec2, radius: number, stepsPerEnd = 12): Vec2[] {
  const len = lineLength(a, b);
  const dir = len > 0 ? Math.atan2(b.y - a.y, b.x - a.x) : 0;
  const n = Math.max(2, Math.floor(stepsPerEnd));
  const out: Vec2[] = [];
  for (let i = 0; i <= n; i++) { const ang = dir + Math.PI / 2 - (Math.PI * i) / n; out.push({ x: b.x + Math.cos(ang) * radius, y: b.y + Math.sin(ang) * radius }); }
  for (let i = 0; i <= n; i++) { const ang = dir - Math.PI / 2 - (Math.PI * i) / n; out.push({ x: a.x + Math.cos(ang) * radius, y: a.y + Math.sin(ang) * radius }); }
  return out;
}

/** How many marks a line of `length` carries: the power's fixed count, or one every `spacing` from A (a line of 400 at spacing 50: 9, as the sim makes them, `lineSpawnLayout`). */
export function lineMarkCount(marks: LineMarks, length: number): number {
  if (marks.spacing === undefined || !(marks.spacing > 0)) return marks.count;
  return Number.isFinite(length) && length > 0 ? Math.floor(length / marks.spacing + 1e-9) + 1 : 0;
}

interface RulesObject {
  id?: string;
  geometry?: { majorRadius?: number; minorRadius?: number };
  components?: readonly { type: string; config?: unknown }[];
  weaponSets?: readonly { weapons?: readonly { slot: string; ref: string | null }[] }[];
}
interface RulesWeapon { id: string; damage?: { primaryRadius?: number } }

/**
 * The marks of each line power, by special-power id, read from the ruleset's objects and weapons: the Comet's run (`lineRun`) drops `bombs` rounds of the weapon in its `slot`, each
 * that weapon's `primaryRadius` wide. A line power with no entry here draws the line alone; the FI-7 powers (Hardline, Smoke Line, Deep Bore) add their component here when they have one.
 */
export function lineMarksFrom(objects: readonly RulesObject[], weapons: readonly RulesWeapon[]): Map<string, LineMarks> {
  const radius = new Map<string, number>();
  for (const w of weapons) { const r = w.damage?.primaryRadius; if (typeof r === 'number' && Number.isFinite(r) && r > 0) radius.set(w.id, r); }
  const out = new Map<string, LineMarks>();
  const footprint = new Map<string, number>();
  for (const o of objects) {
    const r = o.geometry?.majorRadius;
    if (typeof o.id === 'string' && typeof r === 'number' && Number.isFinite(r) && r > 0) footprint.set(o.id, r);
  }
  for (const o of objects) {
    for (const c of o.components ?? []) {
      if (c.type === 'power.lineSpawn') {
        // one footprint per made object, the template's box (its larger half-extent, `geometry.majorRadius`)
        const s = (c.config ?? {}) as { specialPower?: unknown; template?: unknown; count?: unknown; spacing?: unknown };
        if (typeof s.specialPower !== 'string' || out.has(s.specialPower)) continue;
        const radius = typeof s.template === 'string' ? footprint.get(s.template) ?? 0 : 0;
        if (typeof s.spacing === 'number' && s.spacing > 0) out.set(s.specialPower, { count: 0, radius, spacing: s.spacing });
        else if (typeof s.count === 'number' && Number.isFinite(s.count) && s.count >= 1) out.set(s.specialPower, { count: Math.floor(s.count), radius });
        continue;
      }
      if (c.type === 'power.strikeCorridor') {
        // the Strike Corridor: a bomb every `spacing` from A, each the blast of the weapon in its aircraft's `strikeRun` slot; the line held to `minLength`..max and refused past it
        const s = (c.config ?? {}) as { specialPower?: unknown; template?: unknown; count?: unknown; spacing?: unknown; minLength?: unknown };
        if (typeof s.specialPower !== 'string' || out.has(s.specialPower) || typeof s.spacing !== 'number' || !(s.spacing > 0)) continue;
        const striker = objects.find((t) => t.id === s.template);
        const slot = (striker?.components?.find((k) => k.type === 'strikeRun')?.config as { slot?: unknown } | undefined)?.slot;
        let r = 0;
        for (const set of striker?.weaponSets ?? []) {
          const ref = set.weapons?.find((w) => w.slot === slot)?.ref;
          if (typeof ref === 'string' && radius.has(ref)) { r = radius.get(ref) as number; break; }
        }
        const m: LineMarks = { count: 0, radius: r, spacing: s.spacing, strip: r > 0 && s.spacing < 2 * r, refuseLong: true };
        if (typeof s.minLength === 'number' && Number.isFinite(s.minLength) && s.minLength > 0) m.min = s.minLength;
        if (typeof s.count === 'number' && Number.isFinite(s.count) && s.count >= 1) m.approach = Math.floor(s.count);
        out.set(s.specialPower, m);
        continue;
      }
      if (c.type !== 'lineRun') continue;
      const cfg = (c.config ?? {}) as { specialPower?: unknown; bombs?: unknown; slot?: unknown };
      if (typeof cfg.specialPower !== 'string' || out.has(cfg.specialPower)) continue;
      const count = typeof cfg.bombs === 'number' && Number.isFinite(cfg.bombs) ? Math.max(0, Math.floor(cfg.bombs)) : 0;
      if (count === 0) continue;
      let r = 0;
      for (const set of o.weaponSets ?? []) {
        const ref = set.weapons?.find((w) => w.slot === cfg.slot)?.ref;
        if (typeof ref === 'string' && radius.has(ref)) { r = radius.get(ref) as number; break; }
      }
      out.set(cfg.specialPower, { count, radius: r });
    }
  }
  return out;
}
