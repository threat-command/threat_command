# UI layout documents (`gen.ui-layout/0`, `gen.ui-schemes/0`, `gen.ui-fonts/0`)

Skin documents of the Look milestone (plan 5.7). Types: `packages/packs/src/uiLayout.ts`. Validators and JSON Schemas: `packages/packs/src/validateUiLayout.ts`, `packages/packs/schemas/{ui-layout,ui-schemes,ui-fonts}.schema.json`. Importer owner: WP-C (`packages/importer/src/skin/ui/`, the `.wnd` reader in `packages/formats/src/wnd/`). Readers: `packages/client/src/ui/wnd/` (models) and `apps/game/src/ui/wnd/` (the DOM renderer), WP-D.

Engine code binds behaviour to **roles** only (`WND_ROLE_MAP`, decision L-D6). EA's callback names are not in these documents.

## `zh-skin/ui/layouts/<layout>.json`

One file per `.wnd` (80 in stock, 1,667 windows). `{ schema, id, creationRes [w,h], windows[] }`; `id` is the lowercase file stem (`controlbar`, `mainmenu`). `windows` is a flat list, parents before children.

| field | meaning |
|---|---|
| `name` | the window's own name (`ControlBar.wnd:ButtonCommand01`), unique in the layout, case-insensitive |
| `parent` | index of the parent window or null |
| `role` | engine role (`commandButton[0]`, `radar`, `menu.skirmish`) or null for decoration; a role names one window |
| `gadget` | `user button checkbox radio combo list slider entry text progress track` |
| `mouseTrack` | `MOUSETRACK` is among the styles |
| `status` | `STATUS` flags in camel case |
| `rect` | x, y, width, height in creation-resolution pixels, screen coordinates |
| `label`, `tooltip`, `tooltipDelayMs` | string keys of `strings/en.json` |
| `font`, `textColors` | `{ face, size, bold }`; enabled, disabled and hilite `{ color, border }` as RGBA |
| `draw` | `{ enabled, disabled, hilite }`, each exactly nine `{ image, color, border }` (image names of `ui/images.json`) |
| `data` | the gadget block: `list`, `combo`, `slider`, `radio`, `entry`, `text`, `tab`, or null |
| `headerTemplate` | list header template name or null |

## `zh-skin/ui/schemes.json`

`{ schema, schemes[] }`: the 14 `ControlBarScheme`s (`America8x6` ... ) and the `ShellMenuScheme`. A scheme has `id kind side creationRes` and `images` (`queueButton rightHud genBarIn genBarOn expBarForeground genArrow commandMarker powerPurchase toggleUp/Down In/On/Pushed`), `colors` (`commandBarBorder buildUpClock buttonBorder Build/Action/Upgrade/System`), `buttons` (`options idleWorker buddy beacon general uAttack minMax`, each with enabled, highlighted, pushed, disabled images), `rects` (x, y, width, height) and `parts` (the `ImagePart` layers: image, position, size, layer 0..5). A role appears at most once per list.

## `zh-skin/ui/fonts.json`

`{ schema, fonts[], resolutionFontAdjustment, unicodeFont }`: one entry per `(face, size, bold)` the layouts use (24 in stock) with a CSS font stack (decision L-S3: system faces by name, EA's fonts are never shipped), `Language.ini`'s `ResolutionFontAdjustment` (0.7) and `UnicodeFontName`.

## How the stock install maps (WP-C importer, measured)

- **Parents are EA's.** The reader replays `GameWindowManagerScript.cpp`'s parent stack: `CHILD` creates and pushes the window, `parseChildWindows` reads `WINDOW` blocks until the first `END` or `ENDALLCHILDREN`, and `parseGameWindow` then goes on reading to the window's own `END`, so a child that has children does not close its parent's list (the first version of this reader got that wrong and left 315 windows at the top level; `LowResWin` and `ParticleCapWin` of `OptionsMenu.wnd` now sit in `WinAdvancedDisplayOptions`). Nothing is dropped: all 1,667 windows are present. Rectangles are screen coordinates, so a renderer never needs the parent for placement; `parent` matters for hide, enable and z-order propagation, exactly as in the game.
- **Unnamed windows.** 126 windows write `NAME = "File.wnd:"` with nothing after the colon. They are kept as `File.wnd:#<order>` so names stay unique; no role is mapped to them.
- **Fonts.** `Generals` is Arial (decision L-C1). `font` is the face the engine draws with: the window's `HEADERTEMPLATE` (`HeaderTemplate.ini`, the language folder) replaces `FONT`, as at `END` in the parser. `fonts.json` lists both the `FONT` variants and the template variants.
- **Gadget part draw data** (list box buttons and slider, combo parts, slider thumbs) is read by the raw reader (`partDraw`) and its image names are imported, but the layout schema has no slot for it; WP-D draws those parts from the gadget defaults.
- **Roles.** `WND_ROLE_MAP` (`packages/importer/src/skin/ui/wndRoles.ts`) has the control bar, the promotion panel's rank buttons (`promotion.rank1[0..3]`, `rank3[0..14]`, `rank8[0..3]`), the score screen's player rows (`score.row.<field>[i]`) and more: the control bar, the three shortcut bars, the promotion panel, the cameo tooltip, and the skirmish loop screens (main menu, setup, map select, options, quit, message box, victory, defeat, score, load screens). Indexed roles are `name[i]`, 0-based; a role names one window of its layout.
- **Schemes.** 14 control bar schemes of `ControlBarScheme.ini`, the engine's `Default` control bar scheme (`Data\INI\Default\ControlBarScheme.ini`, loaded first by the game), and the shell scheme `MainMenu` (an empty block in stock): 16 entries.
- **Images.** The image keep-set is cameos, `.wnd` windows (217 distinct names), schemes and the images EA's code draws (power bar, general's experience bar, button overlays, stars, chevrons, load bar, score backdrops, logos, portraits: `codeDrawn.ts`). 63 of those names (61 from layouts and schemes, 2 of the code-drawn list) have no `MappedImage` block anywhere in the install (`SCBigButton`, `PushButtonEnabled`, `ProgressBar*`, `VSlider*` ...), so EA cannot draw them either; they are listed as unresolved in the import report. A mapped image whose newest definition names a texture the install lacks falls back to the older definition, and a texture may be a `.tga` or a `.dds` of the same name.
- **Strings.** Labels the layouts name that the CSF table knows (349 of 381) are added to `strings/en.json`; the rest are literals (`Static Text`, `NUMBER:0`).
