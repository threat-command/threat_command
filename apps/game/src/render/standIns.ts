// Engine-made stand-in models for objects that have no art in the content release. The map's supply dock (`u2050.SupplyDock`, placed by the map generator from the palette) is the
// first: the release has no model for it, and the plain team-coloured box drew white (a map object has no player colour). This one is built from primitives, sized from the object's own
// geometry, so it works for any footprint and needs no file. It is a content gap, not a design: the content agent's art replaces it the moment `unit-bindings.json` binds the id.
import { Color3, MeshBuilder, StandardMaterial, TransformNode, type Mesh, type Scene } from '@babylonjs/core';
import { pileCrates } from '@threat-command/client/render/gatherMath';

interface Geometry { majorRadius: number; minorRadius: number; height: number }

const mats = new WeakMap<Scene, Map<string, StandardMaterial>>();

function material(scene: Scene, hex: string): StandardMaterial {
  let m = mats.get(scene);
  if (m === undefined) { m = new Map(); mats.set(scene, m); }
  let hit = m.get(hex);
  if (hit === undefined) {
    hit = new StandardMaterial(`standIn${hex}`, scene);
    hit.diffuseColor = Color3.FromHexString(hex);
    hit.specularColor = new Color3(0.08, 0.08, 0.08);
    m.set(hex, hit);
  }
  return hit;
}

/** Whether an object with these kinds and no art gets the supply dock's stand-in instead of the generic box. */
export const wantsDockStandIn = (kinds: readonly string[]): boolean => kinds.includes('supplySource');

/**
 * A loading dock: a concrete apron, a hazard-striped loading bay, a stack of shipping containers and a yellow gantry, laid out on the footprint. Returns the apron (the root mesh the
 * rest hang from, so disposing it takes them all) in neutral steel and concrete colours: nobody owns a supply dock.
 */
export function buildSupplyDock(scene: Scene, parent: TransformNode, g: Geometry, key: string): Mesh {
  const w = g.majorRadius * 2;
  const d = g.minorRadius * 2;
  const box = (name: string, sx: number, sy: number, sz: number, x: number, y: number, z: number, hex: string, to: TransformNode): Mesh => {
    const m = MeshBuilder.CreateBox(`${key}${name}`, { width: sx, height: sy, depth: sz }, scene);
    m.parent = to;
    m.position.set(x, y, z);
    m.material = material(scene, hex);
    m.isPickable = false;
    return m;
  };
  const apron = MeshBuilder.CreateBox(`${key}Apron`, { width: w, height: 2, depth: d }, scene);
  apron.parent = parent;
  apron.position.y = 1;
  apron.material = material(scene, '#6d727a');
  // the loading bay along the front edge, with hazard stripes
  const bayZ = -d * 0.32;
  box('Bay', w * 0.92, 0.6, d * 0.26, 0, 2.3, bayZ, '#3d4148', apron);
  for (let i = 0; i < 8; i++) box(`Stripe${i}`, w * 0.045, 0.2, d * 0.26, -w * 0.4 + i * (w * 0.8) / 7, 2.7, bayZ, i % 2 === 0 ? '#e0b020' : '#202226', apron);
  // containers stacked at the back
  const cw = w * 0.28;
  const ch = Math.max(3, g.height * 0.32);
  const cd = d * 0.2;
  const colors = ['#4f6f8c', '#8c5a3c', '#5f7a4a', '#7d8794'];
  for (let i = 0; i < 4; i++) {
    const x = -w * 0.3 + (i % 2) * (cw + 1.2);
    const z = d * 0.28 - Math.floor(i / 2) * (cd + 1);
    box(`Box${i}`, cw, ch, cd, x, 1 + ch / 2, z, colors[i]!, apron);
  }
  box('BoxTop', cw, ch, cd, -w * 0.3, 1 + ch * 1.5 + 0.1, d * 0.28, '#a0642c', apron);
  // the gantry over the bay: two legs and a cross-beam
  const gh = Math.max(7, g.height * 0.9);
  for (const sx of [-1, 1]) box(`Leg${sx}`, 1.6, gh, 1.6, sx * w * 0.42, 1 + gh / 2, bayZ + d * 0.17, '#d9a826', apron);
  box('Beam', w * 0.9, 1.6, 1.6, 0, 1 + gh, bayZ + d * 0.17, '#d9a826', apron);
  box('Hoist', 2.4, 2.4, 2.4, w * 0.12, gh - 0.4, bayZ + d * 0.17, '#33363c', apron);
  // the stock: a pile of supply crates on the apron beside the containers, one per slot, hidden from the top as the stock is drained (`setDockStock`)
  const crate = Math.max(2.2, Math.min(w, d) * 0.1);
  const crates: Mesh[] = [];
  for (let layer = 0; layer < PILE_LAYERS; layer++) {
    for (let j = 0; j < PILE_PER_LAYER; j++) {
      const x = w * 0.3 + ((j % 3) - 1) * crate * 1.08;
      const z = d * 0.2 + (Math.floor(j / 3) - 0.5) * crate * 1.08;
      const c = box(`Stock${layer}_${j}`, crate, crate, crate, x, 1 + crate / 2 + layer * crate * 1.02, z, layer % 2 === 0 ? '#8f7a4c' : '#a18a55', apron);
      crates.push(c);
    }
  }
  apron.metadata = { crates, shown: crates.length };
  return apron;
}

/** Whether an object with these kinds and no art is a wreck (the 2050 Scrap rule's `u2050.Wreck`): it gets a heap of scrap, not the generic neutral (white) box. */
export const wantsScrapStandIn = (kinds: readonly string[]): boolean => kinds.includes('wreck');

/**
 * A heap of scrap metal on the wreck's footprint: a scorched plate with a dozen dark plates, beams and a few rust-coloured panels thrown at angles. The release has no model for
 * `u2050.Wreck` (the sim leaves one where a vehicle or structure died, for three to four minutes), and a map-owned object has no player colour, so the generic box drew as a white
 * tank with a barrel. Built from primitives and shared materials; the layout comes from the object's key so a replay draws the same heap.
 */
export function buildScrapHeap(scene: Scene, parent: TransformNode, g: Geometry, key: string): Mesh {
  let seed = 2166136261;
  for (let i = 0; i < key.length; i++) seed = Math.imul(seed ^ key.charCodeAt(i), 16777619) >>> 0;
  const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const w = g.majorRadius * 2;
  const d = g.minorRadius * 2;
  const base = MeshBuilder.CreateBox(`${key}Scorch`, { width: w * 0.9, height: 0.6, depth: d * 0.9 }, scene);
  base.parent = parent;
  base.position.y = 0.3;
  base.material = material(scene, '#1e1f22');
  base.isPickable = false;
  const colors = ['#2c2f34', '#3a3d43', '#4a3a30', '#5a4636', '#23252a'];
  const top = Math.max(2.5, g.height * 0.5);
  for (let i = 0; i < 14; i++) {
    const long = i % 4 === 0; // a beam
    const sx = long ? w * (0.25 + rnd() * 0.25) : w * (0.08 + rnd() * 0.16);
    const sz = long ? 1.4 : d * (0.08 + rnd() * 0.16);
    const sy = long ? 1.4 : 0.8 + rnd() * 1.6;
    const m = MeshBuilder.CreateBox(`${key}Scrap${i}`, { width: sx, height: sy, depth: sz }, scene);
    m.parent = base;
    m.position.set((rnd() - 0.5) * w * 0.7, 0.6 + sy / 2 + rnd() * top * 0.7, (rnd() - 0.5) * d * 0.7);
    m.rotation.set((rnd() - 0.5) * 0.7, rnd() * Math.PI, (rnd() - 0.5) * 0.7);
    m.material = material(scene, colors[i % colors.length]!);
    m.isPickable = false;
  }
  return base;
}

const PILE_LAYERS = 3;
const PILE_PER_LAYER = 6;

/** Shows as many of the stand-in dock's stock crates as the stock left calls for (EA's box pile shrinks as it is drained, `W3DSupplyDraw`): none when empty, all when full. */
export function setDockStock(dock: Mesh, stock: number, start: number): void {
  const meta = dock.metadata as { crates?: Mesh[]; shown?: number } | null;
  if (meta?.crates === undefined) return;
  const n = pileCrates(stock, start, meta.crates.length);
  if (meta.shown === n) return;
  meta.shown = n;
  meta.crates.forEach((c, i) => c.setEnabled(i < n));
}

/** Crates currently shown on a stand-in dock (tests and QA). */
export const dockStockShown = (dock: Mesh): number => (dock.metadata as { shown?: number } | null)?.shown ?? 0;
