# Pack format (`gen.pack/0`)

A pack is a directory of files. The importer writes packs; the viewer and the engine read them. Nothing outside a pack's files crosses the boundary, so a pack carries no Zero Hour names, INI keys or W3D chunks.

Specs: this page, [units.md](units.md), [ruleset.md](ruleset.md), [visual-states.md](visual-states.md), [maps.md](maps.md). Machine-readable schemas: `packages/packs/schemas/*.schema.json`. Validators: `@threat-command/packs` (`validatePackManifest` and friends). The validators and the JSON Schema files are kept in sync by `packages/packs/tests/schemaSync.test.ts`.

## Layout

```
packs/zh-rules/pack.json  units.json  provenance.json
               rules/objects.json  weapons.json  armors.json  locomotors.json  upgrades.json  sciences.json
                     specialPowers.json  commandSets.json  commands.json  objectCreationLists.json  factions.json
packs/zh-skin/pack.json   bindings.json  visual-states/<unit id>.json
              models/<key>.glb   anims/<file stem>.glb   textures/<key>.png  textures/__missing.png
              provenance.json  unmapped.json
              terrain/types.json  terrain/<key>.png  water.json
packs/zh-maps/pack.json   maps.json   maps/<slug>/map.json  look.json  height.png  cells.png  cliffs.png
packs/import-report.json  rules-report.json
```

`rules/*.json`, the rules `provenance.json`, `zh-skin/unmapped.json` and `rules-report.json` are the ruleset ([ruleset.md](ruleset.md)); `units.json` is the viewer's catalog. `terrain/` and `water.json` in the skin are shared looks for maps, and `zh-maps` is the maps pack ([maps.md](maps.md)); it depends on `zh-rules` and `zh-skin`. The rest is the skin ([units.md](units.md), [visual-states.md](visual-states.md)).

## Rules

- **Paths** inside a pack are relative to that pack's root, use `/`, and never contain `.` or `..` segments, a leading `/`, a backslash or a scheme. `isSafePackPath` is the single definition; validators and readers both apply it.
- **References between files** are paths in this form (`"model": "models/avleopard.glb"`). The one exception is glTF's own URI inside a `.glb` (`../textures/x.png`); readers resolve it with `resolvePackPath(fromFile, ref)`, which returns `null` for anything that leaves the pack root.
- **`pack.json`** is a `PackManifestV0`: `schema` (`"gen.pack/0"`), `id`, `kind` (`ruleset | skin | overlay | unit | maps`), `version`, `dependencies` (`{id, version}[]`), `generator` (`{name, version}`).
- **Unknown keys are errors.** A schema change adds a new `schema` version (`/1`); it never adds keys silently.
- **Provenance** (asset path to source archive and file, visual states to INI file and line) lives in `provenance.json`, never inside the files it describes, so the pack stays free of source names.

## Deterministic JSON (`stableJson`)

Every JSON file in a pack is written by `stableJson(value)` from `@threat-command/packs`:

- Plain objects keep the key order they were built with; writers build schema objects in the order the TypeScript interfaces list their keys.
- Record-like maps (`bindings`, anything keyed by id) are wrapped with `sortedRecord()` and written with keys sorted by UTF-16 code unit order. A `Map` is treated the same way.
- Arrays keep their order; the writer makes them deterministic.
- 2-space indent, `\n` line ends, exactly one trailing newline.
- Numbers use ECMAScript `Number#toString`; `-0` is written as `0`; `NaN` and `Infinity` are errors; `undefined` object fields are omitted.

The same value therefore always gives the same bytes on every JS engine.

## Reading a pack

`PackSource` is `{ read(path): Promise<Uint8Array>; has(path): Promise<boolean> }`. `MemoryPackSource` holds files in memory (the viewer's per-unit pack); `HttpPackSource(baseUrl)` reads them over HTTP. Both reject unsafe paths before touching storage and throw `PackNotFoundError` for a missing file.

## Import report (`gen.import-report/0`)

`packs/import-report.json`: generator, profile, archives, excluded archives, `totals` (name to number), per-file records (`kind`, `status`, `outputs`, diagnostics) and per-object records. Validator: `validateImportReport`.

What `threat-command import` writes today: `provenance.json` is not written yet. In the report, `archives[].entries` is the number of files the archive supplies after shadowing, and `totals` carries `modelFiles`, `modelFailed`, `animFiles`, `texturesMissing`, `units` and the other counters the CLI prints. Output paths in `files[].outputs` are relative to the output root (`zh-skin/models/x.glb`). A texture that is not in the game data gets a `skipped` record and `textures/__missing.png`; a texture that fails to decode is replaced by that placeholder under its own name and recorded `failed`.
