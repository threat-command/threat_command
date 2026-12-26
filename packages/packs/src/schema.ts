// @threat-command/packs schema: the boundary between importer (writes packs) and viewer/engine (read packs).
// Contract frozen in Phase 0; see docs/plans/milestone-1.md section 4.3.

export interface PackManifestV0 { schema: 'gen.pack/0'; id: string; kind: 'ruleset' | 'skin' | 'overlay' | 'unit' | 'maps'; version: string; dependencies: { id: string; version: string }[]; generator: { name: string; version: string } }
/** zh-rules/units.json */
export interface UnitsFileV0 { schema: 'gen.units/0'; factions: FactionV0[]; units: UnitV0[] }
export interface FactionV0 { id: string /* 'zh.FactionAmericaLaserGeneral' */; label: string | null; faction: string /* 'usa' */; isBase: boolean; playable: boolean }
export interface UnitV0 { id: string /* 'zh.AmericaTankCrusader' */; label: string | null; faction: string; general: string /* FactionV0.id */; category: string /* 'vehicle' … */; kinds: string[]; variations: string[] }
export interface SkinBindingsV0 { schema: 'gen.skin-bindings/0'; bindings: Record<string /* ruleset id */, { visualStates: string /* pack path */ }> }
export type AnimationModeV0 = 'manual' | 'loop' | 'once' | 'pingPong' | 'loopBackwards' | 'onceBackwards';
export interface AnimRefV0 { asset: string | null; clip: string; idle: boolean; distanceCovered: number }
export interface TurretV0 { slot: 'main' | 'alt'; yawNode: string | null; pitchNode: string | null; artYawDeg: number; artPitchDeg: number }
export interface VisualStateV0 {
  conditions: string[][];             // OR of AND-sets, engine condition names ('reallyDamaged'); [[]] = default/none
  model: string | null;               // pack path, e.g. 'models/avleopard.glb'; null = no model
  animations: AnimRefV0[]; animationMode: AnimationModeV0; animationFlags: string[]; speedRange: [number, number];
  hiddenNodes: string[];              // final hidden sub-object node names for this state (sorted)
  transitionKey: string | null; finishKey: string | null; turrets: TurretV0[];
}
export interface VisualTransitionV0 extends Omit<VisualStateV0, 'conditions' | 'transitionKey' | 'finishKey'> { fromKey: string; toKey: string }
export interface VisualPartV0 {
  key: string;                        // source module tag, opaque
  renderer: 'model' | 'tree' | 'none' | 'unsupported'; note?: string;
  attachTo: { part: string; bone: string } | null; teamColor: boolean;
  ignoreConditions: string[]; defaultState: number; states: VisualStateV0[]; transitions: VisualTransitionV0[];
}
export interface VisualStatesV0 { schema: 'gen.visual-states/0'; id: string; parts: VisualPartV0[]; warnings: string[] }
export interface ImportReportV0 {
  schema: 'gen.import-report/0'; generator: { name: string; version: string }; profile: string;
  archives: { file: string; dir: string; entries: number }[]; excluded: { file: string; reason: string }[];
  totals: Record<string, number>;     // e.g. modelFiles, modelFailed, animFiles, texturesMissing …
  files: { path: string; archive: string; kind: 'model' | 'animation' | 'hierarchy' | 'texture' | 'emitter' | 'box' | 'other'; status: 'ok' | 'partial' | 'failed' | 'skipped'; outputs: string[]; diagnostics: { severity: string; code: string; message: string }[] }[];
  objects: { id: string; status: 'ok' | 'partial' | 'failed'; diagnostics: { severity: string; code: string; message: string }[] }[];
}
export interface PackSource { read(path: string): Promise<Uint8Array>; has(path: string): Promise<boolean> }

// ── Look milestone: gen.visual-states/1 (docs/formats/visual-states-v1.md; plan docs/plans/milestone-look.md 5.5) ──────────────────────────────────────
// Everything in v0 plus the fields the look pass reads: particle bones, weapon bones, the finish rule, procedural motion, recoil, track marks and the object's shadow.
// `upgradeVisualStatesV0` (validateVisualStatesV1.ts) fills the defaults; a re-import by WP-B fills the real values. Owner of the importer side: WP-B.

/** The renderers of v0 plus the special draws WP-B builds. `unsupported` stays only in documents upgraded from v0 (a re-import replaces it). */
export type VisualRendererV1 = 'model' | 'tree' | 'none' | 'laser' | 'stream' | 'tracer' | 'rope' | 'debris' | 'unsupported';
export type WeaponSlotNameV1 = 'primary' | 'secondary' | 'tertiary';
export type TireRoleV1 =
  | 'frontLeft' | 'frontRight' | 'rearLeft' | 'rearRight' | 'midFrontLeft' | 'midFrontRight' | 'midRearLeft' | 'midRearRight' | 'midMidLeft' | 'midMidRight';
export type ShadowTypeV1 = 'none' | 'volume' | 'decal' | 'alphaDecal' | 'additiveDecal' | 'dynamicDecal' | 'projection';

/** `ParticleSysBone = Bone System`: a particle system attached to a bone while the state holds. */
export interface StateParticleV1 { bone: string; system: string }
/** `WeaponFireFXBone`, `WeaponLaunchBone`, `WeaponMuzzleFlash`, `WeaponRecoilBone`, `WeaponHideShowBone` of one weapon slot: bone (prefix) names, null when the state sets none. */
export interface FireBonesV1 { slot: WeaponSlotNameV1; fxBone: string | null; launchBone: string | null; muzzleFlash: string | null; recoilBone: string | null; hideShowBone: string | null }
export interface VisualStateV1 extends VisualStateV0 {
  particles: StateParticleV1[];
  fireBones: FireBonesV1[];
  /** `WaitForStateToFinishIfPossible`: a state with a `finishKey` runs its animation to the end before the next state shows. */
  waitForFinish: boolean;
}
export interface VisualTransitionV1 extends VisualTransitionV0 {
  particles: StateParticleV1[];
  fireBones: FireBonesV1[];
}

export interface TankMotionV1 {
  /** `TreadAnimationRate` (UV per second at full speed), `TreadDriveSpeedFraction`, `TreadPivotSpeedFraction`. */
  treadRate: number; treadDriveFraction: number; treadPivotFraction: number;
  /** `TreadDebrisLeft`, `TreadDebrisRight`: particle system ids. */
  treadDebrisLeft: string | null; treadDebrisRight: string | null;
}
export interface TruckMotionV1 {
  tires: { bone: string; role: TireRoleV1 }[];
  /** `TireRotationMultiplier`, `PowerslideRotationAddition`, `RotationDamping`. */
  rotationMultiplier: number; powerslideRotationAddition: number; rotationDamping: number;
  /** `Dust`, `DirtSpray`, `PowerslideSpray`: particle system ids. */
  dust: string | null; dirtSpray: string | null; powerslide: string | null;
  /** `CabBone` and `CabRotationMultiplier`; `TrailerBone` and `TrailerRotationMultiplier`. */
  cab: { bone: string; factor: number } | null; trailer: { bone: string; factor: number } | null;
}
/** Procedural motion of a draw module. `overlord` marks the `W3DOverlord{Tank,Truck}Draw` variants, whose inner draw is the dependency part. */
export type ProceduralV1 =
  | ({ kind: 'tank'; overlord: boolean } & TankMotionV1)
  | ({ kind: 'truck'; overlord: boolean } & TruckMotionV1)
  | ({ kind: 'tankTruck'; overlord: boolean; tank: TankMotionV1; truck: TruckMotionV1 })
  | { kind: 'supply'; bonePrefix: string }
  | { kind: 'policeCar' };

/** `InitialRecoilSpeed`, `MaxRecoilDistance`, `RecoilDamping`, `RecoilSettleSpeed`. */
export interface RecoilV1 { initialSpeed: number; maxDistance: number; damping: number; settleSpeed: number }
/** `TrackMarks = <texture>`: the tread mark texture file name as written (a skin texture path in `asset`, null when the install lacks it). */
export interface TrackMarksV1 { texture: string; asset: string | null }
/** `Shadow`, `ShadowSizeX/Y`, `ShadowOffsetX/Y`, `ShadowTexture` of the object. */
export interface ObjectShadowV1 { type: ShadowTypeV1; size: [number, number]; offset: [number, number]; texture: string | null }

export interface VisualPartV1 {
  key: string;
  renderer: VisualRendererV1; note?: string;
  attachTo: { part: string; bone: string } | null; teamColor: boolean;
  ignoreConditions: string[]; defaultState: number; states: VisualStateV1[]; transitions: VisualTransitionV1[];
  procedural: ProceduralV1 | null;
  recoil: RecoilV1 | null;
  trackMarks: TrackMarksV1 | null;
}
export interface VisualStatesV1 { schema: 'gen.visual-states/1'; id: string; parts: VisualPartV1[]; shadow: ObjectShadowV1; warnings: string[] }
