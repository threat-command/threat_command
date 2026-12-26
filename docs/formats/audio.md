# Audio events `gen.audio/0`

**Owner:** WP-C (importer `skin/audio`, packs `audio.ts` / `validateAudio.ts`, schema `schemas/audio.schema.json`). WP-D plays it (`docs/formats/ui.md`).
Plan: `docs/plans/milestone-6.md` section 7.3 item 6, decision M6-D6.

`zh-skin/audio/events.json` maps the install's sound events to the sample files they play, with the settings a mixer needs. Samples are `zh-skin/audio/sounds/<name>.wav` and `zh-skin/audio/speech/<name>.wav`
(paths in the document are relative to `zh-skin`). Music is not part of this document: `Music.ini` names 68 `MusicTrack` entries over 58 MP3 files, 55 of which exist in the install, and they live in two archives, `MusicZH.big` (8 MP3) and the base game's `ZH_Generals/Music.big` (50 MP3, 159 MB). The Zero Hour directory's own `Music.big` holds only `generalsa.sec`. The three missing names (`boom.wav`, `fk-track01.mp3`, `usa05test.mp3`) are dev leftovers in `Music.ini`. Music is described by `gen.music/0` ([music.md](music.md)) and played as it is from the install; nothing here imports it.

```
{ schema: 'gen.audio/0',
  events: AudioEventV0[],   // sorted by lowercase id
  eva:    EvaEventV0[],     // sorted by lowercase id
  misc:   { key, event }[]  // MiscAudio.ini in file order }
```

## Events

An `AudioEvent` of `SoundEffects.ini` / `Voice.ini` (`kind: 'sound'`), or a `DialogEvent` of `Speech.ini` that an `EvaEvent` names (`kind: 'dialog'`; the other dialogs are not kept). Fields (types in `packages/packs/src/audio.ts`):

| Field | Unit | Source key |
|---|---|---|
| `files` | pack paths, play order | `Sounds` (sound), `Filename` (dialog) |
| `filesMorning`, `filesEvening`, `filesNight` | pack paths | `SoundsMorning` .. |
| `attack`, `decay` | pack paths | `Attack`, `Decay` |
| `volume`, `minVolume`, `volumeShift` | percent as written (110 is allowed) | `Volume`, `MinVolume`, `VolumeShift` |
| `pitchShift` | percent `[min, max]` | `PitchShift` |
| `delayMs` | ms `[min, max]` between loops | `Delay` |
| `limit` | simultaneous instances, 0 = unlimited | `Limit` |
| `loopCount` | with `loop`, 0 loops until stopped | `LoopCount` |
| `priority` | `lowest` .. `critical` | `Priority` |
| `control`, `type` | name lists | `Control`, `Type` |
| `minRange`, `maxRange` | world units | `MinRange`, `MaxRange` |
| `lowPassCutoff` | percent of the maximum frequency | `LowPassCutoff` |

Events inherit from `DefaultSoundEffect` / `DefaultDialog` (and any `Parent` they name) before their own keys apply. A sample name the install has no file for is left out of `files` and counted `audioSamplesMissing`.

`eva`: one entry per `EvaEvent` (`priority`, `timeBetweenChecksMs`, `expirationTimeMs` where **-1 is forever**, and per `SideSounds` block `{side, sounds}` with the dialog ids; compare `side` case-insensitively with a faction's side).
`misc`: the key is the INI key in lower camel case (`RadarNotifyUnitUnderAttackSound` is `radarNotifyUnitUnderAttackSound`; a leading acronym goes down whole: `GUIClickSound` is `guiClickSound`); `event` the audio event it plays.

## Sample files

Path resolution tries `data/audio/{sounds,speech}/<language>/<name>` first, then the plain folder. The stock install holds 16-bit PCM and **IMA ADPCM** (format tag 17, about 3,300 files) WAV files; the importer writes every file as 16-bit PCM WAV: PCM is copied byte for byte, ADPCM is decoded (the standard IMA step table, per block, mono and stereo). A file in any other format is not written, listed in the import report as unsupported, and left out of the event (none on the stock install).
Stock totals: 1,462 events (99 of them dialogs), 49 EVA events, 35 misc lines, 3,931 sample files (3,180 copied, 751 decoded; 48 names have no file), 339 MB.

## In the browser (integration)

The game does not run the whole step (339 MB): the import worker answers `audioCatalog` with the document built by `buildAudio(..., { deferSamples: true })`, which lists a file when the install has it and converts nothing, and `audioSample(path)` with `readAudioSample` (the same lookup, language folder first, ADPCM decoded) the first time a cue plays it. A file in an unplayable format is found out at that point (the cue keeps its stand-in). `packages/client/src/audio/realCatalog.ts` resolves the client's cues to events by the install's naming convention, since the links from objects and weapons to their sounds stay in the skin's unmapped keys: a unit's voice is `<Unit>VoiceSelect / VoiceMove / VoiceAttack / VoiceCreate` (`Unit` = the template id without faction word, general prefix and class word; the two dozers are `DozerUSA` and `DozerChina`), a shot is the shooter's `<Unit>Weapon` (else the weapon id), a death `<Unit>Die` or `BuildingDie`, EVA is the `EvaEvent` line of the viewer's side (`BaseUnderAttack`, `LowPower`, `UpgradeComplete`), and the unit-under-attack cue is `radarNotifyUnitUnderAttackSound`. On the core roster all 18 units resolve select and move; weapon sounds resolve for the units whose event follows `<Unit>Weapon` (Ranger, Humvee, Patriot, Crusader ...). Cues with no event (victory, defeat, building complete, most deaths) keep the synthesised stand-in. `volume` is a percent in the file (110 is allowed) and a gain here.

## Loops (`loop.start`, `loop.stop`)

An event with `control: ['loop']` and `loopCount: 0` plays until it is stopped. The 2050 game uses it for a structure's idle hum, `<Stem>Ambient` (`CoreAmbient` for `u2050.Core`): a skin catalogue answers `find('loop.start', template, undefined, true)` with it by the stem rule of a structure's `<Stem>Select` and with no fallback, and the install's catalogue never does. The game raises two cues for a loop, both with the object's id in `object`:

| Cue | Fields | When |
|---|---|---|
| `loop.start` | `object`, `variant` (the template), `at`, `structure: true`, and `state: 'damaged'` when it is badly hurt and has a damaged hum | the structure is finished and standing, seen and, if it has a power need, powered. A change of state raises a `loop.stop` and a new `loop.start` for the same object (the player fades one out and the other in); `find('loop.start', template, 'damaged', true)` answers `<Stem>AmbientDamaged`, else the plain hum |
| `loop.stop` | `object`, `variant` | it is destroyed, sold, no longer seen (a ghost) or unpowered |

Loops are not admitted by the sound budget. The player keeps the nearest `limit` loops of each event audible (the event's `limit` is its voices: 1 means one hum per template however many structures stand), at most six in all, with the distance gain `minRange` to `maxRange` gives a one-shot, re-computed about four times a second as the camera moves, and a `shrouded` event silent over ground the viewer cannot see. A loop out of range is paused and resumes in step. A looped event's file should wrap: encoded as Ogg Opus it keeps its length. Details and how to add one: `docs/audio-handoff.md`, "Structure hums".

## Skin catalogues (`skin`)

A skin's own catalogue (the 2050 game's; the install's has none) carries an optional empty marker, `skin: {}` (`AudioSkinV0` in `packages/packs/src/audio.ts`). It turns on the lookups only a skin has: income (`CashReceived`), fly-bys, and a weapon or ability found by its own id. Units are found by their ruleset names (`u2050.Sabre` -> `SabreVoiceSelect`) and the announcer is the viewer's own side (`u2050.FactionArgent` -> `Argent`). An earlier version of the block mapped Zero Hour templates and sides onto a skin's names (`units`, `sides`); it was removed on 2026-10-26 and the schema now rejects those fields. A skin's EVA list may also carry `BuildingComplete`, `UnitUnderAttack`, `Victory` and `Defeat`, which the install plays by other routes; the catalogue uses them when that route finds nothing. In the game the skin's catalogue is asked first and the install's for the rest (`layeredCatalog`). The first such pack is the 2050 skin's (`tools/audio/pack.py`, `docs/skins/2050/audio.md` "In the game"); its files are Ogg Opus.

