# threat_command

A real-time strategy engine that runs in the browser, with two games on it:

- **Zero Hour**: skirmish against the AI only (no campaigns, Generals Challenge or multiplayer), played from **your own** legally obtained copy of Command & Conquer Generals: Zero Hour. You point the game at your install folder and it reads the files in your browser. **Nothing of Electronic Arts' is included in this repository**, and none of it is uploaded anywhere.
- **2050**: our own original game, with its own units, factions, maps and art.

The engine began from Electronic Arts' GPL release of the Generals / Zero Hour source code, and carries EA's additional terms (see `LICENSE` and `NOTICE`).

> Not affiliated with or endorsed by Electronic Arts. Command & Conquer and Zero Hour are trademarks of their owners.

## Run it

You need Node.js 24 or newer.

```sh
npm ci
npm run dev:game
```

Then open http://127.0.0.1:7110/ and pick a game (or add `?game=zh` or `?game=2050` to the address).

To run the tests: `npm test` (the fast run), or `npm run test:full` (fast and slow). The ship end-to-end tests skip until you fetch the pinned gltfpack with `npm run ship -- tools` (macOS, Windows and x86-64 Linux; Linux also needs `unzip`). On arm64 Linux there is no pinned build: point `GLTFPACK` at a gltfpack 0.22 binary. Details are in `docs/DEVELOPING.md`.

- **Zero Hour**: the game asks for your install folder (the one that holds the `.big` files). It reads the folder in your browser and keeps a converted copy there, or in a folder you choose. To convert on the command line instead, see `docs/DEVELOPING.md`.
- **2050**: the code and rules are in this repository. The large art and audio packs (about 10 GB) are downloaded separately with `npm run assets:fetch`, from the public game by default (`--base` or `TC_ASSETS_URL` for another copy). **The public site is not live yet, so this download does not work until it is**; Zero Hour, from your own install, does not need it.

## Browsers and systems

- Use a current Chromium-based browser (Chrome, Edge, Brave) with WebGL 2.
- Keeping Zero Hour's converted files in a folder you choose needs Chrome or Edge. Elsewhere (Brave included, by default) they are kept in browser storage, so save a backup file.
- Tested: macOS on Apple silicon.
- Windows and Linux: a test pass is in progress. Graphics-card coverage on Windows and Linux (Intel, AMD, NVIDIA) is not yet proved, so expect rough edges there.
- Firefox and Safari get a smoke test at most.

## Licences

| What | Where | Licence |
|---|---|---|
| Program code | `packages/`, `apps/`, `tools/`, `scripts/` | GPL-3.0-or-later with EA's additional terms: `LICENSE`, `NOTICE` |
| 2050 art, audio, maps and rules | `content/packs/u2050-*`, `content/world/u2050`, `content/games/2050.json`, `docs/skins/2050`, and the separately downloaded 2050 packs | CC BY-NC-SA 4.0: free to share and adapt, non-commercial, share-alike. `LICENSE-ASSETS`, `ASSETS.md` |
| Third-party items (CC0 and CC BY audio, fonts, decoders) | see the file | Their own licences: `THIRD_PARTY_NOTICES.md` |

## Reporting a problem or an idea

Use the in-game reporter: Cmd+Ctrl+B on a Mac, Ctrl+Alt+B elsewhere. It sends a bug or an idea, with an optional screenshot you can mark up or black out, and shows what it attaches before you send. Reports go to us privately; GitHub issues are not used. A build you make yourself from this repository has no reporter, because the upload settings are only in our official builds.

## Terms

Threat Command is provided as is, with no warranty and no promised support. The full terms are in `content/help/u2050/about.md`, also shown the first time you open the 2050 main menu and on the Field Manual's last page.

## Contributing and security

- `CONTRIBUTING.md` explains how to send changes. `docs/DEVELOPING.md` covers the dev setup.
- Report security problems privately: see `SECURITY.md`.
