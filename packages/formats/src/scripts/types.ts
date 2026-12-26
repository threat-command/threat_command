// Raw `.scb` script file types (Milestone 6 plan sections 3.2 and 7.3). EA names are allowed here: this is the raw reader.
// `SkirmishScripts.scb` is a DataChunk file like a `.map` (CkMp name table, then chunks) holding the scripts and teams of every skirmish player.
import type { RawDict } from '../map/types';

/** `Parameter::ParameterType` (Scripts.h), in enum order; the stored type is an index into this list. */
export const SCB_PARAM_TYPES = [
  'INT', 'REAL', 'SCRIPT', 'TEAM', 'COUNTER', 'FLAG', 'COMPARISON', 'WAYPOINT', 'BOOLEAN', 'TRIGGER_AREA', 'TEXT_STRING', 'SIDE', 'SOUND',
  'SCRIPT_SUBROUTINE', 'UNIT', 'OBJECT_TYPE', 'COORD3D', 'ANGLE', 'TEAM_STATE', 'RELATION', 'AI_MOOD', 'DIALOG', 'MUSIC', 'MOVIE', 'WAYPOINT_PATH',
  'LOCALIZED_TEXT', 'BRIDGE', 'KIND_OF_PARAM', 'ATTACK_PRIORITY_SET', 'RADAR_EVENT_TYPE', 'SPECIAL_POWER', 'SCIENCE', 'UPGRADE', 'COMMANDBUTTON_ABILITY',
  'BOUNDARY', 'BUILDABLE', 'SURFACES_ALLOWED', 'SHAKE_INTENSITY', 'COMMAND_BUTTON', 'FONT_NAME', 'OBJECT_STATUS', 'COMMANDBUTTON_ALL_ABILITIES',
  'SKIRMISH_WAYPOINT_PATH', 'COLOR', 'EMOTICON', 'OBJECT_PANEL_FLAG', 'FACTION_NAME', 'OBJECT_TYPE_LIST', 'REVEALNAME', 'SCIENCE_AVAILABILITY',
  'LEFT_OR_RIGHT', 'PERCENT',
] as const;
export type ScbParamTypeName = (typeof SCB_PARAM_TYPES)[number];

/** `Parameter` comparison values (Scripts.h:783): the integer of a `COMPARISON` parameter, in order. */
export const SCB_COMPARISONS = ['lt', 'le', 'eq', 'ge', 'gt', 'ne'] as const;

/**
 * One condition or action parameter. A `COORD3D` carries `coord` (and zero int/real/string); every other type carries the three stored values
 * (EA writes all three whatever the type; which one means something depends on the type).
 */
export interface ScbParam {
  /** The stored type id (index into `SCB_PARAM_TYPES`). */
  type: number;
  /** `SCB_PARAM_TYPES[type]`, or `#<type>` for an id this reader does not know. */
  typeName: string;
  int: number;
  real: number;
  string: string;
  coord: [number, number, number] | null;
}

/** A condition or action as stored: the enum id of the writer's build and the internal name (`FLAG`, `SKIRMISH_BUILD_BUILDING` ...) from the name key. */
export interface ScbCall {
  /** `ConditionType` / `ScriptActionType` id as stored; unstable between EA builds, so consumers key on `kind`. */
  typeId: number;
  /** The internal name from the chunk's name key (versions: condition 4, action 2). `#<typeId>` for older chunks, which carry no name. */
  kind: string;
  params: ScbParam[];
}

export interface ScbScript {
  name: string;
  comment: string;
  conditionComment: string;
  actionComment: string;
  active: boolean;
  oneShot: boolean;
  easy: boolean;
  normal: boolean;
  hard: boolean;
  subroutine: boolean;
  /** `DelayEvaluation` in seconds; 0 before script chunk version 2. */
  delaySeconds: number;
  /** An OR of ANDs: one array per `OrCondition` chunk, in file order. */
  conditions: ScbCall[][];
  /** The "then" actions (`ScriptAction` chunks) and the "otherwise" actions (`ScriptActionFalse` chunks), in file order. */
  actions: ScbCall[];
  actionsFalse: ScbCall[];
}

export interface ScbGroup {
  name: string;
  active: boolean;
  /** False before group chunk version 2. */
  subroutine: boolean;
  scripts: ScbScript[];
}

/** One player's list: scripts that sit outside any group, then groups, as `WriteScriptListDataChunk` writes them. */
export interface ScbScriptList {
  scripts: ScbScript[];
  groups: ScbGroup[];
}

export interface ScbChunkInfo { name: string; version: number; size: number }

export interface ScbFile {
  /** `ScriptsPlayers`: the player name of each list, parallel to `lists` (`SkirmishAmerica` ...). */
  playerNames: string[];
  /** `PlayerScriptsList`: one list per name. */
  lists: ScbScriptList[];
  /** `ScriptTeams`: one dict per team template (keys `teamName`, `teamOwner`, `teamUnitType1` ...), file order. */
  teams: RawDict[];
  /** Top-level chunks in file order (the ones this reader does not decode have only their header). */
  chunks: ScbChunkInfo[];
}
