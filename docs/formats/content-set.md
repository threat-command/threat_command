# The game manifest and the content set (`gen.game/0`, two-paths TP3)

A game is described by `content/games/<id>.json`. The page reads it into a **content set** (`packages/client/src/content/contentSet.ts`, `contentSetOf`) and asks the content set, never a literal, for everything that differs between games. This is the TP3 slice of `gen.game/0`; the front door and the layer/slot resolution (`layers`, `resolveRequirements`) are TP1 and TP2.

```json
{
  "schema": "gen.game/0",
  "id": "zh",
  "label": "Zero Hour (your copy)",
  "namespace": "zh",
  "packs": { "rules": "zh-rules", "maps": "zh-maps", "skin": "zh-skin" },
  "layers": [{ "install": "zh", "profile": "stock" }],
  "roster": "zh-all-sides",
  "rosterAliases": { "core": "zh-core-m6", "m6b": "zh-usa-china-m6b" },
  "ui": { "kind": "wnd", "fallback": "html" },
  "setup": { "defaultMap": "zh.tournament-desert", "maps": "official", "sides": [ { "key": "usa", "faction": "zh.FactionAmerica" } ] }
}
```

| Field | Meaning | Read by |
|---|---|---|
| `id`, `label` | the game's id and the name the person sees | the content set, the front door |
| `namespace` | the text before the dot of the game's ruleset ids (`zh` for `zh.AmericaTankCrusader`) | `mapIdOf` (a bare `?map=` slug), `localName` |
| `packs` | the directory names of the ruleset, maps and skin packs | `PackContentSource`, the map file router, the tuning panel's overlay target |
| `layers` | where the data comes from; a game made of packs lists them, an install game has an `install` layer; a game other than `zh` may not have one | TP1 and TP2 (carried here, not read by TP3) |
| `roster`, `rosterAliases` | the roster file (`content/rosters/<stem>.json`) a match plays, and the `?roster=<alias>` stems | `matchRoster` |
| `ui.kind` | `wnd` for a game that brings EA-style layouts, else `html`; `?ui=` overrides it | the UI mode default (`parseLookParams`) |
| `frontDoor` | `card` (default) offers the game on the front door and in `?game=`; `none` for a game the page cannot boot yet (the headless test game); `routeOf` and the cards read this, so `?game=` has one source of truth | `frontDoor/route.ts` |
| `setup.defaultMap` | the map the setup screens select first | `setupScreen`, the `.wnd` shell |
| `setup.modes` | an ordered list of `{ key, label, upgrade }`: the skirmish modes a player picks from (P5). The first is the default; `upgrade` is the player upgrade the sim grants at tick 0 to a slot with that mode (`SkirmishSetup.modeUpgrades`, `SkirmishSlot.upgrades`). Absent for a game without modes (Zero Hour): no Mode control, nothing granted. `random` is the setup's own pick for an AI slot and may not be a key | the 2050 setup (`setupModel.ts`, `screens/setup.ts`), `modeUpgradesFor` |
| `setup.sides` | `"ruleset"` (every playable faction of the ruleset in its order, keyed by faction id) or an ordered list of `{ key?, faction }` | `sideTable` (`content/sides.ts`) |

## Sides

`sideTable(spec, factions)` turns the spec and the ruleset's `factions` file into the sides the setup offers. A side is `{ faction, label, family }`: `label` is the faction's `label`, `family` its `baseSide` (the army; the default enemy is the first side of another army). `key` is what the URL and the page call it: the manifest's `key` (Zero Hour keeps `usa`, `usaAirForce` ... for its URLs and saved choices) or the faction id. The page sets the table when the ruleset is built (`configureSides`); the first side is the default.

A list also decides what `"ruleset"` cannot: Zero Hour's ruleset marks the Boss general playable, and the setup has never offered it.

## Content sources

The page asks a `ContentSource` (`apps/game/src/data/contentSource.ts`) for the ruleset, the maps and the art:

| Source | Data | Used by |
|---|---|---|
| `GameDataSource` | converted from an install on the spot (the importer, dev data or a folder) | the `zh` game |
| `PackContentSource` | packs read as they are (`<packs>/<packs.rules>/rules/*.json`, `<packs.maps>/maps.json`, `sim-maps/*.json`) | `test-native`, and the 2050 game once its packs exist |
| the OPFS install store | a durable full install | TP2 |

## The engine-native test game

`content/games/test-native.json`, namespace `tn`, packs `content/packs/tn-rules` (13 `gen.rules/6` files) and `content/packs/tn-maps` (one `gen.sim-map/0`). They are the sim's synthetic skirmish ruleset and map (`packages/sim/tests/fixtures/skirmish*.ts`) with `fx.` renamed `tn.`, completed to valid files by `npm run make:test-native` (`scripts/make-test-native.ts`). Nothing comes from Zero Hour. Its scenario is `packages/sim/scenarios/native/tn-skirmish-ai.json`; record its hashes again after regenerating with `npm run scenario -- packages/sim/scenarios/native --packs content/packs --record`.
