/** All members lowercase. */
export interface IniSyntax {
  /** First tokens the engine accepts at the top level (`INI.cpp: theTypeTable`). Others still open a block, with a warning. */
  readonly topLevelTypes: ReadonlySet<string>;
  /** Inside a block, a line whose first token is one of these opens a nested block (`Draw = W3DModelDraw Tag`). */
  readonly openersWithArgs: ReadonlySet<string>;
  /** Inside a block, a line with a single token opens a nested block (`WeaponSet`, `DefaultConditionState`)
   *  unless its lowercase token is in this set, which makes it a value-less field instead. */
  readonly singleTokenFields: ReadonlySet<string>;
}

const set = (...names: string[]): ReadonlySet<string> => new Set(names.map((n) => n.toLowerCase()));

/**
 * Nesting rule that reproduces the engine's schema-driven parser on stock Object, Default/Object,
 * PlayerTemplate, Weapon, Locomotor, Armor and Upgrade INI with zero imbalance (plan section 3.3).
 */
export const ZERO_HOUR_INI_SYNTAX: IniSyntax = {
  topLevelTypes: set(
    'AIData', 'Animation', 'Armor', 'AudioEvent', 'AudioSettings', 'Bridge', 'Campaign', 'ChallengeGenerals',
    'CommandButton', 'CommandMap', 'CommandSet', 'ControlBarScheme', 'ControlBarResizer', 'CrateData', 'Credits',
    'WindowTransition', 'DamageFX', 'DialogEvent', 'DrawGroupInfo', 'EvaEvent', 'FXList', 'GameData', 'InGameUI',
    'Locomotor', 'Language', 'MapCache', 'MapData', 'MappedImage', 'MiscAudio', 'Mouse', 'MouseCursor',
    'MultiplayerColor', 'MultiplayerStartingMoneyChoice', 'OnlineChatColors', 'MultiplayerSettings', 'MusicTrack',
    'Object', 'ObjectCreationList', 'ObjectReskin', 'ParticleSystem', 'PlayerTemplate', 'Road', 'Science', 'Rank',
    'SpecialPower', 'ShellMenuScheme', 'Terrain', 'Upgrade', 'Video', 'WaterSet', 'WaterTransparency', 'Weather',
    'Weapon', 'WebpageURL', 'HeaderTemplate', 'StaticGameLOD', 'DynamicGameLOD', 'LODPreset', 'BenchProfile',
    'ReallyLowMHz', 'ScriptAction', 'ScriptCondition',
  ),
  // `ReplaceModule <tag>` wraps the replacement module block and has its own End (ThingTemplate::parseReplaceModule).
  openersWithArgs: set('Draw', 'Behavior', 'Body', 'ClientUpdate', 'ConditionState', 'TransitionState', 'ReplaceModule'),
  // Every single-token line in the supported files is a block opener, so there are no exceptions.
  singleTokenFields: set(),
};
