// Argent's Mesh as the person's client is told it (docs/components/mesh.md; the overlay and the panel line in packages/client/src/ui/meshModel.ts): the person's Mesh nodes with their
// radius and whether each is joined, the live anchors they join through, the person's armed units the Mesh reaches (for the mark over a health bar), and for the selection how many of its armed units it reaches. Read from the world by the sim worker, never
// written; pure functions of the world, so Node tests cover them. Nothing here moves a hash.
//
// The joined test is the sim's own rule (combat/aura.ts `joined`): a node whose config lists no anchor always joins; otherwise it joins while a live object of the same owner whose
// template is one of its anchors stands within `reach` of it, centre to centre (a Kite, which lists `via`, also joins through a Relay Pylon that is itself joined that way). Whether an armed unit is inside is not worked out again here: it is the `mesh` weapon bonus condition
// the sim's sweep set on it, read back.
//
// Hidden information: only the person's own nodes, anchors and units. The person's own anchors include a Relay Drop's helper, which the snapshot may not carry.
import { hasStatus } from '@threat-command/sim';
import type { SimObject, World } from '@threat-command/sim';
import type { MeshMarks, MeshNodeFacts, MeshSelection } from '@threat-command/client/ui/meshModel';

/** The weapon bonus condition the Mesh sets (`aura.condition`, the `gameData` row `mesh`). */
export const MESH_CONDITION = 'mesh';

/** The part of an `aura` config the Mesh reads (packages/packs `AuraConfig`). */
interface AuraCfg { condition?: string; status?: string; radius: number; reach?: number; anchor?: string; anchors?: readonly string[]; via?: readonly string[] }

/** A component spec's `aura` config when it is a Mesh aura (its condition is `mesh`); undefined for any other aura (the Hush's jam, the Faraday field). */
function meshCfgOf(spec: { type: string; config: unknown } | undefined): AuraCfg | undefined {
  if (spec === undefined || spec.type !== 'aura') return undefined;
  const cfg = spec.config as AuraCfg;
  return cfg.condition === MESH_CONDITION && cfg.status === undefined ? cfg : undefined;
}

const anchorsOf = (cfg: AuraCfg): string[] => [...(cfg.anchor === undefined ? [] : [cfg.anchor]), ...(cfg.anchors ?? [])];

/** The Mesh facts of a template (for `TemplateInfo.mesh`): its radius, reach and anchors; undefined for a template that is not a Mesh node. */
export function meshNodeFactsOf(components: readonly { type: string; config: unknown }[]): MeshNodeFacts | undefined {
  for (const c of components) {
    const cfg = meshCfgOf(c);
    if (cfg !== undefined) return { radius: cfg.radius, reach: cfg.reach ?? 0, anchors: anchorsOf(cfg) };
  }
  return undefined;
}

/** The live Mesh aura of an object (the `AuraBody` holds its config as `cfg`). */
function meshAuraOf(o: SimObject): AuraCfg | undefined {
  for (const c of o.components) {
    if (c.type !== 'aura') continue;
    const cfg = (c as unknown as { cfg?: AuraCfg }).cfg;
    if (cfg !== undefined && cfg.condition === MESH_CONDITION && cfg.status === undefined) return cfg;
  }
  return undefined;
}

/** The sim's `gone` (combat/aura.ts): destroyed, dying, or not yet built. */
const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');

/** Every template some Mesh node of the world joins through: the anchors, for the marks. */
function anchorTemplates(world: Pick<World, 'objects'>): Set<string> {
  const out = new Set<string>();
  for (const o of world.objects()) { const cfg = meshAuraOf(o); if (cfg !== undefined) for (const a of anchorsOf(cfg)) out.add(a); }
  return out;
}

/**
 * The person's Mesh this tick, or undefined when the person has no Mesh node (every side but Argent, and an Argent player who has lost them all), so every other `tick` message is
 * unchanged. Nodes and anchors in ascending id.
 */
export function meshMarksOf(world: Pick<World, 'objects'>, person: number | undefined): MeshMarks | undefined {
  if (person === undefined) {
    const all = [...new Set(world.objects().map((o) => o.owner))].flatMap((owner) => meshMarksOf(world, owner) ?? []);
    return all.length === 0 ? undefined : { nodes: all.flatMap((m) => m.nodes), anchors: all.flatMap((m) => m.anchors), inside: all.flatMap((m) => m.inside) };
  }
  const mine = world.objects().filter((o) => o.owner === person && !gone(o));
  const nodes = mine.flatMap((o) => { const cfg = meshAuraOf(o); return cfg === undefined ? [] : [{ o, cfg }]; });
  if (nodes.length === 0) return undefined;
  const kinds = anchorTemplates(world);
  const anchors = mine.filter((o) => kinds.has(o.template.id)).map((o) => ({ id: o.id, template: o.template.id, x: o.pos.x, y: o.pos.y }));
  const nodeIds = new Set(nodes.map(({ o }) => o.id));
  const within = (list: readonly string[], from: { x: number; y: number }, reach: number): boolean => anchors.some((a) => { const dx = a.x - from.x, dy = a.y - from.y; return list.includes(a.template) && dx * dx + dy * dy <= reach * reach; });
  // joined through an anchor alone (the way a node a Kite joins through is joined: one hop, never a chain)
  const direct = (o: SimObject, cfg: AuraCfg): boolean => { const list = anchorsOf(cfg); return list.length === 0 || within(list, o.pos, cfg.reach ?? 0); };
  return {
    nodes: nodes.map(({ o, cfg }) => {
      // a node that lists `via` (the Kite) also joins through a node of those templates that is itself joined through an anchor (combat/aura.ts `joined`)
      const joined = direct(o, cfg) || (cfg.via !== undefined && nodes.some((n) => { const dx = n.o.pos.x - o.pos.x, dy = n.o.pos.y - o.pos.y, reach = cfg.reach ?? 0; return n.o !== o && cfg.via!.includes(n.o.template.id) && dx * dx + dy * dy <= reach * reach && direct(n.o, n.cfg); }));
      return { id: o.id, x: o.pos.x, y: o.pos.y, r: cfg.radius, joined };
    }),
    anchors,
    // the armed units the Mesh reaches, as the selection counts them: a node is told by whether it is joined, never as an armed unit inside
    inside: mine.filter((o) => !nodeIds.has(o.id) && insideMesh(o)).map((o) => o.id).sort((a, b) => a - b),
  };
}

/** The part of the weapons slot read here: the current weapon set's longest range and its bonus conditions (`WeaponSet.bonusConditions`). */
interface WeaponsView { maxRange(): number; bonusConditions?(): readonly string[] }

/** An object with a weapon in its current set, which the Mesh's range bonus is for. */
function armed(o: SimObject): WeaponsView | undefined {
  const w = o.slots.weapons as unknown as WeaponsView | undefined;
  return w !== undefined && w.maxRange() > 0 ? w : undefined;
}

/** An armed object the sim's sweep gave the Mesh's range bonus (its weapons carry the `mesh` condition). */
const insideMesh = (o: SimObject): boolean => armed(o)?.bonusConditions?.().includes(MESH_CONDITION) === true;

/** The Mesh's range bonus in percent, from the ruleset's weapon bonus table (the row `mesh`, field `range`); 0 when it has none. */
export function meshRangeBonus(world: Pick<World, 'content'>): number {
  const row = world.content.gameData.weaponBonuses.find((b) => b.condition === MESH_CONDITION && b.field === 'range');
  return row === undefined ? 0 : Math.round((row.multiplier - 1) * 100);
}

/**
 * The selection's Mesh facts: of the person's own selected objects, the armed ones that are not nodes and how many the Mesh reaches, and the Mesh nodes and how many are joined. Undefined when the person
 * has no Mesh (`marks` undefined) or the selection holds neither, so every other `ui` message is unchanged.
 */
export function meshSelectionOf(world: Pick<World, 'get' | 'content'>, person: number, ids: readonly number[], marks: MeshMarks | undefined): MeshSelection | undefined {
  if (marks === undefined) return undefined;
  const joined = new Map(marks.nodes.map((n) => [n.id, n.joined]));
  let armedN = 0, inside = 0, nodes = 0, joinedN = 0;
  for (const id of ids) {
    const o = world.get(id);
    if (o === undefined || o.owner !== person || gone(o)) continue;
    // a node is told by whether it is joined (a joined node stands in its own circle), never as an armed unit, though a Relay Pylon with its gun upgrade has a weapon
    if (joined.has(id)) { nodes++; if (joined.get(id) === true) joinedN++; continue; }
    const w = armed(o);
    if (w === undefined) continue;
    armedN++;
    if (w.bonusConditions?.().includes(MESH_CONDITION) === true) inside++;
  }
  if (armedN === 0 && nodes === 0) return undefined;
  return { armed: armedN, inside, nodes, joined: joinedN, bonus: meshRangeBonus(world) };
}
