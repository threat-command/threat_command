// Barrel. schema.ts is types-only, so the re-export is erased at runtime.
export type * from './schema';
export type * from './rules';
export { DOCTRINE_FEATURES_V6 } from './rules';
export type * from './maps';
export type * from './mapSrc';
export * from './mapDecals';
export * from './mapDecor';
export * from './mapSeason';
export * from './seasonFlat';
export { validateMapSrc, polygonSelfIntersects } from './validateMapSrc';
export type * from './ui';
export type * from './audio';
// Look milestone: the FX, UI layout, music, environment and detail-level documents
export type * from './fx';
export type * from './uiLayout';
export type * from './music';
export type * from './environment';
export type * from './lod';
export * from './validate';
export * from './validateRules';
export * from './packSource';
export * from './json';
export * from './validateMaps';
export * from './mapSrcSchema';
export * from './validateUi';
export * from './validateAudio';
export * from './validateFx';
export * from './validateUiLayout';
export * from './validateMusic';
export * from './validateEnvironment';
export * from './validateVisualStatesV1';
export * from './cellCodec';
// Milestone 7: the tuning overlay (gen.overlay/1)
export * from './overlay';
export * from './overlayPath';
export * from './overlayTargets';
export * from './validateOverlay';
export * from './applyOverlay';
export * from './simAliases';
export * from './migrateOverlay';
export * from './contentIndex';
export * from './validatePlans';
// Campaign: gen.mission/0 (docs/formats/mission.md)
export * from './mission';
export * from './missionValidate';
