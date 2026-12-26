// `zh-skin/audio/events.json` (gen.audio/0, Milestone 6 plan 7.3 item 6, spec docs/formats/audio.md). Types only; the validator is validateAudio.ts.
// The sound events of the install (`SoundEffects.ini`, `Voice.ini`: `AudioEvent`; `Speech.ini`: the `DialogEvent`s the EVA events name; `Eva.ini`:
// `EvaEvent`; `MiscAudio.ini`), each with the sample files it plays. Sample files are `zh-skin/audio/sounds/<name>.wav` and `audio/speech/<name>.wav`,
// 16-bit PCM WAV (IMA ADPCM samples are decoded at import). Music tracks are not part of this document.

export type AudioPriorityV0 = 'lowest' | 'low' | 'normal' | 'high' | 'critical';
export type AudioControlV0 = 'loop' | 'random' | 'all' | 'postdelay' | 'interrupt';
export type AudioTypeV0 = 'ui' | 'world' | 'shrouded' | 'global' | 'voice' | 'player' | 'allies' | 'enemies' | 'everyone';

export interface AudioEventV0 {
  /** The event name as written; lookups are case-insensitive. */
  id: string;
  /** `sound`: an `AudioEvent` (effects and unit voices); `dialog`: a `DialogEvent` (EVA speech, one streamed file). */
  kind: 'sound' | 'dialog';
  /** Sample files in play order (`Sounds`, or the dialog's `Filename`): pack paths relative to zh-skin. Names the install has no file for are left out. */
  files: string[];
  /** `SoundsMorning` / `SoundsEvening` / `SoundsNight`: the sets a map's time of day picks instead of `files` (empty for nearly every event). */
  filesMorning: string[];
  filesEvening: string[];
  filesNight: string[];
  /** `Attack` and `Decay`: the samples a looping event plays before and after its loop. */
  attack: string[];
  decay: string[];
  /** `Volume` and `MinVolume` in percent as written (110 is allowed), `VolumeShift` the random drop in percent. */
  volume: number;
  minVolume: number;
  volumeShift: number;
  /** `PitchShift min max` in percent as written (`-10 10`); `[0, 0]` for none. */
  pitchShift: [number, number];
  /** `Delay min max` in milliseconds between loops. */
  delayMs: [number, number];
  /** At most this many instances play at once; 0 = unlimited. */
  limit: number;
  /** `LoopCount`; with the `loop` control, 0 loops until stopped. */
  loopCount: number;
  priority: AudioPriorityV0;
  control: AudioControlV0[];
  type: AudioTypeV0[];
  /** `MinRange` / `MaxRange` in world units: nearer than the first it is at full volume, beyond the second it is silent (3-D events). */
  minRange: number;
  maxRange: number;
  /** `LowPassCutoff` in percent of the maximum frequency heard (0 = no filter). */
  lowPassCutoff: number;
}

/** An `EvaEvent`: the announcer line a game situation plays, per side. */
export interface EvaEventV0 {
  id: string;
  priority: number;
  timeBetweenChecksMs: number;
  /** `ExpirationTimeMS`: a line older than this is dropped unplayed; -1 is forever (the file says so). */
  expirationTimeMs: number;
  /** One entry per `SideSounds` block: `side` as the INI spells it (`America`, `ChinaTankGeneral`; compare case-insensitively with a faction's side), `sounds` ids of `dialog` events. */
  sideSounds: { side: string; sounds: string[] }[];
}

/** One `MiscAudio` line: what the game plays for a situation (`RadarNotifyUnitUnderAttackSound` is the key `radarNotifyUnitUnderAttackSound`; a leading acronym goes down whole: `GUIClickSound` is `guiClickSound`). */
export interface AudioMiscV0 { key: string; event: string }

export interface AudioEventsV0 {
  schema: 'gen.audio/0';
  /** Sorted by lowercase id. */
  events: AudioEventV0[];
  /** Sorted by lowercase id. */
  eva: EvaEventV0[];
  /** In file order. */
  misc: AudioMiscV0[];
  /** Present in a skin's own catalogue (the 2050 game's), absent in the install's: it turns on the lookups only a skin has (income, fly-bys, a weapon or ability by its own id). */
  skin?: AudioSkinV0;
}

/** The skin marker of `gen.audio/0`: no fields (it once mapped a skin's units and sides onto another pack's objects; nothing reads that now). */
export type AudioSkinV0 = Record<string, never>;
