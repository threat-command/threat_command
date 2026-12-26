// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1): the barrel of `@threat-command/client/fx`.
// Filled by WP-A.
export type { CapEntry } from './cap';
export { PRIORITY_COUNT, PriorityQueues, evictOver, priorityIndex } from './cap';
export { createFxDispatcher } from './dispatch';
export type { FxDispatchFrame, FxDispatchOptions, FxDispatcher } from './dispatch';
export { emitPosition } from './emission';
export {
  BOLT, CONTAGION_GROUND, CONTAGION_HOLD, CONTAGION_WAVE, ContagionWeb, SQUARE, STREAK, StrikeTracker, bodySize, contagionLook,
  SCRAP_FUSE, SCRAP_LIFE, SCRAP_RADIUS, SCRAP_WEAPON, scrapLook, wreckFuse,
  TURN_HOLD, TURN_RADIUS, TURN_REACH, turncoatLook,
  LOCUST_BURST, LOCUST_GNAT, LOCUST_GUN, locustLook,
  COOLANT_FRONT, HEAT_HOLD, HEAT_RADIUS, STOKE_FRONT, coolantLook, stokeLook,
  BOLTON_RADIUS, BOLTON_TICKS, WELD_HOLD, boltOnLook, weldWatch,
  FIREBREAK, FIREBREAK_HALF, FIREBREAK_TICKS, FLAME, firebreakLook,
  DROP_FALL, DROP_LIFE, RELAY, RELAY_RADIUS, STAKE, STAKE_RADIUS, STAKE_TICKS, dropLook, stakeLook,
} from './strikeLook';
export type { ContagionLink, Outbreaks, Rgb3, StrikePatchKind, StrikeSink, StrikeView } from './strikeLook';
export { ARC_TICKS, BORE_CHEVRON, BURST_TICKS, DIE_TICKS, DOME_HEIGHT, FIELD_LOOK_KINDS, FIELD_SPRITE_LAYERS, FieldTracker, IGNITE_TICKS, INFECT_HOLD, LANE_EDGE, LANE_PAD, LAST_STRENGTH, PATCH_LIFT, PATCH_REACH, PATCH_STEP, POWER_LOOK_KINDS, boreChevronPhase, burstSprites, fieldEnvelope, fieldPatch, fieldSpriteBuckets, lanePatch, parseFieldLooks } from './fieldLook';
export type { BoreBurst, BoreLine, ContagionArc, FieldEnvelope, FieldLookKind, FieldLookRow, FieldLooks, FieldPatch, FieldSink, FieldSpriteLayer, FieldSyncOptions, Infection, LiveField } from './fieldLook';
export { createFxPlayer, playFxList } from './fxList';
export type { FxPlayAt, FxPlayer } from './fxList';
export { MAX_KEYFRAMES, alphaAt, alphaRate, colorAt, colorRate } from './keyframes';
export { IDENTITY, createFxManager, mulMat, rotX, rotY, rotZ } from './manager';
export type { FxManager, FxManagerOptions } from './manager';
export { LINK_MAX, LINK_REACH, MARK, MARK_FLOATS, MARK_MAX, MarkBuffer, PowerMarks, nightFront } from './powerMarks';
export type { MarkContext } from './powerMarks';
export { CASH_TICKS, FACTION_LIGHT, HACK_SIGNS, HACK_STYLES, MUSTER_TICKS, NIGHT_DIM, NIGHT_MARGIN, NIGHT_MAX, PLANTS_MAX, PLANT_STEP, PowerRuns, RECALL_TICKS, SKIN, SWEEP_TICKS, TICKS, buffStrength, leanPulse, nightPlan, noSkin, outageLevel, powerBook, powerShown, seedOf, sirenAngle, strikeAt } from './powerLook';
export type { HackStyle, NightPlan, PowerBook, PowerEvent, PowerKind, PowerPose, PowerRun, PowerRunRow, PowerSkin, PowerSpec, PowerWorld, RecallJump } from './powerLook';
export { createFxRng, fxSeed } from './rng';
export type { FxRng } from './rng';
export { ARRIVE_TICKS, DISSOLVE_TICKS, DIVE_SHARE, SPARK_SHARE, SWARM_IN, SWARM_MIN, SWARM_MOTES, SWARM_MOTION, SWARM_OUT, SWARM_REACH, SWARM_SLOTS, SwarmBites, biteSize, swarmBudget, swarmSeeds } from './swarmLook';
export { PARTICLE_STRIDE, STREAK_STRIDE } from './types';
export type { FxContext, FxDocs, FxStats, LightPulse, LightPulseSink, Mat3, ParticleBucket, ParticleView, SpawnOptions, StreakDraw, TracerDraw } from './types';
export { emitVelocity } from './velocity';
