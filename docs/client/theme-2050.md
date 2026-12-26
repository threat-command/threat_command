# The 2050 shell and theme (WP-4F)

The 2050 game's own main menu, skirmish setup, load screen, in-game bar, Escape menu, score screen, options and credits. None of it uses Zero Hour's `.wnd` layouts or art (TP-D6). Code: `apps/game/src/ui/theme2050/`. Decisions: `docs/decisions.md`, "WP-4F".

## How a page gets it

| URL | What opens |
|---|---|
| `?game=2050` | the 2050 main menu (`startShell2050`, from `games/placeholder2050.ts` `start2050`) |
| `?game=2050&mapseed=…`, `mapcore=`, `mapsettings=`, `rules=fixture`, `autopilot=`, `scenario=` | a game at once, as before the shell (`DIRECT_START` in `theme2050/index.ts`) |
| `?game=2050&editor=new&edscreen=library` | the map editor on its library (the main menu's Map editor). The editor's menu and library have **Main menu** |

The backquote key shows the App's development bar over the theme, as on the `.wnd` UI.

## Theme: one file of custom properties

`theme2050/theme.css` is the theme. `shell.css` and `hud.css` hold structure only.

- **Colours, type and spacing** are the map editor's own properties (`--ed-*`, `editor/ui/theme.css`). `theme.css` sets their 2050 values on `html[data-game-theme="u2050"]`. The 2050 game sets that attribute on every page, the editor's too (`editor/route.ts`), so the shell and the editor read as one family. The editor's Paper choice still wins.
- **The values** are the reviewed front-end design's (`docs/skins/2050/ui/design-notes.md`, `mockups.html`): graphite ground and plates, warm ink, signal orange `#ff8a1f` as the one accent, status colours only where they mean something, 2 px corners.
- **Added for the game:**
  - Archivo, self-hosted (`fonts/archivo-latin.woff2`, OFL), and its width settings `--sh-stretch-hero` (62.5%), `--sh-stretch-display` (70%), `--sh-stretch-label` (87.5%).
  - `--sh-u`: one screen unit, 1 px at 1920 × 1080 and 2 px at 3840 × 2160, times `--sh-ui-scale` (Options, Interface size). It follows the smaller of width and height, so a 21:9 screen keeps the 1080p sizes and gains width.
  - `--hud-*`: the bar's sizes (height, outer and plate padding, gap, queue row; a command tile's side follows from them).
  - `--sh-player-0..7`, `--sh-victory`, `--sh-defeat`.
  - `--fa-<faction>` (the lamp) and `--fa-<faction>-band` (the bar's top band).
- **`data-faction="argent|kiln|fray|null-directive|random"`** on an element sets `--faction` and `--band` for everything inside it.
- **While a shell screen is up** (`html[data-shell]`), the editor's sizes follow `--sh-u`. The controls the shell borrows (buttons, segmented choices, sliders, switches, menus) then keep their proportions at 4K.

## The screens

| Screen | File | What it shows |
|---|---|---|
| Main menu | `screens/mainMenu.ts` | numbered entries (Skirmish, Play last setup, Map editor, Options, Credits, Full screen, Change game) over the map flight (`backdrop.ts`: a generated highland at dusk, the camera drifting east and back on one heading; decisions, 2026-11-19); a faction spotlight (signature render, line, general commands) turning every 8 s |
| Skirmish setup | `screens/setup.ts` | You (faction tabs, render, colour, team), Players (one row per start: who, faction, team, mode, start, colour; a row's Start is None (a blank: drawn at game start) or a start of the preview, and taking another player's leaves them blank; Fill open slots; Sides with a verdict), Map (Generate, Core maps, My maps; preview, click a start to take it); action bar with starting cash and build queue |
| Load | `screens/load.ts` | map picture and name, a card per player on each side with VS, a tip, a bar that only moves forward |
| In-game bar | `hud.ts`, `hud.css` | four plates with visible edges on a darker ground (decisions HUD-D3, HUD-D4): radar plate (minimap), selection plate (portrait, name, role, health \| control groups 1–9; a number with no group shows its default kind, a symbol and a word with no plate, `input/defaultGroups.ts`), economy plate (cash \| power used over its meter, the one power display), command plate (queue \| 7 × 2 grid with names); Menu and map · clock top left; tooltip with cost, role, strong / weak; in a selection plate under 400 px (1054 x 640 with a 16-slot HQ set) the portrait shrinks to 1.2 cameo tiles and the name a step, so the name and readouts never truncate; the four HQ uplink upgrades have their own cameos (the power's target lock plus a rising arrow and the upgrade tag, `glyph-icons.json`); every other command has a picture too (general powers, promotions with a level tag, player upgrades, unit abilities and weapon modes: `docs/skins/2050/README.md`, Command icons), and the promotion button carries a rank mark (two chevrons); under 960 px wide (phones) the bar trades parts for the facts: on a short window (844 x 390) it keeps one row without the portrait, with a narrower economy plate and 46 px buttons (the radar goes too under 790 px), and on a tall one (390 x 844) it stacks: radar beside the selection, the economy as one strip, the commands across the full width; `--hud-h` follows the bar's height, so the panels over the field stay above it. Real-browser check: `node scripts/hud-fit-check.mjs plan` |
| Escape menu | `screens/escape.ts` | Resume, Options, Restart, Exit to main menu; the game pauses; Restart and Exit ask first |
| Hack picker | `ui/hackPicker.ts`, `hud.css` | a plate over the field, centred above the bar, with the faction's band and lamp: the power's name and an outline tag (Ready, or the time left); the hack's numbers now (hackers inside, length of the cap, cash share); a target grid, one row per enemy (colour, emblem, name) and one column per category the HQ offers, Cash last behind a rule. One click on a cell is the order; hovering a cell lights its row and column head. Cancel, the close button and Escape close it (an open picker counts as aiming, so Escape never opens the menu over it) |
| Score | `screens/score.ts` | Victory or Defeat, game time, every player's figures (best marked); Keep watching, Back to setup, Play again, Main menu |
| Options, Credits | `screens/options.ts`, `screens/credits.ts` | right-side sheets; Options holds Interface size |

Under 1100 px wide the setup's columns stack and scroll; under 720 px the menu drops its spotlight.

## Hooks in the existing UI files

| File | Hook |
|---|---|
| `ui/startScreen.ts` | `themed`: `show` and `hide` go to the theme's main menu; the HTML start screen stays hidden |
| `ui/endScreen.ts` | `themed`: `show(outcome, tick, rows)` goes to the theme's score screen |
| `ui/controlBar.ts` | `showNames` prints each button's name (and its key letter, when it has one) on its tile; `subtitleOf(template)` adds a line under a single selection's name; `tipFacts(cell)` adds the role and the strong / weak lines to a button's tooltip |
| `app.ts` | `showBackdrop(source, mapId)` draws a map with no game; `setCameraPose(pose \| null)` drives the camera; `beginRulesSkirmishOn(…, setup)` takes the setup's slots (with teams), money, queue size and a progress listener |
| `sim/simHost.ts` | `withTeams`: players with the same team number above 0 are allies |
| `maps/client.ts` | `compileSourceInWorker(files, palette)` compiles any source folder |
| `editor/ui/*` | `MountOptions.screen` opens on the library; `UiContext.mainMenu()` and the **Main menu** entries |

The bar's art is a `CameoBook` built from the ruleset (`book.ts`) and an `IconImages` (`icons.ts`, a `CameoImages`). The App's control bar receives them through its existing `setArt`.

- **Pictures:**
  - Train and build buttons: the unit renders' icons, `docs/skins/2050/<faction>/icon`.
  - Portraits: the 512 px versions in `icon512`.
  - Object upgrades: their icons rendered from our models (`docs/skins/2050/README.md`, Upgrade icons) once the index lists them; until then the upgrade glyph over the first letters of the name.
  - The hack powers, the promotions that unlock them and the firewall upgrades: their drawn icons (`docs/skins/2050/README.md`, Hack and firewall icons). The book looks up a power button's `specialPower` and a promotion's science in the index.
  - The five commands on every faction's bar (Guard, Guard area, Evacuate, Rally point, Sell): one render each in no faction's look, listed under their command ids (`docs/skins/2050/shared`, `docs/skins/2050/README.md`, Command icons; since 2026-11-23, in place of the SVG drawings solar.io picked on 2026-11-14).
  - Commands with no unit and no picture (an upgrade not yet rendered, a guard variant the 2050 rules do not use): the theme's glyphs (`glyphs.ts`).
- **Labels and tooltips:** `ui/strings/en.json`, with the theme's own words for the few commands the strings lack.
- **The icon index:** `iconIndex.json` maps each ruleset id to its art, rendered upgrades included (`tools/skin-art/upgrade-icons.json`). Regenerate it with `npx tsx scripts/make-2050-icon-index.ts`. `apps/game/tests/theme2050/art.test.ts` fails when it is stale.

## Maps in the setup

Every map is compiled in the map worker with the `u2050` palette:
- generated maps, on the `u2050.temperate` biome;
- core maps;
- the player's own maps.

A source made for another palette (the editor still places the fixture palette's objects, MAP-Q8) has its role objects swapped first (`repalette`), so its supply docks become `u2050.SupplyDock`.

## Proof

- **Tests:** `apps/game/tests/theme2050/*.test.ts`. The tests have no DOM, so the screens' rules are pure models (`setupModel`, `loadModel`, `scoreModel`, `escapeModel`, `optionsPorts`, `hud.readoutOf` and `groupsOf`, `load.loadSides`, `mapPreview.startAt`, `backdrop.poseAt` and its map edits). The hooks, the score screen's buttons and the options' interface size run against a small stand-in document (`fakeDom.ts`).
- **Mutations:** `node scripts/theme2050-mutations.mjs` breaks 53 mechanisms one at a time. Each one must fail a named test.
- **QA in the browser** (dev server only):
  - `window.__shell2050.report()` gives the state, the setup, the map and the load progress.
  - `window.__shell2050.setup.model` is the setup the screen holds.
