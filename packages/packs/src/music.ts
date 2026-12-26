// `zh-skin/audio/music.json` (gen.music/0; Look milestone, docs/formats/music.md, plan docs/plans/milestone-look.md 5.8). Types only; the validator is in validateMusic.ts.
// Owner of the importer side: WP-C (`packages/importer/src/skin/audio/music.ts`). Reader: `packages/client/src/audio/musicDirector.ts`.
// Music files are referenced in the install and played as they are (decision L-D9); `file` is an install-relative path, not a pack path.
// The skirmish and shell music scripts are compiled to programs the client's music director evaluates once per logic tick. The sim never reads audio state.

export interface MusicTrackV0 {
  /** The `MusicTrack` name as written (`Game_USA_01`); lookups are case-insensitive. */
  id: string;
  /** Install-relative path of the file, as the install lists it (`Data/Audio/Tracks/usa_01.mp3`); null for a track with no file (`Silence`). */
  file: string | null;
  /** `Volume` in percent as written; 100 when the INI gives none. */
  volume: number;
  /** True when the install does not have the file (the three dev leftovers); the director skips such a track. */
  missing: boolean;
}

export type MusicComparisonV0 = 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne';
/** The conditions of the 9 script kinds (3.4 of the plan) that music scripts use, plus the shell's events. */
export type MusicConditionV0 =
  | { kind: 'counter'; counter: string; comparison: MusicComparisonV0; value: number }
  | { kind: 'timerExpired'; timer: string }
  | { kind: 'trackHasCompleted'; track: string }
  | { kind: 'playerLostObjectType'; objectType: string }
  | { kind: 'playerHasObjectComparison'; comparison: MusicComparisonV0; count: number; objectType: string }
  | { kind: 'skirmishPlayerFaction'; faction: string }
  /** A shell event (`ShellSkirmishOpened`), raised by the shell through `UiHost.shellEvent`. */
  | { kind: 'event'; name: string };
export type MusicActionV0 =
  | { kind: 'setTrack'; track: string; fadeOut: boolean; fadeIn: boolean }
  | { kind: 'setVolume'; volume: number }
  | { kind: 'setCounter'; counter: string; value: number }
  /** `SET_MILLISECOND_TIMER`: the unit of `milliseconds` is settled by WP-C (plan 16, question 3); the field is the value as the script writes it. */
  | { kind: 'setTimer'; timer: string; milliseconds: number };

export interface MusicScriptV0 {
  name: string;
  active: boolean;
  /** Deactivates itself after it has run once. */
  oneShot: boolean;
  /** An OR of AND-lists, as the script file writes them. Empty = always true. */
  conditions: MusicConditionV0[][];
  actions: MusicActionV0[];
  actionsIfFalse: MusicActionV0[];
}
export interface MusicGroupV0 { name: string; active: boolean; scripts: MusicScriptV0[] }
/** One compiled program: `skirmish.usa` (and its events group), `skirmish.china`, `skirmish.gla`, `skirmish.observer`, `shell`. */
export interface MusicProgramV0 { id: string; groups: MusicGroupV0[] }

/** `zh-skin/audio/music.json`. Tracks sorted by lowercase id, unique; programs sorted by id. */
export interface MusicV0 {
  schema: 'gen.music/0';
  tracks: MusicTrackV0[];
  programs: MusicProgramV0[];
  /** Per side, from `PlayerTemplate.ini`: the track names of the load screen and the score screen (`Load_USA`, `Score_USA`). */
  screens: { side: string; loadTrack: string | null; scoreTrack: string | null }[];
}

// ---- gen.audio-links/0 ----
// `zh-skin/audio/links.json`: which audio event each object, weapon, upgrade and special power plays, taken from the INI keys instead of guessed by naming convention.
// Owner of the importer side: WP-C (`packages/importer/src/skin/audio/links.ts`). Readers: `packages/client/src/audio/links.ts` and `realCatalog.ts`.
// Event ids are `gen.audio/0` event ids (lookups are case-insensitive); a key set to `NoSound` in the INI is left out.

/** A cue slot and the audio event it plays. `key` is the engine name of the slot in camel case (`select`, `selectElite`, `move`, `attack`, `taskComplete`, `moveLoop`, `ambient` ...). */
export interface AudioLinkV0 { key: string; event: string }
export interface AudioObjectLinksV0 {
  /** Ruleset object id. */
  object: string;
  /** The `Voice*` keys. */
  voices: AudioLinkV0[];
  /** The `Sound*` keys. */
  sounds: AudioLinkV0[];
  /** The `UnitSpecificSounds` block. */
  unitSpecific: AudioLinkV0[];
}
export interface AudioWeaponLinkV0 { weapon: string; fireSound: string | null; fireSoundLoopTicks: number | null }
export interface AudioUpgradeLinkV0 { upgrade: string; researchSound: string | null }
export interface AudioPowerLinkV0 { power: string; initiateSound: string | null; initiateAtLocationSound: string | null }
/** Each list is sorted by lowercase id, unique. */
export interface AudioLinksV0 {
  schema: 'gen.audio-links/0';
  objects: AudioObjectLinksV0[];
  weapons: AudioWeaponLinkV0[];
  upgrades: AudioUpgradeLinkV0[];
  powers: AudioPowerLinkV0[];
}
