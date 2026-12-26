// The `.scb` script file reader (Milestone 6, WP-C): chunks `PlayerScriptsList`, `ScriptsPlayers` and `ScriptTeams`, every parameter kind.
// Browser-safe: no fs, no Buffer. The test-only writer lives in `./builder` and is not exported from here.
export { parseMapScriptLists, parseScb } from './read';
export { SCB_COMPARISONS, SCB_PARAM_TYPES } from './types';
export type {
  ScbCall, ScbChunkInfo, ScbFile, ScbGroup, ScbParam, ScbParamTypeName, ScbScript, ScbScriptList,
} from './types';
