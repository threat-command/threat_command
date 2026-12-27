// Real art for one unit type, many instances (plan 11.2). Reuses the viewer's pure helpers and material code read-only
// (decision D8); the multi-instance view is the game's own, built on `AssetContainer.instantiateModelsToScene`.
//
// Look milestone WP-B: the instance also plays the procedural motion of its draw modules (tread scroll, wheels, chassis tilt, turret pitch, barrel recoil), the transition animations and
// finish states of `W3DModelDraw::setModelState`, and the real muzzle-flash sub-objects; and it answers where a bone is (the `BoneLocator` the effects attach to).
import { currentWorld, writeTurn, writeVector } from './still';
import { artFailed, artRecovered } from './artFailures';
import { instantiateTracked } from './instanceTextures';
import {
  AbstractMesh, Animation, InstancedMesh, LoadAssetContainerAsync, Matrix, PBRMaterial, Quaternion, Vector3,
  type AnimationGroup, type AssetContainer, type BaseTexture, type InstantiatedEntries, type Material, type Scene, type Texture, TransformNode,
} from '@babylonjs/core';
import { GLTFLoaderAnimationStartMode } from '@babylonjs/loaders/glTF/glTFFileLoader';
import { resolvePackPath } from '@threat-command/packs';
import { configureDecoders, textureMimeOfPath } from '@threat-command/client/render/decoders';
import { releaseKtx2Bytes, tierBytes } from '@threat-command/client/render/textureBytes';
import type { VisualPartV1, VisualStateV1, VisualStatesV1, VisualTransitionV1, WeaponSlotNameV1 } from '@threat-command/packs';
import { applyGenFlags, materialExtras, missingTextureDataUrl, tickScrollers } from '@threat-command/client/render/materials';
import { HouseColorizer, packPathOfTexture } from '@threat-command/client/render/houseColorApply';
import type { TeamColorKind } from '@threat-command/client/render/houseColorApply';
import { parseHouseColor } from '@threat-command/client/render/houseColor';
import type { HouseColor } from '@threat-command/client/render/houseColor';
import type { UvScroller } from '@threat-command/client/render/materials';
import { retargetGroup } from '@threat-command/client/render/retarget';
import { findAttachTarget, findNodeName, genMaterialFlags, isFootNode, meshHideNames, playbackFor, resolveHidden, speedRatio, withPrimitiveParents } from '@threat-command/client/render/stateLogic';
import type { GenMaterialFlags } from '@threat-command/client/render/stateLogic';
import { bodyKickOf, kickOf } from '@threat-command/client/render/barrelKick';
import { gaitOf, gaitRate, legStep, LEG_STANCE } from '@threat-command/client/render/gait';
import type { FootSample, Gait } from '@threat-command/client/render/gait';
import { unitNotes } from '@threat-command/client/render/partNotes';
import type { UnitNotes } from '@threat-command/client/render/partNotes';
import { SlotFx, barrelsOf, finderOf } from '@threat-command/client/render/muzzle';
import { BARREL_NAME, NOT_A_GUN } from '@threat-command/client/fx/muzzle';
import { pointOfBarrel } from '@threat-command/client/fx/muzzle';
import type { MuzzleCandidates, MuzzleMesh, PilePlace, ShotPoints } from '@threat-command/client/fx/muzzle';
import {
  FrameClock, angleDelta, groundTilt, newChassis, newWheels, stepChassis, stepTreads, stepWheels, treadSideOf, beltStep, beltSideOf, wrap01, turretRotation, tireOf, wheelSpinStep, tireSteerStep, DEFAULT_TIRE_LOCK,
} from '@threat-command/client/render/procedural';
import type { ChassisState, TreadOffsets, WheelState } from '@threat-command/client/render/procedural';
import { StateMachine } from '@threat-command/client/render/transitions';
import { boxesToShow } from '@threat-command/client/render/gatherMath';
import type { Shown } from '@threat-command/client/render/transitions';
import { conditionBit } from '@threat-command/packs/sim';
import { FireHold, engaged, fireFrames, fireStateIndex, isFiringState } from '@threat-command/client/render/fireClip';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import type { Pose } from '../sim/snapshotStore';
import { chooseState, compilePart } from './stateChoice';
import { SPLIT_PIVOT, splitTurretHead } from './turretSplit';
import { FOLD_SECONDS, RAMP_WAIT_SECONDS, cutFoldingParts, foldingPartsOf, poseFoldingParts } from './foldingParts';
import type { FoldingParts } from './foldingParts';
import { LegSettle, WALK_IN_SECONDS, isLegPart, poseOf, putPose } from './legSettle';
import { boneNodes, dropStillTracks, targetsOf } from './stillTracks';
import type { LeftPose } from './legSettle';
import { headlightsLit } from '@threat-command/client/render/stateLogic';
import type { CompiledPart } from './stateChoice';

/** Shared per unit type: the pack, compiled parts, decoded model containers and texture blobs. */
export class SkinTemplate {
  readonly compiled: CompiledPart[];
  private readonly containers = new Map<string, Promise<AssetContainer>>();
  private readonly flags = new WeakMap<AssetContainer, Map<string, GenMaterialFlags>>();
  private readonly blobs = new Map<string, string>();
  private readonly pathByBlobUrl = new Map<string, string>();
  /** House-colour remap (palette textures and mesh colour), shared by every instance of the unit type. */
  readonly colorizer: HouseColorizer;
  readonly warnings: string[] = [];
  /**
   * The measured gait of each walk clip (null: the clip has no foot that plants). Measured once per unit type: the animation and the model's own geometry are
   * the same for every instance, and every LOD, so a second unit or a LOD change reads this cache.
   */
  readonly gaits = new Map<string, MeasuredGait | null>();
  /** What the visual-states document says beyond the schema: the locomotor's chassis look, the laser looks of the weapons (WP-B). */
  readonly notes: UnitNotes;
  /**
   * Milestone 6 instancing (`?instancing=1`): one decoded container per (model, team colour), its materials shared by every unit of that colour (the house-colour
   * remap and the material flags are applied once, UV scrollers tick once a frame), and its plain meshes drawn as hardware instances. Off: every unit clones its materials.
   */
  readonly shared: boolean;
  private readonly sharedStates = new Map<AssetContainer, { coloured: boolean; flagged: boolean; scrollers: UvScroller[] }>();
  private lastSharedTick = -1;

  /**
   * Engine world units per model unit: the art is drawn at this scale on the instance root, so its bones, muzzle points and effect anchors (all read through world matrices)
   * move with it. Zero Hour art is authored in world units and takes 1; the 2050 bindings fit each model to its footprint (`unit-bindings.json`, tools/content/art-scale.json).
   */
  readonly scale: number;
  /** Radians about the up axis added to the heading: a model generated turned on its footprint, squared to the way it drives (`unit-bindings.json` `turnDeg`); 0 for none. */
  readonly turn: number;
  /** Model units the art is shifted in its own frame (x forward, y up, z right): a model centred on its bounding box whose blocking part is off centre (`unit-bindings.json` `offset`); null for none. */
  readonly offset: readonly [number, number, number] | null;
  /** A colour multiplier on the art's final colour (`unit-bindings.json` `tint`, linear RGB): one art worn by two templates, one of them coloured. Null for none. */
  readonly tint: readonly [number, number, number] | null;
  /** Per-axis multipliers on `scale` (model axes x, up, z) from `unit-bindings.json` `stretch`; null draws the art evenly scaled. */
  readonly stretch: readonly [number, number, number] | null;
  /** Where a shot leaves the model, as data (`unit-bindings.json` `muzzle`, 2050 art); null for art with none (Zero Hour's has MUZZLE bones, or the geometry gives a point). */
  readonly muzzle: ShotPoints | null;
  /** Where the crate pile of a supply source stands on its deck (`unit-bindings.json` `pile`); null for art whose pile goes beside it. */
  readonly pile: PilePlace | null;

  constructor(readonly unit: LoadedUnit, readonly scene: Scene, opts: { shared?: boolean; scale?: number; turn?: number; offset?: readonly [number, number, number]; stretch?: readonly [number, number, number]; tint?: readonly [number, number, number]; muzzle?: ShotPoints; pile?: PilePlace } = {}) {
    this.muzzle = opts.muzzle ?? null;
    this.pile = opts.pile ?? null;
    this.shared = opts.shared === true;
    this.scale = opts.scale !== undefined && opts.scale > 0 ? opts.scale : 1;
    this.tint = opts.tint ?? null;
    this.stretch = opts.stretch ?? null;
    this.turn = opts.turn !== undefined && Number.isFinite(opts.turn) ? opts.turn : 0;
    this.offset = opts.offset !== undefined && opts.offset.length === 3 && opts.offset.every((c) => Number.isFinite(c)) ? opts.offset : null;
    this.compiled = unit.visualStates.parts.map((p) => compilePart(p));
    this.notes = unitNotes(unit.visualStates);
    this.colorizer = new HouseColorizer(scene, { pathOf: (tex) => packPathOfTexture(tex, this.pathByBlobUrl), read: (path) => unit.pack.read(path) });
    for (const w of unit.visualStates.warnings) this.warnings.push(w);
  }

  get id(): string { return this.unit.id; }

  /** Whether a part of the unit's art has this procedural draw module (`supply`: it numbers its own boxes). */
  hasProcedural(kind: string): boolean {
    return this.unit.visualStates.parts.some((p) => p.procedural?.kind === kind);
  }

  /**
   * Whether any picture of the unit is chosen by this model condition. A unit whose art states `CARRYING` or `DOCKING` draws its own cargo and rope when the sim sets the bit
   * (Zero Hour's Chinook and supply trucks do); one whose art does not gets the engine's generic rig and crates instead (render/gatherRig.ts).
   */
  handlesCondition(name: string): boolean {
    return this.unit.visualStates.parts.some((p) => p.states.some((st) => st.conditions.some((set) => set.includes(name))));
  }

  /** The shadow description of the object (WP-B). */
  get shadow(): VisualStatesV1['shadow'] { return this.unit.visualStates.shadow; }

  /** The picture at a skin-pack path as a blob URL (a decal shadow, a beam texture); null when the pack has none. */
  async textureBlob(path: string): Promise<string | null> {
    const cached = this.blobs.get(path);
    if (cached) return cached;
    if (!(await this.unit.pack.has(path))) return null;
    const u = URL.createObjectURL(new Blob([(await this.unit.pack.read(path)) as BlobPart], { type: textureMimeOfPath(path) }));
    this.blobs.set(path, u);
    return u;
  }

  /** The shared state of a container (instancing on): whether its materials are flagged and coloured yet, and the scrollers to tick. */
  sharedState(c: AssetContainer): { coloured: boolean; flagged: boolean; scrollers: UvScroller[] } {
    let st = this.sharedStates.get(c);
    if (!st) { st = { coloured: false, flagged: false, scrollers: [] }; this.sharedStates.set(c, st); }
    return st;
  }

  /** Ticks the scrollers of every shared container once per frame, however many instances ask. */
  tickShared(dt: number): void {
    if (!this.shared) return;
    const frame = this.scene.getFrameId();
    if (frame === this.lastSharedTick) return;
    this.lastSharedTick = frame;
    for (const st of this.sharedStates.values()) tickScrollers(st.scrollers, dt);
  }

  /** With instancing on, `variant` (the team colour) selects the container. */
  container(path: string, variant = ''): Promise<AssetContainer> {
    const key = this.shared ? `${path}|${variant}` : path;
    const hit = this.containers.get(key);
    if (hit) return hit;
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
    const p = (async () => {
      const bytes = await this.unit.pack.read(path);
      configureDecoders(); // our own meshopt and KTX2 decoders, never Babylon's CDN (DS-2)
      const c = await LoadAssetContainerAsync(bytes, this.scene, {
        pluginExtension: '.glb',
        rootUrl: `pack:${dir}`,
        // the loader otherwise starts the first clip on the container's own nodes, which are never drawn: 234 tracks per soldier type, every frame
        pluginOptions: { gltf: { animationStartMode: GLTFLoaderAnimationStartMode.NONE, preprocessUrlAsync: (url: string) => this.textureUrl(url) } },
      });
      releaseKtx2Bytes(c.textures, (file) => this.unit.pack.read(file)); // before any clone takes a copy of the reference (textureBytes.ts)
      splitTurretHead(c, this.scene); // a one-mesh defence gets a head that can turn (turretSplit.ts)
      cutFoldingParts(c, this.scene, key); // the Cinder's wings and the Batch's ramp get a hinge (foldingParts.ts)
      return c;
    })();
    this.containers.set(key, p);
    p.then((c) => { this.loaded.push(c); }, () => this.containers.delete(key));
    return p;
  }

  private readonly loaded: AssetContainer[] = [];

  /** The template goes with its decoded containers (their meshes, materials and textures), the colouriser's recoloured and mask textures and the blob URLs. Its instances are disposed first. */
  dispose(): void {
    this.colorizer.dispose();
    for (const p of this.containers.values()) void p.then((c) => c.dispose(), () => undefined);
    this.containers.clear();
    this.loaded.length = 0;
    for (const u of this.blobs.values()) if (u.startsWith('blob:')) URL.revokeObjectURL(u);
    this.blobs.clear();
    this.pathByBlobUrl.clear();
    this.sharedStates.clear();
  }

  /** The textures of every container decoded so far (they belong to the container, not to the scene, until a unit is instantiated): what the texture leak purge must not touch. */
  liveTextures(): BaseTexture[] {
    const out: BaseTexture[] = [];
    for (const c of this.loaded) for (const t of c.textures) out.push(t);
    return out;
  }

  private async textureUrl(url: string): Promise<string> {
    const rel = url.startsWith('pack:') ? url.slice(5) : url;
    const path = resolvePackPath('_root', rel);
    if (path === null) return missingTextureDataUrl();
    const cached = this.blobs.get(path);
    if (cached) return cached;
    if (!(await this.unit.pack.has(path))) { this.warnings.push(`texture not in pack: ${path}`); const u = missingTextureDataUrl(); this.blobs.set(path, u); return u; }
    const u = URL.createObjectURL(new Blob([tierBytes(path, await this.unit.pack.read(path)) as BlobPart], { type: textureMimeOfPath(path) }));
    this.blobs.set(path, u);
    this.pathByBlobUrl.set(u, path);
    return u;
  }

  flagsFor(c: AssetContainer): Map<string, GenMaterialFlags> {
    let m = this.flags.get(c);
    if (!m) { m = new Map(c.materials.map((mat) => [mat.name, genMaterialFlags(materialExtras(mat))])); this.flags.set(c, m); }
    return m;
  }
}

/** Which look switches an instance obeys (`?look=-procedural,-transitions,-muzzle`). */
export interface SkinSwitches { procedural: boolean; transitions: boolean; muzzle: boolean }
export const ALL_ON: SkinSwitches = { procedural: true, transitions: true, muzzle: true };

/** What the unit layer gives an instance each frame beyond the pose. */
export interface SkinFrame {
  /** The terrain height under a sim point (the slope under the chassis), or null on the flat plain. */
  heightAt: ((x: number, y: number) => number) | null;
  /** Where the object really is in sim space (`update` takes a pose placed at the origin, because the view root carries the placement). */
  world: { x: number; y: number; yaw: number };
  /** The full count of a supply carrier or pile (`TemplateInfo.supply.max`), for the pile that shrinks as it is drained (`W3DSupplyDraw`); absent for anything else. */
  supplyMax?: number;
  /** How many Ticks the unit carries now, for art with a rack of them (`TICK1`, `TICK2` ...: the Buzzard); absent leaves the rack as the picture has it. */
  racked?: number;
  /** The match stands still (paused, or no tick has come): folding parts hold where they are. */
  halted?: boolean;
  /**
   * The object's ground speed in engine world units per second of wall time, from two consecutive sim snapshots (a whole tick apart) times the sim's applied
   * playback speed. The walk rate follows this rather than a single render frame's position delta, which is zero on every frame the 30 Hz sim did not advance,
   * and it is 0 while the match is paused.
   */
  groundSpeed?: number;
  /**
   * The playback factor `groundSpeed` was drawn with (the sim's applied speed, or 1 for a single paused step). The walk cadence cap scales by it;
   * the walk rate must not multiply the speed in twice, so this is the clock's own factor, not the raw sim setting.
   */
  playbackSpeed?: number;
  /** How fast the object turns, radians per second of wall time, measured as `groundSpeed` is: a walker that turns on the spot steps round. */
  turnRate?: number;
}

interface TurretRt { node: TransformNode; base: Quaternion; artYaw: number; slot: 0 | 1; pitchNode: TransformNode | null; pitchBase: Quaternion | null; artPitch: number }
/** `belt`: a 2050 belt (`TREADSL`/`TREADSR` node), scrolled from the distance driven rather than by a draw module's rate: its U per model unit and its offset left of the centre line. */
interface TreadRt { texture: Texture; side: 'left' | 'right' | 'mid'; belt?: { metresPerU: number; lateral: number } }
/** `wheel`: a 2050 tyre (a `TIRE_*` node with `extras.gen.wheel`), spun from the distance driven over its own radius (metres) instead of by a draw module's multiplier; `angle` is its accumulated spin. */
interface TireRt { node: TransformNode; base: Quaternion; front: boolean; wheel?: { radius: number; angle: number } }
interface BarrelRt { flash: TransformNode[]; recoil: TransformNode | null; recoilBase: Vector3 | null }
/** `anySlot`: the unit has one barrel and every weapon slot fires it (`barrelKick.ts`). */
interface SlotRt { fx: SlotFx; barrels: BarrelRt[]; anySlot?: true; body?: BodyRt }
/**
 * A gun with no barrel part: how far its head slides back (model units; `slot` is the turret that aims it, null for one that faces the way the hull does), or how far the vehicle rocks back
 * (radians; `rear` is how far behind the unit's middle its rear wheels stand, world units).
 */
type BodyRt = { slides: number; slot: 0 | 1 | null } | { rocks: number; rear: number };

/** A walk clip's gait (`gait.ts`) with what the model adds to it: how far from the middle its feet stand, and how the body rides over them. */
interface MeasuredGait extends Gait {
  /** Mean distance of the feet from the unit's vertical axis, model units: what a turn on the spot sweeps them along. */
  reach: number;
  /** How far the body must rise or sink through the cycle for the lowest foot to stand on the ground, model units, evenly spaced over the clip; null for a clip that keeps its feet there. */
  ride: Float32Array | null;
  /** A walker: the middle of each foot's sole in the foot's own frame, by the node it is on. Empty for a soldier, whose feet are bones (`isLegPart`). */
  soles: ReadonlyMap<string, Vector3>;
  /** The new cycle of a clip that drags its feet forward (`bakeSteps`), by leg node, put into every instance's copy of it; null for a clip played as authored. */
  steps: ReadonlyMap<string, LegKeys> | null;
}

/** One leg's cycle as animation keys. */
interface LegKeys { rotation: { frame: number; value: Quaternion }[]; position: { frame: number; value: Vector3 }[] }

/** A moving loop whose rate follows the unit: the clip's own gait and the scale the art is drawn at. */
interface WalkRt {
  gait: MeasuredGait;
  /** Model x to engine world units: `scale` times the x stretch, times the model root's own scale. */
  modelScale: number;
  /** The state's authored AnimationSpeedFactorRange mid-point. */
  base: number;
  /** The active (retargeted) group's length in seconds at rate 1: the cadence cap is `4 * loopSeconds * playbackSpeed` cycles. */
  loopSeconds: number;
  /** The clip's first and last frame, and the height the model root stands at: what `ride` is read by and added to. */
  from: number; to: number; rootY: number;
  /** The clip (part, file and name), and for a walker how much of the walk is in its legs: 0 as it sets off, 1 in full stride. */
  clip: string; share: number;
}

/** The nodes the code turns or moves itself, over whatever a clip does with them. */
function writtenNodes(p: PartRt): Set<TransformNode> {
  const nodes = [
    ...p.turrets.flatMap((t) => [t.node, t.pitchNode]), ...p.tires.map((t) => t.node), p.cab?.node, p.trailer?.node,
    ...[...p.slots.values()].flatMap((s) => s.barrels.map((b) => b.recoil)), ...(p.folds?.wings ?? []), ...(p.folds?.ramp ?? []),
  ];
  return new Set(nodes.filter((n): n is TransformNode => n != null));
}

interface PartRt {
  def: VisualPartV1;
  compiled: CompiledPart;
  /** The key of the picture entered ('s3' state 3, 't0' transition 0), or '' before the first. */
  enteredKey: string;
  /** A model that would not load: how many tries failed and when the next one is due (`performance.now()`); null while none has. */
  failed: { tries: number; at: number } | null;
  /** The headlight nodes of the picture entered (`headlightsFor` is the key they were listed for). */
  headlights: { key: string; nodes: TransformNode[] };
  pending: boolean;
  /** `holdUntilReady`: `root` is built but not shown yet, its shaders or textures still on the way; `old` is the picture that stays drawn meanwhile (null: there was none). */
  held: { old: Picture | null } | null;
  root: TransformNode | null;
  modelRoot: TransformNode | null;
  entries: InstantiatedEntries | null;
  nodes: Map<string, TransformNode>;
  materials: Material[];
  teamMaterials: { mat: Material; kind: TeamColorKind }[];
  scrollers: UvScroller[];
  clip: AnimationGroup | null;
  /** A moving loop with a measured stride: its rate is recomputed from the object's ground speed every frame; null for every other clip. */
  walk: WalkRt | null;
  /** A walker: how the last picture's legs were left, until the new picture takes them over, and the legs of one that stopped on their way to rest (`legSettle.ts`). */
  left: LeftPose | null;
  settle: LegSettle | null;
  turrets: TurretRt[];
  attached: boolean;
  /** The part's materials belong to a shared container: not this instance's to dispose or recolour. */
  sharedMats: boolean;
  /**
   * The texture objects `instantiateModelsToScene` cloned along with this instance's materials (one per texture slot per material, all sharing the container's GPU texture). Disposing
   * a material leaves its textures registered with the scene, so without this they pile up for every unit ever built: 4700 `Texture` objects for 35 live units after four minutes of a
   * 2050 skirmish, 373 of them for a single GPU texture.
   */
  clonedTextures: BaseTexture[];
  // WP-B
  machine: StateMachine;
  /** The animation now playing has finished (a picture with no animation counts as finished, as EA's `isAnimationComplete` says). */
  animDone: boolean;
  treads: TreadRt[];
  tires: TireRt[];
  cab: { node: TransformNode; base: Quaternion } | null;
  trailer: { node: TransformNode; base: Quaternion } | null;
  slots: Map<WeaponSlotNameV1, SlotRt>;
  offsets: TreadOffsets;
  wheels: WheelState;
  clock: FrameClock;
  /** `W3DSupplyDraw`: the numbered sub-objects of the picture entered (`SUPPLYBONE01 ...`), in order, and how many are shown now (-1: not applied yet). */
  supply: { key: string; bones: TransformNode[]; shown: number };
  /** The Ticks on a carrier's rack, first to last, of the picture entered, and how many are shown now (-1: not applied yet). */
  rack: { key: string; ticks: TransformNode[]; shown: number };
  /** Wings or a ramp that fold as the unit stops and unfold as it goes (`foldingParts.ts`); null for a model with none. */
  folds: FoldingParts | null;
  /** A soldier: the state that plays the held span of his firing clip (-1 for art with none), and how long he keeps it after a shot (`render/fireClip.ts`). */
  fireState: number;
  fireHold: FireHold;
}

/** The ways a foot can meet the ground, as slopes of the ground under it (x, z): flat, and tipped up to about 30 degrees each way. */
const SOLE_SLANTS: readonly (readonly [number, number])[] = [-0.6, -0.3, 0, 0.3, 0.6].flatMap((x) => [-0.4, 0, 0.4].map((z) => [x, z] as const));
/** A clip that keeps its lowest foot within this share of the feet's reach of the ground is left alone. */
const RIDE_MIN = 0.02;
/** How high a re-stepped leg (`bakeSteps`) is picked up at the middle of its swing, as a share of the leg's own height. */
const LEG_LIFT = 0.18;
/** The cycle of a re-stepped leg, in keys. */
const LEG_KEYS = 24;

const Z_AXIS = new Vector3(0, 0, 1);
const Y_AXIS = new Vector3(0, 1, 0);
const MOVING = conditionBit('moving');
const NIGHT = conditionBit('night');

export interface SkinProbe {
  treads: Record<string, number>;
  flashNodes: number; flashVisible: number;
  slots: string[];
  shown: string[]; entered: string[];
  /** The speed ratio of each part's clip now playing (null when it has none): a walk cycle's rate follows the ground speed. */
  clipRates: (number | null)[];
  tilt: { pitch: number; roll: number };
  wheels: WheelState[];
  tires: number; treadMeshes: number;
}

interface Motion {
  frames: number; speed: number; signed: number; accelFwd: number; accelLat: number;
  speedFraction: number; moving: boolean; turn: -1 | 0 | 1; turned: boolean;
  /** The heading change since the last draw, radians, counter-clockwise positive. */
  yawDelta: number;
}

/** What one built picture of a part owns, to be disposed with it. */
type Picture = Pick<PartRt, 'root' | 'entries' | 'materials' | 'clonedTextures' | 'treads' | 'sharedMats'>;

function disposePicture(p: Picture): void {
  if (!p.sharedMats) for (const m of p.materials) m.dispose(false, false);
  for (const t of p.clonedTextures) t.dispose();
  for (const t of p.treads) t.texture.dispose();
  if (p.entries) p.entries.dispose(); else p.root?.dispose(false, true);
}

/**
 * Whether every mesh the picture would draw can be drawn now. Babylon skips a mesh whose shader is still compiling or whose texture is still decoding, without a word, so a model that has
 * loaded is not yet a model on screen. Asking also starts the compile, so every mesh is asked, not only up to the first that says no.
 */
function drawable(root: TransformNode): boolean {
  let ready = true;
  for (const m of root.getChildMeshes(false)) {
    let n: TransformNode | null = m;
    while (n !== null && n !== root && n.isEnabled(false)) n = n.parent as TransformNode | null;
    if (n !== root || m.getTotalVertices() === 0) continue; // a sub-object the state hides
    if (!(m instanceof InstancedMesh ? m.sourceMesh.isReady(true, true) : m.isReady(true))) ready = false;
  }
  return ready;
}

/** The pauses before a model that failed to load is asked for again; the last one repeats. */
export const MODEL_RETRY_MS = [1_000, 3_000, 8_000, 15_000];

export class SkinInstance {
  readonly root: TransformNode;
  private readonly parts: PartRt[];
  private disposed = false;
  /**
   * A built model is kept hidden until it can be drawn: `drawn` stays false until then (the unit layer keeps its stand-in up), and a later picture (damaged, a new state) replaces
   * the one on screen only once it can be drawn too. Off, a model is shown as soon as it is built.
   */
  holdUntilReady = false;
  /** Told of the materials of each picture as it is built, before its first draw (render/fx/powerSkin.ts). */
  dress: ((materials: readonly Material[]) => void) | null = null;
  private revealed = false;
  private team: HouseColor | null = null;
  private teamHex = '';
  readonly errors: string[] = [];
  // procedural motion state of the whole unit
  private readonly chassis: ChassisState = newChassis();
  private readonly chassisClock = new FrameClock();
  private last: { x: number; y: number; yaw: number; vx: number; vy: number } | null = null;
  /** Stable ground speed of the object in engine world units per second (from consecutive sim snapshots), for the walk rate. */
  private groundSpeed = 0;
  /** The playback factor that ground speed is drawn with: scales the walk cadence cap (1 for a paused single step). */
  private playbackSpeed = 1;
  /** How fast the object turns, radians per second. */
  private turnRate = 0;
  /** How far the folding parts are toward their standing pose, 0..1 (-1: not posed yet), and how long the unit has stood. Kept here: a change of picture rebuilds the model, not the pose. */
  private folded = -1;
  private stood = 0;
  private rand = 1;
  private tiltPitch = 0;
  /** The unit's heading and its turrets' angles from it, as last drawn: which way a shot pushes. */
  private facing = 0;
  private turretYaw: Pose['turretYaw'] = [0, 0];
  private tiltRoll = 0;

  constructor(private readonly template: SkinTemplate, name: string, private readonly switches: SkinSwitches = ALL_ON) {
    this.root = new TransformNode(`unit:${name}`, template.scene);
    if (template.stretch === null) this.root.scaling.setAll(template.scale);
    else this.root.scaling.set(template.scale * template.stretch[0], template.scale * template.stretch[1], template.scale * template.stretch[2]);
    this.parts = template.unit.visualStates.parts.map((def, i) => ({
      def, compiled: template.compiled[i] as CompiledPart, enteredKey: '', failed: null, headlights: { key: '\0', nodes: [] }, pending: false, held: null, root: null, modelRoot: null, entries: null,
      nodes: new Map(), materials: [], teamMaterials: [], scrollers: [], clip: null, walk: null, left: null, settle: null, turrets: [], attached: false, sharedMats: false, clonedTextures: [],
      machine: new StateMachine(def), animDone: true, treads: [], tires: [], cab: null, trailer: null, slots: new Map(), offsets: { left: 0, right: 0, mid: 0 }, wheels: newWheels(), clock: new FrameClock(), supply: { key: '\0', bones: [], shown: -1 }, rack: { key: '\0', ticks: [], shown: -1 }, folds: null,
      fireState: fireStateIndex(def.states, template.muzzle?.fire), fireHold: new FireHold(),
    }));
    let h = 2166136261;
    for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
    this.rand = h >>> 0 || 1;
  }

  setTeam(hex: string): void {
    this.teamHex = hex;
    this.team = parseHouseColor(hex);
    for (const p of this.parts) for (const t of p.teamMaterials) void this.template.colorizer.apply(t.mat, t.kind, this.team, p.def.teamColor);
  }

  private random = (): number => {
    // xorshift32: the bounce of a wheeled chassis, repeatable per instance
    let x = this.rand;
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    this.rand = x;
    return x / 4294967296;
  };

  /** Places the unit, picks each part's state from the object's condition bits and aims its turrets. */
  update(pose: Pose, dt: number, frame: SkinFrame = { heightAt: null, world: { x: pose.x, y: pose.y, yaw: pose.yaw } }): void {
    if (this.disposed) return;
    const heading = pose.yaw + this.template.turn;
    this.facing = pose.yaw;
    this.turretYaw = pose.turretYaw;
    const off = this.template.offset;
    if (off === null) writeVector(this.root.position, pose.x, pose.z, -pose.y);
    else {
      // the art's own shift, turned with it: +x forward and +z right in the model's frame, in model units, so the instance root's scale carries it into world units
      const c = Math.cos(heading);
      const s = Math.sin(heading);
      const k = this.template.scale;
      writeVector(this.root.position, pose.x + k * (c * off[0] + s * off[2]), pose.z + k * off[1], -pose.y + k * (-s * off[0] + c * off[2]));
    }
    writeVector(this.root.rotation, this.root.rotation.x, heading, this.root.rotation.z);
    const motion = this.switches.procedural ? this.motionOf(pose, dt, frame) : null;
    // the walk rate follows a stable speed (one sim tick apart); a render frame's own delta is 0 whenever the 30 Hz sim has not advanced
    if (frame.groundSpeed !== undefined) this.groundSpeed = frame.groundSpeed;
    else if (motion !== null) this.groundSpeed = motion.speed * 30;
    this.turnRate = Math.abs(frame.turnRate ?? 0);
    if (frame.playbackSpeed !== undefined && Number.isFinite(frame.playbackSpeed) && frame.playbackSpeed > 0) this.playbackSpeed = frame.playbackSpeed;
    for (const p of this.parts) {
      let want = chooseState(p.compiled, pose.conditions);
      // a soldier keeps his aim between shots: the firing condition is one tick long, and its state used to flicker in and out per bullet
      if (p.fireState >= 0 && p.fireHold.step(engaged(pose.conditions), dt * 1000) && want === p.compiled.defaultState) want = p.fireState;
      let key = '';
      let shown: Shown | null = null;
      if (this.switches.transitions) {
        p.machine.request(want, p.animDone);
        p.machine.tick(p.animDone);
        shown = p.machine.shown;
        key = shown === null ? '' : shown.kind === 'state' ? `s${shown.index}` : `t${shown.index}`;
      } else if (want >= 0) {
        key = `s${want}`;
        shown = { kind: 'state', index: want };
      }
      if (key !== '' && key !== p.enteredKey && !p.pending && shown !== null && (p.failed === null || performance.now() >= p.failed.at)) void this.enter(p, shown, key);
      else if (p.failed !== null && !p.pending && key === p.enteredKey) this.settled(p); // back to the picture it has: the one that failed is not wanted now
      if (!p.attached && p.def.attachTo) this.tryAttach(p);
      tickScrollers(p.scrollers, dt);
      this.template.tickShared(dt);
      for (const t of p.turrets) {
        const yaw = pose.turretYaw[t.slot];
        writeTurn(t.node, Quaternion.RotationAxis(Z_AXIS, yaw + t.artYaw).multiply(t.base));
        if (t.pitchNode !== null && t.pitchBase !== null) {
          const r = turretRotation(yaw, pose.turretPitch[t.slot], 0, 0);
          writeTurn(t.pitchNode, Quaternion.RotationAxis(Y_AXIS, r.pitch - t.artPitch).multiply(t.pitchBase));
        }
      }
      if (motion !== null) this.moveParts(p, motion);
      // a walk cycle keeps its planted foot still by following the ground speed; adjusting the rate in place never restarts the clip
      if (p.walk !== null && p.clip !== null) {
        const rate = this.walkRate(p.walk);
        if (Math.abs(p.clip.speedRatio - rate) > 1e-4) p.clip.speedRatio = rate;
        if (p.walk.share < 1 && p.held === null) this.walkIn(p.walk, p.clip, dt * this.playbackSpeed);
        if (p.walk.gait.ride !== null) this.rideFeet(p, p.walk, p.walk.gait.ride);
      }
      if (p.settle !== null && p.held === null && p.settle.step(dt * this.playbackSpeed)) p.settle = null;
      if (this.switches.procedural) this.stepSupply(p, pose, frame.supplyMax ?? 0);
      if (frame.racked !== undefined) this.stepRack(p, frame.racked);
      if (p.folds !== null && frame.halted !== true) this.stepFold(p.folds, pose.airborne, dt);
      this.stepFire(p, dt);
      this.setHeadlights(p, headlightsLit(pose.conditions, NIGHT));
    }
    if (this.holdUntilReady) this.reveal();
  }

  /**
   * `W3DModelDraw::hideAllHeadlights` (W3DModelDraw.cpp:2849, 3186): every sub-object whose name contains HEADLIGHT is hidden unless the drawable's model-condition FLAGS carry NIGHT. The flags are
   * the object's, not the chosen state's: a dozer has no night state in its INI and still shows its headlights at night, so the importer's per-state hiding is overridden here.
   */
  private setHeadlights(p: PartRt, night: boolean): void {
    if (p.headlights.key !== p.enteredKey) {
      p.headlights = { key: p.enteredKey, nodes: [...p.nodes.values()].filter((n) => /HEADLIGHT/.test(n.name)) };
    }
    for (const n of p.headlights.nodes) if (n.isEnabled(false) !== night) n.setEnabled(night);
  }

  // ---- procedural motion ----

  private motionOf(pose: Pose, dt: number, frame: SkinFrame): Motion {
    const frames = Math.min(5, dt * 30);
    const prev = this.last;
    const w = frame.world;
    const hx = Math.cos(w.yaw);
    const hy = Math.sin(w.yaw);
    let vx = 0, vy = 0, turnRate = 0;
    if (prev !== null && frames > 1e-6) {
      vx = (w.x - prev.x) / frames;
      vy = (w.y - prev.y) / frames;
      turnRate = angleDelta(prev.yaw, w.yaw);
    }
    const speed = Math.hypot(vx, vy);
    const accelX = prev !== null && frames > 1e-6 ? (vx - prev.vx) / frames : 0;
    const accelY = prev !== null && frames > 1e-6 ? (vy - prev.vy) / frames : 0;
    if (frames > 1e-6 || prev === null) this.last = { x: w.x, y: w.y, yaw: w.yaw, vx, vy };
    const loco = this.template.notes.loco;
    const maxSpeed = (loco?.speed ?? 0) / 30;
    const moving = speed > 0.02 || (((pose.conditions[MOVING >> 5] ?? 0) >>> (MOVING & 31)) & 1) === 1;
    const turn: -1 | 0 | 1 = Math.abs(turnRate) > 1e-5 ? (turnRate > 0 ? 1 : -1) : 0;
    const m: Motion = {
      frames, speed, signed: vx * hx + vy * hy, accelFwd: accelX * hx + accelY * hy, accelLat: -accelX * hy + accelY * hx,
      speedFraction: maxSpeed > 0 ? speed / maxSpeed : 0, moving, turn, turned: turn !== 0, yawDelta: turnRate,
    };
    // the chassis: whole logic frames of EA's spring and damper
    if (loco !== null && frames > 1e-6) {
      const steps = this.chassisClock.take(dt);
      const slope = frame.heightAt === null ? { pitch: 0, roll: 0 } : groundTilt(frame.heightAt, w.x, w.y, w.yaw);
      const wheeled = loco.hasSuspension || this.parts.some((p) => p.def.procedural?.kind === 'truck');
      for (let s = 0; s < steps; s++) {
        const t = stepChassis(loco, this.chassis, {
          groundPitch: slope.pitch, groundRoll: slope.roll, motive: moving, forwardAccel: s === 0 ? m.accelFwd * steps : 0, lateralAccel: s === 0 ? m.accelLat * steps : 0,
          kind: wheeled ? 'wheels' : 'treads', airborne: pose.airborne, speed, maxSpeed, random: this.random,
        });
        this.tiltPitch = t.pitch;
        this.tiltRoll = t.roll;
      }
    }
    // EA: Rotate_Y(pitch) then Rotate_X(-roll) on the object; here pitch tips the nose down about the lateral axis (scene -z) and roll turns about the heading (scene +x)
    writeVector(this.root.rotation, -this.tiltRoll, this.root.rotation.y, -this.tiltPitch);
    return m;
  }

  private moveParts(p: PartRt, m: Motion): void {
    // 2050 belts: the surface runs at the ground speed under it, so the links neither slide nor stand still
    const forward = (m.signed * m.frames) / this.template.scale;
    for (const t of p.treads) if (t.belt !== undefined) t.texture.uOffset = wrap01(t.texture.uOffset + beltStep(forward, m.yawDelta, t.belt.lateral, t.belt.metresPerU));
    // 2050 tyres: each rolls over the ground at the hull's speed, and the front ones steer toward the turn
    if (p.tires.length > 0 && p.tires[0]!.wheel !== undefined) {
      const lock = this.template.notes.loco?.wheelTurnAngle || DEFAULT_TIRE_LOCK;
      p.wheels.steer = tireSteerStep(p.wheels.steer, m.turn, m.signed, lock, m.frames);
      const steer = Quaternion.RotationAxis(Z_AXIS, p.wheels.steer);
      for (const t of p.tires) {
        if (t.wheel === undefined) continue;
        t.wheel.angle += wheelSpinStep(forward, t.wheel.radius);
        if (t.front) p.wheels.front = t.wheel.angle;
        else p.wheels.rear = t.wheel.angle;
        writeTurn(t.node, (t.front ? steer : Quaternion.Identity()).multiply(Quaternion.RotationAxis(Y_AXIS, t.wheel.angle)).multiply(t.base));
      }
    }
    const proc = p.def.procedural;
    if (proc === null) return;
    const tank = proc.kind === 'tank' ? proc : proc.kind === 'tankTruck' ? proc.tank : null;
    const truck = proc.kind === 'truck' ? proc : proc.kind === 'tankTruck' ? proc.truck : null;
    if (tank !== null && p.treads.length > 0) {
      p.offsets = stepTreads(tank, p.offsets, { speedFraction: m.speedFraction, motive: m.moving, turn: m.turn, turnedThisDraw: m.turned, frames: m.frames });
      for (const t of p.treads) if (t.belt === undefined) t.texture.uOffset = p.offsets[t.side];
    }
    if (truck !== null && p.tires.length > 0) {
      const loco = this.template.notes.loco;
      p.wheels = stepWheels(truck, loco?.wheelTurnAngle ?? 0, p.wheels, { speed: m.signed, turn: m.turn, powersliding: m.turn !== 0 && m.speedFraction > 0.5, frames: m.frames });
      for (const t of p.tires) {
        const spin = t.front ? p.wheels.front : p.wheels.rear;
        const steer = t.front ? Quaternion.RotationAxis(Z_AXIS, p.wheels.steer) : Quaternion.Identity();
        writeTurn(t.node, steer.multiply(Quaternion.RotationAxis(Y_AXIS, spin)).multiply(t.base));
      }
      if (p.cab !== null) writeTurn(p.cab.node, Quaternion.RotationAxis(Z_AXIS, p.wheels.cab).multiply(p.cab.base));
      if (p.trailer !== null) writeTurn(p.trailer.node, Quaternion.RotationAxis(Z_AXIS, p.wheels.trailer).multiply(p.trailer.base));
    }
  }

  /**
   * `W3DSupplyDraw::updateDrawModuleSupplyStatus` (W3DSupplyDraw.cpp:68-109): the picture's numbered sub-objects (`SupplyBonePrefix` + 01, 02 ...) are the boxes of the pile or the load, and
   * `ceil(total * current / max)` of them show, the highest numbers going first as the stock falls.
   */
  private stepSupply(p: PartRt, pose: Pose, max: number): void {
    const proc = p.def.procedural;
    if (proc === null || proc.kind !== 'supply' || p.root === null) return;
    if (p.supply.key !== p.enteredKey) {
      const bones: TransformNode[] = [];
      for (let i = 1; ; i++) {
        const name = findNodeName(p.nodes.keys(), `${proc.bonePrefix}${String(i).padStart(2, '0')}`);
        const node = name === undefined ? undefined : p.nodes.get(name);
        if (node === undefined) break;
        bones.push(node);
      }
      p.supply = { key: p.enteredKey, bones, shown: -1 };
    }
    const want = boxesToShow(p.supply.bones.length, pose.supply, max);
    if (want === p.supply.shown) return;
    p.supply.shown = want;
    p.supply.bones.forEach((n, i) => n.setEnabled(i < want));
  }

  /** Whether the art drives on wheels or tracks. */
  get rolls(): boolean {
    for (const p of this.parts) if (p.tires.length > 0 || p.treads.length > 0) return true;
    return false;
  }

  /** The parts as `footing.ts` reads them: what the art stands on, for the marks it leaves. */
  get footingParts(): readonly { nodes: ReadonlyMap<string, TransformNode>; walk: WalkRt | null }[] { return this.parts; }

  /** Shows as many Ticks on a carrier's rack as it still carries, the last one going first. The art's own pictures know only a full rack (`loaded`) and an empty one. */
  private stepRack(p: PartRt, carried: number): void {
    if (p.root === null) return;
    if (p.rack.key !== p.enteredKey) {
      const ticks: TransformNode[] = [];
      for (let i = 1; ; i++) {
        const node = p.nodes.get(`TICK${i}`);
        if (node === undefined) break;
        ticks.push(node);
      }
      p.rack = { key: p.enteredKey, ticks, shown: -1 };
    }
    const want = Math.min(carried, p.rack.ticks.length);
    if (want === p.rack.shown) return;
    p.rack.shown = want;
    p.rack.ticks.forEach((n, i) => n.setEnabled(i < want));
  }

  /** Folds a parked bomber's wings and lets a standing printer's ramp down; takes either in again as it goes. A new object starts in the pose it stands in. */
  private stepFold(parts: FoldingParts, airborne: boolean, dt: number): void {
    const stands = !airborne && this.groundSpeed < 1;
    this.stood = stands ? this.stood + dt : 0;
    const want = stands && (this.folded < 0 || parts.ramp === null || this.stood >= RAMP_WAIT_SECONDS) ? 1 : 0;
    const next = this.folded < 0 ? want : want > this.folded ? Math.min(1, this.folded + dt / FOLD_SECONDS) : Math.max(want, this.folded - dt / FOLD_SECONDS);
    if (next === this.folded) return;
    this.folded = next;
    poseFoldingParts(parts, next);
  }

  // ---- weapons: barrels, recoil, muzzle flash ----

  /** A shot from barrel `barrel` of weapon slot `slot` (the `weaponFired` event): the flash sub-object shows and the barrel recoils. Returns whether the model has a flash for it. */
  fire(slot: WeaponSlotNameV1, barrel: number): boolean {
    let flash = false;
    for (const p of this.parts) {
      const only = p.slots.get('primary');
      const s = p.slots.get(slot) ?? (only?.anySlot === true ? only : undefined);
      if (s === undefined) continue;
      const i = s.fx.fire(barrel);
      if (i < 0) continue;
      const b = s.barrels[i];
      if (b !== undefined && b.flash.length > 0) {
        flash = true;
        if (this.switches.muzzle) for (const n of b.flash) n.setEnabled(s.fx.flashVisible(i));
      }
    }
    return flash;
  }

  private stepFire(p: PartRt, dt: number): void {
    if (p.slots.size === 0) return;
    const steps = p.clock.take(dt);
    for (const s of p.slots.values()) {
      for (let k = 0; k < steps; k++) s.fx.step();
      s.barrels.forEach((b, i) => {
        if (this.switches.muzzle && b.flash.length > 0) {
          const vis = s.fx.flashVisible(i);
          for (const n of b.flash) if (n.isEnabled(false) !== vis) n.setEnabled(vis);
        }
        if (!this.switches.procedural) return;
        if (s.body !== undefined && 'rocks' in s.body) this.rockBack(s.body.rocks * s.fx.shift(i), s.body.rear);
        else if (b.recoil !== null && b.recoilBase !== null) {
          if (s.body === undefined) this.shiftBarrel(b.recoil, b.recoilBase, s.fx.shift(i));
          else this.slideHead(b.recoil, b.recoilBase, s.body.slides * s.fx.shift(i), s.body.slot);
        }
      });
    }
  }

  /** Runs a barrel back by `shift`: Zero Hour art along its parent's x; 2050 art along the barrel itself, which a high-angle gun points at the sky. */
  private shiftBarrel(barrel: TransformNode, base: Vector3, shift: number): void {
    const q = this.template.scale === 1 ? null : barrel.rotationQuaternion;
    if (q === null) { writeVector(barrel.position, base.x - shift, base.y, base.z); return; }
    writeVector(barrel.position, base.x - shift * (1 - 2 * (q.y * q.y + q.z * q.z)), base.y - shift * 2 * (q.x * q.y + q.w * q.z), base.z - shift * 2 * (q.x * q.z - q.w * q.y));
  }

  /** Pushes a gun's whole head `back` model units along the line of fire, whichever way the art itself faces. */
  private slideHead(head: TransformNode, base: Vector3, back: number, slot: 0 | 1 | null): void {
    if (back === 0 || !(head.parent instanceof TransformNode)) { writeVector(head.position, base.x, base.y, base.z); return; }
    const aim = this.facing + (slot === null ? 0 : (this.turretYaw[slot] ?? 0));
    const at = Vector3.TransformNormal(new Vector3(-Math.cos(aim), 0, Math.sin(aim)), head.parent.getWorldMatrix().clone().invert()).normalize().scaleInPlace(back).addInPlace(base);
    writeVector(head.position, at.x, at.y, at.z);
  }

  /** Tips the vehicle's nose up by `angle` about its rear wheels, on top of the tilt of the ground. The art may be turned under its heading (`template.turn`). */
  private rockBack(angle: number, rear: number): void {
    if (angle === 0) return;
    this.root.rotation.z += angle * Math.cos(this.template.turn);
    this.root.rotation.x -= angle * Math.sin(this.template.turn);
    this.root.position.y += rear * Math.sin(angle);
  }

  // ---- bones ----

  /** The node of a bone, by the model's own spelling or any case; null when no part has it. */
  boneNode(name: string): TransformNode | null {
    for (const p of this.parts) {
      const hit = findNodeName(p.nodes.keys(), name);
      if (hit !== undefined) return p.nodes.get(hit) ?? null;
    }
    return null;
  }

  /**
   * The geometry `deriveMuzzle` works a muzzle out of for a model with no MUZZLE bone: the world-space corners (sim space) of the shown model's meshes, sorted into barrels (named like one),
   * turret meshes (under a turret node) and the whole body (no wheels, treads, rotors, exhausts or flash sub-objects: tested on a mesh's own name and its parent's).
   */
  muzzleCandidates(): MuzzleCandidates {
    const barrel: MuzzleMesh[] = [];
    const turret: MuzzleMesh[] = [];
    const body: MuzzleMesh[] = [];
    for (const p of this.parts) {
      if (p.root === null || p.def.renderer !== 'model') continue;
      const underTurret = new Set<AbstractMesh>();
      for (const t of p.turrets) for (const m of t.node.getChildMeshes(false)) underTurret.add(m);
      for (const m of p.root.getChildMeshes(false)) {
        if (m.getTotalVertices() === 0 || !m.isEnabled()) continue;
        const parentName = m.parent?.name ?? '';
        if (NOT_A_GUN.test(m.name) || NOT_A_GUN.test(parentName)) continue;
        currentWorld(m);
        // scene (x, y, z) is sim (x, -z, y)
        const mesh: MuzzleMesh = { corners: m.getBoundingInfo().boundingBox.vectorsWorld.map((v) => [v.x, -v.z, v.y] as const) };
        body.push(mesh);
        if (underTurret.has(m)) turret.push(mesh);
        if (BARREL_NAME.test(m.name) || BARREL_NAME.test(parentName)) barrel.push(mesh);
      }
    }
    return { barrel, turret, body };
  }

  /**
   * Where a shot leaves barrel `barrel`, from the muzzle data: the point's `local` position through the world matrix of the node that carries it (the turret's pitch or yaw node, a soldier's
   * hand bone, the model's root node), so it follows the barrel's yaw and pitch and the soldier's animation. Sim space (x, y ground, z up) in `out`; `heading` is the carrier's forward when
   * the carrier is a barrel or turret (a hand bone's axes mean nothing), else null. Null when the art has no data or the carrier is not on the shown model.
   */
  shotPoint(barrel: number, out: { x: number; y: number; z: number }): { heading: number | null; override: boolean } | null {
    const data = this.template.muzzle;
    if (data === null) return null;
    const pt = pointOfBarrel(data, barrel);
    const node = this.boneNode(pt.follow);
    if (node === null) return null;
    currentWorld(node);
    let m = node.getWorldMatrix();
    // a head cut off a one-mesh model (turretSplit.ts): the data places the muzzle on the whole model, which stands still; carry it with the head as it turns
    const head = this.parts.flatMap((q) => q.turrets).find((t) => t.node.name === SPLIT_PIVOT && t.node !== node && !node.isDescendantOf(t.node));
    if (head !== undefined) m = this.withHead(head, m);
    const v = Vector3.TransformCoordinates(new Vector3(pt.local[0], pt.local[1], pt.local[2]), m);
    out.x = v.x; out.y = -v.z; out.z = v.y;
    let heading: number | null = null;
    if (pt.source === 'barrel' || pt.source === 'turret' || pt.source === 'bone') {
      const r = Vector3.TransformNormal(Vector3.Right(), m);
      heading = Math.atan2(-r.z, r.x);
    }
    return { heading, override: pt.override === true };
  }

  /** A carrier's world matrix re-hung on the turned head: the head's world matrix times the head's rest world matrix undone from the carrier's. */
  private withHead(head: TurretRt, carrierWorld: Matrix): Matrix {
    const parent = head.node.parent as TransformNode;
    currentWorld(parent);
    currentWorld(head.node);
    const rest = Matrix.Compose(head.node.scaling, head.base, head.node.position).multiply(parent.getWorldMatrix());
    return carrierWorld.multiply(rest.clone().invert()).multiply(head.node.getWorldMatrix());
  }

  /** Where the art's crate pile stands, in sim space relative to nothing (world x, y ground, z up), from the pile data through the carrying node; null without data or node. */
  pileWorld(out: { x: number; y: number; z: number }): boolean {
    const pile = this.template.pile;
    if (pile === null) return false;
    const node = this.boneNode(pile.follow);
    if (node === null) return false;
    currentWorld(node);
    const v = Vector3.TransformCoordinates(new Vector3(pile.local[0], pile.local[1], pile.local[2]), node.getWorldMatrix());
    out.x = v.x; out.y = -v.z; out.z = v.y;
    return true;
  }

  /** Whether the art carries muzzle data. */
  hasShotData(): boolean {
    return this.template.muzzle !== null;
  }

  /** How many barrels the art's muzzle data has (a twin-barrel gun: 2); 0 for art with none. */
  barrelCount(): number {
    return this.template.muzzle?.points.length ?? 0;
  }

  /** The bone of barrel `barrel` of a weapon slot: its fire FX bone, launch bone, muzzle-flash bone or recoil bone (as the model spells it), or null. */
  barrelBone(kind: 'fx' | 'launch' | 'flash' | 'recoil', slot: WeaponSlotNameV1, barrel: number): string | null {
    for (const p of this.parts) {
      const s = p.slots.get(slot);
      if (s === undefined || s.body !== undefined) continue; // a kick of the whole head or vehicle names no barrel
      const b = s.fx.barrels[barrel < 0 || barrel >= s.fx.barrels.length ? 0 : barrel];
      if (b === undefined) continue;
      const n = kind === 'fx' ? b.fxBone : kind === 'launch' ? b.launchBone : kind === 'flash' ? b.flashBone : b.recoilBone;
      if (n !== null) return n;
    }
    return null;
  }

  /** The meshes of the picture that are shown, for the shadow casters. */
  meshes(out: AbstractMesh[], cap = Number.POSITIVE_INFINITY): AbstractMesh[] {
    // the picture a part holds changes with its root node (a state or transition entered, or the first load finishing): that is the cache's key
    const key = this.parts.map((p) => (p.root === null ? '-' : `${p.enteredKey}#${p.root.uniqueId}`)).join(',');
    if (this.casterKey !== key || this.casterCap !== cap) {
      // the picture changed (or first asked): rank the shown model meshes by size, keep the biggest `cap` (the silhouette), cache them until the picture changes again
      const all: { m: AbstractMesh; r: number }[] = [];
      for (const p of this.parts) {
        if (p.root === null || p.def.renderer !== 'model') continue;
        for (const m of p.root.getChildMeshes(false)) if (m.getTotalVertices() > 0 && m.isEnabled()) all.push({ m, r: m.getBoundingInfo().boundingSphere.radius * Math.max(m.absoluteScaling.x, m.absoluteScaling.y, m.absoluteScaling.z) });
      }
      all.sort((a, b) => b.r - a.r);
      this.casterList = all.slice(0, cap).map((e) => e.m);
      this.casterKey = key;
      this.casterCap = cap;
    }
    for (const m of this.casterList) if (m.isEnabled()) out.push(m);
    return out;
  }
  private casterKey = '';
  private casterCap = -1;
  private casterList: AbstractMesh[] = [];

  /** Test and QA hooks: the tread offsets, the muzzle flash nodes now enabled, the picture now shown by each part. */
  probe(): SkinProbe {
    const treads: Record<string, number> = {};
    let flashNodes = 0, flashVisible = 0;
    const slots: string[] = [];
    for (const p of this.parts) {
      for (const t of p.treads) treads[t.side] = t.texture.uOffset;
      for (const [slot, s] of p.slots) {
        slots.push(`${slot}:${s.barrels.length}`);
        for (const b of s.barrels) for (const n of b.flash) { flashNodes++; if (n.isEnabled(false)) flashVisible++; }
      }
    }
    const shown = this.parts.map((p) => (p.machine.shown === null ? '-' : p.machine.shown.kind === 'state' ? `s${p.machine.shown.index}` : `t${p.machine.shown.index}`));
    return {
      treads, flashNodes, flashVisible, slots, shown, entered: this.parts.map((p) => p.enteredKey), clipRates: this.parts.map((p) => p.clip?.speedRatio ?? null), tilt: { pitch: this.tiltPitch, roll: this.tiltRoll },
      wheels: this.parts.map((p) => ({ ...p.wheels })), tires: this.parts.reduce((n, p) => n + p.tires.length, 0), treadMeshes: this.parts.reduce((n, p) => n + p.treads.length, 0),
    };
  }

  /** Whether the unit's picture is on screen (always true without `holdUntilReady`). */
  get drawn(): boolean { return !this.missing && (!this.holdUntilReady || this.revealed); }

  /** A part's model will not load and there is nothing of the unit to show in its place: the unit layer draws its stand-in. */
  get missing(): boolean { return this.parts.some((p) => p.failed !== null) && this.parts.every((p) => p.root === null); }

  /** A part has its picture (or has none to have): it stops counting as failed. */
  private settled(p: PartRt): void {
    if (p.failed === null) return;
    p.failed = null;
    if (this.parts.every((o) => o.failed === null)) artRecovered(this);
  }

  private clear(p: PartRt): void {
    if (p.held?.old) disposePicture(p.held.old);
    p.held = null;
    disposePicture(this.detach(p));
  }

  /** Takes the part's picture off the part, leaving it as if never built; the caller disposes it. */
  private detach(p: PartRt): Picture {
    p.left = this.leaveLegs(p) ?? p.left;
    p.settle = null;
    p.clip?.dispose();
    p.clip = null;
    const picture: Picture = { root: p.root, entries: p.entries, materials: p.materials, clonedTextures: p.clonedTextures, treads: p.treads, sharedMats: p.sharedMats };
    p.sharedMats = false;
    p.materials = []; p.clonedTextures = []; p.teamMaterials = []; p.scrollers = []; p.turrets = []; p.treads = []; p.tires = []; p.cab = null; p.trailer = null; p.slots = new Map();
    p.entries = null; p.root = null; p.modelRoot = null; p.nodes = new Map(); p.folds = null; p.attached = false; p.animDone = true;
    return picture;
  }

  /** How a walker's legs stand in the picture that is about to go; null for one that is not walking or coming to rest. */
  private leaveLegs(p: PartRt): LeftPose | null {
    if (p.settle !== null) return p.settle.leave();
    if (p.root === null || p.walk === null || p.clip === null || p.walk.gait.soles.size === 0) return null;
    const nodes = new Map(targetsOf(p.clip).flatMap((t) => (t instanceof TransformNode ? [[t.name, poseOf(t)] as const] : [])));
    const frame = p.clip.animatables[0]?.masterFrame ?? p.walk.from;
    return { nodes, ride: p.root.position.y - p.walk.rootY, soles: p.walk.gait.soles, stepSeconds: p.walk.loopSeconds * (1 - LEG_STANCE), walk: { clip: p.walk.clip, frame } };
  }

  /** Lets a walk that has just begun into the legs a little more each frame, from the pose they were in to the full stride. */
  private walkIn(w: WalkRt, clip: AnimationGroup, dt: number): void {
    w.share = Math.min(1, w.share + Math.max(0, dt) / WALK_IN_SECONDS);
    clip.setWeightForAllAnimatables(w.share < 1 ? Math.max(1e-3, w.share) : -1);
  }

  /** Makes way for a new picture that is held back: what is on screen now stays there. A picture that was itself still held is dropped. */
  private hold(p: PartRt): void {
    if (p.held !== null) disposePicture(this.detach(p));
    else p.held = { old: p.root === null ? null : this.detach(p) };
  }

  /** Shows the held pictures that can be drawn. The first time, all parts together, once every one of them can. */
  private reveal(): void {
    if (!this.revealed && this.parts.some((p) => p.pending)) return;
    const ready = this.parts.filter((p) => p.held !== null && !p.pending && (p.root === null || drawable(p.root)));
    if (!this.revealed && ready.length < this.parts.filter((p) => p.held !== null).length) return;
    for (const p of ready) {
      p.root?.setEnabled(true);
      if (p.held?.old) disposePicture(p.held.old);
      p.held = null;
    }
    this.revealed = true;
  }

  private async enter(p: PartRt, shown: Shown, key: string): Promise<void> {
    p.pending = true;
    try {
      const state = (shown.kind === 'state' ? p.def.states[shown.index] : p.def.transitions[shown.index]) as VisualStateV1 | VisualTransitionV1;
      // none, unsupported and the special draws (laser, stream, ...) have no model of their own to show here
      if ((p.def.renderer !== 'model' && p.def.renderer !== 'tree') || state.model === null) { this.clear(p); p.left = null; p.enteredKey = key; this.settled(p); return; }
      if (!(await this.template.unit.pack.has(state.model))) throw new Error(`model not in pack: ${state.model}`);
      const container = await this.template.container(state.model, this.teamHex);
      if (this.disposed) return;
      if (this.holdUntilReady) this.hold(p); else this.clear(p);
      p.enteredKey = key;
      const shared = this.template.shared;
      p.sharedMats = shared;
      // the copies the clone makes of each material's textures are this instance's own (the colouriser's recoloured and mask textures are made later): disposed with it, in `clear`
      const { entries: inst, cloned } = instantiateTracked(container, this.template.scene, !shared, { doNotInstantiate: !shared });
      p.entries = inst;
      p.clonedTextures = cloned;
      const root = inst.rootNodes[0] as TransformNode;
      root.setEnabled(!this.holdUntilReady);
      root.parent = this.root;
      p.root = root;
      p.modelRoot = (root.getChildren(undefined, true)[0] as TransformNode | undefined) ?? null;
      const flags = this.template.flagsFor(container);
      const subObjects: string[] = [];
      for (const n of root.getDescendants(false)) {
        const tn = n as TransformNode;
        if (!p.nodes.has(tn.name)) p.nodes.set(tn.name, tn);
        if (n instanceof AbstractMesh && n.getTotalVertices() > 0) {
          subObjects.push(...meshHideNames(n.name, n.parent?.name));
          const mat = n.material;
          if (mat && shared) {
            // the container's own materials: flagged and coloured once for everyone who shares them
            const st = this.template.sharedState(container);
            if (!st.flagged) {
              for (const cm of container.materials) {
                const cf = flags.get(cm.name) ?? genMaterialFlags(materialExtras(cm));
                applyGenFlags(cm, cf, st.scrollers);
                if (cf.teamColor && p.def.teamColor && this.team !== null) void this.template.colorizer.apply(cm, cf.teamColor, this.team, p.def.teamColor);
              }
              st.flagged = true;
            }
          } else if (mat && !p.materials.includes(mat)) {
            p.materials.push(mat);
            const f = flags.get(mat.name) ?? genMaterialFlags(materialExtras(mat));
            applyGenFlags(mat, f, p.scrollers);
            if (f.teamColor && p.def.teamColor) {
              p.teamMaterials.push({ mat, kind: f.teamColor });
              if (this.team !== null) void this.template.colorizer.apply(mat, f.teamColor, this.team, p.def.teamColor);
            }
          }
        }
      }
      for (const name of resolveHidden(withPrimitiveParents(subObjects), state.hiddenNodes).hide) p.nodes.get(name)?.setEnabled(false);
      // a model cut into base and head at load (turretSplit.ts) has the node but its visual state names no turret: the head aims as the main turret
      const turretDefs = state.turrets.length === 0 && p.nodes.has(SPLIT_PIVOT) ? [{ slot: 'main' as const, yawNode: SPLIT_PIVOT, pitchNode: null, artYawDeg: 0, artPitchDeg: 0 }] : state.turrets;
      for (const t of turretDefs) {
        const yawName = t.yawNode === null ? undefined : findNodeName(p.nodes.keys(), t.yawNode);
        const node = yawName === undefined ? undefined : p.nodes.get(yawName);
        if (!node) continue;
        const pitchName = t.pitchNode === null ? undefined : findNodeName(p.nodes.keys(), t.pitchNode);
        const pitchNode = pitchName === undefined ? null : (p.nodes.get(pitchName) ?? null);
        p.turrets.push({
          node, base: restQuat(node), artYaw: (t.artYawDeg * Math.PI) / 180, slot: t.slot === 'alt' ? 1 : 0,
          pitchNode: pitchNode === node ? null : pitchNode, pitchBase: pitchNode === null || pitchNode === node ? null : restQuat(pitchNode), artPitch: (t.artPitchDeg * Math.PI) / 180,
        });
      }
      this.setupMotion(p, shared);
      this.setupFire(p, state);
      p.folds = foldingPartsOf(p.nodes);
      if (p.folds !== null) poseFoldingParts(p.folds, Math.max(0, this.folded));
      this.dress?.(p.materials);
      this.tryAttach(p);
      await this.startClip(p, state, key);
      this.settled(p);
      if (p.left !== null && p.root !== null && !this.disposed) {
        // it stopped: its legs go from where the walk left them to rest, but for what the new state's own clip moves
        p.settle = new LegSettle(p.root, p.nodes, p.left, new Set(p.clip === null ? [] : targetsOf(p.clip)));
        p.left = null;
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (p.failed === null) this.errors.push(message);
      // the failure may be a connection that dropped: ask again after a pause. Until then the picture drawn before stays, or the unit's plain stand-in
      // (`drawn`), and the page says art is missing (artFailures.ts)
      const tries = (p.failed?.tries ?? 0) + 1;
      p.failed = { tries, at: performance.now() + (MODEL_RETRY_MS[tries - 1] ?? MODEL_RETRY_MS[MODEL_RETRY_MS.length - 1] as number) };
      if (p.enteredKey === key) { this.clear(p); p.enteredKey = ''; } // it failed half built
      p.left = null;
      if (!this.disposed) artFailed(this);
    } finally {
      p.pending = false;
      // a later picture that can be drawn at once (the usual case) replaces the old one now, not a frame on
      if (this.holdUntilReady && this.revealed && !this.disposed) this.reveal();
    }
  }

  /**
   * A material of this part's own (a belt or tread that scrolls alone). `Material.clone` clones the material's textures too, and `dispose(false, false)` leaves them: every one is the part's
   * to free (`clonedTextures`), the albedo first, which the caller replaces with its own scrolling copy. They were left in the scene, three or four a tank, for the rest of the page.
   */
  private ownMaterial(p: PartRt, mat: PBRMaterial, name: string): PBRMaterial | null {
    const clone = mat.clone(name);
    if (clone === null) return null;
    const shared = new Set(mat.getActiveTextures()); // a texture the clone merely shares stays with its owner
    const albedo = clone.albedoTexture;
    for (const t of clone.getActiveTextures()) if (t !== albedo && !shared.has(t) && !p.clonedTextures.includes(t)) p.clonedTextures.push(t);
    if (albedo !== null && !shared.has(albedo)) albedo.dispose();
    p.materials.push(clone);
    return clone;
  }

  /** Finds the tread meshes and the tire, cab and trailer bones the part's procedural motion drives. */
  private setupMotion(p: PartRt, shared: boolean): void {
    // a Zero Hour tank's treads belong to its draw module (below); only art with no tread module has belts
    const treadModule = p.def.procedural?.kind === 'tank' || p.def.procedural?.kind === 'tankTruck';
    if (this.switches.procedural && p.root !== null && !shared && !treadModule) this.setupBelts(p);
    const truckModule = p.def.procedural?.kind === 'truck' || p.def.procedural?.kind === 'tankTruck';
    if (this.switches.procedural && p.root !== null && !shared && !truckModule) this.setupTires(p);
    const proc = p.def.procedural;
    if (proc === null || !this.switches.procedural || p.root === null) return;
    const tank = proc.kind === 'tank' ? proc : proc.kind === 'tankTruck' ? proc.tank : null;
    const truck = proc.kind === 'truck' ? proc : proc.kind === 'tankTruck' ? proc.truck : null;
    if (tank !== null && tank.treadRate !== 0 && !shared) {
      // EA turns the automatic scroll of the tread meshes off and drives their offset itself; each tread mesh gets its own material and texture so one tank's treads do not move another's
      for (const d of p.root.getDescendants(false)) {
        if (!(d instanceof AbstractMesh) || d.getTotalVertices() === 0) continue;
        const side = treadSideOf(d.name);
        if (side === null) continue;
        const mat = d.material;
        if (!(mat instanceof PBRMaterial) || mat.albedoTexture === null) continue;
        const clone = this.ownMaterial(p, mat, `${mat.name}:${d.name}`);
        const tex = (mat.albedoTexture as Texture).clone();
        if (clone === null || tex === null) continue;
        clone.albedoTexture = tex;
        d.material = clone;
        p.treads.push({ texture: tex, side });
      }
    }
    if (truck !== null) {
      for (const t of truck.tires) {
        const name = findNodeName(p.nodes.keys(), t.bone);
        const node = name === undefined ? undefined : p.nodes.get(name);
        if (node === undefined) continue;
        p.tires.push({ node, base: restQuat(node), front: t.role.startsWith('front') || t.role.startsWith('midFront') });
      }
      const grab = (b: { bone: string } | null): { node: TransformNode; base: Quaternion } | null => {
        if (b === null) return null;
        const name = findNodeName(p.nodes.keys(), b.bone);
        const node = name === undefined ? undefined : p.nodes.get(name);
        return node === undefined ? null : { node, base: restQuat(node) };
      };
      p.cab = grab(truck.cab);
      p.trailer = grab(truck.trailer);
    }
  }

  /**
   * The belts of a 2050 tracked unit (`docs/formats/unit-asset-contract.md`): each `TREADSL`/`TREADSR` node's meshes get their own material and texture, scrolled by `moveParts` from the
   * distance driven. The node's `extras.gen.tread.metresPerU` sets the scroll (0.6 when the extras did not survive the load); the belt's offset from the centre line is measured here.
   */
  private setupBelts(p: PartRt): void {
    this.root.computeWorldMatrix(true);
    const toLocal = this.root.getWorldMatrix().clone().invert();
    for (const node of p.nodes.values()) {
      const side = beltSideOf(node.name);
      if (side === null) continue;
      const extras = (node.metadata as { gltf?: { extras?: { gen?: { tread?: { metresPerU?: number } } } } } | null)?.gltf?.extras;
      const metresPerU = extras?.gen?.tread?.metresPerU ?? 0.6;
      for (const d of node.getDescendants(false)) {
        if (!(d instanceof AbstractMesh) || d.getTotalVertices() === 0) continue;
        const mat = d.material;
        if (!(mat instanceof PBRMaterial) || mat.albedoTexture === null) continue;
        const clone = this.ownMaterial(p, mat, `${mat.name}:${d.name}`);
        const tex = (mat.albedoTexture as Texture).clone();
        if (clone === null || tex === null) continue;
        clone.albedoTexture = tex;
        d.material = clone;
        d.computeWorldMatrix(true);
        const centre = Vector3.TransformCoordinates(d.getBoundingInfo().boundingBox.centerWorld, toLocal);
        // the instance root is the sim frame turned into Babylon's (sim y is Babylon -z): left of the centre line is -z
        const lateral = Math.abs(centre.z) * (side === 'left' ? 1 : -1);
        p.treads.push({ texture: tex, side, belt: { metresPerU, lateral } });
      }
    }
  }

  /**
   * The tyres of a 2050 wheeled unit (`docs/formats/unit-asset-contract.md`: `TIRE_*` nodes, `extras.gen.wheel.radius` in metres, spin about local Y), which have no Zero Hour truck module:
   * each rolls from the distance driven over its own radius, and the front ones steer. A tyre whose extras did not survive the load rolls at a 0.3 m radius.
   */
  private setupTires(p: PartRt): void {
    for (const node of p.nodes.values()) {
      const info = tireOf(node.name);
      if (info === null) continue;
      const extras = (node.metadata as { gltf?: { extras?: { gen?: { wheel?: { radius?: number } } } } } | null)?.gltf?.extras;
      const radius = extras?.gen?.wheel?.radius;
      p.tires.push({ node, base: restQuat(node), front: info.front, wheel: { radius: typeof radius === 'number' && radius > 0 ? radius : 0.3, angle: 0 } });
    }
  }

  /** Finds the barrels of the state's weapon slots: the flash sub-objects (hidden at rest by the importer), the recoil bones. */
  private setupFire(p: PartRt, state: VisualStateV1 | VisualTransitionV1): void {
    if (p.def.renderer !== 'model') return;
    const recoil = p.def.recoil ?? { initialSpeed: 2, maxDistance: 3, damping: 0.4, settleSpeed: 0.065 };
    const find = finderOf(p.nodes.keys());
    for (const fb of state.fireBones) {
      const barrels = barrelsOf(find, fb);
      if (barrels.length === 0) continue;
      const rt: BarrelRt[] = barrels.map((b) => {
        const flash: TransformNode[] = [];
        if (b.flashBone !== null) {
          // the flash sub-object is the mesh under the bone's `<bone>|meshes` group (EA: `Get_Sub_Object_On_Bone(0, bone)`)
          const group = p.nodes.get(`${b.flashBone}|meshes`) ?? p.nodes.get(b.flashBone);
          if (group !== undefined) for (const d of group.getDescendants(false)) if (d instanceof AbstractMesh) flash.push(d);
        }
        const rn = b.recoilBone === null ? undefined : p.nodes.get(b.recoilBone);
        return { flash, recoil: rn ?? null, recoilBase: rn === undefined ? null : rn.position.clone() };
      });
      p.slots.set(fb.slot, { fx: new SlotFx(barrels, recoil), barrels: rt });
    }
    if (p.slots.size > 0 || this.template.scale === 1) return;
    // a 2050 gun whose art carries no recoil: its barrel node kicks (`barrelKick.ts`)
    const recoilBone = find('BARREL'), muzzle = find('MUZZLE01');
    const barrel = recoilBone === undefined ? undefined : p.nodes.get(recoilBone), mouth = muzzle === undefined ? undefined : p.nodes.get(muzzle);
    if (recoilBone === undefined || barrel === undefined) { this.setupBodyKick(p, find); return; }
    if (mouth === undefined || mouth.parent !== barrel) return;
    const kick = kickOf(this.template.unit.id, mouth.position.x);
    if (kick === null) return;
    p.slots.set('primary', { fx: new SlotFx([{ fxBone: null, launchBone: null, flashBone: null, recoilBone }], kick), barrels: [{ flash: [], recoil: barrel, recoilBase: barrel.position.clone() }], anySlot: true });
  }

  /** A 2050 gun with no barrel part: its head slides on its ring, or the vehicle rocks (`barrelKick.ts` `bodyKickOf`). */
  private setupBodyKick(p: PartRt, find: ReturnType<typeof finderOf>): void {
    const body = bodyKickOf(this.template.unit.id);
    if (body === null || p.root === null) return;
    const { kick, recoil } = body;
    const name = kick.part === null ? null : find(kick.part), part = name ? p.nodes.get(name) : undefined;
    if (kick.part !== null && part === undefined) return;
    let rt: BodyRt;
    if (part !== undefined) rt = { slides: kick.travel, slot: p.turrets.find((t) => part === t.node || part.isDescendantOf(t.node))?.slot ?? null };
    else {
      const toRoot = this.root.computeWorldMatrix(true).clone().invert(), c = Math.cos(this.template.turn), s = Math.sin(this.template.turn);
      const behind = p.tires.map((t) => { t.node.computeWorldMatrix(true); const at = Vector3.TransformCoordinates(t.node.getAbsolutePosition(), toRoot); return -(at.x * c + at.z * s); });
      rt = { rocks: kick.travel, rear: Math.max(0, ...behind) * this.template.scale };
    }
    p.slots.set('primary', {
      fx: new SlotFx([{ fxBone: null, launchBone: null, flashBone: null, recoilBone: part?.name ?? p.root.name }], recoil),
      barrels: [{ flash: [], recoil: part ?? null, recoilBase: part?.position.clone() ?? null }], anySlot: true, body: rt,
    });
  }

  private tryAttach(p: PartRt): void {
    if (!p.def.attachTo || !p.root || p.attached) return;
    const target = findAttachTarget(this.parts.map((x) => x.def), p.def.key, (partKey, bone) => {
      const t = this.parts.find((x) => x.def.key === partKey);
      return t && t.root ? findNodeName(t.nodes.keys(), bone) : undefined;
    });
    if (!target || !target.ok) return;
    const bone = this.parts.find((x) => x.def.key === target.targetPart)?.nodes.get(target.bone);
    if (!bone) return;
    p.root.parent = bone;
    p.root.position.setAll(0);
    if (p.modelRoot) { p.modelRoot.rotationQuaternion = null; p.modelRoot.rotation.setAll(0); }
    p.attached = true;
  }

  /**
   * The points of a foot that can touch the ground, in the node's own frame: of its meshes' vertices, the furthest ones down and down at a slant (a foot that tips stands on its toe or its
   * heel), or the node itself for a bone with no mesh of its own (the rigged infantry's Foot and ToeBase). Taken at rest and carried through the clip by the node's transform.
   */
  private solePoints(node: TransformNode, root: TransformNode): Vector3[] {
    root.computeWorldMatrix(true);
    node.computeWorldMatrix(true);
    const rootInv = root.getWorldMatrix().clone().invert();
    const toNode = root.getWorldMatrix().multiply(node.getWorldMatrix().clone().invert());
    const best = SOLE_SLANTS.map(() => ({ reach: -Infinity, at: new Vector3() }));
    const at = new Vector3();
    for (const mesh of node.getChildMeshes(false)) {
      const position = (mesh instanceof InstancedMesh ? mesh.sourceMesh : mesh).getVerticesData('position');
      if (position === null) continue;
      mesh.computeWorldMatrix(true);
      const toRoot = mesh.getWorldMatrix().multiply(rootInv);
      for (let i = 0; i + 2 < position.length; i += 3) {
        Vector3.TransformCoordinatesFromFloatsToRef(position[i] as number, position[i + 1] as number, position[i + 2] as number, toRoot, at);
        for (let k = 0; k < best.length; k++) {
          const d = SOLE_SLANTS[k] as readonly [number, number];
          const reach = d[0] * at.x + d[1] * at.z - at.y;
          const b = best[k] as { reach: number; at: Vector3 };
          if (reach > b.reach) { b.reach = reach; b.at.copyFrom(at); }
        }
      }
    }
    const found = best.filter((b) => b.reach > -Infinity).map((b) => b.at);
    if (found.length === 0) found.push(Vector3.TransformCoordinates(node.getAbsolutePosition(), rootInv));
    return found.map((v) => Vector3.TransformCoordinates(v, toNode));
  }

  /**
   * The gait of a walk clip, measured once from the clip itself (see `SkinTemplate.gaits`): the clip is stepped through one cycle, the lowest point of each foot is followed, and `gaitOf`
   * reads the standing speed and the direction off them. The same pass notes how far the body must ride up or down for the lowest foot to stand on the ground. Every driven node's transform is
   * restored afterwards. Null when the clip drives no foot or has no stance phase (a walk that cannot plant: the caller keeps the authored rate).
   */
  private measureGait(p: PartRt, group: AnimationGroup, steps: ReadonlyMap<string, LegKeys> | null = null): MeasuredGait | null {
    if (p.root === null) return null;
    const root = p.root;
    const feet: { node: TransformNode; sole: Vector3[] }[] = [];
    const seen = new Set<string>();
    const soles = new Map<string, Vector3>();
    const walker = group.targetedAnimations.some((ta) => isLegPart((ta.target as { name?: string }).name ?? ''));
    let meshFeet = true;
    for (const ta of group.targetedAnimations) {
      const node = ta.target as TransformNode;
      if (!(node instanceof TransformNode) || seen.has(node.name) || !isFootNode(node.name)) continue;
      seen.add(node.name);
      if (node.getChildMeshes(false).length === 0) meshFeet = false;
      const sole = this.solePoints(node, root);
      feet.push({ node, sole });
      if (walker) soles.set(node.name, sole.reduce((sum, v) => sum.addInPlace(v), new Vector3()).scale(1 / sole.length));
    }
    if (feet.length === 0) return null;
    const fps = group.targetedAnimations[0]?.animation.framePerSecond ?? 60;
    const from = group.from, to = group.to;
    if (!(to > from) || !(fps > 0)) return null;
    const rootInv = root.getWorldMatrix().clone().invert();
    const at = new Vector3();
    const m = new Matrix();
    // each sole point's x and height in the root's frame
    const read = (f: { node: TransformNode; sole: Vector3[] }): { x: number; up: number }[] => {
      f.node.computeWorldMatrix(true);
      f.node.getWorldMatrix().multiplyToRef(rootInv, m);
      return f.sole.map((v) => { Vector3.TransformCoordinatesToRef(v, m, at); return { x: at.x, up: at.y }; });
    };
    let ground = Infinity, reach = 0;
    for (const f of feet) {
      for (const q of read(f)) if (q.up < ground) ground = q.up;
      Vector3.TransformCoordinatesToRef(f.sole[0] as Vector3, m, at);
      reach += Math.hypot(at.x, at.z) / feet.length;
    }
    const saved = group.targetedAnimations.map((ta) => {
      const t = ta.target as TransformNode;
      return {
        t, position: t.position.clone(), rotation: t.rotation.clone(), scaling: t.scaling.clone(),
        quaternion: t.rotationQuaternion?.clone() ?? null,
      };
    });
    const N = 96;
    const paths = feet.map(() => [] as { x: number; up: number }[][]);
    try {
      for (let i = 0; i <= N; i++) {
        const frame = from + ((to - from) * i) / N;
        for (const ta of group.targetedAnimations) {
          const t = ta.target;
          if (!(t instanceof TransformNode)) continue;
          const value = ta.animation.evaluate(frame) as Vector3 | Quaternion | null;
          if (value === null) continue;
          switch (ta.animation.targetProperty) {
            case 'rotationQuaternion': t.rotationQuaternion = (value as Quaternion).clone(); break;
            case 'rotation': t.rotation.copyFrom(value as Vector3); break;
            case 'position': t.position.copyFrom(value as Vector3); break;
            case 'scaling': t.scaling.copyFrom(value as Vector3); break;
            default: break;
          }
        }
        root.computeWorldMatrix(true);
        feet.forEach((f, k) => paths[k]!.push(read(f)));
      }
    } finally {
      for (const s of saved) {
        s.t.position.copyFrom(s.position);
        s.t.rotation.copyFrom(s.rotation);
        s.t.scaling.copyFrom(s.scaling);
        s.t.rotationQuaternion = s.quaternion === null ? null : s.quaternion.clone();
      }
      root.computeWorldMatrix(true);
    }
    const dt = (to - from) / fps / N;
    const ride = new Float32Array(N + 1).fill(-Infinity);
    const samples = paths.map((path) => {
      const out: FootSample[] = [];
      for (let i = 0; i <= N; i++) {
        const here = path[i] as { x: number; up: number }[];
        let low = 0;
        for (let j = 1; j < here.length; j++) if ((here[j] as { up: number }).up < (here[low] as { up: number }).up) low = j;
        const up = (here[low] as { up: number }).up;
        if (ground - up > (ride[i] as number)) ride[i] = ground - up;
        // the speed of the point the foot stands on now (the last sample is the first of the next cycle)
        if (i < N) out.push({ v: ((path[i + 1]![low] as { x: number }).x - (path[(i - 1 + N) % N]![low] as { x: number }).x) / (2 * dt), up });
      }
      return out;
    });
    const gait = gaitOf(samples);
    if (gait === null) return null;
    // a bone is not a sole: only art whose feet are meshes says where the ground is; and a clip that already keeps its feet there needs no help
    const rides = meshFeet && ride.some((v) => Math.abs(v) > RIDE_MIN * reach);
    if (!gait.reversed || steps !== null) return { ...gait, reach, ride: rides ? ride : null, soles, steps };
    // a clip that drags its feet forward: give its legs a new cycle with the same swing, order and length, then measure that one
    const baked = new Map<string, LegKeys>();
    feet.forEach((f, k) => {
      const x = (paths[k] as { x: number }[][]).map((at) => at.reduce((sum, q) => sum + q.x, 0));
      const keys = this.bakeSteps(group, f.node, root, x.indexOf(Math.max(...x)) / N, x.indexOf(Math.min(...x)) / N, ground, () => Math.min(...read(f).map((q) => q.up)));
      if (keys !== null) baked.set(f.node.name, keys);
    });
    this.applySteps(group, baked);
    return this.measureGait(p, group, baked);
  }

  /**
   * The keys of one leg's new cycle: it swings between the clip's own furthest-forward and furthest-back poses on `legStep`'s path, and slides up and down at the hip so its foot stays level on
   * the ground while it stands and clears it while it swings (a one-piece leg has no knee to do either). `forward` and `back` are where in the cycle (0..1) those two poses are, so the leg
   * keeps its place in the order of the legs; `sole` reads how high the foot's lowest point is now.
   */
  private bakeSteps(group: AnimationGroup, node: TransformNode, root: TransformNode, forward: number, back: number, ground: number, sole: () => number): LegKeys | null {
    const turn = group.targetedAnimations.find((ta) => ta.target === node && ta.animation.targetProperty === 'rotationQuaternion')?.animation;
    const rest = node.rotationQuaternion?.clone();
    if (turn === undefined || rest === undefined || !(node.parent instanceof TransformNode)) return null;
    const frame = (at: number): number => group.from + (group.to - group.from) * at;
    const ahead = (turn.evaluate(frame(forward)) as Quaternion).clone(), behind = (turn.evaluate(frame(back)) as Quaternion).clone();
    const height = Math.max(0, Vector3.TransformCoordinates(node.getAbsolutePosition(), root.getWorldMatrix().clone().invert()).y - ground);
    const up = Vector3.TransformNormal(Vector3.Up(), root.getWorldMatrix().multiply(node.parent.getWorldMatrix().clone().invert()));
    const rotation: LegKeys['rotation'] = [], position: LegKeys['position'] = [];
    for (let i = 0; i <= LEG_KEYS; i++) {
      const step = legStep(i / LEG_KEYS - forward + (1 - LEG_STANCE) / 2);
      const value = Quaternion.Slerp(behind, ahead, (step.along + 1) / 2);
      node.rotationQuaternion = value.clone();
      rotation.push({ frame: frame(i / LEG_KEYS), value });
      position.push({ frame: frame(i / LEG_KEYS), value: node.position.add(up.scale(ground - sole() + step.lift * height * LEG_LIFT)) });
    }
    node.rotationQuaternion = rest;
    return { rotation, position };
  }

  /** Puts the new cycle of `bakeSteps` into an instance's own copy of the clip. */
  private applySteps(group: AnimationGroup, steps: ReadonlyMap<string, LegKeys>): void {
    for (const ta of [...group.targetedAnimations]) {
      const node = ta.target as TransformNode;
      const keys = steps.get(node.name);
      if (keys === undefined) continue;
      if (ta.animation.targetProperty === 'position') { group.removeTargetedAnimation(ta.animation); continue; }
      if (ta.animation.targetProperty !== 'rotationQuaternion') continue;
      ta.animation.setKeys(keys.rotation);
      const rise = new Animation(`${node.name}:step`, 'position', ta.animation.framePerSecond, Animation.ANIMATIONTYPE_VECTOR3, Animation.ANIMATIONLOOPMODE_CYCLE);
      rise.setKeys(keys.position);
      group.addTargetedAnimation(rise, node);
    }
  }

  /** The rate a walk clip plays at now: from the ground speed, or from the turn of a unit that turns on the spot. */
  private walkRate(w: WalkRt): number {
    return gaitRate(w.gait, this.groundSpeed, this.turnRate * w.gait.reach * w.modelScale, w.modelScale, w.base, w.loopSeconds, this.playbackSpeed);
  }

  /** Rides the body over its feet: the model root is raised or lowered so the lowest foot of this moment of the cycle stands on the ground. */
  private rideFeet(p: PartRt, w: WalkRt, ride: Float32Array): void {
    const at = p.clip?.animatables[0]?.masterFrame;
    if (at === undefined || p.root === null) return;
    const f = Math.min(1, Math.max(0, (at - w.from) / (w.to - w.from))) * (ride.length - 1);
    const i = Math.min(ride.length - 2, Math.floor(f));
    p.root.position.y = w.rootY + ((ride[i] as number) + ((ride[i + 1] as number) - (ride[i] as number)) * (f - i)) * w.share;
  }

  private async startClip(p: PartRt, state: VisualStateV1 | VisualTransitionV1, key: string): Promise<void> {
    p.walk = null;
    const ref = state.animations.find((a) => a.asset !== null);
    if (!ref || !ref.asset || !p.root) return;
    if (!(await this.template.unit.pack.has(ref.asset))) return;
    const container = await this.template.container(ref.asset);
    if (this.disposed || p.enteredKey !== key || p.root === null) return;
    const want = ref.clip.toLowerCase();
    const src = container.animationGroups.find((g) => g.name.toLowerCase() === want) ?? (container.animationGroups.length === 1 ? container.animationGroups[0] : undefined);
    if (!src) return;
    const { group } = retargetGroup(this.template.scene, src, p.nodes, `${p.def.key}:${ref.clip}:${this.root.name}`);
    const s = playbackFor(state.animationMode);
    const base = speedRatio(state.speedRange, 1, false);
    // A moving loop of 2050 art follows the unit's ground speed; Zero Hour art keeps its authored rate (its `speedRange` is the rate the original plays).
    if (s.loop && !s.reverse && 'conditions' in state && this.template.scale !== 1 && state.conditions.some((set) => set.includes('moving'))) {
      const cacheKey = `${p.def.key}|${ref.asset}|${ref.clip}`;
      let gait = this.template.gaits.get(cacheKey);
      if (gait === undefined) {
        gait = this.measureGait(p, group);
        this.template.gaits.set(cacheKey, gait);
      } else if (gait !== null && gait.steps !== null) {
        this.applySteps(group, gait.steps);
      }
      if (gait !== null) {
        const modelScale = Math.abs(this.root.scaling.x * p.root.scaling.x);
        const loopSeconds = group.getLength();
        p.walk = {
          gait, modelScale: modelScale > 0 ? modelScale : 1, base, loopSeconds: Number.isFinite(loopSeconds) && loopSeconds > 0 ? loopSeconds : 0,
          from: group.from, to: group.to, rootY: p.root.position.y, clip: cacheKey, share: 1,
        };
      }
    }
    p.clip = group;
    // a clip that plays once is complete when it ends; one that loops is never complete (EA: `Is_Animation_Complete`)
    p.animDone = false;
    if (!s.loop && !s.pingPong) group.onAnimationGroupEndObservable.addOnce(() => { if (p.clip === group) p.animDone = true; });
    // a soldier's firing state loops the part of the clip where the aim is held, not the nine seconds from standing to kneeling and back
    const fire = this.template.muzzle?.fire;
    let from = group.from, to = group.to;
    if (fire !== undefined && 'conditions' in state && isFiringState(state.conditions) && fire.clip.toLowerCase() === ref.clip.toLowerCase()) {
      const win = fireFrames(fire, group.targetedAnimations[0]?.animation.framePerSecond ?? 60, group.from, group.to);
      if (win !== null) { from = win.from; to = win.to; }
    }
    const rate = p.walk === null ? base : this.walkRate(p.walk);
    const left = p.walk !== null && p.walk.gait.soles.size > 0 ? p.left : null;
    // the blend starts from the pose the nodes are in when the group starts
    if (left !== null) { putPose(p.nodes, left.nodes); p.left = null; }
    dropStillTracks(group, boneNodes(p.entries?.skeletons ?? []), writtenNodes(p), p.walk !== null && p.walk.gait.soles.size > 0);
    group.start(s.loop, rate * (s.reverse ? -1 : 1), from, to);
    if (p.walk === null || p.walk.gait.soles.size === 0) return;
    if (left?.walk?.clip === p.walk.clip) group.goToFrame(left.walk.frame); // the same walk in another picture (damaged on the move) goes on where it was
    else { p.walk.share = 0; this.walkIn(p.walk, group, 0); }
  }

  dispose(): void {
    this.disposed = true;
    artRecovered(this);
    for (const p of this.parts) this.clear(p);
    this.root.dispose(false, true);
  }
}

/** A node's rest rotation as a quaternion (the glTF loader may leave it as Euler angles). */
function restQuat(node: TransformNode): Quaternion {
  return node.rotationQuaternion ? node.rotationQuaternion.clone() : Quaternion.FromEulerAngles(node.rotation.x, node.rotation.y, node.rotation.z);
}
