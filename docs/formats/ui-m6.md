# Multiplayer UI data and veterancy badges (Milestone 6, WP-C)

**Owner:** WP-C (importer `skin/ui/m6.ts`, packs `ui.ts` / `validateUi.ts`, schema `schemas/ui-multiplayer.schema.json`). The general UI pages are `docs/formats/ui.md` (WP-D's).

## `zh-skin/ui/multiplayer.json` (`gen.ui-multiplayer/0`)

From `Multiplayer.ini`: `colors` (the eight `MultiplayerColor` blocks in menu order: `id`, `rgb`, `nightRgb` as 0..255, `tooltip` the string key), `startingMoney` (the `MultiplayerStartingMoneyChoice` blocks: `value`, `default`; stock 4 choices, default 10,000) and `settings` (`startCountdownSeconds`, `maxBeaconsPerPlayer`, `useShroud`, `showRandomPlayerTemplate`, `showRandomStartPos`, `showRandomColor`). The colour tooltips are added to `strings.json` (eight strings).

## Veterancy images

`SCVeter1`, `SCVeter2`, `SCVeter3` (the rank badges) are added to `ui/images.json` and the atlas in the same way as the cameo images (stock total 416 images).
