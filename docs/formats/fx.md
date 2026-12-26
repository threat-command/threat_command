# FX documents (`gen.particles/0`, `gen.fx/0`, `gen.damage-fx/0`, `gen.object-fx/0`)

Four skin documents for the Look milestone (plan `docs/plans/milestone-look.md` 5.1 and 6). Types: `packages/packs/src/fx.ts`. Validators and JSON Schemas: `packages/packs/src/validateFx.ts`, `packages/packs/schemas/{particles,fx,damage-fx,object-fx}.schema.json` (rendered from the tables; `UPDATE_SCHEMAS=1 npx vitest run packages/packs/tests/lookSchemas.test.ts` rewrites them). Importer owner: WP-A (`packages/importer/src/skin/fx/`). Reader: `@threat-command/client/fx`.

Names are engine names. Ids are the template names as the INI writes them; lookups are case-insensitive and every list is sorted by lowercase id, unique. Ruleset ids (`zh.`) appear only in `objects.json`. Ticks stay ticks (30 per second): EA steps particles once per logic frame (`ParticleSys.cpp:2930`). A random range is `[min, max]`, uniform, as the stock INI writes them; **a range may be inverted** (`VelocityDamping = 0.99 0.98` is in the stock file), so no validator orders them. Unknown keys are errors everywhere.

## `zh-skin/fx/particles.json`

`{ schema, systems[] }`. One system per `ParticleSystem` of `ParticleSystem.ini` (1,087 in stock).

| field | meaning |
|---|---|
| `id`, `oneShot` | template name; `IsOneShot` |
| `priority` | `none weaponExplosion scorchmark dustTrail buildup debrisTrail unitDamageFx deathExplosion semiConstant constant weaponTrail areaEffect critical alwaysRender`, in EA's index order (the cap removes lower indexes first, `ParticleSys.cpp:1715`) |
| `blend` | `none additive alpha alphaTest multiply` (`Shader`) |
| `kind` | `none particle drawable streak volumeParticle smudge` (`Type`) |
| `particleName`, `texture` | `ParticleName` as written; the converted texture (`textures/<stem>.png`) or null |
| `angleZ angularRateZ angularDamping velocityDamping` | ranges |
| `lifetime`, `systemLifetime` | range in ticks; ticks the system lives, 0 = until stopped |
| `size startSizeRate sizeRate sizeRateDamping colorScale` | ranges |
| `burstDelay burstCount initialDelay` | ranges (ticks, particles, ticks) |
| `gravity`, `drift` | number; vector |
| `alphaKeys[<=8]` | `{ range, frame }`: `AlphaN = low high frame` |
| `colorKeys[<=8]` | `{ rgb, frame }`: `ColorN = R:r G:g B:b frame`, 0..255 |
| `velocity` | `{kind: none}`, `{kind: ortho, x, y, z}`, `{kind: spherical, speed}`, `{kind: hemispherical, speed}`, `{kind: cylindrical, radial, normal}`, `{kind: outward, speed, otherSpeed}` |
| `volume` | `{kind: none}`, `point`, `{line, start, end}`, `{box, halfSize}`, `{sphere, radius}`, `{cylinder, radius, length}` |
| `hollow groundAligned emitAboveGroundOnly particleUpTowardsEmitter` | booleans |
| `slaveSystem slaveOffset attachedSystem` | `SlaveSystem`, `SlavePosOffset`, `PerParticleAttachedSystem`; a named system must be in the document |
| `wind` | `{ motion: none unused pingPong circular, angleChange, pingPongStart, pingPongEnd }` (angles in radians, as written) |

## `zh-skin/fx/fxlists.json`

`{ schema, lists[] }`, each `{ id, nuggets[] }` (431 lists). A nugget's `type` is one of `particles sound viewShake lightPulse terrainScorch tracer rayEffect fxAtBone` (FXList.cpp:772; stock uses seven, no `rayEffect`). The importer rejects any other.

- `particles`: `system count offset radius height delay rotate orientToObject ricochet attachToObject createAtGroundHeight useCallersRadius` (`rotate` in radians, `delay` in ticks).
- `sound`: `event` (a `gen.audio/0` event id). `viewShake`: `shake` (`subtle normal strong severe cineExtreme cineInsane`).
- `lightPulse`: `color radius radiusAsPercentOfObjectSize increaseTicks decreaseTicks`. `terrainScorch`: `scorch` (`scorch1..4 shadowScorch random`) and `radius`.
- `tracer`: `tracer bone speed decayAt length width color probability`, and optionally `arc` (lob, fraction of the distance), `trail` (a one-shot system left at the head each tick), `look` (`bolt shell missile beam flame pulse`, default `bolt`) and `curve` (sideways bend as a fraction of the distance). The engine-generic set uses the optional ones; the stock import does not. `rayEffect`: `name primaryOffset secondaryOffset`. `fxAtBone`: `fx bone orientToBone`.

## `zh-skin/fx/damage.json`

`{ schema, templates[] }` (11): `{ id, rows[] }`, a row being `{ veterancy (all, regular, veteran, elite, heroic), damageType (default or a damage type), amountForMajor, majorFx, minorFx, throttleTicks }`. A row is unique by veterancy and damage type.

## `zh-skin/fx/objects.json`

`{ schema, weapons[], objects[], debris[] }`, the per-object bindings, keyed by ruleset id.

- `weapons[]`: `{ weapon, fireFx, projectileDetonationFx, projectileExhaust }`, each `{ regular, veteran, elite, heroic }` of FX list ids (exhaust: particle system ids): `FireFX` and `VeterancyFireFX` merged.
- `objects[]`: `{ object, die[], transitions[], bones[], damageFx[], animatedParticleBones, sway, laser }`. `die`: `FXListDie` modules (`fx deathTypes veterancyLevels exemptStatus requiredStatus orientToObject`; empty `deathTypes` = all). `transitions`: `TransitionDamageFX` modules (`damageFxTypes`, `damageParticleTypes` as `{ all, include[], exclude[] }`, and `effects[]` of `{ state, kind particles|fx|ocl, index, name, at: { bone, randomBone, loc } }`). `bones`: `BoneFXUpdate` and `BoneFXDamage` modules (`type update|damage`, effects with `bone onlyOnce delayTicks`). `damageFx`: the armour sets' `DamageFX` template per set conditions. `laser`: `LaserUpdate`'s two particle systems and `punchThroughScalar`.
- `debris[]`: `{ ocl, nuggets[] }`, the `CreateDebris` nuggets (473 in stock) with models, mass, disposition, force, spin, lifetime, fade, bounce and friction.

## Default rows (engine-generic)

An `objects.json` object row with the id `*`, or `kind:<kind>` (`projectile`, `structure`, `aircraft`, `vehicle`, `infantry`, tried in that order against the snapshot's kind list of the template), applies to a template that has no row of its own; a weapon row with the id `*` applies to a weapon with none. Nothing else changes: lookups of a bound id are exact as before, and a skin with no default rows plays nothing for an unbound object or weapon (the Zero Hour import). Used by `content/packs/engine-generic/fx/objects.json`.

## Events to FX

The sim never says which effect plays. The client maps events and snapshot changes to these documents (plan 5.1 "Dispatch"): `weaponFired` to `fireFx`, `weaponDetonated` to `projectileDetonationFx` (the event's `veteran` flag picks the veteran entry; the level is in the snapshot when a finer one is needed), `objectDied` to the `die` modules, a condition bit change (`look.conditionChanged`) to the `transitions` of the new state. See `packages/client/src/look/bus.ts`.

## Additions by the importer (WP-A)

- `objects.json` objects gain `fireBones` (the fire bone per weapon slot), `particleDraws` (per draw state, the `ParticleSysBone` lines: bone, system id) and `slowDeath` (`{ type, ... }` for the slow-death-like modules: initial, midpoint and final FX lists with the delay). Weapon bindings gain `projectile`, `weaponSpeed` and `damageRadius`.
- `damage.json` rows are one per INI line, replayed in file order; the same veterancy and damage type may repeat (EA allows it), so the validator no longer rejects duplicates.
- Stock install: 1,087 systems, 431 list definitions (429 unique ids), 11 DamageFX, 118 per-particle attached systems (one dangling reference nulled), 473 debris nuggets, 80 particle texture names of which 74 are in the install (six missing, reported). EA data bugs left as reported issues: 6 dangling system references, 3 dangling FX references.
- Lines consumed here are removed from `zh-skin/unmapped.json` (`stripFxLeftovers`).
