# Music and audio links (`gen.music/0`, `gen.audio-links/0`)

Skin documents of the Look milestone (plan 5.8). Types: `packages/packs/src/music.ts`. Validators and JSON Schemas: `packages/packs/src/validateMusic.ts`, `packages/packs/schemas/{music,audio-links}.schema.json`. Importer owner: WP-C (`packages/importer/src/skin/audio/`). Readers: `packages/client/src/audio/{musicDirector,links,realCatalog}.ts`.

## `zh-skin/audio/music.json`

- `tracks[]`: `{ id, file, volume, missing }` for the 68 `MusicTrack`s. `file` is an **install-relative path**, not a pack path: music stays in the install and is played as it is (decision L-D9); the browser fetches it through the worker's `skinFile('audio/music/<file>')`. `missing` is true for the three dev leftovers. A track with no file (`Silence`) is not missing.
- `programs[]`: the skirmish and shell music scripts compiled to engine names. `skirmish.usa`, `skirmish.china`, `skirmish.gla`, `skirmish.observer` and `shell`, each a list of groups of scripts (80 skirmish scripts in 7 groups). A script has `conditions` (an OR of AND-lists), `actions`, `actionsIfFalse`, `active`, `oneShot`.
- Conditions: `counter` `timerExpired` `trackHasCompleted` `playerLostObjectType` `playerHasObjectComparison` `skirmishPlayerFaction`, and `event` for a shell event. Actions: `setTrack` (with fade flags), `setVolume`, `setCounter`, `setTimer`. Anything else is an importer error. The unit of `setTimer.milliseconds` is settled by WP-C from `ScriptActions.cpp`.
- `screens[]`: per side, the load and score screen tracks (`PlayerTemplate.ini`).

The director evaluates programs once per logic tick **on the client**. `trackHasCompleted` is audio state; the sim never reads it.

## `zh-skin/audio/links.json`

`{ schema, objects[], weapons[], upgrades[], powers[] }`: which `gen.audio/0` event each thing plays, from the INI keys instead of the naming convention. `objects[]`: `voices` (the `Voice*` keys), `sounds` (`Sound*`), `unitSpecific`, each a list of `{ key, event }` with the key in camel case (`select`, `selectElite`, `moveLoop`). `weapons[]`: `fireSound` and `fireSoundLoopTicks`. `upgrades[]`: `researchSound`. `powers[]`: `initiateSound`, `initiateAtLocationSound`. Lists are sorted by lowercase id; a key set to `NoSound` is left out.

## How the stock install compiles (WP-C, measured)

- **Where the scripts are.** All 80 music scripts are in the civilian player's list of `SkirmishScripts.scb` (groups `USA Music` 23, `USA Music Events` 4, `China Music` 21, `China Music Events` 4, `GLA Music` 23, `GLA Music Events` 4, `Observer Music` 1). Four more sit outside any group and are part of the programs: `Set America|China|GLA Faction` (set the counter `Music - Faction` to 0, 1 or 2) and `Start Music Timer` (`CONDITION_TRUE`, starts `MUSIC_TIMER`). Each program is a `Setup` group of its faction script and the timer script, then its own groups; `skirmish.observer` also runs the USA groups, because the observer's script only sets the USA counter.
- **Kinds.** The group scripts use 9 kinds and nothing else (COUNTER 78, TIMER_EXPIRED 35, SET_COUNTER 54, MUSIC_SET_TRACK 76, SET_MILLISECOND_TIMER 41, MUSIC_TRACK_HAS_COMPLETED 38, PLAYER_HAS_OBJECT_COMPARISON 3, PLAYER_LOST_OBJECT_TYPE 12, SKIRMISH_PLAYER_FACTION 1). Any other kind is an importer error. The loose scripts add `CONDITION_TRUE`.
- **Timer unit (plan question 3).** `SET_MILLISECOND_TIMER` takes **seconds** despite its name (`ScriptEngine::setTimer`: `ConvertDurationFromMsecsToFrames(value * 1000)`), so `milliseconds` is value x 1000: the first USA track is set 210 s ahead. A timer counts down one per logic frame (30 per second) to -1, and `TIMER_EXPIRED` is `value < 1`. A counter nobody set reads 0.
- **Lost objects.** `PLAYER_LOST_OBJECT_TYPE` is stateful: true on the pass when the player's count of the type is lower than at the last pass that looked. `Super Weapons` is the list of `fsSuperweapon` structures.
- **Tracks.** 68 `MusicTrack`s (`DefaultMusicTrack` is the template, not counted): 55 distinct MP3 files resolve (7 in `MusicZH.big`, 48 in `Music.big`), `Cin_USA_05_Test` (`USA05Test.mp3`) is the one the install lacks, and `Silence` has no file. `Game_Silent` is a 60 s silent MP3.
- **The shell.** The shell map is the one `GameData.ini` names (ZH: `ShellMapMD`); its `Set Music and Sound` scripts react to the UI hooks as one-pass `event`s (`ShellSkirmishOpened`, `ShellOptionsOpened`, `ShellLANOpened` ...). Only music is compiled; 12 scripts in 2 groups, and the dropped actions (sound and speech volumes, battle chatter, subroutines) are counted in the build report. The volume actions are compiled (`setVolume`) but the director only records them: the user's volume wins.
- **Victory and defeat are not in these scripts.** `MultiplayerScripts.scb` plays them: `End_<Side>` and `Eva<Side>_Victory` 4 s later, the cheer at 5 s, the end screen at 6 s; defeat is `End_<Side>_Failure` and `Eva<Side>_Defeat` at 5 s (`packages/client/src/audio/victory.ts`).


## `gen.music/1`: the in-match music player (2050 skin, 2026-10-26)

A different document from the `gen.music/0` above (a name clash: `/0` is Zero Hour's `Music.ini`, `/1` is the 2050 pack's track list). It is `audio/music.json` in `content/packs/u2050-audio`, written by `tools/audio/pack.py` from `docs/skins/2050/music.json` and the sound library catalogue; never edit it by hand (`tools/audio/test_audio.py` fails when it is out of step with the table). Reader and engine: `packages/client/src/audio/musicPlayer.ts` (`parseMusicDoc`, `MusicPlayerController`); wired in `apps/game/src/audio/player.ts` (`AudioPlayer.loadMusicDoc`, `AudioPlayer.musicPlayer`).

```jsonc
{ "format": "gen.music/1",
  "tracks": [ { "id": "jumping_cyborg", "file": "audio/music/jumping_cyborg_110bpm.ogg", "title": "Jumping Cyborg",
                "artist": "Alexander Ehlers", "album": "T&T Free Cyberpunk Pack 2",
                "licence": "CC0 1.0", "licenceUrl": "...", "sourceUrl": "...", "credit": null,   // credit = the line a CC-BY licence requires
                "durationS": 264, "contexts": ["game"], "defaultOn": true } ],
  "defaults": { "menu": ["electric_stream"], "setup": ["strange_experiments"], "game": ["jumping_cyborg", "..."], "score": [] } }
```

- `contexts`: where a track may play (`menu`, `setup`, `game`, `score`). `defaults[context]`: what that context plays out of the box, in order.
- `defaultOn` means **on in the `game` list until the player turns it off**, i.e. the track is in `defaults.game` (the build checks they agree). A menu track offered in a match (`electric_stream`) has `defaultOn: false`.
- The reader drops a bad track (or a default naming no track) and reports it in `warnings`; a document that is not `gen.music/1` or has no valid track gives no player.
- The catalogue keeps `MusicMenu`, `MusicSetup`, `MusicGame` (from the defaults) so a build without the player, and the menu and setup screens, play as before.

### `MusicPlayerApi` (`AudioPlayer.musicPlayer`, null when the skin has no `gen.music/1`, e.g. Zero Hour)

Scope (solar.io, 2026-10-26): **only the `game` context is player-controlled.** Menu, setup and score keep their one looping track; `skip`, `play` and prefs do nothing there, and `queue()` is just that context's default list.

```ts
type MusicContext = 'menu' | 'setup' | 'game' | 'score';
interface MusicTrack { id: string; file: string; title: string; artist: string; album?: string; licence: string; licenceUrl?: string; sourceUrl?: string; credit?: string | null; durationS: number; contexts: MusicContext[]; defaultOn: boolean }
interface MusicPrefs { order?: string[]; disabled?: string[]; enabled?: string[] }
interface MusicPlayerApi {
  tracks(): MusicTrack[];                       // all, copies
  context(): MusicContext | null;               // the screen's: null before the first screen
  queue(): string[];                            // the context's effective list, in list order
  nowPlaying(): { trackId: string; positionS: number; durationS: number } | null;
  shuffled(): boolean;                          // addition: true while the game list plays shuffled (no prefs.order)
  skip(): void;  play(trackId: string): void;
  setPrefs(p: MusicPrefs): void; prefs(): MusicPrefs; reset(): void;
  setVolume(v: number): void; volume(): number; // the music volume of the options menu (persisted by the player)
  onChange(cb: (why: 'track' | 'prefs' | 'context' | 'volume') => void): () => void;  // returns the unsubscribe
}
```

`shuffled(): boolean` is an addition to the agreed shape: true while no `order` is set.

Semantics:

- **Effective game list** = tracks whose `contexts` include `game` that are (`defaultOn` and not in `disabled`) or in `enabled`. Order: tracks named in `prefs.order` first, in that order (an id that is off or unknown is ignored), then the rest in the default list's order, then file order.
- **Empty fallback:** if prefs leave nothing, the list is the context's defaults. Never silence by accident.
- **Shuffle vs order:** with no `prefs.order` (absent or empty) the list plays **shuffled** (every track once a round, never the same one twice running), and `queue()` is the list, not the play order. With a non-empty `order` the list **plays in `queue()` order**, from the top again after the last. A UI that lets the player drag to reorder therefore switches shuffle off; `reset()` brings it back.
- `play(id)` plays any known track now, even one not in the list; afterwards the queue resumes (ordered: from the top of the list; shuffled: a random next).
- `setPrefs` replaces all prefs (it is not a merge). It takes effect at once: the playing track continues if it is still in the list, otherwise the list moves on. The engine stores nothing: the host persists prefs and calls `setPrefs` at boot (before or after the game screen starts; both work).
- `onChange`: `track` when the playing track changes (or stops), `prefs` on `setPrefs`/`reset`, `context` when a screen raises a context, `volume` when the music volume changes by any route. A listener that throws is ignored.
- A track that cannot be read is skipped for the next; when every track of the list has failed in a row the music stops.

### Crossfade

Between game tracks the old and new overlap for `AudioPlayer.gameCrossfadeMs` (6000 ms: 2 s of overlap between two full-level tracks at different tempos is over before it reads as a transition): the old element ramps down while the new ramps up (equal-power, 50 ms steps, `Date.now` based; the near-end check also runs on the element's `timeupdate`, which a hidden tab does not throttle like a timer), on skip, play, a prefs change that drops the playing track, and at a track's end (the next starts one crossfade before the end, so there is no gap). The old track keeps playing until the new file is loaded. The first game track after a screen change fades in over the same time. Leaving the game screen cuts the music at once, as every screen change did before. The menu, setup and the catalogue-event playlist (a skin with no `gen.music/1`) are unchanged, including the 1.5 s `playlistGapMs`.

### Adding a track

Add the file to the sound library and rebuild the catalogue if it is new; add `{ id, catalog, title, contexts, defaultOn }` to `docs/skins/2050/music.json` `tracks` (put it in `defaults.game` if `defaultOn`); add the library source to `credits` (with a `credit` line for CC-BY); run `python3 tools/audio/pack.py ...` (docs/audio-handoff.md "Rebuilding"); restore every `.ogg` whose decoded PCM matches `HEAD` (the build rewrites each Ogg with a new serial; `git checkout` the unchanged ones) so the diff is the new music, `music.json`, `CREDITS.md`.
