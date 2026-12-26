# Units file (`gen.units/0`) and skin bindings (`gen.skin-bindings/0`)

## `zh-rules/units.json`

```jsonc
{
  "schema": "gen.units/0",
  "factions": [
    { "id": "zh.FactionAmericaLaserGeneral", "label": "Laser General", "faction": "usa", "isBase": false, "playable": true }
  ],
  "units": [
    { "id": "zh.AmericaTankCrusader", "label": "Crusader", "faction": "usa", "general": "zh.FactionAmerica",
      "category": "vehicle", "kinds": ["vehicle", "selectable"], "variations": [] }
  ]
}
```

- A **faction** entry is one selectable side or general. `faction` is the base side (`usa`, `china`, `gla`, or another lowercase name); `isBase` is true for the base template of that side; `label` is `null` when the source text is missing.
- A **unit** is one thing the viewer can show. `id` is unique across the file; `general` must be the `id` of a listed faction (the validator checks this); `category` is a lowercase engine name (`vehicle`, `infantry`, `aircraft`, `structure`, `other`, ...); `kinds` are camel-case engine kind names; `variations` lists the ids of build-variation units.
- `id`s are strings the engine treats as opaque. The `zh.` prefix says which ruleset defined them.
- The viewer groups faction, then general, then category. Ordering inside the file carries no meaning.

## `zh-skin/bindings.json`

```jsonc
{ "schema": "gen.skin-bindings/0",
  "bindings": { "zh.AmericaTankCrusader": { "visualStates": "visual-states/zh.AmericaTankCrusader.json" } } }
```

Maps a unit id to the path, relative to the skin pack root, of its [visual states](visual-states.md). Keys are written sorted (`sortedRecord`). The path must be a safe pack path ([pack.md](pack.md)).

Validators: `validateUnits`, `validateBindings`.
