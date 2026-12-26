# Skin UI data (`zh-skin/ui/*`, `zh-skin/strings/en.json`)

**Owner:** WP-D · **Plan:** `docs/plans/milestone-5.md` sections 3.10, 6.12 step 2 · **Schemas:** `packages/packs/schemas/{ui-images,ui-cameos,strings}.schema.json`, rendered from the tables in `packages/packs/src/validateUi.ts`; types in `packages/packs/src/ui.ts` · **Importer:** `packages/importer/src/skin/ui/*`, called from `writeRuleset` in `pipeline/importPacks.ts` (so `--only rules` writes them too).

The control bar (decision S2: our own DOM layout, no `ControlBar.wnd`) draws the original cameos. The importer's skin phase reads every `MappedImage` INI of the loaded archives (`Data/INI/MappedImages/**`, stock profile = `INIZH.big.stock.bak`), keeps the images that some cameo draws, converts their atlas pages to PNG once, and moves the cameo and label lines out of `zh-skin/unmapped.json`.

## `ui/images.json` (`gen.ui-images/0`)

```json
{ "schema": "gen.ui-images/0", "atlases": ["sauserinterface512_001"],
  "images": [{ "name": "SACDozer_L", "atlas": "sauserinterface512_001", "rect": [123, 393, 120, 96], "rotated": false }] }
```

- `atlases`: lowercase texture stems, sorted. The page of an atlas is `ui/atlas/<id>.png`: the whole TGA, RGBA, unmodified.
- `images`: sorted by lowercase name; lookups are case-insensitive (the INI spells names inconsistently). A later definition of a name replaces an earlier one (VFS key order = load order).
- `rect = [x, y, w, h]` in page pixels, `w = Right - Left`, `h = Bottom - Top` (EA `Image::parseImageCoords`, `Image.cpp:55-100`): the rectangle is `[Left, Right) x [Top, Bottom)`.
- `rotated` = `Status = ROTATED_90_CLOCKWISE`: ImagePacker turned the artwork a quarter turn **clockwise** to fit the page, so the picture is `h` wide and `w` high. Recover it by turning the stored rectangle a quarter turn counter-clockwise: `out(x, y) = page(rect.x + (w - 1 - y), rect.y + x)` for `x < h`, `y < w`. The client's `cropAtlas` (`@threat-command/client/ui/atlas`) is the reference implementation, tested on a synthetic atlas. (Stock data has no rotated image among the cameos; the rule is kept for installs that do.)
- The atlas page comes from `data/<language>/art/textures/` first (those copies are what the game loads), then `art/textures/` [precedence from the game's file-system order; the stock `SAUserInterface512_004/005` pages exist only in the localized archive].

## `ui/cameos.json` (`gen.ui-cameos/0`)

One record per ruleset object, upgrade or command that has a cameo or label, sorted by `kind` then `id`:

| Field | From | Meaning |
|---|---|---|
| `kind` | the leftover entry | `objects`, `upgrades` or `commands` |
| `id` | the leftover entry | ruleset id (`zh.Command_ConstructAmericaPowerPlant`) |
| `buttonImage` | `ButtonImage` | build-button / unit-button image name; `null` when absent or `None` |
| `selectPortrait` | `SelectPortrait` (objects) | large portrait shown for the selection |
| `upgradeCameos` | `UpgradeCameo1..5` (objects) | ruleset ids of upgrades, in slot order; once owned, the upgrade's own `buttonImage` is drawn on the portrait |
| `textLabel` | `TextLabel` (commands) | key in `strings/en.json` (button name) |
| `descriptLabel` | `DescriptLabel` (commands) | key in `strings/en.json` (tooltip) |

An image name that no `MappedImage` defines stays as written; the pack rule is **missing cameo, placeholder tile with the label**. The stock data has two such commands among those reachable from the USA and China (`Command_HiddenConstructAmericaJetAircraftCarrierRaptor` has no record at all, `Command_ConstructAmericaInfantryBiohazardTech` has no `ButtonImage`).

Only top-level lines of an entry move; a `ButtonImage` inside a nested block stays in `unmapped.json`, as does every other line, and an entry with nothing left is dropped. The first-time effect on the stock leftovers: 4,660 lines move, so `unmapped.json` and `cameos.json` never count a line twice.

## `strings/en.json` (`gen.strings/0`)

`{ "schema": "gen.strings/0", "language": "English", "strings": [{ "key": "controlbar:constructamericapowerplant", "value": "Power &Plant" }] }`. Keys are lowercase (CSF labels are case-insensitive), sorted, unique; only the labels that cameos name are written (628 in the stock install). Values are the CSF text verbatim: `&` marks the hotkey letter (the client underlines it) and `\n` is a line break. Seven labels that stock command records name are not in the CSF (typos in the original data); the importer counts them (`uiStringsMissing`) and the client shows the key's last segment.

## Import report

`import-report.json` totals gain `uiCameos`, `uiCameoLines`, `uiImages`, `uiImagesUnresolved`, `uiAtlases`, `uiAtlasesMissing`, `uiStrings`, `uiStringsMissing`, `uiMappedImageDefs`, `uiMappedImageRedefined` (full import only; `ImportResult.ui` carries them in both modes together with the lists of unresolved images, missing atlases and missing strings).

## Milestone 6: the client (WP-D)

What the game client draws and reads in Milestone 6 (plan `docs/plans/milestone-6.md` section 7.4). The pure models are in `packages/client/src` with tests in `packages/client/tests`; the DOM and Babylon parts are `apps/game/src`.

**Protocol v3.** The worker encodes every snapshot for player 1 (`state-hash.md` "Snapshot"): objects the player cannot see are not in it, fogged structures are ghost rows (`sight` 1), the shroud grid is sent when a cell changes. The store (`snapshotStore.ts`) keeps `Pose.ghost`, `stealthOpacity`, `aflame`, the latest `shroud` grid and `shroudRev`. Events are filtered the same way (`eventsForViewer`, `vision.md`). The worker also posts `gameOver` (winners and every player's numbers; once for the local player's own defeat while others play on) and, for `?debug=ai`, `aiDebug`.

**Player colours.** Eight, `PLAYER_COLORS` in `ui/skirmishSetup.ts` (Gold, Red, Blue, Green, Orange, Cyan, Purple, Pink; stand-in values until the importer carries `MultiplayerSettings.ini`). The snapshot's player block carries the colour index; units take their team colour from it.

**Setup screen.** `SetupModel`: one slot per start position of the map (at most 8), each Human (exactly one), Easy, Medium or Hard AI, or Closed; side (USA or China), colour (unique among open slots; choosing a taken one swaps), start position (a number or Random; unique: taking a held one leaves its holder on Random, so placing one player never moves another), start money (5,000 / 10,000 default / 20,000 / 50,000 [unverified list]). `requestOf` makes the human player 1 and the AIs players 2... in slot order and resolves Random with a supplied random source. QA parameters of the page URL: `map=<id>`, `faction=usa|china`, `ai=easy|medium|hard|none`, `opponents=<n>`, `color=<0-7>`, `aicolor=<0-7>`, `start=<n>`, `aistart=<n>`, `cash=<n>`, `setup=1` (show the screen), `autopilot=<difficulty>`, `debug=ai`, `fog=0`, `instancing=1`.

**Shroud renderer.** `render/shroudLayer.ts`: one post-process multiplies the picture by the shroud texture (clear 255, fogged `FogAlpha` 127, shrouded 0; RGBA rather than R8 because an R8 row of 51 bytes breaks the 4-byte upload alignment). World positions come from a camera-space depth pass over the terrain patches only; objects taller than their footprint therefore read the ground behind them, which can move a fog edge by a few cells on tall objects. Ghosts are drawn with a grey overlay.

**Minimap.** `ui/minimapModel.ts` (marks, layout, camera outline, pings) and `ui/minimap.ts` (canvas). The terrain picture is baked once per map by `map/minimapBake.ts` from the base texture colour of each cell (`cells.png` base slot, mean colour of the class image), a slope shade and the standing water below its sheet height; fog is drawn over it. Marks: own and allied always; anyone else only on ground the viewer sees (ghosts on fogged ground, faded); structures 4 px, units 2.5 px; shells, passengers and the dead never. Left click or drag moves the camera, right click orders the selection there, a `damaged` event on an own object pings (3 s life, no new ping within 2 s and 250 units of a live one [the original's throttle is unverified]). Nothing is drawn while the radar is off.

**Screens.** Start screen (`startScreen.ts`), setup (`setupScreen.ts`, with a relief preview and the start positions of the picked map), end screen (`endScreen.ts`: Victory or Defeat, game time, one row per player with units and structures built, lost and killed and money earned from `StatsTracker`, buttons Watch and Return to setup).

**Input and unit layer.** Control groups (`input/groups.ts`: Ctrl+1..9 assign, 1..9 recall the live members, Shift+n add, a second tap within 350 ms centres the camera); button hotkeys (`ui/hotkeys.ts`: the underlined letter of an enabled button clicks it); health bars for selected, hovered and hurt own objects only (`render/overlayRules.ts`, drawn over the scene), selection rings, veterancy chevrons (stand-in drawing until WP-C's `SCVeter1..3` images land), a muzzle flash on each `weaponFired` (a soft burst at the barrel for 60 ms), projectiles as small tracers without bars or rings, aircraft banking derived from the turn, grey ghosts, stealth opacity. Placed map structures the sim took over are hidden in the scenery layer, so a destroyed one leaves no copy behind.

**Audio.** `audio/cues.ts` maps events to cues (`fire`, `death.unit`, `death.structure`, `ack.select|move|attack`, `eva.unitReady|buildingComplete|upgradeComplete|baseUnderAttack|unitUnderAttack|lowPower|victory|defeat`), throttled by name (35 ms for gunfire, 20 s for a base-under-attack warning) and panned and attenuated from the camera target; `apps/game/src/audio/player.ts` plays them through one Web Audio context. Sounds come from the skin's `audio/events.json` when it exists (a record or list of `{files, volume, limit}` by cue name, optionally `name:variant`); otherwise a synthesised stand-in plays. `M` mutes.

**Instancing (`?instancing=1`, off by default).** One decoded container per (model, team colour) with shared materials and hardware instances for the plain meshes; the colour remap and material flags are applied once and UV scrollers tick once a frame. Measured with 439 objects: draw calls per frame 1,724 to 343, materials 1,605 to 173.
