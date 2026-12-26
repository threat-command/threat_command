// @threat-command/mapkit/editor: the map editor's model (docs/plans/maps-2050.md MK-7). No DOM, no Babylon, no game names.
export * from './types';
export { MapDoc, Stroke, applyEdits, autosavePayload } from './doc';
export type { ChangeListener, DocOptions, HistoryEntry } from './doc';
export { ALL_OPS, STROKE_OPS, isStrokeOp, runCommand } from './commands';
export type { CommandResult, StrokeCommand, StrokeOp } from './commands';
export { Recorder, TILE, applyPatch, changesOf } from './patch';
export type { Patch } from './patch';
export { brushWeight, insideBrush, noiseAt, slopeAt } from './brush';
export { floodOutline } from './flood';
export { extentOf, nextUid, nextUidIn, rand01 } from './entities';
export { Selection, pick, pickAll, pickInRect, refKey } from './selection';
export type { EntityKind, EntityRef, Hit, PickOptions } from './selection';
export { ALL_TOOLS, TOOL_GROUPS, createTool, defaultToolOptions, riverPolygon } from './tools';
export type { Tool, ToolEnv, ToolId, ToolOptions, ToolPreview } from './tools';
export { analysisHostFromKit } from './host';
export type { EngineKit } from './host';
export { CELL_CLIFF, CELL_FORCED_BLOCK, CELL_FORCED_OPEN, CELL_OPEN, cellClasses, cellData, cellDataRegion, heightBytes, heightBytesRegion } from './terrain';
export type { SampleBox } from './terrain';
