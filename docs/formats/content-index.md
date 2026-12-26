# Shipped content: `gen.content-index/0` and the content-hashed layout (DS-1, DS-3)

Plan: `docs/plans/two-paths.md` section 12.1. Code: `tools/ship/` (writes), `packages/packs/src/contentIndex.ts` (types, validator, diff), `packages/client/src/content/` (the downloader reads).

## The shipped directory (`packs/2050-dist`, gitignored)

```
index.json                 the latest release's index (served no-cache)
indexes/<version>.json     every release's index
c/<sha256>                 every file, named by the SHA-256 of its bytes (served immutable)
report.json                sizes and counts of the last build
.cache/                    the ship step's encode cache (never served)
```

Hosting rule: `c/*` gets `Cache-Control: public, max-age=31536000, immutable`; the index files get `no-cache`. A changed file is a new URL, an unchanged file is never fetched twice, across releases too. The dev server and `vite preview` serve the directory read-only at `/__gen/content/` (`packages/client/src/dev/contentServePlugin.ts`, directory from `GEN_CONTENT_DIR`, default `packs/2050-dist`); the same layout works unchanged on any static host.

## The index

```json
{
  "schema": "gen.content-index/0",
  "game": "2050",
  "version": "2026.10.21-1",
  "engine": "0.1",
  "packs":  { "u2050-argent": { "models/sabre_lod1.glb": { "hash": "9f0c...", "size": 113548, "group": "unit:u2050.Sabre" }, "bindings.json": { "hash": "...", "size": 233, "derived": true } } },
  "groups": { "unit:u2050.Sabre": { "kind": "unit", "lod": "game", "bytes": 9964222, "files": ["u2050-argent:models/sabre_lod1.glb", "..."] } },
  "units":  { "u2050.Sabre": { "pack": "u2050-argent", "group": "unit:u2050.Sabre", "closeup": "closeup:u2050.Sabre" } },
  "build":  { "gltfpack": "0.22", "tool": "tools/ship" }
}
```

- `packs`: every logical pack path to its hash and size. `derived` marks a file the ship step wrote (a rewritten visual state, a filtered `units.json`), not a copy.
- `groups`: what to fetch together. `files` is the membership (a file two groups need is in both; its `group` field names the first). Kinds: `core` (every pack's `pack.json`, `units.json`, `bindings.json`; always fetched), `unit` (one unit's game-zoom art: visual states of the unit and its wreck, LOD1, damaged and wreck models, animations, textures, team masks), `closeup` (optional: the LOD0 models, their textures and masks), `audio` (the sounds).
- `units`: unit id (including the wreck unit, which shares its unit's group) to the pack and groups. A map prop's entry (a `u2050.prop.*` template or the bridge kit `u2050.bridge.Span`) also carries `family`, the texture set its variants share (docs/plans/map-props-art.md 0); its group is `prop:<Name>` (kind `unit`), holding its glbs (`models/prop/<Name>_<n>.glb`, far levels of detail `<Name>_<n>_far.glb`, kit pieces `models/bridge/<Name>_<Piece>_<n>.glb`) and their textures. The pack's `props.json` (`gen.prop-pack/0`, in `core`) lists them per template; docs/tools/map-props.md.
- `engine`: the oldest engine content version (`major.minor`) that reads the release. The downloader refuses a newer one with a reload message (`EngineTooOldError`); `ENGINE_CONTENT_VERSION` in `packages/client/src/content/index.ts` and `tools/ship/ship.ts` are kept equal by a test.

## What the ship step does to a unit

| Source (`.scratch/candidates/u2050-*`, read only) | Shipped |
|---|---|
| visual states name `models/K.glb` (LOD0) | rewritten (`derived`) to name `models/K_lod1.glb` when it exists; damaged and wreck models are LOD1 builds already |
| `models/K_lod1.glb`, `_damaged`, `_wreck` with JPEG textures embedded | meshopt geometry (`EXT_meshopt_compression`, quantised), textures moved out to `textures/<first 16 hex of sha256>.ktx2`, shared by all three |
| `models/K.glb` (LOD0, 4K) | the optional `closeup:<unit>` group, same treatment with the close-up codecs |
| `anims/*.glb`, `textures/*_team.png`, `pack.json` | byte for byte |
| `packs/u2050-audio` (Ogg Opus) | byte for byte, group `audio:u2050` |

Codecs are a setting (`tools/ship/ship.config.json`, `gen.ship-config/0`): per level of detail and texture class (`color`, `normal`, `attrib` = metallic-roughness and occlusion), with overrides by unit glob, level and class (the last match wins). `etc1s` is small and lossy, `uastc` near-lossless and about 5x larger, `source` keeps the original JPEG/PNG. Defaults are the plan's recommendation: ETC1S for colour and attribute maps, UASTC for normal maps and every close-up texture. `npm run ship -- build --codec etc1s|uastc|source|mixed` sets all classes at once.

gltfpack flags (`-cc -kn -km -ke -vtf`): named nodes (`TURRET`, `BARREL` ...), material names and `extras.gen` stay, and UVs stay floats so the team-colour mask (a second texture sampled with the model's UVs) needs no `KHR_texture_transform`.

## Commands

```
npm run ship -- tools                       # fetch the pinned gltfpack 0.22 by checksum (tools/ship/tools.json)
npm run ship -- build --src <dir> [--closeup] [--only u2050.Sabre] [--codec mixed] [--version V] [--out dir] [--layout hashed|plain] [--base <release dir>]
npm run ship -- verify [--out dir]          # every indexed file present with the right bytes; every path the game can ask for resolves
npm run ship -- recompress --out <new dir> [--base <release dir>] [--jobs 6]   # the same release with textures re-packed losslessly; a new version
npm run ship -- gc [--out dir] [--keep 2]   # drop files no kept index names
npm run ship -- compare                     # the Sabre in each codec, plain packs for the viewer (Q12)
```

`--src` defaults to `$GEN_2050_SRC`, else `.scratch/candidates` of this checkout; it may hold unit packs (`units.json` + `bindings.json`), map-prop packs (`props.json`), or both. `--base` builds over a shipped hashed release: its packs, groups and units the build does not ship carry into the new index (both cores joined) and its files are hard-linked into `c/` (copied only across file systems), so a scratch release of new art also holds every shipped unit without copying 7 GB. A model is shipped with its textures named from its own folder (`models/x.glb` names `../textures/`, `models/prop/x.glb` `../../textures/`), and `verify` follows `props.json` as it follows the bindings. The encode cache (`<out>/.cache`) is why a second release of unchanged source writes the same hashes: UASTC output is not byte-stable across thread counts, so the first encode of an (image, class, codec, quality) wins.

## The client

`ContentDownloader` (`packages/client/src/content/download.ts`) opens a release (fetching `index.json` fresh; offline it uses the release the store kept), then fetches files by hash in three priorities: 0 a build button (`prefetchUnit`), 1 the match needs it now (`loadUnit`, the map, the start units), 2 background (`streamUnits`, at most two requests at a time so priority 0 always has a slot). Every file is hashed after download and refused if it does not match. Files are stored as `content/<sha256>` in the TP2 content store (library folder or OPFS), the release indexes as `content/indexes/<game>-<version>.json`, and `content/state.json` names the current and previous release; `gc()` keeps those two. A release diff costs only the hashes the store does not hold (`downloader.update` reports it on open). It talks to its own origin only.
