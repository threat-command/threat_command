# The install store (TP2)

The player's Zero Hour copy is converted once into a content store and played from there with no importer in the page. Plan: `docs/plans/two-paths.md` sections 4, 5 and 12. Code: `packages/client/src/store/`, `packages/client/src/install/`, `apps/game/src/intake/`, `packages/importer/src/source/{detect,knownInstalls,requirements}.ts`.

## Layout

Everything below is relative to the library: a folder the player chose (Chromium), or the browser's private storage (OPFS, under `threat-command/`).

```
library.json              gen.library/0: games -> { current: <installId>, pending?: <installId> }
lock.json                 one writer at a time: { owner, at }, beat every 30 s, stale after 2 min
zh/<installId>/
  install.json            gen.install/0, written LAST with complete: true
  _progress.json          while a conversion is unfinished: finished W3D files and units (removed at the end)
  zh-rules/               units.json, rules/<kind>.json, provenance.json, pack.json
  zh-skin/                bindings.json, visual-states/, models/, anims/, textures/, terrain/, fx/, ui/, strings/, audio/ (events.json, sounds/*.wav), audio/music/*.mp3, environment.json, lod.json, ...
  zh-maps/                maps.json, maps/<slug>/{map.json,look.json,*.png}
```

It is the pack tree `importPacks` writes (the same one `npm run gen` writes to disk), plus the files the dev path reads lazily: the music files and the textures and models the look documents name. Audio samples are decoded to playable WAV, exactly as the dev path serves them. PNGs are recompressed with the browser's `CompressionStream` on the way in (same pixels, a third of the size); every other file is byte for byte what the importer makes. `apps/game/tests/installStore.real.test.ts` proves it on the real install.

`gen.install/0` carries `layout` (the store layout, 1 now), `importerVersion` (bumped only when the importer's OUTPUT changes), the profile (`stock` or `modded`), the detected edition, the archives read and the warnings the player saw. An older `importerVersion` still plays and shows "Refresh available". An older `layout` is migrated in place on open (`store/migrate.ts`); a newer one is refused with a message.

## Stores (`ContentStore`)

| Store | Where | Writes |
|---|---|---|
| `HandleContentStore('folder')` | a folder chosen with `showDirectoryPicker({mode:'readwrite'})`; the handle is kept in IndexedDB and the permission asked again in one click | yes |
| `HandleContentStore('opfs')` | the browser's private storage; `navigator.storage.persist()` is requested | yes |
| `ReadOnlyFolderStore` | Firefox and Safari: a library folder read through `<input webkitdirectory>` or a dropped folder | no |
| `MemoryContentStore` | tests | yes |

A backup file (`TCBK1`, `store/backup.ts`) is the whole install in one file; loading it is a sequential copy with no conversion.

## Privacy (TP-D5)

Nothing the player hands over leaves the browser.

- No code under `packages/importer/src`, `packages/client/src/store`, `packages/client/src/install`, the install worker or `apps/game/src/intake` calls `fetch`, `XMLHttpRequest`, `sendBeacon`, `WebSocket` or `EventSource`. `apps/game/tests/privacy.test.ts` scans for them.
- The static build has no route that accepts data. The dev data, overlay store and QA-library plugins exist only under `vite serve` (`apps/game/vite.config.ts`).
- The backup file is written only by the player's own "Save a backup file" action.

### Content-Security-Policy plan (for the static host; not yet deployed, the game is tailnet-only)

Serve with this header, and ship the same value as a `<meta http-equiv="Content-Security-Policy">` fallback in `index.html`:

```
default-src 'self'; connect-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self' blob:; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'
```

`connect-src 'self'` means even a bug cannot post to another origin. `blob:` and `data:` are needed for decoded textures and audio. `'unsafe-inline'` for styles is the one concession (the game sets element styles); there is no inline script. The `<meta>` is not added to `index.html` yet because the dev server's hot reload needs a WebSocket back to itself; the production build step adds it (open item in TASKS.md).

## Storage measured (2026-10-21)

| Browser | Quota for the origin | Full install | Notes |
|---|---|---|---|
| Agent Brave (Brave, macOS, loopback origin) | 2.147 GB | 1.451 GB, all under `usageDetails.fileSystem`, fits | `persist()` granted; `showDirectoryPicker` is undefined |
| Chrome 154, fresh profile, macOS | 10.74 GB | not run (300 MB OPFS probe: usage +314,573,964 bytes, back to 0 after removal) | |

**Open fact, still open: do files in a folder the player chose count against the quota?** Not measured. A real run needs the folder picker, which is an OS dialog automation cannot drive here, and a handle from a dropped folder is `prompt` for writing. The expectation is no (they are ordinary files outside the origin's storage bucket, and `estimate()` lists only origin storage kinds), but it is unverified. To check in two minutes: serve `scripts/` (`python3 -m http.server 7126 --directory scripts`), open `http://127.0.0.1:7126/quota-probe.html` in Chrome, click the button, pick an empty folder, and read `deltaMB` in the result: about 0 means the folder is free of quota, about 300 means it counts.

## Timings (Agent Brave, loopback dev server reading the install over HTTP)

- Full install into OPFS: 176 s, 1.45 GB, 24,322 files; `persist()` granted.
- Reload from OPFS, no conversion: ready at 3.1 s with the map built and the skirmish running.
- Save a backup file: the 1.45 GB Blob is built in 3.7 s (the stores' own File objects, no copy).
- Load the backup file into OPFS after clearing site data: 37 s, no conversion; the same world hash at tick 300 as the dev-data path.
- The same install through the dev-server QA folder (one HTTP PUT per file) took about 20 minutes: that is the seam, not the design.

