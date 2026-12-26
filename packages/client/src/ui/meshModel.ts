// Argent's Mesh as the person sees it (docs/plans/2050-faction-identity.md section 4.1, docs/components/mesh.md): the ground the person's joined nodes cover, drawn as one outline
// round the union of their circles over a faint wash, the reach of the anchors a new node joins through, and the circle a node being placed would add. Pure geometry and words: the
// sim worker's marks (apps/game/src/sim/meshFacts.ts) in, world-space shapes out; the app projects them onto the screen (ui/meshOverlay.ts).
//
// When it shows: while placing a Mesh node (the Relay Pylon), and while the selection holds one of the person's own Mesh nodes or armed units. A node being placed shows its circle at
// the pointer, cyan when it would join and grey with a line of words when it would stand out of every anchor's reach and give nothing. The minimap carries the cover all the time
// (`meshMinimapLayer`), and a unit inside wears a cyan diamond on its health bar (`inside`; the rule is render/overlayRules.ts `showMeshMark`).

export interface Pt { x: number; y: number }
export interface Circle { x: number; y: number; r: number }

/** A Mesh node's template, as the sim worker reads its `aura` config (`TemplateInfo.mesh`): its radius, and the anchors and reach it joins through (none: it always joins). */
export interface MeshNodeFacts { radius: number; reach: number; anchors: readonly string[] }

/** One of the person's Mesh nodes this tick: where it stands, its radius, and whether it is joined (sim worker `meshMarksOf`). */
export interface MeshNodeMark { id: number; x: number; y: number; r: number; joined: boolean }
/** One of the person's live anchors (the Command Hub, a Relay Drop's anchor): what nodes join through. */
export interface MeshAnchorMark { id: number; template: string; x: number; y: number }
/**
 * The person's Mesh this tick; the worker sends none to a side with no Mesh node. `inside`: the person's own armed objects that are not nodes and carry the Mesh's range bonus
 * now (the sim's `mesh` flag read back), ascending id, for the mark over their health bar.
 */
export interface MeshMarks { nodes: MeshNodeMark[]; anchors: MeshAnchorMark[]; inside: number[] }

/** Argent's lamp cyan: the Mesh's colour on the ground, on the minimap and in the mark over a health bar (`--mesh` in styles.css, `--fa-argent` in the 2050 theme). */
export const MESH_CYAN = '#6fd3ec';

/** The selection's Mesh facts (sim worker `meshSelectionOf`): the selected own armed objects, which of them the Mesh reaches, the selected own nodes, which of them are joined. */
export interface MeshSelection { armed: number; inside: number; nodes: number; joined: number; /** The Mesh's range bonus, percent (25). */ bonus: number }

const sq = (a: Pt, b: Pt): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

/** `n` points round a circle, counter-clockwise from +x. */
export function circlePoints(c: Circle, n = 72): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push({ x: c.x + Math.cos(a) * c.r, y: c.y + Math.sin(a) * c.r });
  }
  return out;
}

/** The circles with each repeat dropped (two nodes on one spot draw one circle), and every circle that lies wholly inside another. */
function distinct(circles: readonly Circle[]): Circle[] {
  const out: Circle[] = [];
  for (const c of circles) {
    if (!(c.r > 0)) continue;
    if (out.some((o) => Math.abs(o.x - c.x) < 0.5 && Math.abs(o.y - c.y) < 0.5 && Math.abs(o.r - c.r) < 0.5)) continue;
    out.push(c);
  }
  return out.filter((c, i) => !out.some((o, j) => j !== i && o.r > c.r && Math.sqrt(sq(o, c)) + c.r <= o.r));
}

/**
 * The outline of the union of `circles`: for each circle, the runs of its edge that lie outside every other circle, each run a polyline of world points. A run's ends are found to
 * within a hundredth of a step, so the outline closes where two circles cross instead of leaving a notch. A circle no other touches is one closed run (first point repeated).
 */
export function meshOutline(circles: readonly Circle[], steps = 96): Pt[][] {
  const cs = distinct(circles);
  const runs: Pt[][] = [];
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i] as Circle;
    const others = cs.filter((_, j) => j !== i);
    const at = (a: number): Pt => ({ x: c.x + Math.cos(a) * c.r, y: c.y + Math.sin(a) * c.r });
    const outside = (a: number): boolean => { const p = at(a); return others.every((o) => sq(p, o) > o.r * o.r); };
    const step = (Math.PI * 2) / steps;
    const out = Array.from({ length: steps }, (_, k) => outside(k * step));
    if (out.every((x) => x)) { const ring = circlePoints(c, steps); runs.push([...ring, ring[0] as Pt]); continue; }
    if (!out.some((x) => x)) continue;
    // the edge between an outside sample and an inside one, by halving the step
    const edge = (inA: number, outA: number): number => {
      let a = inA, b = outA;
      for (let k = 0; k < 12; k++) { const m = (a + b) / 2; if (outside(m)) b = m; else a = m; }
      return b;
    };
    // start at an inside sample so every run is whole
    const start = out.indexOf(false);
    let run: Pt[] | null = null;
    for (let s = 1; s <= steps; s++) {
      const k = (start + s) % steps;
      const prev = (start + s - 1) % steps;
      if (out[k] === true) {
        if (run === null) run = [at(edge(prev * step, (prev + 1) * step))];
        run.push(at(k * step));
      } else if (run !== null) {
        run.push(at(edge((prev + 1) * step, prev * step)));
        runs.push(run);
        run = null;
      }
    }
  }
  return runs;
}

/** Whether a node of `facts` standing at `p` joins its owner's Mesh: it lists no anchor (it always joins), or a live anchor of one of its templates stands within its reach. */
export function joinsAt(p: Pt, facts: MeshNodeFacts, anchors: readonly MeshAnchorMark[]): boolean {
  if (facts.anchors.length === 0) return true;
  return anchors.some((a) => facts.anchors.includes(a.template) && sq(a, p) <= facts.reach * facts.reach);
}

/** What the overlay draws, in world units. `strength` is `full` while the person handles the Mesh itself (placing a node, a node selected) and `faint` for armed units. */
export interface MeshOverlayPlan {
  strength: 'faint' | 'full';
  /** The joined nodes' circles: the wash and the outline. */
  cover: Circle[];
  /** The anchors' reach: where a node joins (dashed). Only while placing a node or with a node selected. */
  reach: Circle[];
  /** Selected nodes that are not joined: the circle they would give (grey, dashed). */
  loose: Circle[];
  /** The node being placed, at the pointer, and whether it would join. */
  preview: (Circle & { joins: boolean }) | null;
}

export interface MeshOverlayInput {
  marks: MeshMarks | null;
  /** The selection: how many of the person's own Mesh nodes and armed units it holds, and the ids of the nodes. */
  selectedNodes: readonly number[];
  selectedArmed: number;
  /** A Mesh node being placed: its template's facts and the ground point under the pointer (null off the ground). */
  placing: { facts: MeshNodeFacts; at: Pt | null } | null;
  /** The reach rule of the selected nodes (their template's facts), for the anchors' rings; null for none. */
  nodeFacts: MeshNodeFacts | null;
  /** Where an object is drawn now (the interpolated pose), for nodes that fly; the mark's own point when absent. */
  positionOf?(id: number): Pt | undefined;
}

/** What to draw this frame, or null for nothing (no Mesh, or nothing in hand that it concerns). */
export function meshOverlayPlan(i: MeshOverlayInput): MeshOverlayPlan | null {
  if (i.marks === null) return null;
  const handling = i.placing !== null || i.selectedNodes.length > 0;
  if (!handling && i.selectedArmed === 0) return null;
  const where = (n: { id: number; x: number; y: number }): Pt => i.positionOf?.(n.id) ?? { x: n.x, y: n.y };
  const cover = i.marks.nodes.filter((n) => n.joined).map((n) => ({ ...where(n), r: n.r }));
  const rule = i.placing?.facts ?? i.nodeFacts;
  const reach = handling && rule !== null && rule.anchors.length > 0
    ? i.marks.anchors.filter((a) => rule.anchors.includes(a.template)).map((a) => ({ ...where(a), r: rule.reach }))
    : [];
  const picked = new Set(i.selectedNodes);
  const loose = i.marks.nodes.filter((n) => !n.joined && picked.has(n.id)).map((n) => ({ ...where(n), r: n.r }));
  const at = i.placing?.at ?? null;
  const preview = i.placing !== null && at !== null ? { x: at.x, y: at.y, r: i.placing.facts.radius, joins: joinsAt(at, i.placing.facts, i.marks.anchors) } : null;
  return { strength: handling ? 'full' : 'faint', cover, reach, loose, preview };
}

/**
 * The minimap's Mesh layer: the joined nodes' cover, drawn as one wash with an outline round the union. It shows whenever the person has a joined node, whatever is selected,
 * since the minimap is where the whole Mesh is read at once; `full` (brighter) while the ground overlay is full, that is while a node is selected or being placed. Null for a side
 * with no Mesh or none joined.
 */
export interface MeshMinimapLayer { strength: 'faint' | 'full'; cover: Circle[] }

export function meshMinimapLayer(marks: MeshMarks | null, plan: Pick<MeshOverlayPlan, 'strength'> | null): MeshMinimapLayer | null {
  if (marks === null) return null;
  const cover = marks.nodes.filter((n) => n.joined).map((n) => ({ x: n.x, y: n.y, r: n.r }));
  return cover.length === 0 ? null : { strength: plan?.strength === 'full' ? 'full' : 'faint', cover };
}

/** The words by the pointer when a node being placed would join nothing; null when it joins. */
export function placingNote(plan: MeshOverlayPlan | null, anchorName: string): string | null {
  return plan?.preview != null && !plan.preview.joins ? `Too far from your ${anchorName} to join the Mesh` : null;
}

/** The selection panel's Mesh line: whether the selected armed units have the range bonus, or (nodes alone) whether the nodes are joined. Null when the selection holds neither. */
export function meshLine(s: MeshSelection | undefined): { text: string; on: boolean } | null {
  if (s === undefined) return null;
  if (s.armed > 0) {
    if (s.armed === 1) return s.inside === 1 ? { text: `In the Mesh: +${s.bonus}% range`, on: true } : { text: 'Outside the Mesh', on: false };
    return { text: s.inside === 0 ? 'Outside the Mesh' : `${s.inside} of ${s.armed} in the Mesh: +${s.bonus}% range`, on: s.inside > 0 };
  }
  if (s.nodes > 0) {
    if (s.nodes === 1) return s.joined === 1 ? { text: 'Joined to the Mesh', on: true } : { text: 'Not joined: too far from the Hub', on: false };
    return { text: s.joined === s.nodes ? 'All joined to the Mesh' : `${s.joined} of ${s.nodes} joined to the Mesh`, on: s.joined > 0 };
  }
  return null;
}
