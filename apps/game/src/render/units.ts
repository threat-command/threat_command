// Unit views (plan 11.2, Milestone 6 plan 7.4 item 6): one per sim object, drawn from the interpolated snapshot. A unit type with a skin gets its real
// art (`SkinInstance`); without one it is a team-coloured stand-in sized from its geometry, which shows the same condition bits (firing flash, damage
// tint, dying) so the protocol and state flow can be checked with no game data.
// Milestone 6 additions: team colour from the player's colour (not the owner's index), ghosts (a last-seen structure in the fog, drawn grey, never
// selectable), health bars only for selected, hovered and hurt own objects (EA `ShowObjectHealth`), veterancy chevrons, muzzle flashes per shot, projectiles
// without bars or rings, aircraft banking derived from the turn, stealth opacity. The bars, rings, chevrons and flashes are made the first time an object needs
// one, so a field of idle units costs only its bodies.
import { currentWorld, writeVector } from './still';
import type { BoneLocator, BonePoint } from '@threat-command/client/look/contracts';
import { barrelOfName, deriveMuzzle } from '@threat-command/client/fx/muzzle';
import {
  Color3, DynamicTexture, MeshBuilder, type AbstractMesh, RawTexture, StandardMaterial, Texture, TransformNode, Mesh, Constants, Vector3, VertexBuffer, type Material, type Scene, type ShaderMaterial,
} from '@babylonjs/core';
import { conditionBit } from '@threat-command/packs/sim';
import { CONSTRUCTION_COMPLETE, TICKS_PER_SECOND } from '@threat-command/sim';
import { chevronCount, flashOn, isProjectileKinds, bankOf, smoothBank, showHealthBar, showHeatBar, HEAT_BAR_DROP_PX, showMeshMark, MESH_MARK_PX, meshMarkPlace, showSelectionRing, healthBarColors, healthBarWidth, modelBarWidth, overheadY, modelRingDiameter, rulesRingDiameter, rulesRingRect, ringThickness, barThickness, RING_ALPHA, ringSameStep, barFillOffset, worldPerPixel, veteranIconScale, bleedTransparentColors, vetMarkerFor, vetMarkerDensity, vetMarkerFile, vetMarkerPlace, type VetMarker } from '@threat-command/client/render/overlayRules';
import { vetMarkerUrl } from './vetMarkerArt';
import { SECOND_LIFE_BAR, busState, drawnAs, fadeIn } from '@threat-command/client/ui/glaModel';
import { heatTone, heatToneRgb } from '@threat-command/client/ui/heatModel';
import { MESH_CYAN } from '@threat-command/client/ui/meshModel';
import { garrisonPips } from '@threat-command/client/ui/garrisonModel';
import { ammoPips, type AmmoFacts } from '@threat-command/client/ui/ammoModel';
import { STEALTH_CUE_GAP_PX, STEALTH_CUE_PX, stealthCue, stealthLook, type StealthCue } from '@threat-command/client/ui/stealthModel';
import { SILENCE_CUE_PX, SILENCE_RIM, SILENCE_STACK_PX, silenceCue } from '@threat-command/client/ui/silenceModel';
import { RELATION_COLORS, hexRgb01 } from '@threat-command/client/ui/colorVision';
import type { Relation } from '@threat-command/client/ui/colorVision';
import type { TemplateInfo } from '../sim/protocol';
import type { Pose } from '../sim/snapshotStore';
import type { WeaponSlotNameV1 } from '@threat-command/packs';
import { SkinInstance, type SkinSwitches, type SkinTemplate } from './skin';
import { lookLink } from './lookLink';
import { buildScrapHeap, buildSupplyDock, setDockStock, wantsDockStandIn, wantsScrapStandIn } from './standIns';
import { BedCrates, FlierRig, StockPile, type RigBounds } from './gatherRig';
import { ModeLook } from './modeLook';
import { modeLookForPose } from '@threat-command/client/render/modeLookRules';
import { pileAnchor, pileCrates } from '@threat-command/client/render/gatherMath';
import { keepPixels } from '@threat-command/client/render/dynamicPixels';
import { angleDelta } from '@threat-command/client/render/procedural';
import { WRECK_HOLD_MS, leavesWreck } from './wreckRules';
import { DeathLayer } from './deaths';
import { PuffLayer } from './puffs';
import { DUST_EVERY, DUST_MIN_SPEED, WheelDust } from './wheelDust';
import { GroundMarks } from './groundMarks';
import { SiteLook, type Site } from './siteLook';
import { HologramSwap, createHologramMaterial, hologramFor } from './hologram';
import { OfflineSwap, prepareOffline, tintMeshes, offlineFactors, offlineLevelStep, offlineWanted } from './offline';
import { PowerSkinSwap, dressMaterials } from './fx/powerSkin';
import type { PowerDress } from './fx/powerLayer';
import { hasConstructionArt, type Footprint } from './siteRules';
import { damageRates, damageTier } from './damageRules';
import { FALLBACK_HEIGHT_FRACTION, MAX_NOZZLES, jetPlume, jetStage, nozzleName } from './jetRules';
import { orConditionWords } from '@threat-command/client/map/stateForMap';

const FIRING = [conditionBit('firingA'), conditionBit('firingB'), conditionBit('firingC')];
const DAMAGED = conditionBit('damaged');
const REALLY = conditionBit('reallyDamaged');
const DYING = conditionBit('dying');
const NIGHT = conditionBit('night');
const SOLD = conditionBit('sold');
const SECOND_LIFE = conditionBit('secondLife');
const bit = (c: Uint32Array, i: number): boolean => (((c[i >> 5] ?? 0) >>> (i & 31)) & 1) === 1;

const GHOST_GREY = new Color3(0.5, 0.54, 0.6);
/** The outline of an enemy stealthed object the viewer's detectors see. */
const DETECTED_OUTLINE = new Color3(1, 0.35, 0.2);
/** A building can be put in the dark by a power (a Blackout takes its lights and the plants', which nothing else darkens) as well as wear a skin. */
const dressStructure = (mats: readonly Material[]): void => { prepareOffline(mats); dressMaterials(mats); };

interface Bars { bar: Mesh; fill: Mesh; width: number; fillMat: StandardMaterial; /** Built one unit wide and scaled to `width` (the model-fit bars, resized every frame at no cost). */ unit: boolean }

interface View {
  /** The eased roll and pitch of an aircraft (`smoothBank`). */
  bankRoll: number; bankPitch: number;
  root: TransformNode;
  body: Mesh | null;
  barrel: Mesh | null;
  mat: StandardMaterial | null;
  skin: SkinInstance | null;
  skinOf: string | null;
  bars: Bars | null;
  /** Kiln's heat bar, under the health bar (`showHeatBar`); made the first time the object has heat to show. */
  heatBars: Bars | null;
  /** Argent's Mesh mark: the cyan diamond on the health bar of a unit inside the Mesh (`showMeshMark`); made the first time the object needs it. */
  meshMark: Mesh | null;
  /** Progress bar of a structure being built or sold. */
  chevrons: Mesh | null;
  chevronCount: number;
  /** A 2050 object's veteran marker (`vetMarkerFor`): the faction's flag or plates beside the health bar, shown where the bar is; made the first time the object needs it. */
  vetMark: Mesh | null;
  ring: Mesh | null;
  /** The ring's diameter as built (a model-fit ring is rebuilt when the wanted size moves a step), the drawn model's widest horizontal extent and the template it was measured for. */
  ringD: number;
  fitW: number | null;
  /** The drawn model's top above the object's base, measured with `fitW`. */
  fitTop: number;
  fitFor: string | null;
  flash: Mesh | null;
  flashedAt: number | undefined;
  /** Model height used to sink an unfinished structure into the ground. */
  height: number;
  infantry: boolean;
  radius: number;
  /** The rules geometry's two radii, for the ring of art that does not fit its own footprint. */
  minorRadius: number;
  /** The rules geometry is a box (a building): its ring is a rectangle round the footprint, not a circle. */
  boxFootprint: boolean;
  ringT: number;
  projectile: boolean;
  ghost: boolean;
  ghostApplied: boolean;
  /** Milestone 6b: the garrison pip row (one disc per seat), the number of pips built, and the outline state of a detected enemy. */
  pips: Mesh[];
  pipKey: string;
  /** An aircraft's ammo pips: the full ones and the empty ones, each one mesh so the row turns to the camera as a whole. */
  ammo: Mesh[];
  ammoKey: string;
  outlined: boolean;
  /** A decoy drawn as a hologram for this viewer: the meshes wearing the shared hologram material and what they wore before (null: real art). */
  holo: HologramSwap | null;
  /** The offline look (`render/offline.ts`): the envelope level (0 lit, 1 dark), the meshes carrying the factors, and when the plugin was last put on newly arrived materials. */
  offLevel: number;
  offSwap: OfflineSwap | null;
  offPrepAt: number;
  /** What a 2050 power makes it wear (render/fx/powerSkin.ts); null until the first one touches it. */
  power: PowerSkinSwap | null;
  stealthed: boolean;
  /** GLA milestone: the template currently drawn (a disguised object draws its disguise), the owner whose colour it wears, and the picture being faded out by a swap. */
  drawn: string | null;
  teamOwner: number;
  old: { skin: SkinInstance | null; body: Mesh | null; barrel: Mesh | null; mat: StandardMaterial | null } | null;
  fadeAt: number | null;
  /** The pose of the last sync (the bone locator reads the object's masked and ghost bits from it). */
  masked: boolean;
  /** The stand-in's material is shared (the supply dock's): not this view's to dispose. */
  sharedMat: boolean;
  /** The last pose this view was drawn from and whether the object was being sold: what a wreck is placed from when the object leaves the snapshot dead. */
  last: Pose | null;
  lastSold: boolean;
  /** Speed of the last frames in sim units per second (an aircraft that dies keeps flying on it as it falls). */
  vx: number; vy: number;
  /** The construction site drawn round a structure being built, and the model-top measure it reveals against. */
  site: Site | null;
  top: { meshes: number; frame: number; box: { top: number; hx: number; hz: number } | null };
  /** Damage smoke, flame and spark accumulators (puffs owed). */
  fx: { smoke: number; fire: number; sparks: number; jetFlame: number; jetSmoke: number };
  /** Distance driven since the vehicle's last puff of dust, and which rear wheel raises the next one. */
  dust: { driven: number; side: 1 | -1 };
  /** The view's footprint was cleared of wrecks (a structure placed over them). */
  cleared: boolean;
  /** A 2050 wreck of a structure is held back (not drawn) until this time while the dead building's collapse starts, so the ruin does not show before the building has fallen. */
  holdUntilMs: number;
  /** Supply visuals: the engine's own winch and bundle (a flier) or crate stack (a ground carrier), for art that does not draw its own; and the box the picture occupies they hang from. */
  rig: FlierRig | null;
  bed: BedCrates | null;
  pile: StockPile | null;
  /** The top of the crate pile when it stands on the deck of a dock with pile data: its height above the object's origin (null when the pile is beside the art or there is none). */
  pileTop: number | null;
  rigBounds: RigBounds | null;
  /** The Defensive mode's tell on this object (FI-5d), while its condition is on. */
  mode: ModeLook | null;
  /** Where art that names its own winch puts it, in the rig's frame (nodes `WINCH` and `SLING`), and the height of the load it hangs (node `CARGO`, looked up again every frame: the skin makes
   *  its nodes anew whenever its picture changes, `carrying` among them); read once the model has loaded. */
  rigArt: { winch: Vector3; sling: Vector3; hasLoad: boolean; loadHeight: number } | null;
}

export interface SyncOptions {
  selected: ReadonlySet<number>;
  hovered: number | null;
  /** The viewing player, and whether another player is its ally. */
  viewer: number;
  isFriend(owner: number): boolean;
  dt: number;
  nowMs: number;
  /** The previous snapshot's poses, for banking. */
  prev: ReadonlyMap<number, Pose>;
  /** The latest snapshot's poses (unblended). Banking reads the rate from `prev` to `cur`, a whole tick apart, never from the blended pose (see `smoothBank`). */
  cur?: ReadonlyMap<number, Pose>;
  /** The sim tick the two snapshots belong to and its wall-clock interval: a tick's ground speed is drawn on every frame until the next tick, and a queue that stopped sending ticks (a paused sim) is still. */
  tick?: number;
  tickMs?: number;
  /** The page's pause (the Pause control, a report's freeze): a paused sim sends no snapshots at all, so the store's last moving pair must not keep the walk cycles running. */
  paused?: boolean;
  /**
   * The sim's applied playback speed (its `SimStats.speed`, clamped 0.25..4): how many sim ticks arrive per wall-clock 30th of a second. The body is drawn
   * covering a tick's displacement at that cadence, so a walk cycle's world speed is the per-tick displacement times this. A paused single step is played over
   * one wall-clock tick whatever the setting, so it does not scale.
   */
  speed?: number;
  /** The load of a selected aircraft of the viewer's own (the sim's inspection of the selection); undefined for everything else. */
  ammo?(id: number): AmmoFacts | undefined;
  /** Milestone 6b: the apparent owner of a garrisoned building (the sim's answer), or undefined to use the building's owner. */
  garrisonOwner?(id: number): number | undefined;
  /** Whether the viewer sees a spot of the map now, and a number that changes when that does: an enemy's ground marks show only there. Absent: everything is seen. */
  seen?(x: number, y: number): boolean;
  seenRev?: number;
  /** Relation colours (2050 review step 6, K7): the selection ring and the health bar in the owner's relation colour (you, ally, enemy, neutral) instead of green and the health colours. */
  relationColors?: boolean;
  /** 2050 Argent (docs/components/mesh.md): the viewer's armed units the Mesh reaches (`MeshMarks.inside`), which wear the Mesh mark on their health bar. */
  meshInside?: ReadonlySet<number>;
}

/** The ammo pips, in screen pixels: size, gap, how far under the health bar's line, and the full and empty colours. */
const AMMO_PIP_PX = 5;
const AMMO_GAP_PX = 2;
const AMMO_DROP_PX = 7;
const AMMO_FULL = '#ffd24a';
const AMMO_EMPTY = '#454a45';

/** The relation colours as the renderer takes them. */
const RELATION_RGB: Readonly<Record<Relation, [number, number, number]>> = {
  own: hexRgb01(RELATION_COLORS.own), ally: hexRgb01(RELATION_COLORS.ally), enemy: hexRgb01(RELATION_COLORS.enemy), neutral: hexRgb01(RELATION_COLORS.neutral),
};
/** An object's owner as the viewer sees it: you, an ally, an enemy, or neutral (owner 0). */
function relationOf(owner: number, o: Pick<SyncOptions, 'viewer' | 'isFriend'>): Relation {
  return owner === o.viewer ? 'own' : owner === 0 ? 'neutral' : o.isFriend(owner) ? 'ally' : 'enemy';
}

const EXTREME_DIRECTIONS = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => [x, y, z] as const))).filter(([x, y, z]) => x !== 0 || y !== 0 || z !== 0);

/** The vertices furthest out in 26 directions: few enough to project on a click, and their hull keeps a mesh's outline (its box would add the empty corners). */
export function extremePoints(positions: ArrayLike<number>): Vector3[] {
  const found = new Set<number>();
  for (const [dx, dy, dz] of EXTREME_DIRECTIONS) {
    let best = -1, far = -Infinity;
    for (let i = 0; i + 2 < positions.length; i += 3) {
      const d = positions[i]! * dx + positions[i + 1]! * dy + positions[i + 2]! * dz;
      if (d > far) { far = d; best = i; }
    }
    if (best >= 0) found.add(best);
  }
  return [...found].map((i) => new Vector3(positions[i]!, positions[i + 1]!, positions[i + 2]!));
}

export class UnitLayer {
  /** Look milestone seam (WP-B): where a bone of an object's current model is (`bones.locate(id, 'smoke01')`; also `fx:primary:0`, `launch:...`, `flash:...`, `recoil:...` for the bones of a weapon barrel). */
  boneLocator: BoneLocator | null = null;
  private readonly views = new Map<number, View>();
  private readonly extremes = new WeakMap<object, Vector3[]>();
  private readonly surfaces: Pose[] = [];
  /** The Ticks inside a carrier this frame (scratch, as `surfaces`). */
  private readonly racked: Pose[] = [];
  private readonly pileTmp = { x: 0, y: 0, z: 0 };
  private readonly condScratch = new Uint32Array(4);
  /**
   * The sim tick the views were last drawn from, when it was first drawn, the queue's tick interval, and the end of a paused single step's one tick
   * of cycle. A paused sim sends no snapshots (`SimHost.pump` plans no steps), so the tick is what tells a still queue from a render frame between ticks.
   */
  private lastTick = -1;
  private tickAtMs = -Infinity;
  private tickMs = 1000 / TICKS_PER_SECOND;
  private stepUntilMs = -Infinity;
  /** Whether the queue was still at the previous sync (paused, or quiet long enough to be): the next tick is then a single step. */
  private wasStill = false;
  private readonly skins = new Map<string, SkinTemplate>();
  private readonly barMats: { bg: StandardMaterial; fg: StandardMaterial; hurt: StandardMaterial };
  private readonly ringMat: StandardMaterial;
  /** The rings in relation colours (K7), made the first time each is drawn. */
  private readonly relationRingMats = new Map<Relation, StandardMaterial>();
  private readonly flashMat: StandardMaterial;
  private readonly projMat: StandardMaterial;
  /** The one hologram material of the layer (a Fray decoy seen by its owner or an ally), made the first time one is drawn. */
  private holoMat: ShaderMaterial | null = null;
  private readonly chevronMats: (StandardMaterial | null)[] = [null, null, null, null];
  /** The one Mesh mark material of the layer (a cyan diamond with a dark rim), made the first time a mark is drawn. */
  private meshMarkMat: StandardMaterial | null = null;
  /** The veteran marker materials of the layer, one per picture file (faction, rank and density), shared by every view. */
  private readonly vetMarkMats = new Map<string, StandardMaterial>();
  /** The skin's SCVeter1..3 pictures (Milestone 6): when set, the chevron of a veteran, elite or heroic unit is the original's icon instead of the drawn stand-in. */
  private veteranIcon: ((level: 1 | 2 | 3) => Promise<HTMLCanvasElement | null>) | null = null;
  /** Natural size in pixels of the icon of each level once it has loaded (0 until then): the plane keeps its aspect. */
  private readonly veteranSize: ({ w: number; h: number } | null)[] = [null, null, null, null];
  /**
   * The engine-side looks for art that has none of its own (the 2050 release): an infantry body that falls and sinks, an aircraft that crashes, damage smoke and fire at the
   * thresholds, a construction site of scaffold and dust. Zero Hour has its own (the sim's slow deaths, the look pass's body particle systems, the art's construction pictures), so the
   * app turns this on only for alternative art.
   */
  procedural = false;
  /** Small billboard particles for those looks (death dust, crash fire, site dust and sparks, damage smoke). */
  readonly puffs: PuffLayer;
  readonly wheelDust: WheelDust;
  /** Treads, tyre lines and footprints behind 2050 units. */
  readonly groundMarks: GroundMarks;
  private readonly deaths: DeathLayer;
  private readonly sites: SiteLook;

  constructor(private readonly scene: Scene, private readonly catalog: ReadonlyMap<string, TemplateInfo>, private readonly colorOf: (owner: number) => string) {
    this.boneLocator = this.makeLocator();
    lookLink.units = this;
    this.puffs = new PuffLayer(scene);
    this.wheelDust = new WheelDust(scene);
    this.groundMarks = new GroundMarks(scene);
    this.sites = new SiteLook(scene, this.puffs);
    this.deaths = new DeathLayer(scene, {
      skin: (t) => this.skins.get(t),
      switches: () => this.switches(),
      color: (o) => this.colorOf(o),
      groundAt: (x, y) => lookLink.frame?.camera.heightAt(x, y) ?? 0,
      procedural: () => this.procedural,
    }, this.puffs);
    const flat = (name: string, c: Color3): StandardMaterial => {
      const m = new StandardMaterial(name, scene);
      m.disableLighting = true;
      m.diffuseColor = Color3.Black(); // with lighting off the diffuse colour (white by default) is added to the emissive one and washes it out
      m.emissiveColor = c;
      return m;
    };
    this.barMats = { bg: flat('barBg', new Color3(0.05, 0.05, 0.05)), fg: flat('barFg', new Color3(0.2, 0.9, 0.3)), hurt: flat('barHurt', new Color3(0.95, 0.35, 0.2)) };
    // both planes of a bar are billboards at the same depth, so a local offset cannot order them: the back plane draws in group 1 over a cleared depth buffer,
    // the fill in group 2 on top of it (bars are an overlay, like the original's)
    scene.renderingManager.setRenderingAutoClearDepthStencil(1, true, true, true);
    scene.renderingManager.setRenderingAutoClearDepthStencil(2, false);
    // the back plane must not write depth: the fill is at the same depth, and with a fixed offset it fell BEHIND the back plane whenever the camera was on
    // the far side of it, so only the black back plane showed (playtest: bars as empty black rectangles)
    this.barMats.bg.disableDepthWrite = true;
    this.barMats.bg.alpha = 0.78;
    this.ringMat = flat('ring', new Color3(0.4, 0.9, 0.5));
    this.ringMat.alpha = RING_ALPHA;
    this.flashMat = flat('muzzleFlash', new Color3(1, 0.85, 0.45));
    // a soft round burst: a radial gradient, added to what is behind it
    const tex = new DynamicTexture('muzzleFlashTex', { width: 64, height: 64 }, scene, false);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
    grad.addColorStop(0, 'rgba(255,250,220,1)');
    grad.addColorStop(0.35, 'rgba(255,200,90,0.85)');
    grad.addColorStop(1, 'rgba(255,120,30,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    tex.hasAlpha = true;
    tex.update(); keepPixels(tex);
    this.flashMat.emissiveTexture = tex;
    this.flashMat.opacityTexture = tex;
    this.flashMat.alphaMode = Constants.ALPHA_ADD;
    this.flashMat.backFaceCulling = false;
    this.projMat = flat('projectile', new Color3(1, 0.9, 0.5));
  }

  setSkin(template: string, skin: SkinTemplate): void {
    this.noSkin.delete(template); // art that arrives after a failed first try ends the stand-in
    this.skins.set(template, skin);
  }

  /** Number of objects currently drawn and how many use real art. */
  stats(): { views: number; skinned: number; bars: number; rings: number; ghosts: number; flashes: number; meshMarks: number } {
    let skinned = 0, bars = 0, rings = 0, ghosts = 0, flashes = 0, meshMarks = 0;
    for (const v of this.views.values()) {
      if (v.skin) skinned++;
      if (v.bars?.bar.isEnabled()) bars++;
      if (v.ring?.isEnabled()) rings++;
      if (v.ghost) ghosts++;
      if (v.flash?.isEnabled()) flashes++;
      if (v.meshMark?.isEnabled()) meshMarks++;
    }
    return { views: this.views.size, skinned, bars, rings, ghosts, flashes, meshMarks };
  }

  /** Scene position of a view (for screen projection); null when the object is not drawn. */
  worldPoint(id: number): { x: number; y: number; z: number } | null {
    const v = this.views.get(id);
    return v ? { x: v.root.position.x, y: v.root.position.y + Math.max(8, v.radius * 0.5), z: v.root.position.z } : null;
  }

  /** The object's footprint anchor in scene space (its base, not the pick point) with its size, for the footprint hull a click is tested against. */
  baseOf(id: number): { x: number; y: number; z: number; height: number; radius: number } | null {
    const v = this.views.get(id);
    return v ? { x: v.root.position.x, y: v.root.position.y, z: v.root.position.z, height: v.height, radius: v.radius } : null;
  }

  /**
   * The drawn art of a unit that fits its own footprint, for picking: points of its visible meshes in scene space (each mesh's extreme vertices, so a turned turret counts), and how many
   * screen pixels from the object the art can reach. Null before the art has loaded, and where this layer sizes from the rules.
   */
  drawnOutline(id: number): { reach: number; points: () => Vector3[] } | null {
    const v = this.views.get(id);
    const width = v ? this.modelWidthOf(v) : null;
    const skin = v?.skin;
    if (!v || !skin || width === null) return null;
    return {
      reach: (2 * (width + v.fitTop) * v.root.scaling.x) / this.wppCssAt(v), // generous: it only skips working out outlines far from the pointer
      points: () => skin.root.getChildMeshes(false).flatMap((m) => {
        if (!(m instanceof Mesh) || m.geometry === null || !m.isEnabled() || m.visibility === 0) return [];
        let local = this.extremes.get(m.geometry);
        if (local === undefined) this.extremes.set(m.geometry, local = extremePoints(m.getVerticesData(VertexBuffer.PositionKind) ?? []));
        const world = m.getWorldMatrix();
        return local.map((p) => Vector3.TransformCoordinates(p, world));
      }),
    };
  }

  /** A shot: the object's muzzle flashes for a few frames. */
  flash(id: number, nowMs: number): void {
    const v = this.views.get(id);
    if (v) v.flashedAt = nowMs;
  }

  // ── Look milestone WP-B ─────────────────────────────────────────────────────────────────────────────────────────────────

  private switches(): SkinSwitches {
    return { procedural: lookLink.isOn('procedural'), transitions: lookLink.isOn('transitions'), muzzle: lookLink.isOn('muzzle') };
  }

  /** A shot (`weaponFired`): the real muzzle-flash sub-object of the barrel shows and the barrel recoils. Returns whether the object's art has a flash for it. */
  fired(id: number, slot: WeaponSlotNameV1, barrel: number): boolean {
    const v = this.views.get(id);
    return v?.skin ? v.skin.fire(slot, barrel) : false;
  }

  /** The skin instance of an object and the template it was made from, for the shadow, beam and QA code. */
  /** QA: the construction site of a structure as drawn now (null when it has none): the height the model is revealed to, the model's height, whether the deck shows. */
  siteOf(id: number): { reveal: number; top: number; deck: boolean; finished: boolean } | null {
    const v = this.views.get(id);
    if (!v || v.site === null) return null;
    return { reveal: v.site.reveal, top: this.modelTop(v), deck: v.site.deck.isEnabled(), finished: v.site.finishedAt !== null };
  }

  skinOf(id: number): { skin: SkinInstance; template: SkinTemplate; root: TransformNode } | null {
    const v = this.views.get(id);
    if (!v || !v.skin || v.skinOf === null) return null;
    const template = this.skins.get(v.skinOf);
    return template === undefined ? null : { skin: v.skin, template, root: v.root };
  }

  /** The template a template id has art for (the beam textures of a unit's weapons come from it). */
  skinTemplate(template: string): SkinTemplate | undefined { return this.skins.get(template); }

  /** Every object with real art that is drawn now (not masked, not a ghost): its skin and template. */
  forEachSkinned(cb: (id: number, skin: SkinInstance, template: SkinTemplate, root: TransformNode, ghost: boolean, hologram: boolean) => void): void {
    for (const [id, v] of this.views) {
      if (!v.skin || v.skinOf === null || v.masked) continue;
      const template = this.skins.get(v.skinOf);
      if (template !== undefined) cb(id, v.skin, template, v.root, v.ghost, v.holo !== null && v.holo.size > 0);
    }
  }

  /** `BoneLocator`: the position and heading of a bone of the object's current picture, in sim space; the object's origin when the object has no art or no such bone. Null when not drawn. */
  private makeLocator(): BoneLocator {
    const tmp = new Vector3();
    const shot = { x: 0, y: 0, z: 0 };
    return {
      // how many barrels the art's muzzle data gives (a twin-barrel gun: 2); the look host alternates the shots over them
      barrels: (id: number): number => this.views.get(id)?.skin?.barrelCount() ?? 0,
      locate: (id: number, bone: string | null, out?: BonePoint, aim?: number): BonePoint | null => {
        const v = this.views.get(id);
        if (v === undefined || v.masked || v.ghost) return null;
        const r = out ?? { x: 0, y: 0, z: 0, yaw: 0 };
        r.x = v.root.position.x; r.y = -v.root.position.z; r.z = v.root.position.y; r.yaw = v.root.rotation.y;
        delete r.derived;
        if (bone === null) delete r.found; else r.found = false;
        if (bone === null || v.skin === null) return r;
        let name = bone;
        const m = /^(fx|launch|flash|recoil):(primary|secondary|tertiary):(\d+)$/.exec(bone);
        if (m !== null) name = v.skin.barrelBone(m[1] as 'fx', m[2] as WeaponSlotNameV1, Number(m[3])) ?? bone;
        // a bone named without its number (Smoke, Muzzle) is the first of a numbered set
        const node = v.skin.boneNode(name) ?? v.skin.boneNode(`${name}01`);
        // 2050 art: where the muzzle data puts the shot (the barrel tip, following the turret's yaw and pitch, or the soldier's hand), where the model has no MUZZLE bone or its bone is in the wrong place
        const barrelNo = barrelOfName(bone);
        if (barrelNo !== null && v.skin.hasShotData()) {
          const sp = v.skin.shotPoint(barrelNo, shot);
          if (sp !== null && (node === null || sp.override)) {
            r.x = shot.x; r.y = shot.y; r.z = shot.z;
            r.yaw = sp.heading ?? aim ?? r.yaw;
            r.found = true;
            return r;
          }
        }
        if (node === null) {
          // a muzzle the model has no bone for (2050 audit #12): the far end of its barrel or turret along the aim, else its forward-most point at turret height, not the hull's centre
          if (m !== null || /^muzzle\d*$/i.test(bone)) {
            const d = deriveMuzzle(v.skin.muzzleCandidates(), aim ?? r.yaw);
            if (d !== null) { r.x = d.x; r.y = d.y; r.z = d.z; r.yaw = aim ?? r.yaw; r.derived = d.source; }
          }
          return r;
        }
        currentWorld(node);
        const p = node.getAbsolutePosition();
        r.x = p.x; r.y = -p.z; r.z = p.y; r.found = true;
        Vector3.TransformNormalToRef(Vector3.Right(), node.getWorldMatrix(), tmp);
        r.yaw = Math.atan2(-tmp.z, tmp.x);
        return r;
      },
    };
  }

  // ── creation of the parts, on first need ──────────────────────────────────────────────────────────────────────────────

  private barsFor(v: View, width: number, y: number, parent: TransformNode, key: string, unit = false): Bars {
    // the back plane is a little larger than the fill, so its rim is the outline (EA draws an outline rect, then the fill inset by one pixel)
    // built one unit tall: the height is set every frame from the zoom (`sizeBars`), so a bar is a thin line in screen pixels at any distance
    const bar = MeshBuilder.CreatePlane(`${key}`, { width: unit ? 1 : width + 1.6, height: 1 }, this.scene);
    const fill = MeshBuilder.CreatePlane(`${key}Fill`, { width: unit ? 1 : width, height: 1 }, this.scene);
    if (unit) bar.scaling.x = width + 1.6;
    for (const m of [bar, fill]) { m.parent = parent; m.billboardMode = Mesh.BILLBOARDMODE_ALL; m.isPickable = false; m.position.y = y; }
    const fillMat = this.barMats.fg.clone(`${key}FillMat`);
    bar.material = this.barMats.bg;
    fill.material = fillMat;
    bar.renderingGroupId = 1;
    fill.renderingGroupId = 2;
    void v;
    return { bar, fill, width, fillMat, unit };
  }

  /** World units per CSS pixel at an object: `wppAt` counts render pixels, which are `1 / hardwareScalingLevel` to the CSS pixel (2 on a Retina screen). */
  private wppCssAt(v: View): number {
    return this.wppAt(v) / (this.scene.getEngine().getHardwareScalingLevel() || 1);
  }

  /** A building's selection ring: four flat strips `thickness` wide round the footprint rectangle, merged into one mesh. */
  private rectRing(name: string, v: View, thickness: number): Mesh {
    const { w, d } = rulesRingRect(v.radius, v.minorRadius, this.wppAt(v));
    const t = thickness;
    const strip = (n: string, sx: number, sz: number, x: number, z: number): Mesh => {
      const m = MeshBuilder.CreateBox(`${name}${n}`, { width: sx, height: t, depth: sz }, this.scene);
      m.position.set(x, 0, z);
      return m;
    };
    const parts = [strip('n', w + t, t, 0, d / 2), strip('s', w + t, t, 0, -d / 2), strip('e', t, d - t, w / 2, 0), strip('w', t, d - t, -w / 2, 0)];
    return Mesh.MergeMeshes(parts, true, true) ?? parts[0] as Mesh;
  }

  /** Sets the bar's thickness in screen pixels (EA: a 3 pixel box, a 1 pixel fill inside a 1 pixel outline). */
  private sizeBars(b: Bars, wppCss: number): void {
    const t = barThickness(wppCss);
    b.bar.scaling.y = t.outer;
    b.fill.scaling.y = t.inner;
  }

  /** World units per screen pixel at an object, for the screen minimums of the model-fit bars and rings. */
  private wppAt(v: View): number {
    const cam = this.scene.activeCamera;
    return cam ? worldPerPixel(Vector3.Distance(cam.globalPosition, v.root.position), (cam as { fov?: number }).fov ?? 0.8, this.scene.getEngine().getRenderHeight()) : 1;
  }

  /**
   * The widest horizontal extent of what is drawn, in the object's own frame (so its heading does not inflate it): the art's meshes that are on, their world boxes carried through the
   * root's inverse. Null before the art has loaded (or when this layer sizes from the rules). Measured once per template; a swap of the picture measures again.
   */
  private modelWidthOf(v: View): number | null {
    if (!this.modelFit || v.skin === null) return null;
    if (v.fitW !== null && v.fitFor === v.skinOf) return v.fitW;
    const inv = currentWorld(v.root).clone().invert();
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, top = 0;
    for (const m of v.skin.root.getChildMeshes(false)) {
      if (m.getTotalVertices() === 0 || !m.isEnabled() || m.visibility === 0) continue;
      currentWorld(m);
      for (const c of m.getBoundingInfo().boundingBox.vectorsWorld) {
        const p = Vector3.TransformCoordinates(c, inv);
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
        if (p.y > top) top = p.y;
      }
    }
    if (!(maxX > minX)) return null;
    v.fitW = Math.max(maxX - minX, maxZ - minZ);
    v.fitTop = top;
    v.fitFor = v.skinOf;
    return v.fitW;
  }

  /** The health bar's world width: from the drawn model for art that fits its own footprint, else EA's rule on the rules geometry. */
  /** How high over the object's base its health bar and marks sit. A 2050 soldier is drawn taller than its rules height, so its marks clear the drawn head. */
  private marksY(v: View): number {
    return overheadY(v.height, v.infantry && this.modelWidthOf(v) !== null ? v.fitTop : 0);
  }
  /** For a layer that puts a mark on an object (the superweapon tells' no-power sign): the world height of the top of its model, or of its rules height before the art is in, and the world units per CSS pixel there. Null while it is not drawn. */
  topOf(id: number): { y: number; wpp: number } | null {
    const v = this.views.get(id);
    if (v === undefined || !v.root.isEnabled()) return null;
    return { y: v.root.position.y + (this.modelWidthOf(v) === null ? v.height : v.fitTop) * v.root.scaling.y, wpp: this.wppCssAt(v) };
  }
  private barWidthOf(v: View): number {
    const w = this.modelWidthOf(v);
    return w === null ? healthBarWidth(v.radius) : modelBarWidth(w, this.wppAt(v));
  }

  private ringDiameterOf(v: View): number {
    const w = this.modelWidthOf(v);
    return w === null ? rulesRingDiameter(v.radius, v.minorRadius, this.wppAt(v)) : modelRingDiameter(w, this.wppAt(v));
  }

  /** A selection ring in a relation colour (K7). */
  private relationRingMat(rel: Relation): StandardMaterial {
    let m = this.relationRingMats.get(rel);
    if (m === undefined) {
      const [r, g, b] = RELATION_RGB[rel];
      m = new StandardMaterial(`ring-${rel}`, this.scene);
      m.disableLighting = true;
      m.diffuseColor = Color3.Black();
      m.emissiveColor = new Color3(r, g, b);
      m.alpha = RING_ALPHA;
      this.relationRingMats.set(rel, m);
    }
    return m;
  }

  /** Every object puts its house colour on again at the next sync: the colours drawn changed (Options → Colours, K7), the owners did not. */
  repaintTeams(): void {
    for (const v of this.views.values()) v.teamOwner = -1;
  }

  /**
   * Sets a bar's fill to a fraction and a colour. The fill is anchored at the bar's left edge in SCREEN space: the planes are billboards, so the offset is
   * along the camera's right vector. A billboard takes only its parent's position and scale, not its rotation (Babylon's `BillboardUseParentOrientation` is off), so the offset
   * is given in world axes, divided by the root's scale only. (It was carried through the root's whole inverse matrix, yaw included, which put the fill of a hurt unit facing
   * away from the camera's x axis off its back plane, up to ten pixels above it for a unit turned a quarter round.)
   */
  private setFill(b: Bars, root: TransformNode, ratio: number, c: [number, number, number]): void {
    const r = Math.max(0.001, Math.min(1, ratio));
    b.fill.scaling.x = b.unit ? r * b.width : r;
    b.fillMat.emissiveColor.set(c[0], c[1], c[2]);
    const off = this.alongCameraRight(root, barFillOffset(b.width, r));
    b.fill.position.set(off.x, b.bar.position.y + off.y, off.z);
  }

  /**
   * A billboard child's local offset that puts it `distance` world units along the camera's right from its parent: in world axes, divided by the root's scale only, because a
   * billboard takes its parent's position and scale but not its turn. The bar fills and the veteran chevron use it.
   */
  private alongCameraRight(root: TransformNode, distance: number): Vector3 {
    const cam = this.scene.activeCamera;
    const right = cam ? cam.getDirection(Vector3.Right()) : Vector3.Right();
    currentWorld(root);
    const s = root.absoluteScaling;
    const off = right.scale(distance);
    return new Vector3(off.x / (s.x || 1), off.y / (s.y || 1), off.z / (s.z || 1));
  }

  /**
   * Kiln's heat bar (docs/plans/2050-faction-identity.md 4.2): a thin line one pixel under the health bar, as wide, filled to the share of the cap in the colour of the damage tier
   * reached; red, and breathing slowly, while the object is overheated and burning.
   */
  private syncHeatBar(v: View, pose: Pose, healthBar: boolean, own: boolean, nowMs: number): void {
    const want = !v.projectile && showHeatBar({ healthBar, own, heat: pose.heat, ghost: pose.ghost, dead: pose.dead });
    if (want && pose.heat !== undefined) {
      const w = this.barWidthOf(v);
      const wpp = this.wppCssAt(v);
      v.heatBars ??= this.barsFor(v, w, this.marksY(v), v.root, `heat${pose.id}`, this.modelFit);
      const b = v.heatBars;
      if (b.unit && b.width !== w) { b.width = w; b.bar.scaling.x = w + 1.6; }
      this.sizeBars(b, wpp);
      b.bar.position.y = this.marksY(v) - HEAT_BAR_DROP_PX * wpp;
      const tone = heatTone(pose.heat, this.catalog.get(pose.template)?.heat?.tiers);
      const [r, g, bl] = heatToneRgb(tone);
      const k = tone === 'over' ? 0.8 + 0.2 * Math.sin((nowMs / 1000) * Math.PI * 2 * 0.8) : 1;
      this.setFill(b, v.root, pose.heat.fill, [r * k, g * k, bl * k]);
    }
    if (v.heatBars) { v.heatBars.bar.setEnabled(want); v.heatBars.fill.setEnabled(want); }
  }

  /**
   * Argent's Mesh mark (docs/components/mesh.md): a cyan diamond standing on the left end of the health bar of the viewer's unit that has the Mesh's range bonus, shown wherever
   * the bar is. Fixed on screen (`MESH_MARK_PX`) like the bar's thickness; the offset is along the camera's right in world axes, divided by the root's scale, as the bar fill's is
   * (a billboard takes its parent's position and scale but not its turn).
   */
  private syncMeshMark(v: View, pose: Pose, healthBar: boolean, o: SyncOptions): void {
    const want = !v.projectile && showMeshMark({ healthBar, inMesh: o.meshInside?.has(pose.id) === true, ghost: pose.ghost, dead: pose.dead });
    if (want) {
      if (!v.meshMark) {
        const m = MeshBuilder.CreatePlane(`meshMark${pose.id}`, { size: 1 }, this.scene);
        m.parent = v.root;
        m.billboardMode = Mesh.BILLBOARDMODE_ALL;
        m.isPickable = false;
        m.material = this.meshMarkMaterial();
        m.renderingGroupId = 2;
        v.meshMark = m;
      }
      const wpp = this.wppCssAt(v);
      const place = meshMarkPlace(this.barWidthOf(v) + 1.6, wpp);
      const cam = this.scene.activeCamera;
      const right = cam ? cam.getDirection(Vector3.Right()) : Vector3.Right();
      const up = cam ? cam.getDirection(Vector3.Up()) : Vector3.Up();
      currentWorld(v.root);
      const s = v.root.absoluteScaling;
      const off = right.scale(place.along).addInPlace(up.scale(place.up));
      const size = MESH_MARK_PX * wpp;
      v.meshMark.scaling.set(size / (s.x || 1), size / (s.y || 1), 1);
      v.meshMark.position.set(off.x / (s.x || 1), this.marksY(v) + off.y / (s.y || 1), off.z / (s.z || 1));
    }
    v.meshMark?.setEnabled(want);
  }

  /**
   * A 2050 object's veteran marker (solar.io, 2026-12-14: Battle flag for Kiln and Fray, Plates for Argent and Null Directive): the approved picture of its faction and rank, its left edge
   * one CSS pixel right of the health bar's end and its centre on the bar's centre. It rides the bar, so it shows exactly where the bar does, for own and visible enemy units alike.
   * Fixed on screen like the bar; the picture of the screen's density (render pixels per CSS pixel) is drawn, so it is pixel for pixel on a 2x display.
   */
  private syncVetMark(v: View, pose: Pose, healthBar: boolean, maker: string | undefined): void {
    const mark = v.projectile || pose.ghost || pose.dead || !healthBar ? null : vetMarkerFor(maker, pose.veterancy);
    const mat = mark === null ? null : this.vetMarkMaterial(mark);
    if (mark !== null && mat !== null) {
      if (!v.vetMark) {
        const m = MeshBuilder.CreatePlane(`vet${pose.id}`, { size: 1 }, this.scene);
        m.parent = v.root;
        m.billboardMode = Mesh.BILLBOARDMODE_ALL;
        m.isPickable = false;
        m.renderingGroupId = 2;
        v.vetMark = m;
      }
      if (v.vetMark.material !== mat) v.vetMark.material = mat;
      const wpp = this.wppCssAt(v);
      const place = vetMarkerPlace(this.barWidthOf(v) + 1.6, mark.w, wpp);
      const off = this.alongCameraRight(v.root, place.along);
      const s = v.root.absoluteScaling;
      v.vetMark.scaling.set((mark.w * wpp) / (s.x || 1), (mark.h * wpp) / (s.y || 1), 1);
      v.vetMark.position.set(off.x, this.marksY(v) + off.y, off.z);
    }
    v.vetMark?.setEnabled(mat !== null);
  }

  /** The material of one marker picture at the screen's density: the bundled PNG, unfiltered by mipmaps (it is drawn at its own size), with its alpha. */
  private vetMarkMaterial(mark: VetMarker): StandardMaterial | null {
    const density = vetMarkerDensity(1 / (this.scene.getEngine().getHardwareScalingLevel() || 1));
    const file = vetMarkerFile(mark, density);
    let m = this.vetMarkMats.get(file);
    if (m === undefined) {
      const url = vetMarkerUrl(mark, density);
      if (url === null) return null;
      const t = new Texture(url, this.scene, { noMipmap: true, samplingMode: Constants.TEXTURE_BILINEAR_SAMPLINGMODE });
      t.hasAlpha = true;
      t.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      t.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      m = new StandardMaterial(`vetMark-${file}`, this.scene);
      m.diffuseTexture = t;
      m.useAlphaFromDiffuseTexture = true;
      m.disableLighting = true;
      m.emissiveColor = Color3.White();
      m.backFaceCulling = false;
      m.disableDepthWrite = true;
      this.vetMarkMats.set(file, m);
    }
    return m;
  }

  /** The Mesh mark's picture: a diamond in the Mesh's cyan inside a dark rim (the health bar's outline colour), on a transparent texture, so it reads on sand, snow and grass. */
  private meshMarkMaterial(): StandardMaterial {
    if (this.meshMarkMat) return this.meshMarkMat;
    const n = 32;
    const t = new DynamicTexture('meshMarkTex', { width: n, height: n }, this.scene, true);
    const ctx = t.getContext() as unknown as CanvasRenderingContext2D;
    const diamond = (inset: number): void => {
      ctx.beginPath();
      ctx.moveTo(n / 2, inset);
      ctx.lineTo(n - inset, n / 2);
      ctx.lineTo(n / 2, n - inset);
      ctx.lineTo(inset, n / 2);
      ctx.closePath();
    };
    ctx.clearRect(0, 0, n, n);
    diamond(0);
    ctx.fillStyle = 'rgba(13, 13, 13, 0.85)';
    ctx.fill();
    diamond(4); // a rim of about a pixel at the mark's size, so the cyan is most of it
    ctx.fillStyle = MESH_CYAN;
    ctx.fill();
    t.hasAlpha = true;
    t.update(); keepPixels(t);
    const m = new StandardMaterial('meshMarkMat', this.scene);
    m.diffuseTexture = t;
    m.useAlphaFromDiffuseTexture = true;
    m.disableLighting = true;
    m.emissiveColor = Color3.White();
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    this.meshMarkMat = m;
    return m;
  }

  /** Use the skin's veteran icons (`SCVeter1..3`); chevron materials made before the call are redrawn. */
  setVeteranIcons(icon: ((level: 1 | 2 | 3) => Promise<HTMLCanvasElement | null>) | null): void {
    this.veteranIcon = icon;
    for (let n = 1; n <= 3; n++) this.chevronMats[n] = null;
    for (const v of this.views.values()) v.chevronCount = -1; // re-evaluated on the next sync
  }

  /** The drawn chevrons (n of them, gold) on a transparent 64 x 32 texture: the stand-in for the skin's veteran icon. */
  private standInChevronTexture(n: number): DynamicTexture {
    const t = new DynamicTexture(`chev${n}`, { width: 64, height: 32 }, this.scene, false);
    const ctx = t.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 64, 32);
    ctx.strokeStyle = '#ffd24a';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const cx = 32 + (i - (n - 1) / 2) * 20;
      ctx.beginPath();
      ctx.moveTo(cx - 8, 20);
      ctx.lineTo(cx, 10);
      ctx.lineTo(cx + 8, 20);
      ctx.stroke();
    }
    t.hasAlpha = true;
      t.update(); keepPixels(t);
    return t;
  }

  private chevronMat(n: number): StandardMaterial {
    let m = this.chevronMats[n];
    if (!m && this.veteranIcon !== null && n >= 1 && n <= 3) {
      m = new StandardMaterial(`vetMat${n}`, this.scene);
      m.useAlphaFromDiffuseTexture = true;
      m.disableLighting = true;
      m.emissiveColor = Color3.White();
      m.backFaceCulling = false;
      // the drawn chevron stands in until the skin's icon arrives, and stays when there is none (a material with no texture drew as an opaque white rectangle)
      m.diffuseTexture = this.standInChevronTexture(n);
      this.chevronMats[n] = m;
      const mat = m;
      void this.veteranIcon(n as 1 | 2 | 3).then((icon) => {
        if (icon === null) return;
        // A texture of the icon's OWN size, bilinear like EA's drawImage. The icons are a few pixels across (SCVeter1 is 5 x 5, yellow and orange stripes with a black
        // outline, alpha 0 around). The picture came through a canvas, so its transparent pixels are black: their colour is bled in from the opaque ones, or the
        // filter blends a black fringe into every edge. Clamped, so one edge does not blend with the opposite one.
        const ctx0 = icon.getContext('2d') as CanvasRenderingContext2D;
        const px = new Uint8Array(ctx0.getImageData(0, 0, icon.width, icon.height).data);
        bleedTransparentColors(px, icon.width, icon.height);
        const t = RawTexture.CreateRGBATexture(px, icon.width, icon.height, this.scene, false, true, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
        t.hasAlpha = true;
        t.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
        t.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
        const standIn = mat.diffuseTexture;
        mat.diffuseTexture = t;
        standIn?.dispose();
        this.veteranSize[n] = { w: icon.width, h: icon.height };
        for (const v of this.views.values()) if (v.chevronCount === n) v.chevronCount = -1;
      });
      return m;
    }
    if (!m) {
      const t = this.standInChevronTexture(n);
      m = new StandardMaterial(`chevMat${n}`, this.scene);
      m.diffuseTexture = t;
      m.useAlphaFromDiffuseTexture = true;
      m.disableLighting = true;
      m.emissiveColor = Color3.White();
      m.backFaceCulling = false;
      this.chevronMats[n] = m;
    }
    return m;
  }

  /** Real art is on its way for every template (game data is open): units wait for it instead of showing a stand-in first. */
  expectSkins = false;
  /** Art that fits its own footprint (the 2050 game): health bars and selection rings follow the drawn model, not the rules radius (Zero Hour keeps EA's rule). */
  modelFit = false;
  /** Whether a selected object wears a ring or footprint box: the 2050 game does, Zero Hour shows the health bar only, as EA does (`showSelectionRing`). */
  selectionRings = true;
  private readonly noSkin = new Set<string>();
  /** Templates that have no model by design (a repair field, an eye): nothing is drawn for them, not even the stand-in (gap G10). */
  private readonly noModel = new Set<string>();

  /** A template that will not get art (no model, conversion failed): its units show the stand-in. */
  markNoSkin(template: string): void { this.noSkin.add(template); }

  /** A helper template the ruleset says draws nothing (`unit-bindings.json` `noModel`): no art is asked for and no stand-in is made. */
  markNoModel(template: string): void { this.noModel.add(template); }

  /** Templates that wear a badge of their own over them (2050 map structures, `StructureBadges`): their stand-in takes no kind icon, so the two never stack. */
  private readonly ownBadge = new Set<string>();
  markOwnBadge(template: string): void { this.ownBadge.add(template); }

  /**
   * The 2050 game: an object whose art has not arrived is drawn as a neutral, readable stand-in (a team-coloured box on its footprint with a kind icon over it) instead of nothing,
   * so a match that starts before every model is in still shows what is where. Zero Hour keeps waiting for its art, as it did.
   */
  pendingStandIns = false;

  private wantsStandIn(template: string): boolean { return !this.noModel.has(template) && (!this.expectSkins || this.noSkin.has(template) || this.pendingStandIns); }

  /** Shared icon materials of the pending stand-in, by glyph. */
  private readonly pendingIcons = new Map<string, StandardMaterial>();

  private pendingIcon(glyph: 'structure' | 'unit' | 'supply'): StandardMaterial {
    let m = this.pendingIcons.get(glyph);
    if (m !== undefined) return m;
    m = new StandardMaterial(`pendingIcon-${glyph}`, this.scene);
    m.disableLighting = true;
    m.diffuseColor = Color3.Black();
    const tex = new DynamicTexture(`pendingIconTex-${glyph}`, { width: 64, height: 64 }, this.scene, true);
    const c = tex.getContext() as unknown as CanvasRenderingContext2D;
    c.clearRect(0, 0, 64, 64);
    c.fillStyle = 'rgba(20,22,26,0.78)';
    c.beginPath(); c.arc(32, 32, 30, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#f2f2ee';
    if (glyph === 'structure') {
      c.fillRect(18, 30, 28, 18);
      c.beginPath(); c.moveTo(14, 31); c.lineTo(32, 15); c.lineTo(50, 31); c.closePath(); c.fill();
    } else if (glyph === 'supply') {
      c.font = 'bold 38px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('$', 32, 34);
    } else {
      c.beginPath(); c.moveTo(32, 14); c.lineTo(48, 32); c.lineTo(32, 50); c.lineTo(16, 32); c.closePath(); c.fill();
    }
    tex.hasAlpha = true;
    tex.update(); keepPixels(tex);
    m.emissiveTexture = tex;
    m.opacityTexture = tex;
    m.backFaceCulling = false;
    this.pendingIcons.set(glyph, m);
    return m;
  }

  /** The kind icon of a pending stand-in, a billboard over its box (a child of the box, so it goes when the art arrives). */
  private addPendingIcon(body: Mesh, kinds: readonly string[], boxHeight: number, span: number): void {
    const glyph = kinds.includes('supplySource') ? 'supply' : kinds.includes('structure') ? 'structure' : 'unit';
    const size = Math.max(8, Math.min(28, span));
    const icon = MeshBuilder.CreatePlane(`${body.name}Icon`, { size }, this.scene);
    icon.parent = body;
    icon.billboardMode = Mesh.BILLBOARDMODE_ALL;
    icon.position.y = boxHeight / 2 + size * 0.6;
    icon.material = this.pendingIcon(glyph);
    icon.isPickable = false;
  }

  /** The team-coloured box and barrel that stand in for a unit without art. */
  private addStandIn(v: View, pose: Pose, template = pose.template, owner = pose.owner): void {
    const info = this.catalog.get(template);
    const g = info?.geometry ?? { shape: 'box' as const, majorRadius: 15, minorRadius: 10, height: 10 };
    const h = Math.max(g.height, 6);
    if (info !== undefined && wantsDockStandIn(info.kinds)) {
      // a supply dock without art: a modelled loading dock in neutral colours instead of a box in no player's colour
      const dock = buildSupplyDock(this.scene, v.root, g, `dock${pose.id}`);
      v.body = dock;
      v.mat = dock.material as StandardMaterial;
      v.sharedMat = true; // the dock's materials are shared by every dock in the scene
      return;
    }
    if (info !== undefined && wantsScrapStandIn(info.kinds)) {
      // a wreck the sim left (2050 Scrap) has no art: a heap of scrap, not a neutral-coloured box with a barrel
      const heap = buildScrapHeap(this.scene, v.root, g, `scrap${pose.id}`);
      v.body = heap;
      v.mat = heap.material as StandardMaterial;
      v.sharedMat = true;
      return;
    }
    const mat = new StandardMaterial(`mat${pose.id}`, this.scene);
    mat.specularColor = Color3.Black();
    mat.diffuseColor = Color3.FromHexString(this.colorOf(owner));
    const body = g.shape === 'box'
      ? MeshBuilder.CreateBox(`body${pose.id}`, { width: g.majorRadius * 2, depth: g.minorRadius * 2, height: h }, this.scene)
      : MeshBuilder.CreateCylinder(`body${pose.id}`, { diameter: g.majorRadius * 2, height: h }, this.scene);
    body.parent = v.root;
    body.position.y = h / 2;
    body.material = mat;
    if (this.pendingStandIns && !this.noSkin.has(template)) {
      mat.alpha = 0.82;
      if (!this.ownBadge.has(template)) this.addPendingIcon(body, info?.kinds ?? [], h, Math.min(g.majorRadius, g.minorRadius) * 1.2);
    }
    const barrel = MeshBuilder.CreateBox(`barrel${pose.id}`, { width: g.majorRadius * 1.1, depth: 3, height: 3 }, this.scene);
    barrel.parent = body;
    barrel.position.x = g.majorRadius * 0.8;
    barrel.position.y = h / 2;
    barrel.material = mat;
    v.body = body;
    v.barrel = barrel;
    v.mat = mat;
  }

  private dropStandIn(v: View): void {
    v.body?.dispose(false, false);
    v.barrel?.dispose(false, false);
    if (!v.sharedMat) v.mat?.dispose();
    v.body = null;
    v.barrel = null;
    v.mat = null;
    v.sharedMat = false;
  }

  private create(pose: Pose): View {
    const info = this.catalog.get(pose.template);
    const g = info?.geometry ?? { shape: 'box' as const, majorRadius: 15, minorRadius: 10, height: 10 };
    const projectile = isProjectileKinds(info?.kinds ?? []);
    const radius = Math.max(g.majorRadius, g.minorRadius);
    const root = new TransformNode(`obj${pose.id}`, this.scene);
    const h = Math.max(g.height, 6);
    let body: Mesh | null = null;
    if (projectile) {
      body = MeshBuilder.CreateCylinder(`body${pose.id}`, { diameter: 2.2, height: 14, tessellation: 6 }, this.scene);
      body.rotation.z = Math.PI / 2;
      body.material = this.projMat;
      body.parent = root;
      body.position.y = 2;
      body.isPickable = false;
    }
    return {
      root, body, barrel: null, mat: null, skin: null, skinOf: null, bars: null, heatBars: null, meshMark: null, chevrons: null, chevronCount: 0, vetMark: null, ring: null, ringD: 0, ringT: 0, fitW: null, fitTop: 0, fitFor: null, flash: null, flashedAt: undefined,
      height: h, infantry: info?.kinds.includes('infantry') === true, radius, minorRadius: Math.min(g.majorRadius, g.minorRadius), boxFootprint: g.shape === 'box', projectile, ghost: false, ghostApplied: false, pips: [], pipKey: '', ammo: [], ammoKey: '', outlined: false, holo: null, offLevel: 0, offSwap: null, offPrepAt: -1e9, power: null, stealthed: false,
      drawn: null, bankRoll: 0, bankPitch: 0, teamOwner: -1, old: null, fadeAt: null, masked: false, sharedMat: false, last: null, lastSold: false, rig: null, bed: null, pile: null, pileTop: null, rigBounds: null, rigArt: null, mode: null,
      vx: 0, vy: 0, site: null, top: { meshes: -1, frame: -100, box: null }, fx: { smoke: 0, fire: 0, sparks: 0, jetFlame: 0, jetSmoke: 0 }, dust: { driven: 0, side: 1 }, cleared: false, holdUntilMs: 0,
    };
  }

  /** A swap of the picture (a disguise starting or ending): the current picture is kept to fade out while the new one fades in. */
  private beginSwap(v: View, nowMs: number): void {
    this.dropOld(v);
    this.endHologram(v);
    v.old = { skin: v.skin, body: v.body, barrel: v.barrel, mat: v.mat };
    v.skin = null; v.skinOf = null; v.body = null; v.barrel = null; v.mat = null;
    v.fadeAt = nowMs;
  }

  private dropOld(v: View): void {
    if (v.old === null) return;
    v.old.skin?.dispose();
    v.old.body?.dispose(false, false);
    v.old.barrel?.dispose(false, false);
    v.old.mat?.dispose();
    v.old = null;
  }

  /** The cross-fade of a swap: the new picture comes in, the old goes out, over `DISGUISE_FADE_MS`; selection (by id) is untouched by it. */
  private applyFade(v: View, nowMs: number): void {
    if (v.fadeAt === null) return;
    if (v.body === null && v.skin?.drawn === false) v.fadeAt = nowMs; // the new picture cannot be drawn yet: the old one stays, whole
    const a = fadeIn(nowMs - v.fadeAt);
    const oldMeshes: AbstractMesh[] = v.old === null ? [] : [...(v.old.skin?.root.getChildMeshes() ?? []), ...(v.old.body ? [v.old.body] : []), ...(v.old.barrel ? [v.old.barrel] : [])];
    for (const m of oldMeshes) m.visibility = 1 - a;
    if (!v.stealthed) for (const m of this.bodyMeshes(v)) if (!oldMeshes.includes(m)) m.visibility = a;
    if (a >= 1) { this.dropOld(v); v.fadeAt = null; if (!v.stealthed) for (const m of this.bodyMeshes(v)) m.visibility = 1; }
  }

  private dispose(v: View): void {
    v.offSwap?.clear();
    v.power?.off();
    this.endHologram(v); // the models are disposed with their materials: the shared hologram material must not be among them
    if (v.site !== null) { this.sites.dispose(v.site); v.site = null; }
    this.dropOld(v);
    v.skin?.dispose();
    if (!v.sharedMat) v.mat?.dispose();
    // Only the bar fills are this view's own materials. The back plane, ring, flash, chevron and projectile materials are shared by every view: disposing
    // the root's materials with it (`dispose(false, true)`) disposed those too when the first object died, and from then on every bar back plane, muzzle flash
    // and ring drew with the default material: the playtest's white rectangles.
    v.bars?.fillMat.dispose();
    v.heatBars?.fillMat.dispose();
    for (const m of v.pips) m.dispose();
    for (const m of v.ammo) m.dispose();
    v.rig?.dispose();
    v.bed?.dispose();
    v.pile?.dispose();
    v.mode?.dispose();
    v.root.dispose(false, false);
  }

  // ── per frame ──────────────────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * The colour a model is painted in (objectives O4d). An unheld map structure (owner 0, the template carries `objective`) gets none: `''` restores the model's own yellow-and-black
   * hazard paint, where the neutral grey would paint its stripes, band and pad trim grey. Held, it wears the holder's colour, and it changes at once each way. Every other neutral
   * object keeps the grey (docs/plans/2050-objectives-build.md section 9, `colorOf(0)` stays the neutral colour).
   */
  private paintOf(template: string | null, owner: number): string {
    return owner === 0 && template !== null && this.catalog.get(template)?.objective !== undefined ? '' : this.colorOf(owner);
  }

  /** Trails dust from a driving vehicle's rear wheels, left and right in turn, a puff every `DUST_EVERY` units. */
  private raiseDust(v: View, pose: Pose, template: string, driven: number): void {
    v.dust.driven += driven;
    if (v.dust.driven < DUST_EVERY) return;
    v.dust.driven %= DUST_EVERY;
    const g = this.catalog.get(template)?.geometry;
    if (g === undefined) return;
    const half = g.shape === 'box' ? g.minorRadius : g.majorRadius * 0.6;
    const back = -g.majorRadius * 0.8, out = v.dust.side * half * 0.7;
    v.dust.side = v.dust.side === 1 ? -1 : 1;
    const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
    this.wheelDust.emit(pose.x + c * back - s * out, pose.z, -(pose.y + s * back + c * out), Math.max(14, Math.min(26, half * 1.9)), bit(pose.conditions, NIGHT));
  }

  /** How many Ticks this carrier has in it: a carried object sits at its carrier's own position (the snapshot names no carrier). */
  private rackedIn(carrier: Pose): number {
    let n = 0;
    for (const t of this.racked) if (t.owner === carrier.owner && Math.abs(t.x - carrier.x) < 1 && Math.abs(t.y - carrier.y) < 1) n++;
    return n;
  }

  /** How long a queue may go without a tick before it is taken for paused: two intervals (jitter, and the 0.25x sim speed) plus a frame. */
  private staleAfterMs(): number { return Math.max(1000 / TICKS_PER_SECOND, this.tickMs) * 2 + 100; }

  /** Brings the views in line with the poses: creates, updates and removes. */
  sync(poses: readonly Pose[], o: SyncOptions): void {
    // A walk cycle follows the two latest sim snapshots, a whole tick apart, so its rate is steady between ticks. A paused sim sends no snapshot at
    // all, and the store keeps its last moving pair: take the queue as still then, and play a tick that arrives after the still exactly once (a single
    // step) before stopping again. The pause is the page's own control, so it needs no guess from a same-tick frame's delta.
    const nowMs = o.nowMs;
    // the sim's applied speed, a stable echo: the arrival interval is not used here, because its jitter would pulse the rate (it only says when the queue is still)
    const playback = o.speed !== undefined && Number.isFinite(o.speed) && o.speed > 0 ? o.speed : 1;
    if (o.tickMs !== undefined && Number.isFinite(o.tickMs) && o.tickMs > 0) this.tickMs = o.tickMs;
    if (o.tick !== undefined && o.tick !== this.lastTick) {
      if (this.wasStill && this.lastTick !== -1) this.stepUntilMs = nowMs + 1000 / TICKS_PER_SECOND;
      this.lastTick = o.tick;
      this.tickAtMs = nowMs;
    }
    const still = o.paused === true || (o.tick !== undefined && nowMs - this.tickAtMs > this.staleAfterMs());
    const stepping = still && nowMs < this.stepUntilMs;
    this.wasStill = still;
    const live = new Set<number>();
    // the supply buildings in view: a flier working one lowers its line to the building's top, not to the ground inside it
    this.surfaces.length = 0;
    // the Ticks inside a carrier, for the rack its art shows them on
    this.racked.length = 0;
    for (const p of poses) {
      if (p.contained && !p.dead && this.catalog.get(p.template)?.kinds.includes('latcher') === true) this.racked.push(p);
      const role = this.catalog.get(p.template)?.supply?.role;
      if ((role === 'center' || role === 'stock') && !p.ghost && !p.dead) this.surfaces.push(p);
    }
    for (const pose of poses) {
      live.add(pose.id);
      let v = this.views.get(pose.id);
      const fresh = !v;
      if (!v) { v = this.create(pose); this.views.set(pose.id, v); }
      // the speed an aircraft that dies keeps flying on as it falls (sim units per second, eased over a few frames)
      if (v.last !== null && o.dt > 0) {
        v.vx += ((pose.x - v.last.x) / o.dt - v.vx) * 0.3;
        v.vy += ((pose.y - v.last.y) / o.dt - v.vy) * 0.3;
      }
      if (fresh) this.clearWrecksUnder(pose, o.nowMs);
      if (fresh && pose.deadTemplate != null && this.procedural && this.catalog.get(pose.deadTemplate)?.kinds.includes('structure') === true) v.holdUntilMs = o.nowMs + WRECK_HOLD_MS;
      // GLA milestone: a masked object (a hole while its worker rebuilds the building) is not drawn at all; a disguised one is drawn as its disguise, in the disguised player's colour
      // for an enemy and in true colours for the owner and its allies (`drawnAs`, from the snapshot's disguise arrays)
      // A carried crate (the Drop Pad crate inside its cargo drone) sits at its carrier's position and the carrier's own art shows it: its view stays alive but is not drawn until the
      // drone lets it go. The same goes for a Tick in the air inside its carrier: the Buzzard's art has the three on its rack (one on a Razor is drawn).
      // Other contained objects are drawn where they are (an Overlord's or Anvil's portable add-on, a paratrooper under its chute, a Zero Hour rider in a transport).
      // A wreck whose dead building is still falling (the corpse draws it as itself, then hands over to the same ruin art) is not drawn yet either
      // A Ghost Army decoy (FI-7 R2, template kind `ghost`) is drawn like a Fray decoy building (FI-7 slice E): a hologram to its owner and allies, the real unit to everyone else, so an
      // enemy cannot tell it from the real thing (`applyHologram` below)
      const carried = pose.contained ? this.catalog.get(pose.template)?.kinds : undefined;
      const hidden = pose.masked || carried?.includes('crate') === true || (pose.airborne && carried?.includes('latcher') === true) || this.wreckHeld(v, pose, o.nowMs);
      // A 2050 soldier inside a transport or a bunker is out of sight: drawn there he stood through the roof. His view stays placed and posed, so his shots still leave from his weapon.
      const inside = this.modelFit && pose.contained && !pose.airborne && v.infantry;
      v.root.setEnabled(!hidden && !inside);
      v.masked = hidden;
      v.last = pose;
      v.lastSold = bit(pose.conditions, SOLD);
      if (hidden) continue;
      const look = drawnAs(pose);
      if (v.drawn !== null && v.drawn !== look.template && !v.projectile) this.beginSwap(v, o.nowMs);
      v.drawn = look.template;
      // a 2050 wreck draws the burnt-out art of the unit that died there (in the colour it wore); with none, the heap stands in
      const wreckArt = pose.deadTemplate != null && this.skins.has(UnitLayer.wreckKey(pose.deadTemplate)) ? UnitLayer.wreckKey(pose.deadTemplate) : null;
      const artKey = wreckArt ?? look.template;
      const artOwner = wreckArt !== null ? pose.deadOwner ?? look.owner : look.owner;
      const tmpl = this.skins.get(artKey);
      if (tmpl && v.skinOf !== artKey) {
        v.skin = new SkinInstance(tmpl, `${artKey}#${pose.id}`, this.switches());
        v.skin.setTeam(this.paintOf(wreckArt === null ? look.template : null, artOwner));
        v.teamOwner = artOwner;
        v.skin.root.parent = v.root;
        v.skin.holdUntilReady = this.pendingStandIns && !v.projectile;
        if (this.powerDress !== null && !v.projectile) v.skin.dress = this.catalog.get(pose.template)?.kinds.includes('structure') === true ? dressStructure : dressMaterials;
        v.skinOf = artKey;
        if (v.projectile) v.body?.setEnabled(false);
      }
      // the stand-in is up until the model can be drawn, not merely until its art is known; in a swap of looks the old picture covers that wait
      if (!v.projectile && v.body === null && (v.skin === null || (!v.skin.drawn && v.old === null)) && (this.wantsStandIn(look.template) || v.skin?.missing === true)) {
        this.addStandIn(v, pose, look.template, look.owner);
      }
      if (v.skin && v.teamOwner !== artOwner) { v.skin.setTeam(this.paintOf(wreckArt === null ? look.template : null, artOwner)); v.teamOwner = artOwner; }
      // A structure under construction rises out of the ground, and a sold one sinks back (EA W3DModelDraw adjustHeightByConstructionPercent:
      // lowered by -h + h * percent / 100, `W3DModelDraw.cpp:2023-2035`).
      const sold = bit(pose.conditions, SOLD);
      const unfinished = pose.construction !== CONSTRUCTION_COMPLETE && (pose.construction < 100 || sold) && !pose.ghost;
      const frac = Math.max(0, Math.min(100, pose.construction)) / 100;
      // Art with no construction pictures of its own gets a site: scaffold and foundation, the model revealed under it by a height clip (see `siteLook.ts`). Where the clip cannot
      // be used (stand-in, shared materials) the model keeps Zero Hour's rise; art with its own construction pictures keeps both, as the original draws it.
      const site = this.syncSite(v, pose, o, unfinished && !sold, look.template);
      const sink = unfinished && (!site.clips || v.skin?.drawn === false) ? -v.height + v.height * frac : 0;
      writeVector(v.root.position, pose.x, pose.z + sink, -pose.y);
      writeVector(v.root.rotation, v.root.rotation.x, pose.yaw, v.root.rotation.z);
      // aircraft bank into a turn and pitch with a climb (derived: the snapshot carries yaw and position only)
      if (pose.airborne && !v.projectile) {
        // The rate is read from the two snapshots a tick apart. The blended `pose` is `alpha` of the way between them, so differencing it against `prev` made the
        // bank a sawtooth (0 at each new tick, full by the next): the ferry's jagged turn. The target is then eased toward over a few frames.
        const prev = o.prev.get(pose.id);
        const cur = o.cur?.get(pose.id) ?? pose;
        let b = { roll: 0, pitch: 0 };
        if (prev !== undefined) b = bankOf(prev.yaw, cur.yaw, cur.z - prev.z, Math.hypot(cur.x - prev.x, cur.y - prev.y));
        v.bankRoll = smoothBank(v.bankRoll, b.roll, o.dt);
        v.bankPitch = smoothBank(v.bankPitch, b.pitch, o.dt);
        writeVector(v.root.rotation, -v.bankPitch, v.root.rotation.y, v.bankRoll);
      } else if (v.bankRoll !== 0 || v.bankPitch !== 0) {
        // back on the ground it levels out: the last bank and pitch of the landing used to stay on a parked aircraft
        v.bankRoll = smoothBank(v.bankRoll, 0, o.dt);
        v.bankPitch = smoothBank(v.bankPitch, 0, o.dt);
        if (Math.abs(v.bankRoll) < 1e-3) v.bankRoll = 0;
        if (Math.abs(v.bankPitch) < 1e-3) v.bankPitch = 0;
        writeVector(v.root.rotation, -v.bankPitch, v.root.rotation.y, v.bankRoll);
      }
      const own = o.isFriend(pose.owner);
      const supplyMax = this.catalog.get(look.template)?.supply?.max;
      const carries = this.modelFit && this.catalog.get(look.template)?.kinds.includes('transport') === true;
      // No second bar for a structure under construction: Zero Hour shows its health bar (blue while building) and the rise out of the ground
      // (`Drawable::drawConstructPercent` is a '%' caption, not a bar). The sink above is the progress.
      const c = pose.conditions;
      if (v.skin) {
        // the skin places itself under the view root (it is handed a pose at the origin below, and writes its whole transform)
        // a whole sim tick apart, so a 60 Hz render frame's own delta (0 on half of them) does not pulse a walk cycle's rate; 0 while the queue is still.
        // A tick's displacement is drawn over one tick of wall time, so the wall-clock ground speed is that displacement times the tick cadence: the applied
        // playback speed (0.5x draws the body at half the distance a second, 2x at twice), never the jittery arrival interval. A single paused step plays
        // over exactly one wall-clock tick, so it is one tick of travel at any setting.
        const prevSnap = o.prev.get(pose.id);
        const curSnap = o.cur?.get(pose.id) ?? pose;
        // the clock's playback factor: a single paused step is one tick of travel at any setting, so it does not take the 0.5x/2x envelope
        const clockPlayback = stepping ? 1 : playback;
        const groundSpeed = still && !stepping ? 0 : prevSnap === undefined ? 0 : Math.hypot(curSnap.x - prevSnap.x, curSnap.y - prevSnap.y) * TICKS_PER_SECOND * clockPlayback;
        // the turn is read the same way: a walker that turns on the spot steps round instead of sliding its feet in an arc
        const turnRate = still && !stepping || prevSnap === undefined ? 0 : angleDelta(prevSnap.yaw, curSnap.yaw) * TICKS_PER_SECOND * clockPlayback;
        v.skin.update({ ...pose, x: 0, y: 0, z: 0, yaw: 0, conditions: orConditionWords(pose.conditions, lookLink.forcedConditions, this.condScratch) }, o.dt, { heightAt: lookLink.frame?.camera.heightAt ?? null, world: { x: pose.x, y: pose.y, yaw: pose.yaw }, groundSpeed, turnRate, playbackSpeed: clockPlayback, ...(supplyMax === undefined ? {} : { supplyMax }), ...(carries ? { racked: this.rackedIn(pose) } : {}), halted: still && !stepping });
        if (v.skin.drawn && !v.projectile) this.dropStandIn(v);
        if (this.modelFit && this.procedural && groundSpeed > DUST_MIN_SPEED && !pose.airborne && !pose.contained && v.skin.rolls) this.raiseDust(v, pose, look.template, groundSpeed * o.dt);
        if (this.modelFit && this.procedural && !v.projectile) this.groundMarks.follow(pose, look.template, v, this.catalog.get(look.template), !own);
      }
      if (v.body && v.mat && v.barrel) {
        const firing = FIRING.some((b) => bit(c, b));
        const dying = bit(c, DYING) || pose.dead;
        const shade = bit(c, REALLY) ? 0.45 : bit(c, DAMAGED) ? 0.7 : 1;
        v.mat.diffuseColor = pose.ghost ? GHOST_GREY.scale(0.8) : Color3.FromHexString(this.colorOf(look.owner)).scale(shade);
        v.mat.emissiveColor = firing ? new Color3(0.9, 0.85, 0.5) : dying ? new Color3(0.25, 0.1, 0.05) : Color3.Black();
        const size = dying ? 0.7 : 1;
        writeVector(v.body.scaling, size, size, size);
        writeVector(v.barrel.rotation, v.barrel.rotation.x, -pose.turretYaw[0], v.barrel.rotation.z);
      }
      this.syncSupply(v, pose, look.template);
      this.syncModeLook(v, pose, look, o);
      // ghosts: a grey overlay over every mesh of the picture
      if (pose.ghost !== v.ghostApplied) {
        v.ghost = pose.ghost;
        v.ghostApplied = pose.ghost;
        this.tintGhost(v, pose.ghost);
      } else if (pose.ghost && v.skin) {
        this.tintGhost(v, true); // parts of a skin arrive late (models load as they are first needed)
      }
      if (this.procedural && !v.projectile) {
        this.damageFx(v, pose, o, unfinished);
        this.jetFx(v, pose, o, unfinished);
      }
      // stealth (Milestone 6b): the viewer's own stealthed objects shimmer at their opacity; an enemy one that is detected gets an outline. An enemy one that is not
      // detected is not in the snapshot, so there is nothing to hide here.
      this.applyStealth(v, pose, o);
      this.syncSilenceMark(v, pose, o);
      this.applyHologram(v, pose, o);
      this.applyOffline(v, pose, o, unfinished);
      this.applyPower(v, pose, o);
      this.applyFade(v, o.nowMs);
      // garrison pips over a building with occupants
      this.syncPips(v, pose, o);

      // health bar: selected, hovered, or hurt and own (EA ShowObjectHealth)
      const wantBar = showHealthBar({ selected: o.selected.has(pose.id), hovered: o.hovered === pose.id, own, health: pose.health, ghost: pose.ghost, dead: pose.dead, projectile: v.projectile });
      if (wantBar) {
        const barW = this.barWidthOf(v);
        v.bars ??= this.barsFor(v, barW, this.marksY(v), v.root, `bar${pose.id}`, this.modelFit);
        if (v.bars.unit && v.bars.width !== barW) { v.bars.width = barW; v.bars.bar.scaling.x = barW + 1.6; }
        v.bars.bar.position.y = this.marksY(v); // the art may load after the bar is made
        this.sizeBars(v.bars, this.wppCssAt(v));
        const colors = healthBarColors(pose.health, { damaged: bit(c, DAMAGED), reallyDamaged: bit(c, REALLY), building: unfinished });
        // a Battle Bus in its second life (the immobile bunker) wears a steel-blue bar
        const second = busState(this.catalog.get(pose.template)?.gla?.undead === true, bit(c, SECOND_LIFE)) === 'secondLife';
        this.setFill(v.bars, v.root, pose.health, o.relationColors === true ? RELATION_RGB[relationOf(pose.owner, o)] : second ? SECOND_LIFE_BAR : colors.fill);
      }
      if (v.bars) { v.bars.bar.setEnabled(wantBar); v.bars.fill.setEnabled(wantBar); }
      this.syncHeatBar(v, pose, wantBar, own, o.nowMs);
      this.syncMeshMark(v, pose, wantBar, o);
      this.syncAmmoPips(v, pose, o);

      // selection ring
      const wantRing = showSelectionRing({ rings: this.selectionRings, selected: o.selected.has(pose.id), ghost: pose.ghost, projectile: v.projectile, dead: pose.dead });
      if (wantRing) {
        const ringD = this.ringDiameterOf(v);
        // a model-fit ring follows the zoom and the art as it loads, in steps (a rebuilt torus is cheap, one per frame is not)
        // the line is a fixed number of screen pixels thick, so the ring is rebuilt too when the zoom moves its thickness out of its step
        const ringT = ringThickness(this.wppCssAt(v));
        if (v.ring && ((this.modelFit && !ringSameStep(v.ringD, ringD)) || !ringSameStep(v.ringT, ringT))) { v.ring.dispose(); v.ring = null; }
        if (!v.ring) {
          v.ringD = ringD;
          v.ringT = ringT;
          v.ring = this.modelFit || !v.boxFootprint ? MeshBuilder.CreateTorus(`ring${pose.id}`, { diameter: ringD, thickness: ringT, tessellation: 32 }, this.scene) : this.rectRing(`ring${pose.id}`, v, ringT);
          v.ring.parent = v.root;
          v.ring.position.y = 1;
          v.ring.material = this.ringMat;
          v.ring.isPickable = false;
        }
        const ringMat = o.relationColors === true ? this.relationRingMat(relationOf(pose.owner, o)) : this.ringMat;
        if (v.ring.material !== ringMat) v.ring.material = ringMat;
        v.ring.setEnabled(true);
      } else if (v.ring) v.ring.setEnabled(false);

      // veterancy: a 2050 object (its maker known) wears its faction's marker by the health bar instead of the chevrons; Zero Hour keeps the chevrons (SCVeter1..3)
      const maker = this.catalog.get(pose.template)?.veteranFaction;
      this.syncVetMark(v, pose, wantBar, maker);
      const chev = maker !== undefined || v.projectile || pose.ghost || pose.dead ? 0 : chevronCount(pose.veterancy);
      if (chev !== v.chevronCount) {
        v.chevronCount = chev;
        if (chev === 0) v.chevrons?.setEnabled(false);
        else {
          if (!v.chevrons) {
            v.chevrons = MeshBuilder.CreatePlane(`chev${pose.id}`, { width: 16, height: 8 }, this.scene);
            v.chevrons.parent = v.root;
            v.chevrons.billboardMode = Mesh.BILLBOARDMODE_ALL;
            v.chevrons.isPickable = false;
          }
          v.chevrons.material = this.chevronMat(chev);
          v.chevrons.setEnabled(true);
        }
      }
      if (v.chevrons && chev > 0) {
        // `Drawable::drawVeterancy`: the icon at its own pixel size, its top-left corner one pixel right of the health bar's right end and one below its top, drawn
        // in 2D. So the size is fixed ON SCREEN (sized in world units it was as big as the soldier and, close up, many times larger: the playtest's giant chevron)
        // and the offset runs along the camera's right vector in world axes, as the bar fill's does (`alongCameraRight`: a billboard is not turned with its root).
        const real = this.veteranIcon !== null ? this.veteranSize[chev] ?? null : null;
        const cam = this.scene.activeCamera;
        const renderH = this.scene.getEngine().getRenderHeight();
        const wpp = cam ? worldPerPixel(Vector3.Distance(cam.globalPosition, v.root.position), (cam as { fov?: number }).fov ?? 0.8, renderH) : 1;
        const k = veteranIconScale(renderH);
        const wPx = real !== null ? real.w * k : 30;
        const hPx = real !== null ? real.h * k : 15;
        v.chevrons.scaling.set((wPx * wpp) / 16, (hPx * wpp) / 8, 1);
        const barY = this.marksY(v);
        const local = this.alongCameraRight(v.root, this.barWidthOf(v) * 0.5 + (wPx * 0.5 + 1) * wpp);
        v.chevrons.position.set(local.x, barY + 2.2 - (hPx * 0.5 + 1) * wpp + local.y, local.z); // 2.2: half the bar's height
      }

      // muzzle flash: a short additive burst at the barrel for a few frames after a shot. Art with a skin shows its own muzzle-flash sub-objects instead (WP-B, `SkinInstance.fire`);
      // the billboard stays for the stand-in and for `?look=-muzzle`.
      if (flashOn(v.flashedAt, o.nowMs) && (v.skin === null || !v.skin.drawn || !lookLink.isOn('muzzle'))) {
        if (!v.flash) {
          v.flash = MeshBuilder.CreatePlane(`flash${pose.id}`, { size: Math.max(10, v.radius * 0.9) }, this.scene);
          v.flash.parent = v.root;
          v.flash.billboardMode = Mesh.BILLBOARDMODE_ALL;
          v.flash.material = this.flashMat;
          v.flash.isPickable = false;
        }
        const yaw = pose.turretYaw[0];
        const reach = v.radius * 1.15;
        v.flash.position.set(Math.cos(yaw) * reach, v.height * 0.7, Math.sin(yaw) * reach); // the barrel points along local (cos t, 0, sin t), as the stand-in's does
        v.flash.setEnabled(true);
      } else if (v.flash) v.flash.setEnabled(false);
    }
    for (const [id, v] of this.views) {
      if (!live.has(id)) { this.leaveWreck(v, o.nowMs); this.dispose(v); this.views.delete(id); }
    }
    for (const [id, l] of this.left) if (o.nowMs - l.atMs > 2000) this.left.delete(id);
    this.deaths.tick(o.nowMs, o.dt);
    this.puffs.update(o.dt);
    this.wheelDust.update(o.dt);
    this.groundMarks.update(still && !stepping ? 0 : o.dt * playback, o.seen, o.seenRev);
  }

  // ── construction sites and damage looks ──────────────────────────────────────────────────────────────────────────────────
  // ── supply visuals ────────────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Cargo and stock (docs/components/supply-visuals.md). A carrier whose art states `DOCKING` / `CARRYING` draws its own; one whose art does not gets the winch and slung bundle (a flier)
   * or a crate stack on its bed (anything on the ground). A supply source with no art shows its stock as crates on the stand-in; one with art hides its numbered boxes in the skin.
   */
  /** The Defensive mode's tell (FI-5d, modeLookRules.ts): drawn while the snapshot carries the condition, on any of the three objects in view, own or enemy. `?modelook=on`: on every one (QA). */
  private syncModeLook(v: View, pose: Pose, look: { template: string; disguised: boolean }, o: SyncOptions): void {
    // one identity: the object's own template and its own conditions; a disguised object (drawn as another template) wears no tell at all
    const info = this.catalog.get(pose.template);
    const kind = v.projectile ? null : modeLookForPose(pose, look, CONSTRUCTION_COMPLETE, lookLink.forceModeLooks);
    if (kind === null || info === undefined) {
      if (v.mode !== null) { v.mode.dispose(); v.mode = null; }
      return;
    }
    if (v.mode !== null && v.mode.kind !== kind) { v.mode.dispose(); v.mode = null; }
    if (v.mode === null) {
      if (v.rigBounds === null) v.rigBounds = this.measure(v, info.geometry);
      if (v.rigBounds === null) return; // the picture has not loaded yet
      v.mode = new ModeLook(this.scene, v.root, String(pose.id), kind, v.rigBounds);
    }
    v.mode.update(o.nowMs / 1000, o.dt, this.procedural ? this.puffs : null);
  }

  private syncSupply(v: View, pose: Pose, template: string): void {
    const info = this.catalog.get(template);
    const supply = info?.supply;
    if (supply === undefined || v.projectile) return;
    if (supply.role === 'stock') {
      if (v.body !== null) setDockStock(v.body, pose.supply, supply.max);
      else if (v.skin !== null && v.skinOf !== null && info !== undefined && !pose.ghost && !pose.dead) {
        // art with no numbered boxes of its own (its crates are painted on): a pile beside it that shrinks as the stock is drained
        const t = this.skins.get(v.skinOf);
        if (t !== undefined && !t.hasProcedural('supply')) {
          if (v.rigBounds === null) v.rigBounds = this.measure(v, info.geometry);
          const b = v.rigBounds;
          if (b !== null) {
            if (v.pile === null) v.pile = new StockPile(this.scene, v.root, `sup${pose.id}`, Math.max(2.2, Math.min(b.maxX - b.minX, b.maxZ - b.minZ) * 0.09), 18);
            const shown = pileCrates(pose.supply, supply.max, v.pile.slots);
            // the pile data puts it on the dock's deck (2050 look pass: it stood beside the platform); art with none keeps it beside the art
            let deck: { x: number; y: number; z: number } | null = null;
            if (v.skin.pileWorld(this.pileTmp)) {
              currentWorld(v.root);
              const local = Vector3.TransformCoordinates(new Vector3(this.pileTmp.x, this.pileTmp.z, -this.pileTmp.y), v.root.getWorldMatrix().clone().invert());
              deck = { x: local.x, y: local.y, z: local.z };
            }
            const at = pileAnchor(b, v.pile.size, deck);
            v.pile.update(shown, at);
            // the winch of a ferry over the dock lowers onto the top of the pile, not the dock's bounding height
            v.pileTop = at.y + Math.ceil(shown / 6) * v.pile.size * 1.02;
          }
        }
      }
      return;
    }
    if (supply.role !== 'carrier' || info === undefined) return;
    const flies = info.layer === 'air';
    const tmpl = v.skinOf === null ? undefined : this.skins.get(v.skinOf);
    const ownStates = tmpl !== undefined && (tmpl.handlesCondition('carrying') || tmpl.handlesCondition('docking'));
    // a flier whose art names its winch (nodes WINCH and SLING, and CARGO for a load it shows while `carrying`) keeps the engine's line and claw: the art says where they hang
    // and what is slung, and the rig lowers it (render/gatherRig.ts `useArt`); art with states for carrying or docking and no such nodes draws all of it itself
    if (ownStates && flies && v.rigArt === null && v.skin !== null) v.rigArt = this.readRigArt(v);
    const native = ownStates && v.rigArt === null;
    if (native || pose.ghost || pose.dead) {
      if (v.rig !== null || v.bed !== null) { v.rig?.dispose(); v.bed?.dispose(); v.rig = null; v.bed = null; }
      return;
    }
    if (v.rigBounds === null) v.rigBounds = this.measure(v, info.geometry);
    const b = v.rigBounds;
    if (b === null) return;
    const lx = b.maxX - b.minX;
    if (flies) {
      if (v.rig === null) v.rig = new FlierRig(this.scene, v.root, `sup${pose.id}`, Math.max(2.5, Math.min(7, lx * 0.085)), supply.max);
      const ground = this.surfaceUnder(pose, lookLink.frame?.camera.heightAt?.(pose.x, pose.y) ?? 0);
      const c = (b.minX + b.maxX) / 2;
      const art = v.rigArt;
      if (art !== null && art.hasLoad) {
        const load = v.skin?.boneNode('CARGO') ?? null;   // the skin makes its nodes anew when its picture changes (`carrying` shows the load): the node of last frame may be gone
        if (load !== null) v.rig.useArt(load, art.loadHeight);
      } else v.rig.useArt(null, 0);
      v.rig.update(pose, {
        belly: b.minY, height: Math.max(0, pose.z - ground), anchorA: art?.winch.x ?? c + lx * 0.14, anchorB: art?.sling.x ?? c - lx * 0.2, groundY: ground, yaw: v.root.rotation.y,
        ...(art === null ? {} : { bellyA: art.winch.y, bellyB: art.sling.y, zA: art.winch.z, zB: art.sling.z }),
      });
    } else {
      const infantry = info.kinds.includes('infantry');
      const ly = b.maxY - b.minY;
      if (v.bed === null) {
        const size = infantry ? Math.max(1.2, Math.min(3, ly * 0.22)) : Math.max(2, Math.min(6, (b.maxZ - b.minZ) * 0.3));
        v.bed = new BedCrates(this.scene, v.root, `sup${pose.id}`, size, supply.max);
      }
      v.bed.update(pose.supply, infantry
        ? { x: b.minX + lx * 0.2, y: b.minY + ly * 0.5, z: 0 }
        : { x: b.minX + lx * 0.24, y: b.minY + ly * 0.7, z: 0 });
    }
  }

  /** Reads the winch nodes of a flier's art (see `rigArt`); null while the model has not loaded or names no winch. Positions are in the unit's own frame, the rig's. */
  private readRigArt(v: View): View['rigArt'] {
    const skin = v.skin;
    if (skin === null) return null;
    const winch = skin.boneNode('WINCH');
    const sling = skin.boneNode('SLING');
    if (winch === null || sling === null) return null;
    currentWorld(v.root);
    const inv = v.root.getWorldMatrix().clone().invert();
    const at = (n: TransformNode): Vector3 => { currentWorld(n); return Vector3.TransformCoordinates(n.getAbsolutePosition(), inv); };
    const load = skin.boneNode('CARGO');
    let loadHeight = 0;
    if (load !== null) {
      let lo = Infinity;
      let hi = -Infinity;
      const p = new Vector3();
      for (const m of load.getChildMeshes(false)) {
        if (m.getTotalVertices() === 0) continue;
        currentWorld(m);
        for (const corner of m.getBoundingInfo().boundingBox.vectorsWorld) { Vector3.TransformCoordinatesToRef(corner, inv, p); lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); }
      }
      loadHeight = hi > lo ? hi - lo : 0;
    }
    return { winch: at(winch), sling: at(sling), hasLoad: load !== null, loadHeight };
  }

  /** The height of what lies under an aircraft: the top of the supply building it hovers over, else the ground. */
  private surfaceUnder(p: Pose, ground: number): number {
    let top = ground;
    for (const s of this.surfaces) {
      const g = this.catalog.get(s.template)?.geometry;
      if (g !== undefined && Math.hypot(p.x - s.x, p.y - s.y) <= Math.max(g.majorRadius, g.minorRadius)) {
        // a dock whose crates stand on its deck: the winch comes down onto the top of that pile (whatever is left of it), not to the dock's bounding height
        const pileTop = this.views.get(s.id)?.pileTop ?? null;
        top = Math.max(top, pileTop === null ? s.z + g.height : s.z + pileTop);
      }
    }
    return top;
  }

  /** The box the unit's picture occupies in the unit's own frame, or null while no picture is there to measure. */
  private measure(v: View, g: { majorRadius: number; minorRadius: number; height: number }): RigBounds | null {
    if (v.skin === null) {
      if (v.body === null) return null;
      return { minX: -g.majorRadius, maxX: g.majorRadius, minY: 0, maxY: Math.max(g.height, 6), minZ: -g.minorRadius, maxZ: g.minorRadius };
    }
    const meshes = v.skin.root.getChildMeshes(false).filter((m) => m.getTotalVertices() > 0 && m.isEnabled());
    if (meshes.length === 0) return null;
    currentWorld(v.root);
    const inv = v.root.getWorldMatrix().clone().invert();
    const b: RigBounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
    const p = new Vector3();
    for (const m of meshes) {
      currentWorld(m);
      for (const corner of m.getBoundingInfo().boundingBox.vectorsWorld) {
        Vector3.TransformCoordinatesToRef(corner, inv, p);
        b.minX = Math.min(b.minX, p.x); b.maxX = Math.max(b.maxX, p.x);
        b.minY = Math.min(b.minY, p.y); b.maxY = Math.max(b.maxY, p.y);
        b.minZ = Math.min(b.minZ, p.z); b.maxZ = Math.max(b.maxZ, p.z);
      }
    }
    return b;
  }

  /** The supply rig and crate stack of an object, for tests and QA. */
  supplyProbe(id: number): { rig: ReturnType<FlierRig['probe']> | null; bedCrates: number; bounds: RigBounds | null } | null {
    const v = this.views.get(id);
    return v === undefined ? null : { rig: v.rig?.probe() ?? null, bedCrates: v.bed?.visibleCount() ?? 0, bounds: v.rigBounds };
  }



  private readonly constructionArt = new Map<string, boolean>();

  /** Whether a template's art carries Zero Hour's construction pictures. */
  private hasConstructionPictures(t: SkinTemplate, template: string): boolean {
    let r = this.constructionArt.get(template);
    if (r === undefined) { r = hasConstructionArt(t.unit.visualStates.parts); this.constructionArt.set(template, r); }
    return r;
  }

  /** The finished model's height above the ground and its half extents along the footprint's axes, measured from its meshes now and then (they stream in); null until they have. */
  private modelBox(v: View): { top: number; hx: number; hz: number } | null {
    if (v.skin === null) return null;
    const frame = this.scene.getFrameId();
    const meshes = v.skin.root.getChildMeshes().length;
    if (meshes === v.top.meshes && frame - v.top.frame < 30) return v.top.box;
    v.top.meshes = meshes;
    v.top.frame = frame;
    v.top.box = null;
    if (meshes === 0) return null;
    currentWorld(v.skin.root);
    currentWorld(v.root);
    const inv = v.root.getWorldMatrix().clone().invert();
    let top = 0, hx = 0, hz = 0, any = false;
    const p = new Vector3();
    for (const m of v.skin.root.getChildMeshes()) {
      if (!m.isEnabled() || !m.isVisible) continue;
      currentWorld(m);
      for (const c of m.getBoundingInfo().boundingBox.vectorsWorld) {
        Vector3.TransformCoordinatesToRef(c, inv, p);
        if (!Number.isFinite(p.y)) continue;
        any = true;
        top = Math.max(top, p.y); hx = Math.max(hx, Math.abs(p.x)); hz = Math.max(hz, Math.abs(p.z));
      }
    }
    v.top.box = any && top > 2 ? { top, hx, hz } : null;
    return v.top.box;
  }

  /** The model's height above the ground; the catalog's until its meshes have loaded. */
  private modelTop(v: View): number { return this.modelBox(v)?.top ?? v.height; }

  /** Starts, drives and ends the construction site of a structure. Returns whether the model is revealed by the clip (so it is not also lowered into the ground). */
  private syncSite(v: View, pose: Pose, o: SyncOptions, building: boolean, look: string): { clips: boolean } {
    const info = this.catalog.get(pose.template);
    const tmpl = v.skin !== null && v.skinOf !== null ? this.skins.get(v.skinOf) : undefined;
    const wants = this.procedural && building && !pose.masked && info !== undefined && info.kinds.includes('structure') && !(tmpl !== undefined && this.hasConstructionPictures(tmpl, look));
    const s = v.site;
    if (s !== null && s.finishedAt !== null) {
      if (this.sites.tickFinish(s, o.nowMs)) v.site = null;
      if (v.site !== null) return { clips: false };
    }
    if (!wants) {
      if (v.site !== null && v.site.finishedAt === null) {
        // the build ended (the percent reached 100 and the sim marked it complete): the flash and the scaffold coming down; any other end drops the site at once
        if ((pose.construction === CONSTRUCTION_COMPLETE || pose.construction >= 100) && !pose.ghost) this.sites.finish(v.site, v.root.position.y, o.nowMs);
        else { this.sites.dispose(v.site); v.site = null; }
      }
      return { clips: false };
    }
    const g = info.geometry;
    const round = g.shape !== 'box';
    let fp: Footprint = { halfX: g.majorRadius, halfZ: round ? g.majorRadius : g.minorRadius, round };
    const box = this.modelBox(v);
    // a model rarely fills its footprint: the site hugs the model when it is smaller, and never grows past the footprint
    if (box !== null) fp = round ? { halfX: Math.min(fp.halfX, Math.max(6, Math.max(box.hx, box.hz) * 1.1)), halfZ: Math.min(fp.halfX, Math.max(6, Math.max(box.hx, box.hz) * 1.1)), round } : { halfX: Math.min(fp.halfX, Math.max(6, box.hx * 1.1)), halfZ: Math.min(fp.halfZ, Math.max(6, box.hz * 1.1)), round };
    v.site ??= this.sites.begin(v.root, pose.id, fp, this.modelTop(v));
    const canClip = tmpl !== undefined && !tmpl.shared && v.skin !== null;
    this.sites.update(v.site, pose.id, { percent: Math.max(0, pose.construction), top: this.modelTop(v), fp, groundY: v.root.position.y, model: v.skin?.root ?? null, canClip, dt: o.dt });
    return { clips: canClip };
  }

  /** Whether a 2050 wreck waits for its dead building's collapse picture to finish (see `DeathLayer.covers`), or for the death to be told (`WRECK_HOLD_MS`). */
  private wreckHeld(v: View, pose: Pose, nowMs: number): boolean {
    if (pose.deadTemplate == null) return false;
    return this.deaths.covers(pose.x, pose.y, pose.deadTemplate) || nowMs < v.holdUntilMs;
  }

  /** Whether a 2050 wreck of this template and owner stands where `last` died: its art takes over from the corpse, which then draws no picture of its own. */
  private wreckStandsFor(last: Pose, template: string): boolean {
    for (const v of this.views.values()) {
      const w = v.last;
      if (w !== null && w.deadTemplate === template && w.deadOwner === last.owner && Math.hypot(w.x - last.x, w.y - last.y) < 2) return true;
    }
    return false;
  }

  /** A structure appeared where wrecks lie: they sink away (EA removes dead objects and rubble when a structure is placed over them). */
  private clearWrecksUnder(pose: Pose, nowMs: number): void {
    if (pose.ghost || pose.masked) return;
    const info = this.catalog.get(pose.template);
    if (info === undefined || !info.kinds.includes('structure') || pose.construction === CONSTRUCTION_COMPLETE) return;
    const g = info.geometry;
    this.deaths.clearUnder({ x: pose.x, y: pose.y }, pose.yaw, g.majorRadius, g.shape === 'box' ? g.minorRadius : g.majorRadius, nowMs);
  }

  /** Smoke at the first damage threshold, heavy smoke, flame and sparks at the second: out of the model's SMOKE01 and FIRE01 bones where it has them. */
  private damageFx(v: View, pose: Pose, o: SyncOptions, unfinished: boolean): void {
    if (pose.ghost || pose.masked || pose.contained || pose.dead || unfinished) return;
    const info = this.catalog.get(pose.template);
    const rates = damageRates(damageTier(pose.conditions), info?.kinds ?? [], v.radius, pose.aflame);
    if (rates.smoke + rates.fire + rates.sparks === 0) return;
    v.fx.smoke += rates.smoke * o.dt;
    v.fx.fire += rates.fire * o.dt;
    v.fx.sparks += rates.sparks * o.dt;
    const at = (bone: string, lift: number): Vector3 => {
      const n = v.skin?.boneNode(bone) ?? null;
      if (n !== null) { currentWorld(n); return n.getAbsolutePosition().clone(); }
      const j = v.radius * 0.3;
      return new Vector3(v.root.position.x + (Math.random() - 0.5) * j, v.root.position.y + v.height * lift, v.root.position.z + (Math.random() - 0.5) * j);
    };
    while (v.fx.smoke >= 1) {
      v.fx.smoke -= 1;
      const p = at('smoke01', 0.85);
      this.puffs.emit('smoke', p.x, p.y, p.z, { vy: 10 + Math.random() * 6, vx: 4, vz: -2, size: rates.size, life: 3 });
    }
    while (v.fx.fire >= 1) {
      v.fx.fire -= 1;
      const p = at('fire01', 0.6);
      this.puffs.emit('fire', p.x, p.y, p.z, { vy: 12 + Math.random() * 8, vx: (Math.random() - 0.5) * 4, size: rates.size * 0.8, life: 0.7 });
    }
    while (v.fx.sparks >= 1) {
      v.fx.sparks -= 1;
      const p = at('fire01', 0.7);
      for (let i = 0; i < 3; i++) this.puffs.emit('spark', p.x, p.y, p.z, { vx: (Math.random() - 0.5) * 36, vy: 14 + Math.random() * 24, vz: (Math.random() - 0.5) * 36, size: 1.6, life: 0.4, keep: 0.25 });
    }
  }

  /**
   * The Nomad's jet pack: flame and smoke out of every `NOZZLE0n` bone along the node's +X (the exhaust direction), or from the model's back at `FALLBACK_HEIGHT_FRACTION` of its height,
   * pointing down, when the model has none (`jetRules.ts`). 2050 infantry only.
   */
  private jetFx(v: View, pose: Pose, o: SyncOptions, unfinished: boolean): void {
    if (pose.ghost || pose.masked || pose.contained || pose.dead || unfinished) return;
    const info = this.catalog.get(pose.template);
    const plume = jetPlume(jetStage(pose.conditions), info?.kinds ?? [], v.height);
    if (plume.flame + plume.smoke === 0) return;
    const nozzles: TransformNode[] = [];
    for (let i = 0; i < MAX_NOZZLES; i++) {
      const n = v.skin?.boneNode(nozzleName(i)) ?? null;
      if (n !== null) nozzles.push(n);
    }
    const count = Math.max(1, nozzles.length);
    v.fx.jetFlame += plume.flame * count * o.dt;
    v.fx.jetSmoke += plume.smoke * count * o.dt;
    let turn = 0;
    const origin = (): { p: Vector3; dir: Vector3 } => {
      const n = nozzles[turn++ % count];
      if (n === undefined) return { p: new Vector3(v.root.position.x, v.root.position.y + v.height * FALLBACK_HEIGHT_FRACTION, v.root.position.z), dir: new Vector3(0, -1, 0) };
      currentWorld(n);
      return { p: n.getAbsolutePosition().clone(), dir: n.getDirection(new Vector3(1, 0, 0)).normalize() };
    };
    while (v.fx.jetFlame >= 1) {
      v.fx.jetFlame -= 1;
      const { p, dir } = origin();
      this.puffs.emit('fire', p.x, p.y, p.z, { vx: dir.x * plume.speed, vy: dir.y * plume.speed, vz: dir.z * plume.speed, size: plume.size, life: 0.3 });
    }
    while (v.fx.jetSmoke >= 1) {
      v.fx.jetSmoke -= 1;
      const { p, dir } = origin();
      this.puffs.emit('smoke', p.x, p.y, p.z, { vx: dir.x * plume.speed * 0.5, vy: dir.y * plume.speed * 0.5, vz: dir.z * plume.speed * 0.5, size: plume.size * 1.1, life: 1.2 });
    }
  }

  // ── wrecks and bodies ────────────────────────────────────────────────────────────────────────────────────────────────────

  /** The wreck art of a template is requested under this key (`App.requestSkin`). */
  static wreckKey(template: string): string { return `wreck:${template}`; }

  /** Objects the sim says died whose views are still on screen (an object leaves one wreck, in `DeathLayer`). */
  private readonly died = new Set<number>();

  /**
   * The `objectDied` event of an object. Its view is usually still drawn (the wreck is placed when it leaves the snapshot); when the snapshot that removed it was drawn first, the
   * pose it last had (`gone`) places the wreck now.
   */
  noteDied(id: number, gone: Pose | undefined, nowMs: number): void {
    if (this.views.has(id)) { this.died.add(id); return; }
    if (this.deaths.has(id)) return;
    // the snapshot that removed the object was drawn first: the view's own last pose and speed (kept for a moment) place it, else the store's last pose
    const left = this.left.get(id);
    if (left !== undefined) { this.left.delete(id); this.startCorpse(left.last, left.template, { projectile: left.projectile, sold: left.sold, died: true }, left.vel, nowMs); return; }
    if (gone === undefined) return;
    this.startCorpse(gone, gone.template, { projectile: isProjectileKinds(this.catalog.get(gone.template)?.kinds ?? []), sold: bit(gone.conditions, SOLD), died: true }, null, nowMs);
  }

  /** Objects whose view left the snapshot without a death event yet: the event of a death follows the snapshot that removed the object, so a body needs its last pose until it comes. */
  private readonly left = new Map<number, { last: Pose; template: string; projectile: boolean; sold: boolean; vel: { x: number; y: number }; atMs: number }>();

  /** An object left the snapshot: when it died, what it leaves (an infantry body, a collapsing structure, a crashed aircraft, a vehicle wreck) is started where its last pose put it. */
  private leaveWreck(v: View, nowMs: number): void {
    const last = v.last;
    const died = this.died.delete(last?.id ?? -1);
    if (last === null) return;
    const template = v.drawn ?? last.template;
    if (!died) this.left.set(last.id, { last, template, projectile: v.projectile, sold: v.lastSold, vel: { x: v.vx, y: v.vy }, atMs: nowMs });
    this.startCorpse(last, template, { projectile: v.projectile, sold: v.lastSold, died }, { x: v.vx, y: v.vy }, nowMs);
  }

  private startCorpse(last: Pose, template: string, o: { projectile: boolean; sold: boolean; died: boolean }, vel: { x: number; y: number } | null, nowMs: number): void {
    if (this.deaths.has(last.id)) return;
    const tmpl = this.skins.get(UnitLayer.wreckKey(template));
    const info = this.catalog.get(template) ?? this.catalog.get(last.template);
    const kinds = info?.kinds ?? [];
    // a body and a crashing aircraft are drawn from the unit's own art, so they need no wreck art
    const own = this.procedural && (kinds.includes('infantry') || kinds.includes('aircraft'));
    if (!leavesWreck(last, { ...o, hasWreckArt: tmpl !== undefined || own })) return;
    const g = info?.geometry ?? { shape: 'box' as const, majorRadius: 15, minorRadius: 10, height: 10 };
    this.deaths.add({ last, template, kinds, radius: Math.max(g.majorRadius, g.minorRadius), height: g.height, vel, handOver: tmpl !== undefined && this.wreckStandsFor(last, template) }, tmpl, nowMs);
  }

  /** Wrecks, bodies and crashes drawn now (for tests and QA). */
  wreckCount(): number { return this.deaths.count(); }

  /** The colour (hex) of the player who owns an object that is drawn or just left (debris takes its tint); null when it is not known. */
  ownerHexOf(id: number): string | null {
    const owner = this.views.get(id)?.last?.owner ?? this.left.get(id)?.last.owner ?? this.deaths.ownerOf(id);
    return owner === undefined ? null : this.colorOf(owner);
  }

  /** The death layer, for tests and QA. */
  get deathLayer(): DeathLayer { return this.deaths; }

  /**
   * The layer goes with everything it made in the scene (a new game makes its own): the views, wrecks, puffs, and the shared bar, ring, flash, chevron, icon and pip materials with
   * their textures. The art templates are the app's (`SkinTemplate.dispose`).
   */
  disposeAll(): void {
    for (const v of this.views.values()) this.dispose(v);
    this.views.clear();
    this.clearWrecks();
    this.puffs.dispose();
    this.wheelDust.dispose();
    this.groundMarks.dispose();
    const mats: (StandardMaterial | ShaderMaterial | null)[] = [this.barMats.bg, this.barMats.fg, this.barMats.hurt, this.ringMat, this.flashMat, this.projMat, this.holoMat, this.meshMarkMat, ...this.vetMarkMats.values(), ...this.chevronMats, ...this.pendingIcons.values(), ...this.pipMats.values(), ...this.relationRingMats.values(), ...this.stealthMarkMats.values(), this.silenceMarkMat];
    for (const m of mats) m?.dispose(false, true);
    this.relationRingMats.clear();
    this.chevronMats.fill(null);
    this.vetMarkMats.clear();
    this.meshMarkMat = null;
    this.pendingIcons.clear();
    this.pipMats.clear();
    this.stealthMarkMats.clear();
    this.silenceMarkMat = null;
    this.holoMat = null;
    if (lookLink.units === this) lookLink.units = null;
  }

  /** Drops every wreck and body: a new game starts on a clean field. */
  clearWrecks(): void {
    this.deaths.clear();
    this.died.clear();
    this.left.clear();
    this.puffs.clear();
    this.wheelDust.clear();
    this.groundMarks.clear();
  }

  /** The meshes of the picture itself: everything under the root that is not an overlay (ring, flash, chevrons, bars, pips). */
  private bodyMeshes(v: View): AbstractMesh[] {
    const ui = new Set<AbstractMesh | null | undefined>([v.ring, v.flash, v.chevrons, v.vetMark, v.bars?.bar, v.bars?.fill, v.heatBars?.bar, v.heatBars?.fill, v.meshMark, ...v.pips, ...v.ammo, ...(v.site?.meshes ?? [])]);
    return v.root.getChildMeshes().filter((m) => !ui.has(m));
  }

  private applyStealth(v: View, pose: Pose, o: SyncOptions): void {
    const cue = this.hiddenCue && !v.projectile && !pose.ghost && !pose.dead && !pose.contained && !pose.masked ? stealthCue(pose, o.viewer) : null;
    this.syncStealthMark(v, cue);
    const look = stealthLook(pose, o.viewer);
    if (!look.shimmer && !look.outline && !v.stealthed && !v.outlined) return; // the common case: nothing to draw, nothing to undo
    v.stealthed = look.shimmer;
    const meshes = this.bodyMeshes(v);
    // a gentle pulse so the own-stealth shimmer reads as shimmer, not as a flat fade. In 2050 a stealthed unit a detector sees is drawn solid: translucent means hidden.
    const seen = cue === 'detected';
    const pulse = look.shimmer && !seen ? 0.08 * Math.sin(o.nowMs / 180 + pose.id) : 0;
    for (const m of meshes) m.visibility = seen ? 1 : Math.max(0.15, Math.min(1, look.alpha + pulse));
    if (look.outline !== v.outlined) {
      v.outlined = look.outline;
      for (const m of meshes) { m.renderOutline = look.outline; m.outlineColor = DETECTED_OUTLINE; m.outlineWidth = 1.2; }
    } else if (look.outline) {
      for (const m of meshes) if (!m.renderOutline) { m.renderOutline = true; m.outlineColor = DETECTED_OUTLINE; m.outlineWidth = 1.2; } // parts of a skin arrive late
    }
  }

  /** The 2050 game draws the hidden cue over the viewer's own stealth units (`stealthCue`); Zero Hour keeps EA's shimmer alone. */
  hiddenCue = false;

  /** Zero Hour's pip row over a garrisoned building; the 2050 game turns it off and draws its owner badge instead (`garrisonBadge.ts`, objectives O11). */
  garrisonPipRow = true;

  /**
   * The hidden cue (2050): a closed eye over the viewer's own stealth unit while the enemy cannot see it, an amber open eye while a detector does, nothing once it moves or fires.
   * Fixed on screen (`STEALTH_CUE_PX`) and centred above the health bar's place, clear of the Mesh mark. The mark is not under the unit's root, so the stealth opacity, the ghost,
   * offline and hologram looks never reach it; it follows the root each frame and goes when the root does.
   */
  private syncStealthMark(v: View, cue: StealthCue | null): void {
    let mark = this.stealthMarks.get(v);
    const want = cue !== null && v.root.isEnabled();
    if (!want) { mark?.setEnabled(false); return; }
    if (mark === undefined) {
      const m = MeshBuilder.CreatePlane(`stealthMark${v.root.name}`, { size: 1 }, this.scene);
      m.billboardMode = Mesh.BILLBOARDMODE_ALL;
      m.isPickable = false;
      m.renderingGroupId = 2;
      v.root.onDisposeObservable.addOnce(() => { m.dispose(); this.stealthMarks.delete(v); });
      this.stealthMarks.set(v, m);
      mark = m;
    }
    mark.material = this.stealthMarkMaterial(cue);
    const wpp = this.wppCssAt(v);
    const cam = this.scene.activeCamera;
    const up = cam ? cam.getDirection(Vector3.Up()) : Vector3.Up();
    currentWorld(v.root);
    const s = v.root.absoluteScaling;
    const base = v.root.getAbsolutePosition();
    const lift = (STEALTH_CUE_GAP_PX + STEALTH_CUE_PX / 2) * wpp;
    mark.position.set(base.x + up.x * lift, base.y + this.marksY(v) * (s.y || 1) + up.y * lift, base.z + up.z * lift);
    const size = STEALTH_CUE_PX * wpp;
    mark.scaling.set(size, size, 1);
    mark.setEnabled(true);
  }

  private readonly stealthMarks = new Map<View, Mesh>();
  private readonly stealthMarkMats = new Map<StealthCue, StandardMaterial>();

  /** The cue's picture on a dark disc, so it reads on grass, sand and snow: a closed eye in the HUD's ink while hidden, an open eye in the warning amber while detected. */
  private stealthMarkMaterial(cue: StealthCue): StandardMaterial {
    const have = this.stealthMarkMats.get(cue);
    if (have !== undefined) return have;
    const n = 64;
    const t = new DynamicTexture(`stealthMarkTex_${cue}`, { width: n, height: n }, this.scene, true);
    const ctx = t.getContext() as unknown as CanvasRenderingContext2D;
    const ink = cue === 'hidden' ? '#eceae4' : '#e9b24c';
    ctx.clearRect(0, 0, n, n);
    ctx.beginPath();
    ctx.arc(n / 2, n / 2, n / 2 - 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(13, 13, 13, 0.86)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = ink;
    ctx.stroke(); // the rim says the state from afar, where the eye is too small to read
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6;
    ctx.beginPath();
    if (cue === 'hidden') {
      // a closed eye: the lower lid and its lashes
      ctx.moveTo(14, 27);
      ctx.quadraticCurveTo(32, 46, 50, 27);
      for (const [x0, y0, x1, y1] of [[20, 35, 16, 42], [32, 39, 32, 47], [44, 35, 48, 42]] as const) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); }
      ctx.stroke();
    } else {
      // an open eye with its pupil
      ctx.moveTo(12, 32);
      ctx.quadraticCurveTo(32, 12, 52, 32);
      ctx.quadraticCurveTo(32, 52, 12, 32);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(32, 32, 6, 0, Math.PI * 2);
      ctx.fillStyle = ink;
      ctx.fill();
    }
    t.hasAlpha = true;
    t.update(); keepPixels(t);
    const m = new StandardMaterial(`stealthMarkMat_${cue}`, this.scene);
    m.diffuseTexture = t;
    m.useAlphaFromDiffuseTexture = true;
    m.disableLighting = true;
    m.emissiveColor = Color3.White();
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    this.stealthMarkMats.set(cue, m);
    return m;
  }

  /**
   * The silence mark (the Argent Hush's pulse, docs/components/silence.md): a muted speaker on a dark disc with Argent's rim over every silenced object the viewer sees, its own
   * or the enemy's, for as long as the sim says it is silenced (`Pose.silenced`). Same size and place as the hidden cue, one step higher when the unit wears that cue too. Not under
   * the root, as the hidden cue is not, so the stealth opacity, ghost, offline and hologram looks never reach it.
   */
  private syncSilenceMark(v: View, pose: Pose, o: SyncOptions): void {
    let mark = this.silenceMarks.get(v);
    const want = !v.projectile && silenceCue(pose) && v.root.isEnabled();
    if (!want) { mark?.setEnabled(false); return; }
    if (mark === undefined) {
      const m = MeshBuilder.CreatePlane(`silenceMark${v.root.name}`, { size: 1 }, this.scene);
      m.billboardMode = Mesh.BILLBOARDMODE_ALL;
      m.isPickable = false;
      m.renderingGroupId = 2;
      m.material = this.silenceMarkMaterial();
      v.root.onDisposeObservable.addOnce(() => { m.dispose(); this.silenceMarks.delete(v); });
      this.silenceMarks.set(v, m);
      mark = m;
    }
    const wpp = this.wppCssAt(v);
    const cam = this.scene.activeCamera;
    const up = cam ? cam.getDirection(Vector3.Up()) : Vector3.Up();
    currentWorld(v.root);
    const s = v.root.absoluteScaling;
    const base = v.root.getAbsolutePosition();
    const stacked = this.hiddenCue && stealthCue(pose, o.viewer) !== null;
    const lift = (STEALTH_CUE_GAP_PX + SILENCE_CUE_PX / 2 + (stacked ? SILENCE_STACK_PX : 0)) * wpp;
    mark.position.set(base.x + up.x * lift, base.y + this.marksY(v) * (s.y || 1) + up.y * lift, base.z + up.z * lift);
    const size = SILENCE_CUE_PX * wpp;
    mark.scaling.set(size, size, 1);
    mark.setEnabled(true);
  }

  private readonly silenceMarks = new Map<View, Mesh>();
  private silenceMarkMat: StandardMaterial | null = null;

  /** The mark's picture: a dark disc with Argent's rim (the pulse's colour, so cause and effect read as one) around a muted speaker. */
  private silenceMarkMaterial(): StandardMaterial {
    if (this.silenceMarkMat) return this.silenceMarkMat;
    const n = 64;
    const t = new DynamicTexture('silenceMarkTex', { width: n, height: n }, this.scene, true);
    const ctx = t.getContext() as unknown as CanvasRenderingContext2D;
    const ink = '#eceae4';
    ctx.clearRect(0, 0, n, n);
    ctx.beginPath();
    ctx.arc(n / 2, n / 2, n / 2 - 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(13, 13, 13, 0.86)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = SILENCE_RIM;
    ctx.stroke(); // the rim says the state from afar, where the glyph is too small to read
    // the muted speaker everyone already reads: the box and cone in the HUD's ink, a cross in Argent's colour where the sound would be
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.moveTo(12, 25); ctx.lineTo(20, 25); ctx.lineTo(31, 15); ctx.lineTo(31, 49); ctx.lineTo(20, 39); ctx.lineTo(12, 39);
    ctx.closePath();
    ctx.fill();
    ctx.lineCap = 'round';
    ctx.lineWidth = 6;
    ctx.strokeStyle = SILENCE_RIM;
    ctx.beginPath();
    ctx.moveTo(38, 25); ctx.lineTo(51, 39);
    ctx.moveTo(51, 25); ctx.lineTo(38, 39);
    ctx.stroke();
    t.hasAlpha = true;
    t.update(); keepPixels(t);
    const m = new StandardMaterial('silenceMarkMat', this.scene);
    m.diffuseTexture = t;
    m.useAlphaFromDiffuseTexture = true;
    m.disableLighting = true;
    m.emissiveColor = Color3.White();
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    this.silenceMarkMat = m;
    return m;
  }

  /** The ids of the objects wearing the silence mark now (QA and tests). */
  silenceMarksShown(): number[] {
    const out: number[] = [];
    for (const [v, m] of this.silenceMarks) if (m.isEnabled()) out.push(Number(v.root.name.slice(3))); // roots are named obj<id>
    return out.sort((a, b) => a - b);
  }

  /** The views wearing the hidden cue and which one (QA and tests). */
  stealthMarksShown(): Map<number, StealthCue> {
    const out = new Map<number, StealthCue>();
    for (const [v, m] of this.stealthMarks) if (m.isEnabled()) for (const [cue, mat] of this.stealthMarkMats) if (m.material === mat) out.set(Number(v.root.name.slice(3)), cue); // roots are named obj<id>
    return out;
  }

  /**
   * A Fray decoy is a hologram to its owner and allies (`hologramFor`: the template's `fsFake` kind from the ruleset, the viewer's own relation): every mesh of the picture draws with the
   * layer's one hologram material, and takes its own material back the moment the rule stops holding (Make Real replaces the object by the real template). No pass of its own: the same
   * meshes are drawn once, with another material. Nothing here decides what a decoy is; the sim's kind and template do.
   */
  private applyHologram(v: View, pose: Pose, o: SyncOptions): void {
    const want = !v.projectile && hologramFor(this.catalog.get(pose.template)?.kinds, pose.owner, o.isFriend, pose.ghost);
    if (!want) { this.endHologram(v); return; }
    this.holoMat ??= createHologramMaterial(this.scene);
    this.holoMat.setFloat('time', o.nowMs / 1000);
    v.holo ??= new HologramSwap();
    v.holo.on(this.bodyMeshes(v), this.holoMat);
  }

  private endHologram(v: View): void {
    if (v.holo === null) return;
    v.holo.off();
    v.holo = null;
  }

  /**
   * A structure the sim has flagged underpowered is drawn dark (`render/offline.ts`: Zero Hour's `TINT_STATUS_DISABLED` darkening, lights out, and in 2050 a faint flicker). The envelope eases
   * in and out over a second like EA's. Composes with the rest because it only multiplies the final colour: team colour and damage states are in the model, the selection ring, bars and
   * outline are other meshes, a hologram and a ghost take it off. A stand-in box scales its own diffuse colour (set just above every frame, so nothing needs undoing).
   */
  private applyOffline(v: View, pose: Pose, o: SyncOptions, unfinished: boolean): void {
    const powered = this.catalog.get(pose.template)?.kinds.includes('powered') === true;
    const want = offlineWanted(pose, unfinished, v.holo !== null && v.holo.size > 0, v.projectile);
    if (pose.ghost || pose.dead) v.offLevel = 0; // a fogged memory and a wreck are never mid-fade
    else v.offLevel = offlineLevelStep(v.offLevel, want, o.dt);
    const held = this.powerDress?.lights(pose) ?? null; // a Blackout puts the lights out when its dark arrives, not when the flag flips; the plants go out too
    if (held !== null && !v.projectile) v.offLevel = held;
    const tint = v.skinOf !== null ? this.skins.get(v.skinOf)?.tint : undefined; // a binding's colour multiplier, per mesh (render/offline.ts)
    // listing the body's meshes walks the whole unit: only for a tint, a dark unit, or the twice-a-second preparation of a powered one
    const needed = tint !== undefined || v.offLevel > 0 || (powered && o.nowMs - v.offPrepAt > 500);
    const meshes = v.skin !== null && needed ? this.bodyMeshes(v) : null;
    if (meshes !== null && (powered || v.offLevel > 0)) {
      v.offSwap ??= new OfflineSwap();
      // the plugin goes on while the object is still powered, so the shader is compiled with the model and the blackout does not stall a frame; a part that arrives late is caught here
      if (o.nowMs - v.offPrepAt > 500 || v.offLevel > 0) { v.offSwap.prepare(meshes); v.offPrepAt = o.nowMs; }
    }
    if (tint && meshes !== null) tintMeshes(meshes, tint);
    if (v.offLevel <= 0) { v.offSwap?.clear(); return; }
    const f = offlineFactors(v.offLevel, o.nowMs, pose.id * 2.399963, this.offlineFlicker);
    if (meshes !== null) { v.offSwap ??= new OfflineSwap(); v.offSwap.apply(meshes, f); }
    else if (v.mat !== null && !v.sharedMat) v.mat.diffuseColor.scaleInPlace(f.body);
  }

  /** What a 2050 power that touches a whole army or base puts on this object (render/fx/powerLayer.ts). Not on a hologram: its material is shared by all of them. */
  private applyPower(v: View, pose: Pose, o: SyncOptions): void {
    const dress = this.powerDress;
    if (dress === null) return;
    const swap = (v.power ??= new PowerSkinSwap());
    if (v.projectile || v.skin === null || (v.holo !== null && v.holo.size > 0) || !dress.skin(pose, swap.worn)) { swap.off(); return; }
    const w = swap.worn; const at = v.root.position;
    w.x = at.x; w.y = at.y; w.z = at.z; w.yaw = pose.yaw;
    swap.wear(() => this.bodyMeshes(v), o.nowMs);
  }

  /** The 2050 powers' looks, or null (Zero Hour, and before the rules are read). */
  powerDress: PowerDress | null = null;

  /** The 2050 look adds a faint flicker to the dark (Zero Hour's does not flicker). */
  offlineFlicker = false;

  /** How many views carry the offline look right now (QA and tests). */
  offlineViews(): number { let n = 0; for (const v of this.views.values()) if (v.offLevel > 0) n++; return n; }

  /** How many views wear the hologram right now (QA and tests). */
  hologramViews(): number { let n = 0; for (const v of this.views.values()) if (v.holo !== null && v.holo.size > 0) n++; return n; }

  /** The shared hologram material, once one has been drawn (QA and tests). */
  hologramMaterial(): ShaderMaterial | null { return this.holoMat; }

  /** A selected aircraft's load as a row of pips under its health bar, full and empty, sized in screen pixels so it reads fully zoomed out. */
  private syncAmmoPips(v: View, pose: Pose, o: SyncOptions): void {
    const load = pose.ghost || pose.dead || pose.owner !== o.viewer || !o.selected.has(pose.id) ? undefined : o.ammo?.(pose.id);
    const pips = load === undefined ? null : ammoPips(load);
    const key = pips === null || pips.count === 0 ? '' : `${pips.filled}/${pips.count}`;
    if (key !== v.ammoKey) {
      v.ammoKey = key;
      for (const m of v.ammo) m.dispose();
      v.ammo = [];
      if (pips !== null && key !== '') {
        // built one screen pixel to the unit and scaled by the world units a pixel covers, every frame
        const step = AMMO_PIP_PX + AMMO_GAP_PX;
        const x0 = -((pips.count - 1) * step) / 2;
        const row = (from: number, to: number, hex: string): void => {
          if (to <= from) return;
          const parts = Array.from({ length: to - from }, (_, i) => {
            const q = MeshBuilder.CreatePlane(`ammo${pose.id}_${from + i}`, { width: AMMO_PIP_PX, height: AMMO_PIP_PX }, this.scene);
            q.position.x = x0 + (from + i) * step;
            return q;
          });
          const m = Mesh.MergeMeshes(parts, true, true) ?? parts[0]!;
          m.name = `ammo${from === 0 && pips.filled > 0 ? 'Full' : 'Empty'}${pose.id}`;
          m.parent = v.root;
          m.billboardMode = Mesh.BILLBOARDMODE_ALL;
          m.isPickable = false;
          m.material = this.pipMat(hex);
          m.renderingGroupId = 2;
          v.ammo.push(m);
        };
        row(0, pips.filled, AMMO_FULL);
        row(pips.filled, pips.count, AMMO_EMPTY);
      }
    }
    if (v.ammo.length === 0) return;
    const wpp = this.wppCssAt(v);
    const drop = pose.heat === undefined ? AMMO_DROP_PX : AMMO_DROP_PX + HEAT_BAR_DROP_PX;
    for (const m of v.ammo) {
      m.scaling.setAll(wpp);
      m.position.y = this.marksY(v) - drop * wpp;
    }
  }

  private syncPips(v: View, pose: Pose, o: SyncOptions): void {
    const cap = this.catalog.get(pose.template)?.garrisonMax ?? 0;
    const pips = !this.garrisonPipRow || pose.ghost || pose.dead ? null : garrisonPips(pose.garrison, cap, o.garrisonOwner?.(pose.id));
    const key = pips === null ? '' : `${pips.filled}/${pips.capacity}/${pips.colorOf ?? pose.owner}`;
    if (key === v.pipKey) return;
    v.pipKey = key;
    for (const m of v.pips) m.dispose();
    v.pips = [];
    if (pips === null) return;
    const color = this.pipMat(this.colorOf(pips.colorOf ?? pose.owner));
    const step = 7;
    const x0 = -((pips.capacity - 1) * step) / 2;
    for (let i = 0; i < pips.capacity; i++) {
      const d = MeshBuilder.CreateDisc(`pip${pose.id}_${i}`, { radius: 2.6, tessellation: 12 }, this.scene);
      d.parent = v.root;
      d.billboardMode = Mesh.BILLBOARDMODE_ALL;
      d.isPickable = false;
      d.material = i < pips.filled ? color : this.pipMat('#454a45');
      d.renderingGroupId = 2;
      d.position.set(x0 + i * step, v.height + 30, 0);
      v.pips.push(d);
    }
  }

  private readonly pipMats = new Map<string, StandardMaterial>();
  private pipMat(hex: string): StandardMaterial {
    let m = this.pipMats.get(hex);
    if (m === undefined) {
      m = new StandardMaterial(`pip${hex}`, this.scene);
      m.disableLighting = true;
      m.diffuseColor = Color3.Black();
      m.emissiveColor = Color3.FromHexString(hex);
      this.pipMats.set(hex, m);
    }
    return m;
  }

  private tintGhost(v: View, on: boolean): void {
    for (const m of v.root.getChildMeshes()) {
      if (m === v.ring || m === v.flash || m === v.chevrons || m === v.vetMark || m === v.bars?.bar || m === v.bars?.fill || m === v.heatBars?.bar || m === v.heatBars?.fill || m === v.meshMark || v.pips.includes(m as Mesh) || v.ammo.includes(m as Mesh) || (v.site?.meshes.includes(m as Mesh) ?? false)) continue;
      m.renderOverlay = on;
      m.overlayColor = GHOST_GREY;
      m.overlayAlpha = 0.5;
    }
  }
}
