# Scenario format `gen.scenario/5` (GLA milestone, phase 0)

`gen.scenario/5` is `gen.scenario/4` plus the GLA commands and checks (`packages/packs/src/simScenario.ts`; `upgradeScenario` moves a document to /5; the scenario schema is rendered the same way as the rules schema).

## Start settings

- `noRushTicks` (optional, positive integer): the game's "No rush", AI players start no attack before this tick (`SimConfig.noRushTicks`, 30 ticks a second; `aiplayer/noRush.ts`). Absent: no window and the scenario hashes as before. Valid at schema 5 and later; a recorded game replays with the same hashes when the scenario carries it (`startSettingsOf(world)`).
- `queueLimit` (optional, positive integer): the game's "Build queue size", one queue limit for every producer (`SimConfig.queueLimit`). Absent: each producer keeps its `MaxQueueEntries` and the scenario hashes as before. Valid at schema 5 only. A recorded game replays with the same hashes when the scenario carries the value (`startSettingsOf(world)`).

## Commands

- `enterAndCollide {objects, target, kind}`: each object walks to the target and, on contact, the target-side infiltrate slot runs (`kind`: hijack, carBomb, sabotage). Spec `docs/components/enter-collide.md`.
- `specialPowerConstruct {objects, power, pos, yawDeg | yawRad}` and `specialPowerConstructShortcut {player, power, pos, yaw}`: the Sneak Attack placement. Spec `docs/components/special-power-construct.md`.
- `setRetaliation {player, on?}` (controls fixes, 2026-10-21): the options menu's Retaliation for a player (`on` defaults to true; no `objects`). While on, a human player's idle units near a unit that is shot go for the shooter (`packages/sim/src/ai/retaliate.ts`). Scenarios `synthetic/retaliation-on` and `-off`.
- `guardZone {objects, at, radius}` (Guard Area, the 2050 game): the objects spread over the circle (`at`, `radius` > 0, world units), roam inside it, engage what enters it and chase at most half a radius (40 to 100 units) past its edge. Not `guardArea`, which is a map polygon by name. `packages/sim/src/ai/states/guard.ts`. Scenarios `u2050/guard-zone-*`.
- `queue: true` on `move`, `attackMove` or `attackObject` (2050 order queue, Shift): the order joins the unit's queue instead of replacing its order. A unit that is idle with nothing queued takes it at once; otherwise it waits behind the current order and the orders already queued, at most 16 (EA `MAX_WAYPOINTS`; a 17th is dropped). A plain order (no `queue`) and `stop` clear the queue, as EA `doMoveTo` does. Stop and capture clear it too. Machine: `packages/sim/src/ai/machine.ts` (`queued`, `loop`, `advanceDue`; hashed only while non-empty). Scenarios `u2050/orders/queue-move-move-attack`, `stop-clears-queue`, `plain-move-clears-queue`.
- `patrol {objects, points}` (2050): an attack-move loop through `points` (1 to 16 `[x, y]`, in order, then back to the first; a unit fights what it meets and goes on). Replaces the order and the queue. Scenario `u2050/orders/patrol-cycles-fights-resumes`.
- `scatter {objects}` (2050): EA `AIGroup::groupScatter`. The centre is the mean of the members that are not held and have an AI; each member that is not held, not immobile and has an AI moves to four bounding-circle radii further out, farthest first (ties by id). A plain order: it clears each moved unit's queue. Scenario `u2050/orders/scatter-spreads-clump`.
- `train` gained `gather: false` (the skirmish AI, for a worker it queued as a dozer; it is in a replayed command log): the produced unit is not sent gathering by a supply-centre exit.

## Checks

- `contained {ref, in, is?, atTick?}`: `ref` is (not) inside `in`.
- `tunnel {player, count | max}`: the player's tunnel network holds `count` passengers, or its capacity is `max`.
- `disguise {viewer, ref, as, atTick}`: what `viewer` perceives `ref` to be at `atTick`.
- `setFlag {ref, set, flag, is}`: a status flag set / not set.
- `rider {ref, template}`: the rider-change container shows `template`.
- `exists {template, player, count | min | max}`: how many live objects of the template the player owns.
- `upgrade {player, upgrade, owns?, atTick?}`: the player owns (`owns` true, the default) or lacks the completed player upgrade after `atTick`. The skirmish modes (P5) are granted this way; `packages/sim/scenarios/u2050/modes` reads it. Tested in `packages/packs/tests/scenarioUpgradeCheck.test.ts`.

Each check kind has a scenario in `packages/sim/scenarios/synthetic/gla-p0-checks.json` that fails when the check is wrong (`packages/sim/tests/scenario/glaScenarios.test.ts`).
