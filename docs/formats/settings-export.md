# Settings export `gen.settings-export/1`

The player's settings and progress in one JSON file: Options screen, "Export settings" and "Import settings" (APP_STANDARDS section 2). Code: `apps/game/src/settingsExport.ts` (the key list is the comment at its top); test: `apps/game/tests/settingsExport.test.ts`.

```json
{
  "schema": "gen.settings-export/1",
  "version": 1,
  "appVersion": "9f3c2ab",
  "exportedAt": "2026-12-20T12:00:00.000Z",
  "values": { "gen.audio.volumes": "{\"music\":25,\"sound\":80,\"voice\":60,\"musicCurve\":2}", "gen.settings.gamma": "55" }
}
```

- `values` is the browser's localStorage entries the game keeps for the player, key to the string as stored (never re-encoded, so a restore is byte for byte): options, key bindings, colours, tips, terms acceptance, volumes, resolution, interface size, setup memory, first-game state, challenge medals, campaign progress, music and editor preferences.
- Left out: machine or session state (`gen.contextResume.*`, `gen.data.source`, `gen.2050.downloads`, `gen.tuning.*`). Saves, mods and the converted install have their own backups.
- `appVersion` is the build id, or `null` where a build has none. It is informational.

## Import

Reads the whole file first and writes nothing unless all of it is good. Refused, with a message: not JSON, another schema, `version` not matching the schema id, a `version` newer than this game reads, a value that is not text, a key the game does not export. An older `version` goes through `MIGRATIONS[n]` (n to n+1) before it is applied; there are none yet. Keys the file lacks are left as they are. The game reads its settings when the page starts and the running page still holds the old ones, so after an import nothing is written again: Accept, Cancel, Escape and Reload all reload the page, and the Keys screen and Reset tips are shut. Import is off during a game.

## Reset

Options, "Reset settings" (two clicks, not during a game) removes these keys and `gen.contextResume.*`, but keeps progress (`gen.2050.firstgame`, `.challenges`, `.campaign`) and the accepted terms, then reloads. "Delete downloads" removes only the downloader's own entries under the content store's `content/`; saves, replays, maps, mods and an imported install are not touched.
