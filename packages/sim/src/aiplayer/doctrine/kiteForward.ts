// Argent's Kite carries the Mesh forward (docs/components/mesh.md, the Kite: a Mesh node that also joins one hop past a joined Relay Pylon; the `aura` config's `via`).
//
// The pass reserves an own Kite (a unit with a Mesh `aura` that lists `via`) only while it has a live way into the Mesh. A Kite can fly to a compatible anchor or an already joined pylon even if it
// is out of range now. Without either, it goes back to ordinary team control. An idle, unassigned Kite just rebuilt by a computer player gets one move to its nearest headquarters so its detector
// is useful even without the Mesh. The Kite's `anchor`, `anchors` and `via` name the eligible templates; a pylon must join through the anchors its own aura names, within its actual `reach`.
// A pylon cannot take another hop. These facts are rebuilt every tick, shared by Kites of the same template.
//
// Each move scan the pass finds the side's army (armed ground units more than `BASE_RADIUS` from every anchor) and takes its middle. The Kite holds nearest that middle, `JOIN_MARGIN` inside the
// node's nominal reach (or closer if actual reach is shorter). With no army it returns to the nearest node's reach if unjoined and stays put otherwise. `MOVE_GAP` limits retargeting so a drifting army
// does not make it jitter. `aiRule` `kiteForward` is told once per order to an advance point outside the reach of every direct anchor (a pylon hop).
//
// Determinism: no random draw; the side's objects are scanned in ascending id order and each Kite plans moves at its own `SCAN_TICKS` offset. Last destinations and reservations are saved with
// the doctrine and hashed while either is set.

import type { HashWriter, ObjectId, ObjectView, Vec2 } from '../../contracts';
import { hasStatus } from '../../core/status';
import { persistClasses } from '../../persist/registry';
import { playerFactor } from '../../player/factors';
import { JUNK } from '../../scrap/resurrect';
import { isAlive, isSold, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import { firedThisTick } from '../powers';
import { isDisabled } from './kilnShared';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** Each Kite is looked at once in this many ticks, at its own offset (abilities.ts `SCAN_TICKS`, not imported: abilities.ts imports the pass list, which imports this file). */
const SCAN_TICKS = 15;
/** Armed ground units farther than this from every anchor are the army (the base's own units are not). */
export const BASE_RADIUS = 300;
/** The hold point stands this far inside a node's reach, so a Kite that drifts a little is still joined. */
export const JOIN_MARGIN = 30;
/** A Kite is ordered again only when the point it should hold has moved this far from the one it was sent to. */
export const MOVE_GAP = 60;

interface AuraView { condition?: string; status?: string; reach?: number; reachFactor?: string; anchor?: string; anchors?: readonly string[]; via?: readonly string[] }

const auraOf = (o: ObjectView): AuraView | undefined => o.template.components.find((c) => c.type === 'aura')?.config as AuraView | undefined;
const isMesh = (cfg: AuraView | undefined): cfg is AuraView & { condition: 'mesh'; status?: undefined } => cfg?.condition === 'mesh' && cfg.status === undefined;
const anchorsOf = (cfg: AuraView): readonly string[] => [...(cfg.anchor === undefined ? [] : [cfg.anchor]), ...(cfg.anchors ?? [])];
const d2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const live = (o: ObjectView): boolean => isAlive(o) && !isUnderConstruction(o) && (o.disabled[0] ?? 0) === 0;

interface Node { id: ObjectId; pos: Vec2; reach: number; holdReach: number; hop: boolean }
interface Mesh { anchors: Vec2[]; nodes: Node[]; centre?: Vec2 | null }
type LiveNodes = ReadonlyMap<string, readonly ObjectView[]>;

/** Index live own nodes once per update, not once per Kite. The index also includes anchors that have no aura of their own. */
function liveByTemplate(mine: readonly ObjectView[]): LiveNodes {
  const byTemplate = new Map<string, ObjectView[]>();
  for (const o of mine) {
    if (!live(o)) continue;
    const list = byTemplate.get(o.template.id);
    if (list === undefined) byTemplate.set(o.template.id, [o]);
    else list.push(o);
  }
  return byTemplate;
}

function ofTemplates(ids: readonly string[], byTemplate: LiveNodes): ObjectView[] {
  const objects: ObjectView[] = [];
  for (const id of new Set(ids)) for (const o of byTemplate.get(id) ?? []) objects.push(o);
  return objects;
}

function auraReach(ai: AiPlayer, cfg: AuraView, scale: number): number {
  const reach = cfg.reach ?? 0;
  if (!isMesh(cfg)) return reach;
  return reach * (cfg.reachFactor === undefined ? scale : scale * playerFactor(ai.w, ai.player, cfg.reachFactor));
}

function joinedRelay(ai: AiPlayer, relay: ObjectView, byTemplate: LiveNodes, scale: number): boolean {
  const own = auraOf(relay);
  if (own === undefined) return false;
  const through = anchorsOf(own);
  const r = auraReach(ai, own, scale);
  if (through.length === 0) return true;
  for (const id of through) {
    for (const a of byTemplate.get(id) ?? []) if (d2(a.pos, relay.pos) <= r * r) return true;
  }
  return false;
}

/** Direct anchors first, then joined relays, in ascending id within each group, as in the move scan. */
function meshFor(ai: AiPlayer, cfg: AuraView, byTemplate: LiveNodes, scale: number): Mesh {
  const anchors = ofTemplates(anchorsOf(cfg), byTemplate).sort((a, b) => a.id - b.id);
  const relays: ObjectView[] = [];
  for (const o of ofTemplates(cfg.via ?? [], byTemplate)) if (joinedRelay(ai, o, byTemplate, scale)) relays.push(o);
  relays.sort((a, b) => a.id - b.id);
  const reach = auraReach(ai, cfg, scale);
  const holdReach = Math.min(cfg.reach ?? 0, reach);
  const node = (o: ObjectView, hop: boolean): Node => ({ id: o.id, pos: o.pos, reach, holdReach, hop });
  return { anchors: anchors.map((o) => o.pos), nodes: [...anchors.map((o) => node(o, false)), ...relays.map((o) => node(o, true))] };
}

const reaches = (node: Node, at: Vec2): boolean => d2(node.pos, at) <= node.reach * node.reach;

/** The middle of the army: armed ground units (not Mesh nodes) farther than `BASE_RADIUS` from every anchor; null when none. */
function armyCentre(ai: AiPlayer, anchors: readonly Vec2[]): Vec2 | null {
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (const o of ai.tv.mine) {
    if (!isUnit(o) || !isAlive(o) || isUnderConstruction(o) || o.containedBy !== null || o.layer === 'air') continue;
    if (o.template.weaponSets === undefined || o.template.weaponSets.length === 0 || isMesh(auraOf(o))) continue;
    if (anchors.some((a) => d2(a, o.pos) <= BASE_RADIUS * BASE_RADIUS)) continue;
    n++;
    sx += o.pos.x;
    sy += o.pos.y;
  }
  return n === 0 ? null : { x: sx / n, y: sy / n };
}

/** Where `node` holds a Kite that is to cover `target`: the target itself when the node reaches it, else the point `JOIN_MARGIN` inside the reach on the line to it. */
function holdPoint(node: Node, target: Vec2): Vec2 {
  const reach = Math.max(0, node.holdReach - JOIN_MARGIN);
  const dd = d2(node.pos, target);
  if (dd <= reach * reach) return { x: target.x, y: target.y };
  const len = Math.sqrt(dd);
  return { x: node.pos.x + ((target.x - node.pos.x) / len) * reach, y: node.pos.y + ((target.y - node.pos.y) / len) * reach };
}

/** The pass: see the file header. */
export class KiteForwardPass implements DoctrinePass {
  readonly name = 'kiteForward';
  /** The point each Kite was last sent to, by id. */
  sent = new Map<ObjectId, Vec2>();
  /** The Kites held at the last update: screens team orders now and determines which Kites rejoin on the next update. */
  reserved = new Set<ObjectId>();

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const previouslyReserved = this.reserved;
    this.reserved = new Set();
    const byKiteTemplate = new Map<string, Mesh>();
    let byTemplate: LiveNodes | undefined;
    let scale: number | undefined;
    // `mine` already follows world object id order. Rebuild reservations now; only planning move orders is staggered.
    for (const kite of ai.tv.mine) {
      if (!isUnit(kite) || !live(kite) || kite.containedBy !== null) continue;
      const cfg = auraOf(kite);
      if (!isMesh(cfg) || cfg.via === undefined) continue;
      let mesh = byKiteTemplate.get(kite.template.id);
      if (mesh === undefined) {
        byTemplate ??= liveByTemplate(ai.tv.mine);
        scale ??= playerFactor(ai.w, ai.player, 'mesh.reach');
        mesh = meshFor(ai, cfg, byTemplate, scale);
        byKiteTemplate.set(kite.template.id, mesh);
      }
      const eligible = (n: Node): boolean => !n.hop || n.id !== kite.id;
      if (!mesh.nodes.some(eligible)) {
        if (!previouslyReserved.has(kite.id)) this.sendRebuiltKiteHome(ctx, kite);
        continue;
      }
      this.reserved.add(kite.id);
      const last = this.sent.get(kite.id);
      if (last !== undefined && !mesh.nodes.some((n) => eligible(n) && reaches(n, last))) this.sent.delete(kite.id);
      if ((kite.id + tick) % SCAN_TICKS !== 0 || ctx.backedOff(kite.id)) continue;
      const nodes = mesh.nodes.filter(eligible);
      if (mesh.centre === undefined) mesh.centre = armyCentre(ai, mesh.anchors);
      const pick = this.pick(kite, nodes, mesh.centre);
      const sent = this.sent.get(kite.id);
      const goal = kite.slots.ai?.goal();
      const leavingMesh = (goal?.kind === 'move' || goal?.kind === 'attackMove') && !nodes.some((n) => reaches(n, goal.to));
      if (pick === null) {
        // A lost node or a team order may still be taking the Kite out of the remaining Mesh.
        if (leavingMesh) ctx.issue({ type: 'stop', player: ai.player, objects: [kite.id] });
        continue;
      }
      if (sent !== undefined ? d2(sent, pick.at) < MOVE_GAP * MOVE_GAP
        : !leavingMesh && d2(kite.pos, pick.at) < MOVE_GAP * MOVE_GAP && nodes.some((n) => reaches(n, kite.pos))) continue;
      ctx.issue({ type: 'move', player: ai.player, objects: [kite.id], to: { x: pick.at.x, y: pick.at.y } });
      this.sent.set(kite.id, { x: pick.at.x, y: pick.at.y });
      if (pick.hop) ai.emit({ type: 'aiRule', player: ai.player, rule: 'kiteForward', source: kite.id });
    }
    for (const id of this.sent.keys()) if (!this.reserved.has(id)) this.sent.delete(id);
    for (const id of [...previouslyReserved].sort((a, b) => a - b)) {
      if (this.reserved.has(id)) continue;
      const kite = ai.tv.mineById.get(id);
      if (kite === undefined || !live(kite) || kite.containedBy !== null) continue;
      // A power can take over during this update. Let it finish and use its own rejoin.
      if (ai.doctrine.abilities.pending.has(id) || firedThisTick(ai).objects.has(id)) continue;
      ctx.rejoin(id);
    }
  }

  /** A one-shot move, on the update following Resurrect's creation event. Never takes ownership of the unit. */
  private sendRebuiltKiteHome(ctx: PassContext, kite: ObjectView): void {
    const { ai } = ctx;
    const id = kite.id;
    if (!hasStatus(kite.status, JUNK) || ai.w.players[ai.player]?.type !== 'computer') return;
    if (ai.ctx.events?.some((e) => e.type === 'objectCreated' && e.owner === ai.player && e.id === id) !== true) return;
    const brain = kite.slots.ai;
    const loco = kite.slots.locomotion;
    if ((kite.slots.body?.health ?? 0) <= 0 || isDisabled(kite) || brain?.isIdle() !== true || brain.goal().kind !== 'idle' || loco === undefined ||
        (brain.queuedGoals?.().length ?? 0) !== 0 || brain.patrolPoints?.() != null) return;
    if (loco.state() === 'waitingForPath') return;
    // The Kite spawns with a vertical hover route even when idle. Preserve routes that actually travel in XY.
    const path = loco.path();
    const start = path[0];
    if ((loco.state() === 'moving' || loco.state() === 'blocked') && (start === undefined || path.some((p) => d2(p, start) !== 0))) return;
    const abilities = ai.doctrine.abilities;
    if (ai.teams.teamOf(id) !== null || abilities.pending.has(id) || firedThisTick(ai).objects.has(id)) return;

    let home: ObjectView | undefined;
    let distance = Infinity;
    for (const o of ai.tv.mine) {
      if (!o.template.kinds.includes('commandCenter') || !isAlive(o) || isUnderConstruction(o) || isSold(o)) continue;
      const dd = d2(kite.pos, o.pos);
      if (dd < distance) { home = o; distance = dd; } // mine is in id order, so the lower id wins ties
    }
    if (home === undefined || distance <= MOVE_GAP * MOVE_GAP) return;
    const move = { type: 'move' as const, player: ai.player, objects: [id], to: { x: home.pos.x, y: home.pos.y } };
    if (abilities.screen(move) !== null) ctx.issue(move); // ctx.issue itself bypasses other reservations
  }

  /** The point to hold and whether it is the hop past a pylon; null when the Kite should stay as it is. */
  private pick(kite: ObjectView, nodes: readonly Node[], centre: Vec2 | null): { at: Vec2; hop: boolean } | null {
    if (centre === null) {
      // no army out: hold only to stay joined
      let nearest: Node | null = null;
      for (const n of nodes) {
        if (reaches(n, kite.pos)) return null; // joined where it stands
        if (nearest === null || d2(n.pos, kite.pos) < d2(nearest.pos, kite.pos)) nearest = n;
      }
      return nearest === null ? null : { at: holdPoint(nearest, kite.pos), hop: false };
    }
    let best: Vec2 | null = null;
    let bestD = Infinity;
    for (const n of nodes) {
      const at = holdPoint(n, centre);
      const d = d2(at, centre);
      if (d < bestD) { best = at; bestD = d; }
    }
    // the hop past a pylon: the point is out of reach of every anchor, so only a pylon joins the Kite there
    return best === null ? null : { at: best, hop: !nodes.some((n) => !n.hop && d2(n.pos, best!) <= n.reach * n.reach) };
  }

  writeHash(h: HashWriter): void {
    if (this.sent.size === 0 && this.reserved.size === 0) return;
    h.u32(this.sent.size);
    for (const id of [...this.sent.keys()].sort((a, b) => a - b)) {
      const p = this.sent.get(id) as Vec2;
      h.i32(id);
      h.i32(Math.round(p.x));
      h.i32(Math.round(p.y));
    }
    h.u32(this.reserved.size);
    for (const id of [...this.reserved].sort((a, b) => a - b)) h.i32(id);
  }

  holds(id: ObjectId): boolean {
    return this.reserved.has(id);
  }

  missions(): readonly PassMission[] {
    return [];
  }
}

persistClasses(KiteForwardPass);
