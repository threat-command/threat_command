# Mod state `gen.modstate/0`

What the mod app keeps for one game (plan `docs/plans/mod-app.md` 3.5; decisions MOD-D4, MOD-D6): the mod profiles, which one the game plays, the favourites, the History with its undo versions, and the
screen settings. One document per game id (`zh`, `2050`), so the two games' mods never mix. A profile is a `gen.overlay/1` document (`docs/formats/overlay.md`) with `source.tool` `mod-app`; everything the
mod app edits is a patch in it.

**Where the code is.** Types, `validateModState` (unknown keys are errors at every level) and the defaults: `packages/client/src/mods/modState.ts`. Writing and reading text:
`modStateIo.ts` (`serializeModState`, `parseModStateText`). Stores: `store.ts` (`ModStore`, `LayeredModStore`), `devModStore.ts`, `idbModStore.ts`. The dev route:
`packages/client/src/dev/overlayStorePlugin.ts`.

## Document

```json
{
  "schema": "gen.modstate/0",
  "game": "2050",
  "rev": 17,
  "active": "cheap-bisons",
  "profiles": [
    { "overlay": { "schema": "gen.overlay/1", "id": "cheap-bisons", "label": "Cheap Bisons", "targets": { "pack": "u2050-rules", "schema": "^6" }, "source": { "tool": "mod-app", "ref": null, "exportedAt": "2026-10-23T12:00:00Z" }, "patches": [] },
      "updatedAt": "2026-10-23T12:00:00Z" }
  ],
  "favorites": ["u2050.Bison"],
  "history": [
    { "at": "2026-10-23T12:00:00Z", "kind": "edit", "title": "Cost 1500 -> 1200", "detail": "Bison", "profile": "cheap-bisons", "changes": 1, "stackHash": "5e0a41c7" }
  ],
  "versions": [
    { "hash": "5e0a41c7", "profile": "cheap-bisons", "at": "2026-10-23T12:00:00Z", "overlay": { "schema": "gen.overlay/1", "id": "cheap-bisons", "...": "..." } }
  ],
  "settings": {
    "density": "compact", "visible": ["cost", "buildTime", "power"], "filtersOpen": true, "inspectOpen": true, "bulkOpen": false,
    "allObjects": false, "thousands": true, "confirm": true
  }
}
```

| Field | Rule |
|---|---|
| `schema` | `"gen.modstate/0"` |
| `game` | the content set id: `^[a-z0-9][a-z0-9-]{0,31}$`. The file is `<game>.json` |
| `rev` | whole number of 0 or more: the number of saves. The concurrency token of the stores (below). 0 is a state never saved |
| `active` | the `id` of the profile the game plays, or `null` for Vanilla (no mod). Must name a profile in `profiles` |
| `profiles` | list of `{ overlay, updatedAt }`. `overlay` passes `validateOverlay` (errors reject the state, warnings do not); its `id` is the profile id and is unique in the list. `updatedAt` is ISO 8601 |
| `favorites` | object ids pinned on the Favorites screen, no duplicates |
| `history` | newest last, at most 500 entries (the oldest are dropped). `kind` is `edit`, `bulk`, `reset`, `import`, `export` or `profile`; `profile` the overlay id it happened in or `null`; `changes` a whole number of 0 or more (field changes the step made); `stackHash` (optional) is `stackHash([overlay])` of the profile after the step, and names an entry of `versions` |
| `versions` | the overlays History can restore, at most 50 and within about 600 KB of JSON (the oldest are dropped first). `hash` is `stackHash([overlay])`; one version per (hash, profile) |
| `settings` | `density` (`compact` or `comfortable`), `visible` (column ids in display order), and the booleans `filtersOpen`, `inspectOpen`, `bulkOpen`, `allObjects` (show every object, not only the roster), `thousands` (group digits), `confirm` (confirm destructive actions); a retired `live` boolean from older files is accepted and ignored (a mod edit never changes a running game); optional `highlight` (mark modified cells in the game's accent colour; absent is on) |

Unknown keys are errors everywhere. A state is written by `serializeModState`: `stableJson` in the key order above, every overlay in its canonical key order (`canonicalOverlay`), two-space
indent, one trailing newline. The mod app writes only through that function.

## Per-game separation

Five layers keep the games' mods apart: one document per game id; the mod app lists only its own game's profiles; every overlay carries `targets.pack` (`zh-rules`, `u2050-rules`); the game's start
stack (`startStack(state, rulesPack)`) refuses a profile whose `targets.pack` is not the content set's pack (`pack-mismatch`) and an `active` that names no profile (`missing-profile`); and ids are
namespaced, so a 2050 patch is `unknown-entry` on Zero Hour anyway. An empty `active` (Vanilla) and no document at all are both the empty stack.

## Stores and revisions

`ModStore` (`load(game)`, `save(state, expectedRev)`, `available()`):

| Store | Where | Used on |
|---|---|---|
| `DevModStore` | `GET` / `PUT /__gen/mods/<game>.json` on the game's dev or preview server, written to `GEN_OVERLAY_DIR/mods/<game>.json` | crichton (the service sets `GEN_OVERLAY_DIR`); it is the source of truth there, so both front doors see one set of mods |
| `IdbModStore` | IndexedDB database `gen-mods`, object store `state`, key = game id, value = the document text | pilot (static hosting) and any build without the dev store; also the dev store's cache |
| `LayeredModStore` | the dev store when its status says `mods: true`, else IndexedDB. Every dev load and save is mirrored into IndexedDB | what the page and the game both construct |

A save is revision `expectedRev + 1`: the caller passes the `rev` it loaded (0 when nothing was stored), the store stamps `rev = expectedRev + 1` into the document it writes, and a store holding another
revision answers `conflict` with what it holds. The dev route: `PUT` needs `X-Gen-Overlay-Write: 1`, an Origin naming the request's own host and `If-Match: <rev>`; the body is at most 1 MB and must be a valid
`gen.modstate/0` for the file's game whose `rev` is `If-Match + 1` (400 with the issues otherwise; a name that is not `<game>.json` is 400); a stored file at another revision is 409 with the stored
document as the body. The route writes the body byte for byte (atomic: temp file and rename), keeps the previous file as `<game>.json.prev`, and serialises the writes of one game. `GET
/__gen/overlays/status` reports `{"overlays":true,"mods":true}`. A save that cannot reach a dev store that was in use is `unavailable` (the page shows it), never a quiet save into the browser.
