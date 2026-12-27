# Developing

## Setup

- Node.js 24 or newer, and npm.
- `npm ci` at the repository root installs every workspace.
- A Zero Hour install is optional. Without one, the suites that need it skip and say so.

## Layout

- `packages/formats`: reads raw Zero Hour formats. Browser-safe: `Uint8Array` and `DataView` only, no `fs`.
- `packages/importer`: the only place that maps Zero Hour concepts to engine ones. Node-only code lives in `packages/importer/src/node/`.
- `packages/sim`, `packages/client` and the other packages: the engine.
- `apps/game`, `apps/viewer`: the game and the asset viewer.
- `content/`: game data and 2050 packs. `docs/`: formats, design and plans. Start with `docs/Architecture.md`.

## Commands

- `npm run dev:game`: the game at http://127.0.0.1:7110/. Add `?game=zh` or `?game=2050`.
- `npm run dev:viewer`: the viewer at http://127.0.0.1:7100/.
- `npm test`: the fast run (Vitest, every test file not on `tests/slow-tests.txt`). `npm run test:gate`: the slow files only. `npm run test:full`: both. `npx vitest run <path>` runs any one file.
- `npm run ship -- tools`: fetch the pinned gltfpack 0.22 (checksum-verified) into `tools/ship/.bin`. The ship end-to-end tests (`tools/ship/tests/ship.test.ts`) need it; without it they skip and print one `[real-data] SKIPPED` line on stderr, and `GEN_REAL_REQUIRED=1` makes that a failure. Pinned builds exist for macOS, Windows and x86-64 Linux only; on arm64 Linux set `GLTFPACK` to a gltfpack 0.22 binary. Linux needs `unzip` for the fetch. The ship logic tests need nothing installed and always run.
- `npm run typecheck`: `tsc -b`.
- `npm run threat-command -- import --data "<your Zero Hour folder>" --out <dir> --profile stock --maps official`: convert your install to packs on the command line.
- `npm run assets:fetch`: download the 2050 asset packs (about 10 GB) from the public game (not live yet, so the default source fails until it is); `--base <url>` or `TC_ASSETS_URL` for another copy.
- `npm run release:preflight -- <dir>`: the maintainers' release gates (EA data, private markers, secrets, licences, asset provenance) over a clean export. Run it on an export, not on a checkout with `node_modules`. It needs `betterleaks`. In the public repository the private-marker gate reports an error and the run exits 2, because its marker list is not published.

Suites named `*.real.test.ts` use real Zero Hour data. They read the data from the environment variable each one names, or from a stock import in the cache directory. With none present they skip.

## The dev server is local only

The dev server can serve file endpoints (the `devDataPlugin`, the overlay and report stores). Keep it on localhost or a private network. See `SECURITY.md`.

## Operating systems

- macOS on Apple silicon is the tested platform.
- Windows and Linux are being tested; graphics-card coverage there is not yet proved.
- Some `npm` scripts call POSIX shell scripts (`scripts/*.sh`) or use shell syntax. On Windows, run them from WSL or Git Bash.
- Line endings: the repository pins LF through `.gitattributes` (`* text=auto eol=lf`). Several files are checked by hash, so CRLF breaks them. Git for Windows defaults to `core.autocrlf=true`; the `.gitattributes` rules override it, so leave them alone and do not re-save files with CRLF.
- Keeping converted Zero Hour files in a folder you choose needs Chrome or Edge; other browsers keep them in browser storage.
