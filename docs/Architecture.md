# threat_command: Architecture

Dec 25, 2026 · @solar.io · rev 3

What the code is today. What a player or modder can do with it is in [features.md](features.md); why things are as they are is in [decisions.md](decisions.md).

## Goals

A real-time strategy engine that runs in the browser, with two games on it:

- **Zero Hour**: a skirmish played from the player's own copy of the original game. Nothing of Electronic Arts' is in the repository or a build.
- **2050**: an original game with its own factions, units, maps, art and sound.

It should last: open formats, few dependencies, and a simulation that can be checked and ported without the renderer.

Not in the engine today: multiplayer or networking, and touch controls.

## Guiding principles

1. **Port behaviour, not structure.** EA's GPL source is read as a specification; the engine is its own TypeScript. No emulated DirectX or Win32.
2. **The importer owns Zero Hour.** `packages/formats` reads raw files; `packages/importer` is the one place that maps Zero Hour concepts to engine ones.
3. **Open, documented formats.** glTF, JSON with versioned schemas, PNG, KTX2, Ogg. Specs are in [formats/](formats/).
4. **Rules and looks are separate.** A ruleset says what a unit does; a skin says how it looks and sounds.
5. **Tuning never edits base data.** Changes are overlays on top of a ruleset.
6. **The simulation is pure.** State plus commands gives the next state: no DOM, timers, wall clock or renderer types.

## System diagram

```mermaid
flowchart TB
  subgraph sources[Sources]
    BIG["Player's Zero Hour install<br/>.big archives"]
    DESIGN["2050 design files<br/>docs/skins/2050, content/"]
  end
  BIG --> INTAKE["install worker<br/>formats + importer"]
  INTAKE --> STORE[("Browser content store<br/>zh-rules, zh-skin, zh-maps")]
  DESIGN --> CONTENT["tools/content"] --> RULES["u2050-rules<br/>(bundled with the build)"]
  ART["2050 art and sound release<br/>built by tools/ship"] -- "HTTP, content-hashed" --> STORE
  MAPGEN["mapkit<br/>core, generated and player maps"] --> SIM
  RULES --> SIM
  STORE --> SIM
  OVL["Overlays<br/>mod app, tuning panel, Forge export"] --> SIM
  UI["Main thread<br/>input, UI, audio"] -- commands --> SIM["Sim worker<br/>packages/sim, 30 ticks/s"]
  SIM -- snapshots and events --> REN["Renderer<br/>Babylon.js, WebGL"]
  SIM --> SAVES[("Saves and replays<br/>command log + checkpoints")]
  STORE --> REN
```

Everything above runs in the player's browser; a host only serves static files (the build and the 2050 content). Zero Hour data is converted on the player's machine and not uploaded.

## Code layout

An npm workspace (Node 24 or newer).

| Path | Holds | Depends on |
| --- | --- | --- |
| `packages/formats` | Readers for `.big`, INI, W3D, maps, CSF, WND; glTF writing. Browser and Node. | nothing |
| `packages/packs` | Pack, ruleset, map, overlay, mission and content-index types, schemas and validators | nothing |
| `packages/sim` | The simulation: combat, movement and pathing, economy, production, powers, AI players, victory, missions, checkpoints | `packs` |
| `packages/importer` | Zero Hour data to engine packs; command line `threat-command` | `formats`, `packs` |
| `packages/mapkit` | Map source, compiler, analyser, generator, editor model, `.tcmap` sharing, AI balance tools | `formats`, `packs`, `sim` |
| `packages/client` | Browser engine pieces: content store and downloader, rendering helpers, effects, audio, input, UI models, saves, mods | the packages above |
| `packages/reporter` | In-game problem reporter, vendored from a shared project | nothing |
| `apps/game` | The game (`index.html`) and the mod app (`mod.html`) | all of the above |
| `apps/viewer` | Developer viewer for models, maps and audio | `formats`, `importer`, `client`, `packs` |
| `content/` | Game manifests, 2050 rules, core maps, campaign, help text, rosters, test saves | |
| `tools/` | Builds 2050 rules and help (`content`), the art release (`ship`, `assets`), unit guide and others | |

## Games and content

A game is a manifest in `content/games/` (`gen.game/0`): its id, namespace, packs, roster, UI kind and setup choices. `zh`, `2050` and a test game (`test-native`, not offered on the front page) exist. A bare URL shows the front door; `?game=<id>` skips it, and the game bundle is loaded only then. Before that, `main.ts` checks for WebGL and for a mouse (`boot/needs.ts`) and shows a page that says what is missing instead.

| Kind | Holds |
| --- | --- |
| Ruleset | Units, weapons, armour, locomotors, upgrades, commands, powers, factions ([ruleset](formats/ruleset.md)) |
| Skin | Models, textures, visual states, effects, audio, UI art |
| Maps | Heights, passability, water, roads, placed objects, AI areas ([maps](formats/maps.md), [map source](formats/map-src.md)) |
| Overlay | `set`, `add` and `mul` patches on ruleset fields, addressed by entry id and field path ([overlay](formats/overlay.md)) |

Entries have stable namespaced ids (`zh.AmericaTankCrusader`, `u2050.Bison`). Data the engine does not run is kept in `unmapped` rather than dropped.

**Zero Hour** is converted in the browser from a folder the player picks, and kept in the content store; `threat-command import` does the same on the command line. The source-to-engine module table is `packages/importer`'s, and the inventory is in [plans/behaviour-inventory.md](plans/behaviour-inventory.md).

**2050** rules are in `content/packs/u2050-rules`. Its art and sound are a separate release of files named by their SHA-256 ([content-index](formats/content-index.md)), downloaded on the player's terms: after the first-run terms they choose the whole release in the background (what the match in front of them needs first, then the rest) or only what each match draws. The choice is kept in the browser, nothing of the release is fetched before it, and "Delete downloads" sets it to the second. [tools/assets-release.md](tools/assets-release.md) covers fetching a copy.

## Runtime

**Stack.** TypeScript, Babylon.js on WebGL, Vite, Vitest. Versions are pinned in the lockfile. Meshopt and KTX2 decoders are vendored in `packages/client/vendor`; Babylon itself comes from npm.

**Simulation.** `packages/sim` runs in a Web Worker in the game and directly in Node for tests. It steps 30 ticks a second, takes commands (player and AI alike) and sends snapshots and events to the main thread. It repeats exactly: seeded random numbers, stable iteration order and its own trigonometry (`src/math/dmath.ts`). The world has a state hash, which saves, replays and scenarios check.

**Other workers** convert Zero Hour data, load rules, and generate or compile maps.

**UI.** Zero Hour draws the original's `.wnd` layouts from the player's data (`?ui=html` is a plain fallback). 2050 has its own HTML interface (`apps/game/src/ui/theme2050`).

**Storage.** All in the browser:

| Data | Where |
| --- | --- |
| Converted install, downloaded 2050 files, saves, replays, player maps | Content store: browser private storage, or a folder the player picked for the Zero Hour install |
| Settings, keys, campaign and challenge progress | `localStorage` |
| Mods, the report outbox, crash flight records | IndexedDB |

**Saves and replays.** A save is the game's start and its command log, with a full-state checkpoint ([save](formats/save.md)). The same build restores the checkpoint; another build replays the log, which stops matching if the rules or the simulation changed. A replay is watched from a recording of the same kind.

**Recovery.** A lost graphics context is handled and recorded ([client/context-loss.md](client/context-loss.md)); a page left open across a new deploy asks for a reload.

## Tuning and mods

One overlay format has two editors in the game: the mod app (`mod.html`), which keeps named profiles ([modstate](formats/modstate.md)), and the in-game tuning panel (`T`). Both apply to a new skirmish or to a running one, and the base packs are never written. Generals Forge, the author's earlier mod editor, can export the same format through a vendored bridge ([forge-bridge](formats/forge-bridge.md)).

## Network and privacy

The game fetches its own files and nothing about the player's games is collected. The problem reporter exists only in a build given upload settings at build time; a build from this repository has none. Public builds send only the reports the player chooses to send. The full terms are in `content/help/u2050/about.md`.

The dev server adds file endpoints (Zero Hour data, overlay, report and QA stores) that a production build does not have. Keep it on a private network (`SECURITY.md`).

## Testing

- `npm test` runs every test file not listed in `tests/slow-tests.txt`; `npm run test:full` runs all. `npm run typecheck` checks types.
- Scenario tests are data: a start, commands and expected outcomes, run headless and, with `?scenario=<id>`, in the browser ([scenario](formats/scenario.md)).
- Fixtures are synthetic. Tests that need real Zero Hour data skip when it is absent.
- The repository has no hosted CI; tests are run by hand or on the maintainers' machines.
- `npm run release:preflight -- <dir>` checks an export for EA data, private markers, secrets and licences.

## Longevity rules

- Add a dependency only with a reason written in [decisions.md](decisions.md).
- A release is a static folder that any file server can serve.
- A schema change keeps old data readable or converts it.
- Behaviour is specified per component in [components/](components/).

## Known risks

| Risk | Note |
| --- | --- |
| Zero Hour fidelity has no bit-for-bit check | Caught by data tests, scenarios and play |
| Browser storage can be cleared by the browser or the player | Backups and exports exist ([features.md](features.md)) |
| Only macOS on Apple silicon is tested | Windows and Linux graphics are unproven |

## Licences

Code is GPL-3.0-or-later with EA's additional terms (`LICENSE`, `NOTICE`). 2050 assets are CC BY-NC-SA 4.0 (`ASSETS.md`). Third-party items are listed in `THIRD_PARTY_NOTICES.md`.
