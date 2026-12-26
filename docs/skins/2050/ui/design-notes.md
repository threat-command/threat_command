# threat_command front end: design notes

Companion to [`mockups.html`](mockups.html). Open it through any local web server (for example `python3 -m http.server --directory docs/skins/2050` and then `/ui/mockups.html`); the images are the draft renders under `docs/skins/2050/<faction>/`. Views are switchable from the dashed bar at the top, by URL hash (`#landing/returning`, `#landing/new`, `#folder/ready`, `#menu/options`, `#setup`, `#loading/62`, `#hud/kiln`, `#work/prepare/46`, `#work/download-error`, `#work/check`), and `?chrome=0` or the backquote key hides the bar for clean screenshots. A number after a progress job (`#work/prepare/46`) freezes it at that percentage; without one the job runs in about 16 seconds.

`threat_command` is the working title. No product name, logo, font or character from Zero Hour or its publisher is used anywhere. The original game is named only in plain text as "Zero Hour (original)", and its key art is our own (see "Key art for the Zero Hour card" below). No game file names appear on screen; the folder help shows only the usual install locations.

## Point of view

**Graphite plates on the render floor.** Every Skin 2050 render sits on the same charcoal studio backdrop (`#16171b` to `#252429`) with a faint grid floor. The interface ground is tuned to that backdrop, so the art lives inside the UI instead of in boxes, and the grid floor reappears behind the hero art. Panels are matte plates separated by hairlines. One accent, **signal orange**, is the team paint every faction already wears; it marks the primary action, the current choice and keyboard focus. Each faction's own light colour (Argent cyan, Kiln yellow, Fray green) appears only as small lamps and edges, never as fills or glows, so the dark theme never turns into neon on black.

How it sits against solar.io's style guide: the front-end screens behave like a **read app** (few choices, one obvious action, no sidebar), and the skirmish setup and control bar behave like a **work app** (dense, every control visible). It is a single dark theme because the game is dark and the art is lit for charcoal; the guide's "light by default" rule does not fit a game client, and the dark theme follows its "real theme, not neon" rule instead. Nothing from the banned list is used: no gradients as decoration, no glass or blur, no emoji, no terminal look, no stock component styling.

## Views

| # | View | What it does |
|---|---|---|
| 1 | Landing | Two box covers side by side, a matched pair: original key art filling each card, the plain-text title over the art's dark ground, one line and one button. **2050**: "A near-future war of drones, exoframes and directed energy. Runs in this browser.", with the three factions and their lamps beside the button. **Zero Hour (original)**: "Uses your own copy of the original game." Each card ends in a quiet footer row that says where its game comes from. Two player states (mockup bar, or `#landing/returning` and `#landing/new`): **returning**, where the folder is remembered, the Zero Hour button reads "Play Zero Hour" and plays straight in, and the footer shows the folder name small with a "Change game folder" link; **first visit**, where the button reads "Choose your game folder" and the footer says "Not chosen yet". The game played last gets the orange button and starts on Enter (two-paths plan, section 3.1); a first visit defaults to 2050. Keys 1 and 2. |
| 2 | Game folder | The player only points at the folder. Path field (its button is the orange one until a folder is chosen), the result in plain words, a privacy line, and a help column with all the instructions: pick the folder that contains the game, where it usually is (disc or download, The First Decade, Steam, EA app, Mac with Wine or CrossOver, `Program Files (x86)`), and what the browser remembers. Seven states, none with a file list: not chosen; checking ("Looking at this folder", an indeterminate bar); **Found Zero Hour** (with the "This copy has mods installed" choice of playing with or without them, and a line saying a one-time setup comes next); **Not Zero Hour** ("This folder doesn't look like Zero Hour. Pick the folder that has the game in it", for a folder inside the install); **Generals missing**; **current folder** (opened from "Change game folder"; Continue reads "Use this folder"); needs permission. Continue is enabled only for found and current. |
| 3 | 2050 main menu | Numbered menu on the left (Skirmish, Play last setup, Options, Credits, Full screen, Change game), faction spotlight on the right that rotates every 8 s (infantry in front, command building behind) with the faction's one-line identity and its three commands. Options and Credits open as a side sheet. "Full screen" and "Change game" replace a desktop Exit. |
| 4 | 2050 skirmish setup | Three columns. **You**: faction tabs (Argent, Kiln, Fray, Any), the chosen command's render, the four commands (standard plus three sub-generals), colour and team. **Players**: up to 7 more slots (Easy, Medium or Hard AI, or Closed), faction and command, team, colour; a Sides block groups everyone by team and says whether the match can start. **Map**: minimap with coloured start positions, size and terrain, a player-count filter and the map list. The footer holds starting cash, game speed and Start. |
| 5 | Loading | Map name and minimap, players grouped as your side vs the other side with each command's render and colour strip, a gameplay tip, and staged progress. |
| 6 | In-game control bar | Battlefield placeholder with in-world UI (placement footprint, rally flag, selection marquee), top readouts (power used, cash with income), a "unit ready" line, and the bar: power column and radar, portrait and facts of the selection, control groups (wide screens), the 9-slot production queue above the 7 x 2 command grid, and the tooltip. Switch Argent, Kiln and Fray in the mockup bar to see the per-faction accents; Fray hides power because it has no power grid. |
| 7 | Progress | One screen for every job that takes time, between the game folder (or the landing) and the game. **Full version:** the game's art in a framed cover on the left; on the right the job's name, a large percentage with the time left beside it, the overall bar, step or bytes on the left and time so far on the right, then the step list (done with count and time taken, active with its own bar and count, waiting), and a note that pins to the bottom. Jobs: **Preparing your game** (Zero Hour first start: Reading game files, Converting maps, Converting units, Preparing sounds, Ready; "This only happens once. Keep this tab open…"), **Downloading 2050** (1.9 GB, MB/s, Pause and Resume, "picks up where it stopped"), and an error state for each (**Couldn't finish preparing**: Try again or Choose a different folder; **The download stopped**: Try again picks up from 1.12 GB). When a job finishes, the bar turns green, the title says the game is ready and Play unlocks. **Short version** for returning players: the cover, one status line and a thin bar, no buttons (Zero Hour: "Checking for updates", then "Up to date. Starting…"; 2050: "Downloading an update, 22 MB of 42 MB"). |

## Palette tokens

| Token | Value | Use |
|---|---|---|
| `--ground` | `#131417` | Page ground; matches the render backdrops |
| `--well` | `#0d0e10` | Insets: path field, map, radar, empty cameo |
| `--plate` | `#1a1b1e` | Panels |
| `--plate-2` | `#212226` | Controls, selected rows |
| `--plate-3` | `#2a2b30` | Hover |
| `--rule` / `--rule-2` / `--rule-3` | `#2f3136` / `#46484e` / `#5d6067` | Hairlines, control borders, hover borders |
| `--ink` | `#eceae4` | Primary text (warm off-white) |
| `--ink-2` | `#b6b2a9` | Secondary text |
| `--ink-3` | `#958f86` | Labels, hints |
| `--signal` | `#ff8a1f` | The one accent: primary buttons, current choice, focus ring. Same as the renders' team paint |
| `--signal-hi` | `#ffa24d` | Hover and selected-segment text |
| `--signal-ink` | `#1c1005` | Text on signal |
| `--ok` / `--warn` / `--bad` | `#7fc683` / `#e9b24c` / `#f06f55` | Status only, as outline tags and icons |
| `--argent` | `#6fd3ec` | Argent lamp (cyan optics) |
| `--kiln` | `#f2c443` | Kiln lamp (white-hot yellow) |
| `--fray` | `#a9d05e` | Fray lamp (acid-green screens) |
| Player colours | Gold `#ffc21f`, Red `#e0382c`, Blue `#2f6de0`, Green `#2fb34c`, Orange `#f08a22`, Cyan `#29c4d6`, Purple `#8a45c8`, Pink `#ec6fb1` | Unchanged from `PLAYER_COLORS` in `packages/client/src/ui/skirmishSetup.ts` |

Contrast (WCAG ratio, measured): ink 13.2 to 16.1, ink-2 7.5 to 9.1, ink-3 5.0 to 6.0, signal 6.7 to 8.2, bad 5.4 to 6.5 on every ground and plate; signal-ink on signal 7.9. Every text pair passes AA.

## Type

| Role | Face | Setting |
|---|---|---|
| Display (screen titles, "2050", map and unit names, menu items) | **Archivo** variable | width 62.5 to 72%, weight 800, uppercase |
| Labels and buttons | Archivo | width 87.5%, weight 650, uppercase, tracking .06 to .1 em |
| Body and data | Archivo | width 100%, weight 400 to 650, tabular figures |
| File names, paths, hotkeys | **JetBrains Mono** | 400 to 700, only for things you could type |

Both are SIL Open Font License 1.1 (Google Fonts). One family with a width axis carries the whole hierarchy, so the screens read as one system without a second display face. The mockup loads them from Google Fonts; the shipped game should self-host woff2 subsets (Latin) so it works offline.

Scale: root 14 px at 1280 wide rising to 16 px at 1920 (`clamp(14px, 14px + (100vw - 1280px) * .003125, 16px)`). Steps are xs `max(12px, .75rem)`, sm `max(13px, .875rem)`, md 1rem, lg 1.25rem, xl 1.75rem, 2xl 2.5rem, plus clamped display sizes tied to viewport height. Nothing renders below 12 px.

## Shape, motion, layout

- One radius everywhere: 2 px. Panels separate by hairline and tone, not shadow; only floating layers (sheet, tooltip, popover) get a shadow.
- Corner ticks (two L-brackets at opposite corners) frame the things you look *at*: map preview, hero render, radar, and the key-art covers.
- Motion is quiet: 150 ms hovers, an 1.1 s crossfade in the menu spotlight, a 700 ms cash count-up once, a pressed state on cameos, progress bars that ease between updates, a spinning icon on the active step. `prefers-reduced-motion` turns transitions off, stops the spotlight rotation and shows the indeterminate bar as a still, half-tone bar.
- 1920 x 1080 is the design size; 1280 x 720 is checked. Below 820 px of height a short-screen block tightens padding (landing cards, folder help, progress panel) and collapses the Sides block to one line.
- The Zero Hour card is sized from its key art: its width is `(card height - footer) x 0.7556`, the art's aspect, capped at 46% of the row. That keeps the whole cover in view at every size (the mouth at the top edge, the battle, the dark ground the title sits on) without cropping the battle under the text. The 2050 card takes the rest of the row; its art is landscape (4:3) against a card of about 1.27:1 at 1920 x 1080 and 1.32:1 at 1280 x 720, so it fills the card and loses only a few per cent at the sides. Both cards end in the same footer row and stack title, line and button up from it, so the buttons, the lines and the title baselines all line up.
- Text over the art sits on a scrim in the cover's own ground colour (a gradient over the lowest 36 to 40% of the Zero Hour cover and 42% of the 2050 cover, whose battle runs lower in the frame) and a soft text shadow. Measured without the shadow, against the brightest 2% of background pixels under each line: Zero Hour title 8.9:1 at 1920 and 7.5:1 at 1280, the "Uses your own copy" line 16:1; 2050 title 6.0:1 at 1920 and 5.5:1 at 1280, its line 15.9:1 and 14.5:1, faction names 16:1, faction descriptions (ink-2) 9.3:1. The descriptions drop out below 1500 px wide, where the names alone fit beside the button. "(original)" uses ink rather than ink-2 inside the cover, because ink-2 fell to 3.3:1 over a tracer flare at 1280. The control bar is `min(14rem, 27vh)` tall and every cameo is sized from that height, so the 7 x 2 grid always fits. Control groups appear at 1500 px and wider.

## Components

Buttons (primary, secondary, ghost; sm, md, lg; a disabled primary turns neutral grey rather than dim orange) with an inline keycap; outline status tags; small-caps labels; plates; corner ticks; faction lamp; select (native, restyled, dark popup via `color-scheme`); segmented control (radio group); switch; range with value; path field with tone border; key-art cover (art, scrim, title in plain type, corner ticks); card footer row (where the game comes from, with a quiet link); progress job (large percentage, time left, overall bar that turns grey when paused, red when stopped and green when done, step or bytes line, time so far, step list with done, active with its own bar, paused, waiting and stopped rows); short progress (cover, one status line, thin bar); indeterminate bar; notice (warn, bad, neutral) with actions; faction tab; command row (render, name, one line); hero frame; player slot row with a player-colour edge; colour popover (taken colours disabled and named); Sides block; map preview and map list rows with player-count tag; player card; staged progress bar; HUD readout; "unit ready" line; control-bar plates; cameo with states (available, building with sweep and count, unaffordable with cost strip, locked with reason, upgrade with corner tab, command, empty); queue slot; tooltip (role, strong vs, weak vs, what is missing); control-group chip; radar frame with camera outline and event ping; in-world placement footprint, rally flag and marquee.

## Per-faction accents

| | Argent | Kiln | Fray |
|---|---|---|---|
| Lamp | cyan `#6fd3ec` | yellow `#f2c443` | green `#a9d05e` |
| Control-bar band | light ceramic edge | yellow and graphite hazard stripe | rust and sand weld seams |
| Faction tab icon | Sabre | Ram | Magpie |
| Commands (render used) | Argent standard (Conductor), Overwatch (Nova), Lightline (Glare), Skyward (Kestrel) | Kiln standard (Anvil), Hammer (Bastion), Legion (Rotor), Crucible (Advanced Fusion Furnace) | Fray standard (Magpie), Venom (Venom Partisan), Rubble (Trojan), Veil (Partisan) |
| Menu spotlight | Warden, Command Hub | Levy, Command Bunker | Partisan, Compound |
| Factory shown in the bar | Foundry: 8 units, Kite Gun, Spike Missiles | Assembly Plant: 9 units, Rail Rotors, White Thermite | Chop Shop: 11 units |
| Power readout | shown | shown | hidden (no power grid) |

The rest of the interface stays identical across factions, so a player switching sides never relearns the layout.

## Keyboard

Every control is a native button, select, radio or range, so Tab order and arrow keys work without custom code. Added keys: landing `1` and `2`, and `Enter` starts the game played last; `Esc` goes back (and closes the colour popover or a sheet first; on the progress screen it cancels); `Enter` triggers the screen's primary action when nothing is focused (Play once a job finishes, Try again after an error); main menu arrow keys move through the list and `F` toggles full screen; in game, the letter on each cameo presses it and `F10` opens the menu. In the colour popover, arrow keys move without committing and Enter or Space commits. Focus is a 2 px signal-orange ring (an ink ring on orange buttons).

Screen readers: the progress screen's overall bar is a `progressbar` whose value text reads like "46%, about 1 minute 40 seconds left"; each step says "done", "in progress", "paused", "waiting" or "stopped" after its name; one polite status line announces step changes, pause and completion (not every tick), and an error notice is an `alert`.

## How this maps onto the current code

- `apps/game/src/ui/startScreen.ts` becomes the landing (two choices instead of one Skirmish button plus a folder button). The card states come from the install store (two-paths plan, section 3.1): Zero Hour "installed" is the returning card, "not installed" the first-visit card; the remembered folder name and the last game played come from IndexedDB and `localStorage`.
- A new folder screen wraps `pickDirectory()` and the folder-input fallback in `packages/client/src/data/`. Its plain-word result comes from the importer's detector and `findBaseDirectory()` (found, not Zero Hour, Generals missing); "with mods or without" maps to the `profile` the backend already passes to `planLoadOrder` (stock swaps in `X.big.stock.bak` and drops `!`- and number-prefixed mod archives).
- The progress screen is one component fed by a job description (steps with an estimated duration each, so the percentage and the time left agree) and by progress events. Preparing your game is the intake's convert step (two-paths 5.1, step 5): steps map to the importer's stages, counts to units and maps converted, and "picks up where it left off" is the store committing stage results as they finish. Downloading 2050 is the 2050 pack download into the same store, with ranged requests for resume. The short version is the start-up check for an importer or pack update (two-paths 4.3).
- `apps/game/src/ui/setupScreen.ts` keeps its structure (map list with preview, one row per start, cash) and gains: the You panel, a command per slot, a team per slot, game speed, and the Sides summary. `SetupModel` needs `team`, `command` and `speed`; `problems()` gains the "everyone on one team" rule. 2050 has 3 factions x 4 commands = 12 sides, the same count as Zero Hour's 3 + 9, so `SIDE_CHOICES` can swap per skin.
- `apps/game/src/ui/controlBar.ts` keeps its layout exactly (power and radar, portrait and facts, 9-slot queue over the 7 x 2 grid) and takes the restyle; the control-group strip and the upgrade-cell treatment are additions.

## Key art for the Zero Hour card

[`art/original-commander.webp`](art/original-commander.webp) (1280 x 1694). It gives the feel of the original game's box without using any of it: an anonymous commander whose face is cut off above the mouth, standing over a 2003-era desert battle (generic tanks, technicals, a dirt bike, an attack helicopter, a jet, fireballs, burning oil derricks), painted in a saturated, gritty box-art style. There is no logo, lettering, publisher name styling, font or character from the original. The title is set in our own type over the art's dark ground.

Made with Nano Banana 2.1 Advanced (`google/nano-banana-2-1-advanced`) on Wiro through the relay tool `/misc/wiro/run_model`: 2K, 3:4, thinking level high, PNG. Four attempts (about $0.27 in total); the third was used.

System instructions (all four): *You create original key art for video-game box covers. Every image is a single full-bleed illustration with no typography, no logos, no watermark, no UI and no frame. Never reproduce existing game characters, logos or trademarks; invent everything.*

| # | Prompt (short form) | Result |
|---|---|---|
| 1 | Text to image. Portrait box cover for an early-2000s modern-war RTS. Top half: anonymous commander from the chest up, frame cut just below the nose, dark charcoal-olive dress uniform, gold epaulettes, ribbons and three medals, arms folded, pale hazy sky. Bottom half: desert battle from a high angle (tanks firing, pickup technicals, dirt bike, helicopter, jet, orange fireballs, smoke, ruined village). Bottom fifth in shadow for text. Saturated, painterly-photographic 2003 box-art style. No text, logos, flags, insignia, border or badge shape. | Good battle, but flat lighting and the battle runs to the bottom edge, so text would cover it |
| 2 | Text to image. Same subject: towering general, three-quarter turn, hands behind his back, cropped just above the mouth, navy-black uniform with gold epaulettes and braid; battle in the lower half advancing toward the viewer, burning oil derricks on the horizon; lower edge darkening into smoke. | Strongest look, but the tank column sat in the bottom quarter, under where the title goes |
| **3** | **Image edit of attempt 2** (passed as `inputImage`): keep its style, palette, uniform and battle; crop just above the mouth; commander in the top 45%; replace the badges with invented medals; move the battle into the band between 40% and 68% of the height; make the bottom 32% a dark, low-detail foreground of shadowed dune and smoke for text. | **Used.** Battle lifted clear of the title area, dark ground at the bottom. The model still showed the base of the nose, so the top 28 px of the 2400 px original were cropped off to put the frame edge just above the upper lip |
| 4 | Text to image with the same three-band layout written out (commander top 45%, battle 40–68%, dark ground bottom 32%), arms folded. | Composition right, but the battle was small and distant, and one chest badge read as a national flag |

## Key art for the 2050 card

[`art/2050-commander.webp`](art/2050-commander.webp) (1920 x 1410) is the pair to the Zero Hour cover. It keeps the same three bands (an anonymous commander cut off above the mouth, the battle below him, dark ground for the title), the same warm backlit haze and the same gritty painted finish, but it is set in 2050. The commander wears the 2050 command uniform: matte white and grey ceramic plates over a dark undersuit, orange team stripes, cyan status lights and a headset with a boom mic. The battle is on a cracked salt flat, with a wrecked solar farm, fallen wind turbines and a glass city on the horizon. It shows our own units as their concept renders draw them: the Argent Sabre firing its coilgun with Warden exoframe infantry beside it, the Kiln Anvil firing a plasma bolt, the Fray Magpie with Tick crawler drones, the Mantis gunship, a Kite drone, and a Conductor sending a swarm of quadcopter drones across the sky, with directed-energy beams over the field. There is no text, logo or insignia, and nothing from Zero Hour.

It is landscape (4:3) because the 2050 card is wider than it is tall (see "Shape, motion, layout"). The progress screen's portrait frame shows the centre of it: the commander, the Sabre and the Wardens.

It was made with Nano Banana 2.1 Advanced on Wiro through `/misc/wiro/run_model`, at 2K, 4:3, thinking level high, PNG, with the same system instructions as the Zero Hour art. The unit renders were passed as `inputImage` by their hosted URLs from `<faction>/concept-urls.txt`. There were four attempts (about $0.33 in total), and the fourth was used. An earlier submission of attempt 1 failed with a Cloudflare 520 from the Wiro endpoint and returned no task, so it is not counted.

| # | Input images | Prompt (short form) | Result |
|---|---|---|---|
| 1 (task 4737730) | Zero Hour cover (style only), then the Sabre, Anvil, Magpie, Mantis, Kite, Bison, Warden, Conductor and Tick renders | Text to image, landscape. Image 1 is a style reference only: copy its painterly-photographic finish, haze, smoke, warm backlight and three-band layout, never its subject. The other images are our units, to be painted exactly as designed. Top 45%: a towering anonymous commander, centred, with the frame cut above the upper lip, arms folded, in the 2050 command uniform (ceramic plates, graphite undersuit, orange stripes, cyan lights, boom-mic headset), against a dusk sky going from amber to slate blue. 40–70%: the battle on a cracked salt flat (wrecked solar farm, fallen turbines, a hazy glass city). The Sabre fires its coilgun with Wardens beside it, the Anvil fires a plasma bolt with the Bison behind it, the Magpie advances with Ticks, the Mantis swoops in, a Kite hovers and the Conductor sends its drone swarm, with laser beams and plasma flashes. Bottom 30%: dark, low-detail ground for the title. | Every unit was recognisable and the bands were right. But the finish was clean and cartoon-like, unlike the Zero Hour card, and the Conductor and the Ticks were giant |
| 2 (4737774) | Attempt 1 and the Zero Hour cover | Image edit. Keep the composition and repaint it in the finish of image 2 (style only). Crop above the lip, make people a third of a tank's height, add a dense drone swarm and cyan laser beams. | Warmer and closer in palette, but it borrowed a dirt bike and a 2003-era attack helicopter from the style reference, and the finish stayed cartoon-like |
| 3 (4737825) | Sabre, Mantis, Anvil, Magpie, Conductor, Warden, Kite and Tick renders (no style image) | Text to image with the same layout. The finish is described in words instead: "a cinematic, painterly-photographic box-cover painting in the manner of early-2000s PC strategy-game box art … not a cartoon, not cel-shaded, no outlines, not a clean 3D render". The battle scale is set (tanks one-seventh of the width, soldiers a third of a tank's height), the Conductor is a small figure on the ground with its swarm streaming across the right of the sky, and the prompt adds "no motorbikes, pickups, jets or 20th-century vehicles". | The scale, depth and atmosphere were right, but the finish was still a little clean beside the Zero Hour card |
| **4 (4737885)** | **Attempt 3** | **Image edit. Keep everything. Push the finish toward a saturated, gritty early-2000s box painting: skin texture and stubble, worn and chipped ceramic armour, film grain, softer edges so the units sit in the dust, and a stronger golden backlight. Crop above the upper lip and darken the lowest 30%.** | **Used.** It has the same composition as attempt 3, with the gritty finish and warm backlight that make it read as a pair with the Zero Hour cover. The model still showed the base of the nose, so the top 30 px of the 2400 x 1792 original were cropped off to put the frame edge just above the upper lip. It was then resized to 1920 px wide and saved as WebP at quality 80 |

## Art and assets needed for the build

1. **Alpha cut-outs** of every render used in menus (spotlight, hero frame, player cards). The current renders have opaque backdrops; the mockup overlaps them with `mix-blend-mode: lighten`, which only works because the backdrops are dark.
2. **Key art at full size**: both covers are web exports (Zero Hour 1280 px wide from Wiro task 4735773, 2050 1920 px wide from task 4737885). Keep the 2K originals for 2x exports, and make 16:9 variants if the art is ever used as a full-screen backdrop.
3. **Menu spotlight tableaux** per faction (infantry, vehicle, command building on one floor), 2560 x 1440 with alpha, optionally a slow loop later.
4. **Faction and command emblems**: 3 faction marks and 9 command marks as single-colour glyphs in a tile, for tabs, slot rows, cards and the score screen. None exist yet; they must be original.
5. **Upgrade icons**: one per upgrade (Argent 20+, Kiln 15+, Fray 15+). The mockup reuses the unit's icon with a corner tab, which will not scale to upgrades that are not tied to one unit.
6. **Special power icons**: Argent 11, Kiln and Fray equivalents, plus the general's-power panel art.
7. **Command icons**: rally, sell, stop, guard, attack-move, repair, evacuate, set-waypoints; one SVG set at 24 px stroke to match the interface icons.
8. **Cameo set**: the icon512 crops are good; they need a consistent framing pass (subject size, same floor tone) and 128 and 256 px exports.
9. **HUD materials**: the three band textures (Argent ceramic, Kiln hazard stripe, Fray rust and welds) as tileable 2x images or 9-slice frames, plus corner hardware.
10. **Cursors**: default, select, move, attack, cannot, place, rally, sell, repair, hack (Fray), in two sizes.
11. **In-world UI**: selection brackets, health bars, veterancy marks, placement grid (valid and blocked), waypoint markers, radar pings.
12. **Map previews**: a baked minimap and start positions for each 2050 map, plus a loading backdrop per map if wanted. The map names in the mockup (Salt Flats, Dry Dock, Ridgeback, Glass Canyon, Spillway, Ash Basin, Twin Rivers, Long Shore, Meridian) are placeholders for maps that do not exist yet.
13. **Wordmark and icon**: the orange tile with a drawn "t_" glyph is a draft; finalize it as SVG plus favicon and app-icon sizes once the product name is settled.
14. **Fonts**: Archivo and JetBrains Mono woff2 subsets, self-hosted.
15. **UI sounds**: hover, select, back, error, "unit ready" chime per faction (see `../audio.md` for the voice side).

## Open questions

- Should a slot be able to pick "Kiln, any command" (random command within a faction) as well as fully random?
- Game speed values: what do Slow, Normal and Fast map to in sim ticks?
- How many teams: the mockup offers four.
- Does the Zero Hour (original) path get its own main menu in this same shell (neutral accent, no 2050 art), or go straight to its skirmish setup? Until that is decided, the mockup's Zero Hour flows end in the 2050 skirmish setup as a stand-in.
- 2050's size (1.9 GB) and every time estimate on the progress screen are placeholders: Zero Hour's from the two-paths plan's estimate of 1 to 3 minutes for a parallel convert, 2050's at 8.4 MB/s.
- Not mocked up yet: the "Save a backup file?" offer at the end of Preparing your game (two-paths 4.2), a "Not enough space in this browser" error, and the "Refresh available" state for an older install (two-paths 4.3).
