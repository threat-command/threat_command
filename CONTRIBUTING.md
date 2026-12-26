# Contributing

Thanks for helping. Short version: keep EA's data out, sign off your commits, run the tests.

## Licences

- **Code** is GPL-3.0-or-later with EA's additional terms (`LICENSE`, `NOTICE`). Your code contributions come under the same terms.
- **Content** is licensed by directory. The 2050 art, audio, maps and rules (`content/packs/u2050-*`, `content/world/u2050`, `content/games/2050.json`, `docs/skins/2050`) are CC BY-NC-SA 4.0 (`LICENSE-ASSETS`, `ASSETS.md`). Your contributions there come under that licence.
- Third-party items keep their own licences (`THIRD_PARTY_NOTICES.md`).

## Sign off every commit (DCO)

Add a `Signed-off-by` line with your real name and email: `git commit -s`. It states that you wrote the change, or have the right to submit it, under the licence of the files it touches (the [Developer Certificate of Origin](https://developercertificate.org/)).

## Rules

- **No EA data.** No `.big` files, extracted INI, models, textures, audio or converted packs, from any source. Test fixtures are built in the test or are tiny hand-written files. The release checks fail the build if EA data turns up.
- **No asset without a provenance entry.** Every new image, sound, model or font needs its source, author and licence recorded in the provenance manifest (see `ASSETS.md`). Do not add anything you cannot show you may redistribute. Output of tools or services whose terms forbid redistribution does not go in.
- **Only `packages/importer` maps Zero Hour concepts to engine ones.** Other packages never see Zero Hour field names or W3D.
- Match the code around you. Keep changes small and focused, and explain why in the pull request.

## Test locally

```sh
npm test              # the fast run, for every change
npm run test:full     # fast and slow (AI matches, saves, map generation), before a pull request
npm run typecheck
```

Suites that need real Zero Hour data skip (and say so on stderr) when no install is available. That is expected for most contributors. The ship end-to-end tests also use the pinned `gltfpack` and skip (with one line on stderr) until you run `npm run ship -- tools` once to fetch it; it has no build for arm64 Linux, where you set `GLTFPACK` to your own 0.22 binary. Please run `npm run test:full` and `npm run typecheck` before you open a pull request. Setup and more commands are in `docs/DEVELOPING.md`.

## Security

Do not open a public issue for a vulnerability. Follow `SECURITY.md`.
