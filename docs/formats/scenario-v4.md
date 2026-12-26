# Scenario `gen.scenario/4` (Milestone 6b)

Everything of `docs/formats/scenario.md` (versions 0 to 3) is valid unchanged; `SCENARIO_SCHEMA` is now `gen.scenario/4`, and a document that declares an older schema is refused the additions below with the field named. Validator and types: `packages/packs/src/simScenario.ts`; tests `packages/packs/tests/scenarioV4.test.ts`, `packages/sim/tests/scenario/m6bScenarios.test.ts`; converter `upgradeScenario` (only the schema literal changes). Plan `docs/plans/milestone-6b.md` section 9.4.

## Named objects
`objects[].name` (a non-empty string) is the map-object name the sim keeps (`SimObject.name`). A ref in `objects`, `target`, `ref` or `viewer` may be `@name`: the runner asks the world (`world.named`), at setup, at the start of each tick and after each event batch, so a name an object takes at creation resolves. The validator cannot know the names of a stock map's objects, so it only checks the shape. An unresolved name is a failed run, not a skipped check.

## Commands
| `type` | Fields | Notes |
|---|---|---|
| `purchaseScience` | `science` | no `objects` |
| `specialPower` | `objects` (the source modules' objects), `power`, then `target` or `pos` or neither | |
| `specialPowerShortcut` | `power`, `target` or `pos` | no `objects`; the module is `mostReady` |
| `combatDrop` | `objects`, `target` or `pos` | WP-C |
| `hackInternet` | `objects` | WP-C |
| `battlePlan` | `objects`, `plan`: `bombardment`, `holdTheLine`, `searchAndDestroy` | WP-B |
| `commandButtonHunt` | `objects`, `button` (a command id) | WP-D; the skirmish AI's hunt with a command button |

## Checks
| `check` | Fields |
|---|---|
| `power` | `player`, `power`, and exactly one of `ready` (some module is ready, `atTick`), `readyAtTick` (+ optional `after`), `fired` (the number of `specialPowerFired` events up to `atTick`) |
| `science` | `player`, `science`, `owns` (default true), `atTick` |
| `rank` | `player`, `field` (`level`, `skillPoints`, `purchasePoints`), `is` or `min`/`max`, `atTick` |
| `owner` | `ref`, `is` (a scenario player id or `neutral`), `atTick` |
| `garrison` | `ref`, `count`, `atTick` |
| `stealth` | `viewer`, `ref`, `is` (`visible`, `stealthed`, `detected`), `atTick` (required) |

**`readyAtTick` is a rising edge.** It is the first tick, strictly after `after` (default: from the start), at which the power is ready and was not ready on the tick before: the purchase tick of a science-gated power, the completion tick plus the reload for a structure. A shared-synced power is ready by the player's table from its first look until it is first used (an EA quirk, `docs/components/power-kernel.md` K1), so for those use the `ready` form with an `atTick`, or `after`. The series is read after the commands of its tick ran: a command that fires at tick T shows its recharge at T.
