// The map props (docs/plans/map-props-art.md): trees, bushes, rocks, civilian buildings, cars and fences of a generated 2050 map, drawn as THIN INSTANCES, never as one mesh per object.
// One mesh per (template, variant, part); every placement of that variant is an instance (a matrix and a tint colour in two instance buffers). Variety is per instance: yaw, scale 0.85
// to 1.15 and a tint. PropLayer does only that, plus distance culling (the buffers hold the visible instances only) and the swap of a destroyed prop to its wreck. WHAT a variant looks
// like is the provider's: it returns, per variant, geometry and a material per part (the family's texture set, an alpha-test flag for leaf cards and fences, and whether the tint applies),
// caches textures per family, and is replaced as a whole by the real art. The stand-ins (`propProvider.ts`) go through the same door.
//
// Coordinates: the layer's instances live under the map root (EA's Z-up world), at the ground height of the map. Provider geometry is Y-up, +Z front, as the art contract says; the
// layer turns it Z-up once when it makes the mesh, and an instance's heading turns the front (+Z) along the object's heading.
import { Material, Matrix, Mesh, VertexBuffer, type AbstractMesh, type Scene, type TransformNode, type VertexData } from '@babylonjs/core';
import { groundHeight, type HeightGrid } from '@threat-command/client/map/placement';
import { foliageCode, type SeasonId } from '@threat-command/client/look/season';
import { MAX_OBJECT_SCALE, MIN_OBJECT_SCALE } from '@threat-command/packs';
import { DRAW_DISTANCE, PROP_ENTRIES, hash01, isPropTemplate, propModelOf } from './propStandIns';
import { ROTOR_RPM, WINDOWED, lampColour, roleOfPartName, rotorAngle, signalOffset, windowCode, windowLook, type PartRole } from './liveTown';

/** One part of a variant as the layer takes it: Z-up-agnostic vertex data (the layer converts), its material, and whether the instance tint applies to it. */
export interface PropVariantPart {
  vertexData: VertexData; material: Material; tint: boolean; name: string;
  /** An animated part (liveTown.ts): `rotor` spins about `pivot` (Y-up model coordinates; the part's bounding-box centre when absent) with its axis along +Z; `lamp_*` takes the signal's colour. Taken from `name` when absent. */
  role?: PartRole; pivot?: readonly [number, number, number];
}

/** What makes the meshes of the props: the stand-ins now, the real art later. */
export interface PropMeshProvider {
  /** The parts of variant `variant` (0 .. variants-1) of a template, with Y-up geometry. */
  build(template: string, variant: number, scene: Scene): PropVariantPart[];
  /** The destroyed look of a template (rubble, a burnt shell), or null for none (the instance is then hidden). */
  buildWreck(template: string, scene: Scene): PropVariantPart[] | null;
  /** The far level of detail of a variant (a tree's crossed cards, map-props-art.md 1), or null for a template without one. */
  buildFar?(template: string, variant: number, scene: Scene): PropVariantPart[] | null;
  /** How many variants the provider draws a template with (real art may ship fewer than the catalogue's), or null for the catalogue's count. */
  variants?(template: string): number | null;
  /** Distance from the camera's ground point past which a template draws its far level of detail, or null for never. */
  farFrom?(template: string): number | null;
  dispose(): void;
}

/** `scale`, when given, replaces the uid's own 0.85-1.15 variation (a decor entry or a map object carries it; the layer clamps it again to MIN_OBJECT_SCALE..MAX_OBJECT_SCALE). */
export interface PropPlacement { template: string; x: number; y: number; angle: number; uid: string; scale?: number;
  /** The template whose art draws it, when that is not its own. */
  model?: string }

/** The pose of a rotor at `t` is the pose its instance matrix has, turned about the hub: S = T(-pivot) Ry(angle) T(pivot) in the layer's Z-up mesh space, where +Z of the art is -Y. */
const SPIN = new Matrix();
const TO = new Matrix();
const BACK = new Matrix();
const TMP = new Matrix();
const TMP2 = new Matrix();
const BASE = new Matrix();

export interface PropLayerStats {
  /** Placements, meshes (variant parts, wrecks and far levels of detail included) and instances drawn now; `farInstances` of them at the far level of detail. */
  placements: number; meshes: number; visibleInstances: number; farInstances: number; drawCalls: number; triangles: number; destroyed: number;
  buildMs: number;
}

interface Inst {
  template: string; x: number; y: number;
  /** The 16 matrix floats, tint colour, distance limit squared, destroyable key. */
  m: Float32Array; tint: readonly [number, number, number]; limit2: number; key: string | null; seen: boolean; dead: boolean;
  /** The window code of the shader (liveTown.ts windowCode), in a season the foliage code of what grows (season.ts), or 1; the uid for the animated parts. */
  win: number; uid: string;
}

interface PartMesh {
  mesh: Mesh; tint: boolean; casts: boolean; far: boolean; tier: number; capacity: number; tris: number; matrices: Float32Array | null; colors: Float32Array | null;
  /** The animated role of the part, its hub in the mesh's own (Z-up) space, and the instances it draws now (for the per-frame update). */
  role: PartRole | undefined; hub: readonly [number, number, number]; picked: readonly Inst[];
}

interface Group {
  /** The meshes (one per part) of this variant, its far level of detail's (empty: none), and the instances of it. */
  meshes: PartMesh[];
  far: PartMesh[];
  /** Squared distance from the camera's ground point past which an instance draws with `far`. */
  far2: number;
  insts: Inst[];
  wreck: boolean;
}

/**
 * An sRGB colour (what a painter would pick) as the linear instance tint the shader multiplies a wall texel by. The art's walls are mid-grey, so a plain product would turn every paint
 * dark and muddy; the tint is lifted back towards the paint's brightness (the luminance^-0.7 factor) while keeping its hue.
 */
export const paint = (r: number, g: number, b: number, lift = 1): readonly [number, number, number] => {
  const c = [(r / 255) ** 2.2, (g / 255) ** 2.2, (b / 255) ** 2.2] as const;
  const k = lift * (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) ** -0.7;
  return [c[0] * k, c[1] * k, c[2] * k];
};

/**
 * Real-world siding for the walls of houses and shops: half off-white, then cream, light grey, warm beige, greige, pale taupe and a few muted ones (soft sage, dusty blue-grey, tan).
 * No saturated reds, blues or greens. propTint.ts applies the colour to near-vertical, bright, low-saturation texels only, so roofs, glass, doors, trim and brick keep their own.
 */
const OFF_WHITES = [paint(244, 241, 232), paint(238, 235, 225), paint(232, 228, 216), paint(246, 244, 238)] as const;
export const WALL_PAINTS: readonly (readonly [number, number, number])[] = [
  ...OFF_WHITES, ...OFF_WHITES.slice(0, 3),
  paint(236, 226, 198), paint(202, 204, 204), paint(214, 198, 172), paint(196, 189, 178), paint(186, 175, 162), paint(178, 190, 168), paint(178, 185, 193), paint(204, 180, 146),
];
const SHOP_PAINTS: readonly (readonly [number, number, number])[] = [
  ...OFF_WHITES, paint(232, 222, 196), paint(198, 200, 200), paint(206, 192, 168), paint(190, 183, 172), paint(174, 186, 166), paint(176, 183, 191),
];
/** The barn's muted brick red is for barns only; weathered greys the rest. */
const BARN_PAINTS: readonly (readonly [number, number, number])[] = [paint(150, 72, 60), paint(138, 66, 56), paint(158, 82, 66), paint(150, 72, 60), paint(128, 132, 134), paint(176, 178, 176)];
const INDUSTRIAL_PAINTS: readonly (readonly [number, number, number])[] = [paint(214, 214, 210), paint(190, 194, 198), paint(198, 192, 180), paint(226, 224, 216), paint(178, 186, 176)];
const OWN_COLOUR: readonly (readonly [number, number, number])[] = [[1, 1, 1]];

/** Per template, where the class list does not fit: barns, big plain sheds and the landmarks (which keep the colours the art gives them). */
const TEMPLATE_TINTS: Readonly<Record<string, readonly (readonly [number, number, number])[]>> = {
  'u2050.prop.Barn': BARN_PAINTS,
  'u2050.prop.CivWarehouse': INDUSTRIAL_PAINTS,
  'u2050.prop.CivBlock': INDUSTRIAL_PAINTS,
  'u2050.prop.Church': OWN_COLOUR,
  'u2050.prop.GrainElevator': OWN_COLOUR,
  'u2050.prop.WaterTower': OWN_COLOUR,
  'u2050.prop.GasStation': OWN_COLOUR,
  // the landmarks of maps 02 to 04 (Hollow Pines, Saltreach, Marrowdyke)
  'u2050.prop.Sawmill': OWN_COLOUR,
  'u2050.prop.FireLookout': OWN_COLOUR,
  'u2050.prop.GantryCrane': OWN_COLOUR,
  'u2050.prop.Lighthouse': OWN_COLOUR,
  'u2050.prop.FishingBoat': OWN_COLOUR,
  // the landmarks of maps 05 to 07 keep their own colours too, except the mobile home: a trailer park is rows of them, so they take the house paints
  'u2050.prop.Motel': OWN_COLOUR,
  'u2050.prop.RockCrusher': OWN_COLOUR,
  'u2050.prop.HaulTruck': OWN_COLOUR,
  'u2050.prop.SolarArray': OWN_COLOUR,
  // maps 08 to 10's landmarks (map-props-art.md 4.6)
  'u2050.prop.FactoryHall': OWN_COLOUR,
  'u2050.prop.Locomotive': OWN_COLOUR,
  'u2050.prop.FreightWagon': OWN_COLOUR,
  'u2050.prop.TurbineHall': OWN_COLOUR,
  'u2050.prop.SkiLodge': OWN_COLOUR,
  // the second round of landmarks for maps 05 to 10 (map-props-art.md 4.7)
  'u2050.prop.Billboard': OWN_COLOUR,
  'u2050.prop.Conveyor': OWN_COLOUR,
  'u2050.prop.SiteOffice': OWN_COLOUR,
  'u2050.prop.Substation': OWN_COLOUR,
  'u2050.prop.TankFarm': OWN_COLOUR,
  'u2050.prop.Smokestack': OWN_COLOUR,
  'u2050.prop.PowerPylon': OWN_COLOUR,
  'u2050.prop.ChairliftPylon': OWN_COLOUR,
  'u2050.prop.Snowplough': OWN_COLOUR,
  // the desert shrub: the art is already grey-sage; a little warm and dry variation per instance (map-props-art.md 2)
  'u2050.prop.BushDry': [[1, 1, 1], [1.04, 1, 0.9], [0.96, 0.94, 0.84]],
};

const TINTS: Readonly<Record<string, readonly (readonly [number, number, number])[]>> = {
  tree: [[0.92, 1, 0.84], [1, 1, 1], [0.84, 0.96, 0.9], [1, 0.98, 0.8], [0.88, 0.92, 0.82]],
  deadtree: [[1, 1, 1]],
  bush: [[0.9, 1, 0.8], [1, 1, 0.85], [0.8, 0.95, 0.85], [1, 1, 1]],
  rock: [[1, 1, 1], [0.92, 0.9, 0.86], [1.06, 1.06, 1.08]],
  boulder: [[1, 1, 1], [0.9, 0.9, 0.92], [1.08, 1.05, 1]],
  building: WALL_PAINTS,
  'building-large': SHOP_PAINTS,
  // real-world car colours, muted (solar.io, 2026-12-05: realistic, no bright colours): white and silver most, then grey, black, dark blue, dark red, beige
  car: [[1, 1, 1], [1, 1, 1], [0.8, 0.82, 0.84], [0.8, 0.82, 0.84], [0.5, 0.52, 0.55], [0.16, 0.16, 0.18], [0.26, 0.32, 0.46], [0.46, 0.18, 0.17], [0.82, 0.77, 0.66]],
  wreck: [[1, 1, 1]],
  fence: [[1, 1, 1]],
  fixture: [[1, 1, 1]],
  clutter: [[1, 1, 1]],
  wall: [[1, 1, 1]],
  tall: [[1, 1, 1]],
};

/**
 * The classes whose props cast a sun shadow (map-props-art.md 2, the Shadow column, widened 2026-12-05 by the shading track: solar.io compared the map with modern games and the cars, street furniture,
 * towers, walls and big rocks stood on the ground with no shadow at all): trees (dead ones too), every building, towers (`tall`: turbines, windmills), cars, fixtures (street lights, traffic
 * lights, poles), walls and boulders. Bushes, small rocks, clutter, fences and wrecks do not (too small to read as a shadow; the contact shading grounds them instead); the bridge kit casts
 * through the bridge layer.
 */
export const SHADOW_CLASSES: ReadonlySet<string> = new Set(['tree', 'deadtree', 'building', 'building-large', 'tall', 'car', 'fixture', 'wall', 'boulder']);
/**
 * Which casters keep their place when the shadow pass is full: the lower the tier the earlier, then (inside a tier) the near level of detail, then the mesh with the most visible instances.
 * Buildings and towers throw the long shadows that ground a whole street, cars are what the player reads and clicks, then trees, then the small furniture.
 */
export const CASTER_TIER: Readonly<Record<string, number>> = { building: 0, 'building-large': 0, tall: 0, car: 1, tree: 2, deadtree: 2, wall: 3, fixture: 3, boulder: 4 };
export const casterTier = (template: string): number => CASTER_TIER[PROP_ENTRIES[template]?.class ?? ''] ?? 9;

/** The order casters are taken in (see `CASTER_TIER`): near level of detail first, then by tier, then by instances drawn, then by name so that two frames pick the same meshes. */
export function rankCasters<T extends { far: boolean; tier: number; count: number; name: string }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => Number(a.far) - Number(b.far) || a.tier - b.tier || b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
export const castsShadow = (template: string): boolean => SHADOW_CLASSES.has(PROP_ENTRIES[template]?.class ?? '');

/** Z-up, scaled and turned: the matrix of one instance (the layout of `placementMatrix`, with the scale folded into the basis). */
export function instanceMatrix(x: number, y: number, z: number, angle: number, scale: number): Float32Array {
  const a = angle + Math.PI / 2; // the art's front (+Z, turned to -Y by the Z-up conversion) lands on the object's heading
  const c = Math.cos(a) * scale;
  const s = Math.sin(a) * scale;
  return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, scale, 0, x, y, z, 1]);
}

/** The deterministic look of a placement: variant, scale and tint, from its uid alone (never from a random stream: the same map always draws the same). */
export function lookOf(uid: string, template: string, artVariants?: number | null): { variant: number; scale: number; tint: readonly [number, number, number] } {
  const e = PROP_ENTRIES[template];
  // the art's own count when it ships fewer variants than the catalogue: one mesh per variant drawn, never two meshes of the same art
  const variants = Math.max(1, artVariants ?? e?.variants ?? 1);
  const tints = TEMPLATE_TINTS[template] ?? TINTS[e?.class ?? 'tree'] ?? TINTS['tree'] as readonly (readonly [number, number, number])[];
  return {
    variant: Math.floor(hash01(uid, 11) * variants) % variants,
    scale: 0.85 + 0.3 * hash01(uid, 12),
    tint: tints[Math.floor(hash01(uid, 13) * tints.length) % tints.length] as readonly [number, number, number],
  };
}

/** Whether a template stays on the map when its object dies (indestructible and non-blocking props never get a destroy event). */
export const isDestroyable = (template: string): boolean => (PROP_ENTRIES[template]?.hp ?? 0) > 0;

export class PropLayer {
  private readonly groups = new Map<string, Group>();
  private readonly all: Inst[] = [];
  private readonly byKey = new Map<string, Inst>();
  private grid: HeightGrid | null = null;
  private readonly nodes: Mesh[] = [];
  private stat: PropLayerStats = { placements: 0, meshes: 0, visibleInstances: 0, farInstances: 0, drawCalls: 0, triangles: 0, destroyed: 0, buildMs: 0 };
  private lastCull: { x: number; y: number; r: number } | null = null;
  private dirty = true;

  constructor(private readonly scene: Scene, private readonly parent: TransformNode, private readonly provider: PropMeshProvider, private readonly season: SeasonId = 'summer') {}

  get snapshot(): PropLayerStats { return this.stat; }
  /** Every mesh the layer draws (for the shadow pass and the draw-call audit). */
  get meshes(): readonly Mesh[] { return this.nodes; }

  /** Makes the meshes and the instance lists. Placements that are not props are ignored. */
  build(placements: readonly PropPlacement[], grid: HeightGrid): PropLayerStats {
    const t0 = performance.now();
    this.grid = grid;
    for (const p of placements) {
      if (!isPropTemplate(p.template)) continue;
      const model = p.model ?? p.template;
      const look = lookOf(p.uid, model, this.provider.variants?.(model));
      const e = PROP_ENTRIES[p.template]!;
      const g = this.group(model, look.variant);
      const limit = DRAW_DISTANCE[e.class] ?? Infinity;
      const inst: Inst = {
        template: model, x: p.x, y: p.y, m: instanceMatrix(p.x, p.y, groundHeight(grid, p.x, p.y), p.angle, p.scale === undefined || !Number.isFinite(p.scale) ? look.scale : Math.min(MAX_OBJECT_SCALE, Math.max(MIN_OBJECT_SCALE, p.scale))), tint: look.tint,
        limit2: limit * limit, key: isDestroyable(p.template) ? `${p.template}|${Math.round(p.x)}|${Math.round(p.y)}` : null, seen: false, dead: false,
        win: WINDOWED.has(p.template) ? windowCode(windowLook(p.uid)) : this.season === 'summer' ? 1 : foliageCode(p.template, hash01(p.uid, 17)), uid: p.uid,
      };
      g.insts.push(inst);
      this.all.push(inst);
      if (inst.key !== null) this.byKey.set(inst.key, inst);
    }
    this.stat.placements = this.all.length;
    this.stat.meshes = this.nodes.length;
    this.stat.buildMs = Math.round(performance.now() - t0);
    this.dirty = true;
    return this.stat;
  }

  /** Makes every mesh again from the provider: art that was missing has arrived. The instances, and which of them are destroyed, stay as they are. */
  reload(): void {
    for (const m of this.nodes) m.dispose(false, false);
    this.nodes.length = 0;
    this.groups.clear();
    this.wrecks.clear();
    for (const inst of this.all) {
      const { variant } = lookOf(inst.uid, inst.template, this.provider.variants?.(inst.template)); // the art may ship fewer variants than the stand-ins draw
      this.group(inst.template, variant).insts.push(inst);
      if (inst.dead) this.showWreck(inst);
    }
    this.stat.meshes = this.nodes.length;
    this.dirty = true;
  }

  private group(template: string, variant: number): Group {
    const key = `${template}#${variant}`;
    let g = this.groups.get(key);
    if (g === undefined) { g = this.makeGroup(template, variant, false); this.groups.set(key, g); }
    return g;
  }

  private makeGroup(template: string, variant: number, wreck: boolean): Group {
    const parts = wreck ? this.provider.buildWreck(template, this.scene) ?? [] : this.provider.build(template, variant, this.scene);
    const farParts = wreck ? null : this.provider.buildFar?.(template, variant, this.scene) ?? null;
    const from = farParts === null ? null : this.provider.farFrom?.(template) ?? null;
    const casts = castsShadow(template);
    const g: Group = { meshes: this.partMeshes(template, `${wreck ? 'wreck' : variant}`, parts, casts, false), far: [], far2: Infinity, insts: [], wreck };
    if (farParts !== null && from !== null) { g.far = this.partMeshes(template, `${variant}far`, farParts, casts, true); g.far2 = from * from; }
    return g;
  }

  private partMeshes(template: string, tag: string, parts: readonly PropVariantPart[], casts: boolean, far: boolean): PartMesh[] {
    return parts.map((part, i) => {
      const mesh = new Mesh(`prop:${template}#${tag}.${part.name}${i}`, this.scene);
      toZUp(part.vertexData).applyToMesh(mesh);
      mesh.material = part.material;
      // the art's triangles are glTF's: counter-clockwise in front, as the glTF loader marks its own meshes in this right-handed scene (a back-face-culled
      // house drew inside out without it; the stand-ins draw both sides, so it changes nothing for them)
      mesh.sideOrientation = Material.CounterClockWiseSideOrientation;
      mesh.parent = this.parent;
      mesh.isPickable = false;
      mesh.doNotSyncBoundingInfo = true;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.thinInstanceCount = 0;
      mesh.setEnabled(false);
      const tris = (part.vertexData.indices?.length ?? 0) / 3;
      this.nodes.push(mesh);
      const role = part.role ?? roleOfPartName(part.name);
      return { mesh, tint: part.tint, casts, far, tier: casterTier(template), capacity: 0, tris, matrices: null, colors: null, role, hub: role === 'rotor' ? hubOf(part) : [0, 0, 0], picked: [] };
    });
  }

  /**
   * The meshes that cast a sun shadow now (map-props-art.md 2: trees and buildings), at most `max`: one draw call each in the shadow pass, since a mesh's thin instances draw together.
   * Only meshes with visible instances, in `rankCasters` order (near level of detail first, buildings, then cars, trees, the small furniture), so a cap drops the far trees' shadows first
   * (the far level of detail starts 400 units from the camera's ground point). Returns how many meshes could have cast.
   */
  casters(out: AbstractMesh[], max: number): number {
    const pick: PartMesh[] = [];
    const take = (list: readonly PartMesh[]): void => { for (const p of list) if (p.casts && p.mesh.thinInstanceCount > 0 && p.mesh.isEnabled(false)) pick.push(p); };
    for (const g of this.groups.values()) { take(g.meshes); take(g.far); }   // never the wrecks (this.wrecks): rubble casts no shadow
    const ranked = rankCasters(pick.map((p) => ({ p, far: p.far, tier: p.tier, count: p.mesh.thinInstanceCount, name: p.mesh.name })));
    for (const r of ranked.slice(0, Math.max(0, max))) out.push(r.p.mesh);
    return pick.length;
  }

  /** Counts the props that were swapped to their wreck: the baked ground shadows (`bakeShadows`) are made again when it changes. */
  get destroyedCount(): number { return this.stat.destroyed; }

  /**
   * The baked ground shadows of the environment look proof (envShadowMask.ts): every living casting prop's near-level meshes projected onto the ground along the sun, one triangle at a time
   * into `sink`. `shift` is where the shadow of a point one unit up falls (`shadowShift`). A prop is drawn at its base height, so the projection is onto the plane there; the heights above
   * it are the model's own z, scaled with the instance. Returns the instances and triangles drawn.
   */
  bakeShadows(sink: { addTriangle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): void }, shift: { x: number; y: number }): { instances: number; triangles: number } {
    let instances = 0;
    let triangles = 0;
    for (const g of this.groups.values()) {
      for (const part of g.meshes) {
        if (!part.casts) continue;
        const pos = part.mesh.getVerticesData(VertexBuffer.PositionKind);
        const idx = part.mesh.getIndices();
        if (pos === null || pos === undefined || idx === null || idx === undefined) continue;
        const nv = pos.length / 3;
        const px = new Float32Array(nv);
        const py = new Float32Array(nv);
        for (const inst of g.insts) {
          if (inst.dead) continue;
          const m = inst.m;
          const c = m[0] as number, sn = m[1] as number, scale = m[10] as number, ox = m[12] as number, oy = m[13] as number;
          for (let v = 0; v < nv; v++) {
            const lx = pos[v * 3] as number, ly = pos[v * 3 + 1] as number, h = (pos[v * 3 + 2] as number) * scale;
            // the row-vector convention of `instanceMatrix`: x' = lx c - ly s, y' = lx s + ly c
            px[v] = lx * c - ly * sn + ox + shift.x * h;
            py[v] = lx * sn + ly * c + oy + shift.y * h;
          }
          for (let t = 0; t + 2 < idx.length; t += 3) {
            const a = idx[t] as number, b = idx[t + 1] as number, d = idx[t + 2] as number;
            sink.addTriangle(px[a] as number, py[a] as number, px[b] as number, py[b] as number, px[d] as number, py[d] as number);
          }
          instances++;
          triangles += idx.length / 3;
        }
      }
    }
    return { instances, triangles };
  }

  /**
   * Marks which destroyable props are alive in the sim: a prop that was seen and is no longer in `liveKeys` has been destroyed and shows its wreck. A live one the map does not list (a
   * mission placed it, as Firebreak's array blocks) is added, with its prop's model, which is the one the map's art was loaded for; one that stands again where it fell loses its wreck.
   */
  sync(poses: Iterable<{ template: string; x: number; y: number; yaw?: number }>): void {
    const live = new Set<string>();
    const placed: PropPlacement[] = [];
    for (const p of poses) {
      if (!isDestroyable(p.template)) continue;
      const k = `${p.template}|${Math.round(p.x)}|${Math.round(p.y)}`;
      if (!live.has(k) && !this.byKey.has(k)) placed.push({ template: p.template, x: p.x, y: p.y, angle: p.yaw ?? 0, uid: `m:${k}`, model: propModelOf(p.template) });
      live.add(k);
    }
    if (live.size === 0) return; // the first snapshots may not carry them yet
    if (placed.length > 0 && this.grid !== null) this.build(placed, this.grid);
    for (const [k, inst] of this.byKey) {
      if (live.has(k)) {
        inst.seen = true;
        if (inst.dead) { inst.dead = false; this.dirty = true; this.stat.destroyed--; this.clearWreck(inst); }
        continue;
      }
      if (inst.seen && !inst.dead) { inst.dead = true; this.dirty = true; this.stat.destroyed++; this.showWreck(inst); }
    }
  }

  private wrecks = new Map<string, Group>();
  private showWreck(inst: Inst): void {
    let g = this.wrecks.get(inst.template);
    if (g === undefined) { g = this.makeGroup(inst.template, 0, true); this.wrecks.set(inst.template, g); }
    if (g.meshes.length === 0) return;
    g.insts.push({ ...inst, key: null, dead: false });
  }
  private clearWreck(inst: Inst): void {
    const g = this.wrecks.get(inst.template);
    if (g !== undefined) g.insts = g.insts.filter((w) => w.uid !== inst.uid);
  }

  /**
   * Fills the instance buffers with the instances within `radius` of the camera's ground point and inside their class's draw distance. Cheap enough to call every frame: it
   * does nothing until the camera has moved 24 units or the radius changed 8% (or an instance changed state).
   */
  cull(cx: number, cy: number, radius: number): void {
    const l = this.lastCull;
    if (!this.dirty && l !== null && Math.hypot(cx - l.x, cy - l.y) < 24 && Math.abs(radius - l.r) < 0.08 * l.r) return;
    this.lastCull = { x: cx, y: cy, r: radius };
    this.dirty = false;
    const r2 = radius * radius;
    let visible = 0;
    let far = 0;
    let calls = 0;
    let tris = 0;
    const fill = (g: Group, skip: (i: Inst) => boolean): void => {
      const near: Inst[] = [];
      const away: Inst[] = [];
      for (const i of g.insts) {
        if (skip(i)) continue;
        const d2 = (i.x - cx) * (i.x - cx) + (i.y - cy) * (i.y - cy);
        if (d2 > r2 || d2 > i.limit2) continue;
        // past the far distance a variant with a far level of detail draws that instead (map-props-art.md 1: trees from 400 units)
        if (g.far.length > 0 && d2 > g.far2) away.push(i); else near.push(i);
      }
      put(g.meshes, near);
      put(g.far, away);
      visible += near.length + away.length;
      far += away.length;
    };
    const put = (meshes: readonly PartMesh[], pick: readonly Inst[]): void => {
      const n = pick.length;
      for (const part of meshes) {
        if (part.capacity < Math.max(1, n)) {
          part.capacity = Math.max(16, n * 2);
          part.matrices = new Float32Array(part.capacity * 16);
          part.colors = new Float32Array(part.capacity * 4);
          part.mesh.thinInstanceSetBuffer('matrix', part.matrices, 16, false);
          part.mesh.thinInstanceSetBuffer('color', part.colors, 4, false);
        }
        const mb = part.matrices as Float32Array;
        const cb = part.colors as Float32Array;
        pick.forEach((i, k) => {
          mb.set(i.m, k * 16);
          cb[k * 4] = part.tint ? i.tint[0] : 1; cb[k * 4 + 1] = part.tint ? i.tint[1] : 1; cb[k * 4 + 2] = part.tint ? i.tint[2] : 1; cb[k * 4 + 3] = part.tint ? i.win : 1;
        });
        part.picked = part.role === undefined ? [] : pick;
        part.mesh.thinInstanceCount = n;
        part.mesh.thinInstanceBufferUpdated('matrix');
        part.mesh.thinInstanceBufferUpdated('color');
        part.mesh.setEnabled(n > 0);
        if (n > 0) { calls++; tris += part.tris * n; }
      }
    };
    for (const g of this.groups.values()) fill(g, (i) => i.dead);
    for (const g of this.wrecks.values()) fill(g, () => false);
    this.stat.visibleInstances = visible;
    this.stat.farInstances = far;
    this.stat.drawCalls = calls;
    this.stat.triangles = tris;
  }

  /**
   * The living town (liveTown.ts), once a frame with the clock in seconds: the rotors of the turbines and windmills turn about their hubs and the signal lamps take the colour of the light's
   * phase (a street lamp's lens is always on). Client render only, from the uid and the clock; the sim never sees it. It touches only the visible instances of the parts with a role.
   */
  animate(t: number): void {
    for (const g of this.groups.values()) for (const list of [g.meshes, g.far]) for (const part of list) {
      if (part.role === undefined || part.picked.length === 0 || part.matrices === null || part.colors === null) continue;
      if (part.role === 'rotor') {
        const h = part.hub;
        TO.copyFrom(Matrix.Translation(-h[0], -h[1], -h[2]));
        BACK.copyFrom(Matrix.Translation(h[0], h[1], h[2]));
        part.picked.forEach((i, k) => {
          // the axis is the art's +Z, which the Z-up conversion turns to -Y: a turn about the mesh's Y axis
          Matrix.RotationYToRef(-rotorAngle(t, i.uid, ROTOR_RPM[i.template] ?? 10), SPIN);
          TO.multiplyToRef(SPIN, TMP);
          TMP.multiplyToRef(BACK, TMP2);
          Matrix.FromArrayToRef(i.m, 0, BASE);
          TMP2.multiplyToRef(BASE, TMP);
          TMP.copyToArray(part.matrices as Float32Array, k * 16);
        });
        part.mesh.thinInstanceBufferUpdated('matrix');
      } else {
        const role = part.role;
        part.picked.forEach((i, k) => {
          const c = lampColour(role, t, signalOffset(i.uid));
          (part.colors as Float32Array).set([c[0], c[1], c[2], 1], k * 4);
        });
        part.mesh.thinInstanceBufferUpdated('color');
      }
    }
  }

  dispose(): void {
    for (const m of this.nodes) m.dispose(false, false);
    this.nodes.length = 0;
    this.groups.clear();
    this.wrecks.clear();
    this.all.length = 0;
    this.byKey.clear();
    this.provider.dispose();
  }
}

/** The hub of a rotor part in the mesh's Z-up space: the part's `pivot` when it names one, else the centre of its bounding box (the art contract: the hub is the box's centre). */
function hubOf(part: PropVariantPart): [number, number, number] {
  if (part.pivot !== undefined) return [part.pivot[0], -part.pivot[2], part.pivot[1]];
  const p = part.vertexData.positions;
  if (p === null || p === undefined || p.length < 3) return [0, 0, 0];
  const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < p.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k] as number, p[i + k] as number); hi[k] = Math.max(hi[k] as number, p[i + k] as number); }
  return [((lo[0] as number) + (hi[0] as number)) / 2, -((lo[2] as number) + (hi[2] as number)) / 2, ((lo[1] as number) + (hi[1] as number)) / 2];
}

/** Y-up (+Z front) to the map's Z-up: (x, y, z) becomes (x, -z, y), a rotation, so winding and handedness are kept. */
export function toZUp(v: VertexData): VertexData {
  const conv = (a: ArrayLike<number> | null | undefined): number[] | undefined => {
    if (a === null || a === undefined) return undefined;
    const out = new Array<number>(a.length);
    for (let i = 0; i + 2 < a.length; i += 3) { out[i] = a[i] as number; out[i + 1] = -(a[i + 2] as number); out[i + 2] = a[i + 1] as number; }
    return out;
  };
  const p = conv(v.positions);
  if (p !== undefined) v.positions = p;
  const n = conv(v.normals);
  if (n !== undefined) v.normals = n;
  return v;
}

