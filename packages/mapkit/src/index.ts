// @threat-command/mapkit: the map source format, compiler, analyser and generator of docs/plans/maps-2050.md. Browser-safe (no DOM use, no Node APIs); the CLI is in ../cli.
// Inside the `noZeroHourLiterals` rule: no Zero Hour names appear here (tests/noZeroHour.test.ts).
export { canonicalJson, sortedJson } from './json/canonical';
export { sha256Hex } from './hash';
export { SRC_FILES, NO_PAINT, PASS_DERIVE, PASS_BLOCK, PASS_OPEN, HEIGHT_UNIT, cloneFolder, decodeFolder, encodeFolder, sourceDims } from './source/folder';
export type { MapSrcFolder } from './source/folder';
export { compile, compileCore, cliffBits, roadSegments, heightByte, logicHashOf, sourceHashOf, slugOf, CLIFF_SLOPE_LIMIT, DEFAULT_ROAD_WIDTH } from './compile';
export type { CompileOptions, CompiledMap } from './compile';
export { deriveAi, nearestClear, circlePolygon, routeLane, labelOf, PATH_SPACING } from './compile/ai';
export type { DerivedAi } from './compile/ai';
export { LEGAL_MASKS, layersOf, deriveCells, flipOf } from './compile/paint';
export type { PaintStats } from './compile/paint';
export * from './analyze';
export { renderPreview, renderPreviewPixels, typeColour, PREVIEW_SIZE } from './preview';
export type { PreviewOptions } from './preview';
export * from './share';
export { diffFolders, diffImagePng } from './diff';
export type { MapDiff, RasterDiff } from './diff';
export * from './generate';
export * from './editor';
