# tools/ship: packaging the 2050 content (DS-1)

Reads the 2050 unit packs (`.scratch/candidates/u2050-{argent,kiln,fray}`, produced by another session; **read only**) and the voice pack (`packs/u2050-audio`), and writes a content-hashed release to `packs/2050-dist` (gitignored; shipped output is never committed).

Format and commands: `docs/formats/content-index.md`. Texture levels ship Zstandard-packed at level 19 (lossless; `ship recompress` does the same to an already shipped release). Start with `npm run ship -- tools`, then `npm run ship -- build --src <dir> --closeup`.

## Build-time tools (recorded, never a runtime dependency)

| Tool | Version | Why | Pinned in |
|---|---|---|---|
| gltfpack (meshoptimizer) | 0.22, MIT | meshopt geometry, Basis ETC1S and UASTC textures in KTX2 | `tools.json` (URL and SHA-256 per OS; `npm run ship -- tools` refuses a download that does not match) |

The game bundle gains no dependency. Its decoders for the shipped formats are vendored (`packages/client/vendor/decoders`, DS-2).

## Files

| File | Role |
|---|---|
| `ship.ts` | the CLI: build, verify, recompress, gc, trim, compare, tools |
| `reachable.ts` | leaves out the unit art nothing can show: a unit group no `unit-bindings.json` entry names and no ruleset object shares an id with. `build` applies it; `ship trim --base <release> --out <dir>` applies it to a built release |
| `swap-files.mjs` | replaces single files of a built release in place (a walk clip): `node tools/ship/swap-files.mjs <release dir> <files dir> <version>`, a dry run until `--write`; then `npm run ship -- verify` |
| `release.ts` | plans each unit, packs its models, groups the files, writes the layout, the index and `report.json` |
| `packModel.ts` | one glb through gltfpack, textures out to content-named KTX2, with the encode cache |
| `recompress.ts`, `recompressRelease.ts` | the lossless KTX2 re-pack, per texture and over a whole release |
| `config.ts`, `ship.config.json` | the per-asset codec setting |
| `contentIndex.ts` | builds the index; checks that every path the game can ask for resolves and every hash is right |
| `glb.ts`, `ktx2.ts` | the container and header reading the above need |
| `tests/` | logic tests, and end-to-end tests against the real gltfpack on a synthetic pack built in the test |
