# threat_command: Features

Dec 25, 2026 · @solar.io

What a player or modder can do today, where to find it, and the limits. How it is built: [Architecture.md](Architecture.md).

## Getting in

The front door offers **2050** and **Zero Hour**. Press 1 or 2, or add `?game=2050` or `?game=zh` to the address. In 2050, **Change game** on the main menu goes back.

| | 2050 | Zero Hour |
| --- | --- | --- |
| What you need | Room for about 2.9 GB of art and sound, downloaded all at once or as you play | Your own copy of the original game |
| Skirmish against the computer | Yes | Yes |
| Campaign, challenges, guided first game | Yes | No (Zero Hour's campaigns and Generals Challenge are not playable) |
| Multiplayer | No | No |
| Save and load | Yes | Yes |
| Replays, profile | Yes | No |
| Map editor | Yes | No (its Custom list offers this project's maps) |
| Mod app and tuning panel | Yes | Yes |

## 2050

### Main menu

| Entry | What it does |
| --- | --- |
| Skirmish | You against up to 7 computer players |
| First game | A coached match against a gentle opponent |
| Campaign | 21 missions in five acts; Easy, Normal or Hard. Missions unlock in order; some let you pick a general or a side |
| Challenges | Eight set battles with bronze, silver and gold medals |
| Play last setup | Repeats your last skirmish |
| Load game, Replays, Profile | Saves; finished matches; skirmishes and wins by faction and general |
| Field Manual (F1) | Rules, keys, factions and units; also **About and terms** |
| Map editor, Options, Credits | See below |

### Skirmish setup

- Four factions (Argent, Kiln, Fray, Null Directive) or Random. Each has three generals, or Standard.
- Up to eight players, by map. Each computer player is Easiest, Easy, Medium or Hard; teams and colours are yours to set.
- Maps: 14 built-in maps (2 to 6 players), **Generate** (2 to 8 players; size, layout, temperate or arid, summer, autumn or winter, water, roads, supply, seed), or **My maps** from the editor.
- Three built-in maps are played on height, with cliffs and ramps: **Stairfell** (autumn; 2 players; a corner shelf each, terraces below, a table hill with a cannon), **Kestrel Vale** (winter; 4 players, 2 against 2; two high shoulders over a river valley) and **Razorback** (4 players; four ridges with broad heads, a gap under each). Height changes where you can walk, not range or damage.
- Starting cash $7,500 to $75,000; build queue size; superweapons none, one or unlimited.
- Ways to win: Annihilation, Decapitation or Domination (needs a map with objectives; the screen shows how many of them your side holds, then the countdown once one side holds them all).
- No rush: off, 1, 3, 5 or 10 minutes.
- **Start at**: join a match already in progress (2 to 45 minutes in), optionally with a quiet opening. The loading screen stays until your own units' art is in.

### In a match

- Mouse: left click selects, right click orders (switchable in Options).
- Keys: number keys select builders, army, aircraft, infantry, vehicles or gatherers until you set your own groups; Ctrl+A selects the army; F5 quicksaves, Shift+F9 quickloads; F6 to F9 go to camera views (with Ctrl, save one). The full list is in the Field Manual, and **Options → Keys** rebinds it.
- **Esc** menu: save, load, options, Field Manual, restart, surrender, exit.
- Music player: top right.
- Tuning panel: **T**.
- After the match: score table and unit MVPs, **Save replay**, play again.

### Options

Volumes; detail, resolution, brightness, interface size, adaptive quality; colour-blind safe player colours and relation colours; scroll speed, keys, right-click orders, double-click guard, retaliation; tips; **Mod Units**.

### Map editor

**Main menu → Map editor.** Start a new or generated map or open a built-in one. The generator makes temperate or arid maps, in summer, autumn or winter. **Map → Season** changes the season of any map of yours: the ground, trees, water and light, never how it plays. Shape height, paint textures, set passability, place objects, roads, bridges and water, set player starts and the computer player's routes. Undo and redo, live checks, test play. Maps can be exported and imported as `.tcmap` files and backed up as one file. Saved maps appear under **My maps** in the skirmish setup.

## Zero Hour

Skirmish against the AI only: no campaigns, Generals Challenge or multiplayer.

- **Install**: on the front door choose your game folder. It is converted in your browser and kept there; nothing is uploaded. **Manage** re-imports, removes, or saves and loads a backup file.
- **Play**: the original menus and command bar, drawn from your files; skirmish with the twelve factions and generals, against Easy, Medium or Hard computer armies, on the official maps or the Custom list.
- **Saves**: from the main menu's Load and the in-game menu.
- It plays your copy's own sounds and music. The music button (top right) picks and reorders tracks.

## Your data

Everything is kept in your browser, so back it up.

| What | How to back it up |
| --- | --- |
| Saves | Saves screen: **Export**, **Export all**, **Import** |
| Replays | **Save replay** on the score screen; **Open file** on the Replays screen |
| Settings, campaign progress, medals | **Options → Export settings** / **Import settings** |
| Maps | Map editor library: export, back up, restore |
| Mods | Mod app: Export |
| Zero Hour conversion | Front door **Manage → Save a backup file** |

Autosaves are written every five game minutes (three kept). The newest 20 replays are kept.

## Downloads (2050)

- The front door says how large the game's art and sound are. Nothing of them is fetched until you accept the terms and choose.
- **Download everything now**: the whole game in the background, while you use the menus or play. Matches then start fast, and later updates come the same way.
- **Download as I play**: each match fetches the armies in it and the rest as it is needed. Its loading screen shows how much.
- The line at the foot of the main menu shows where the download is, and stops it or fetches the rest.

## Fixing problems

- **Options → Reset settings** or **Delete downloads** (from the main menu). Saves and replays stay. Deleted files stay deleted until you start a match or choose to download everything again.
- **Options → Copy log / Save log** collects errors and warnings.
- Official builds have a problem reporter: Cmd+Ctrl+B on a Mac, Ctrl+Alt+B elsewhere. A build made from this repository has none.
- Add `?speedtest` to the 2050 address to measure your machine (about three minutes).

## Modding

- **Mod app** (**Options → Mod Units**, or `mod.html`): change unit, weapon and cost values; keep several profiles; bulk edits, favourites, history with undo; import and export; reset to vanilla. Changes apply to new matches and can be applied to a running one. `?mods=off` starts without them.
- **Tuning panel** (**T** in a match): select a unit, change values, apply; presets can be saved.
- **Overlay files** (`gen.overlay/1`, [format](formats/overlay.md)) are what both editors write, and can be written by hand.
- **From source**: new units, factions, art and missions mean editing the repository ([DEVELOPING.md](DEVELOPING.md), [formats/](formats/)). Code is GPL-3.0; 2050 assets are CC BY-NC-SA 4.0.

## Known limits

- Single player only: no multiplayer.
- Mouse and keyboard; no touch controls. A phone or tablet is told so before the game loads.
- 3D graphics (WebGL). A browser without them gets a page that says what to turn on.
- Use a current Chromium browser (Chrome, Edge, Brave). Firefox and Safari are barely tested.
- Tested on macOS with Apple silicon; Windows and Linux graphics are not yet proved.
- Without room for all of 2050's art and sound, the browser keeps what it can.
- A save or replay from an older version may not load or play.
- The map editor cannot edit Zero Hour maps.
- An active mod also applies to campaign and challenge matches, and a win with a mod active earns no medal.
- The main menu and the Field Manual mention Defensive and Aggressive modes, but every 2050 faction now takes a general, so a mode has no effect.
