// Subpath entry `@threat-command/packs/sim`: the sim-facing types and validators, and nothing that touches fetch, the DOM
// or the pack readers. `@threat-command/sim` imports only from here (plan 5.11).
// Relative imports carry the .ts extension so Node can load this entry directly (type stripping), which the
// phase 0 done condition does; every other import is `import type` and erased.

export * from './simConditions.ts';
export * from './simComponents.ts';
export * from './simComponentsV2.ts';
export * from './simComponentsV3.ts';
export * from './simComponentsV4.ts';
export * from './simComponentsV5.ts';
export * from './simComponentsEngine.ts';
export * from './simComponentsM3b.ts';
export * from './simComponents2050.ts';
export * from './simAliases.ts';
export * from './simMap.ts';
export * from './simScenario.ts';
export * from './simRoster.ts';
// Campaign (docs/formats/mission.md): the gen.mission/0 types and `compileMission`; the sim takes `CompiledMission` and nothing else.
export * from './mission.ts';
export { MIN_OBJECT_SCALE, MAX_OBJECT_SCALE } from './mapDecor.ts';

// Milestone 7: the tuning overlay (gen.overlay/1). The sim applies and classifies overlays; the format and the applier are the packs'.
export * from './overlay.ts';
export * from './overlayPath.ts';
export * from './overlayTargets.ts';
export * from './validateOverlay.ts';
export * from './applyOverlay.ts';
export * from './migrateOverlay.ts';
