# Component: `slaved` (`docs/components/slaved.md`)

**Owner:** WP-C · **Status:** ported (prone reaction and stealth grant excluded) · **Phase:** normal
**Zero Hour module:** `SlavedUpdate` (`SlavedUpdate.cpp:64-751`) · **Plan:** `docs/plans/milestone-6b.md` 5.8; the framework `docs/units/drone-operator.md` (M8) builds on

## What it does

A slaved object (a Battle / Scout / Hellfire / Spy / Point-Defense Drone, a spawned soldier) follows its master, hovers over the master's victim, scouts the master's destination, repairs it and is freed or crashes when the master is gone. `slots.slaved` is filled; the OCL runtime calls `onEnslave(master)` for any created object that has one (`ObjectCreationList.cpp:1009`, the `enslave` seam in `ocl/runtime.ts`), and `spawn` calls it for every spawn.

## Configuration (`SlavedConfig`)

`guardMaxRange`, `guardWanderRange`, `attackRange`, `attackWanderRange`, `scoutRange`, `scoutWanderRange`, `distToTargetToGrantRangeBonus`, `repairRange`, `repairMinAltitude` / `MaxAltitude`, `repairRatePerSecond`, `repairWhenBelowHealthPercent` (fraction in the sim), `repairMinReadyTime` / `MaxReadyTime` / `MinWeldTime` / `MaxWeldTime`, `stayOnSameLayerAsMaster`. Live content: `restart`.

## State (hashed)

`slaver` id, guard-point offset (x, y), `framesToWait`, repair state, `repairing`.

## Behaviour

- R1 *Decision rate.* While not repairing the module decides every 7 ticks (`SLAVED_UPDATE_RATE` = 30 / 4); while repairing every tick.
- R2 *Master gone* (dead, or `unmanned`): the slave stops its effects (selectable again, hold cleared, `slaver` 0) and is made `unmanned`; a drone (kind `drone`) or an airborne slave then crashes: it is killed. A slave whose master changed sides joins the master's side (`changeOwner`, reason `defect`).
- R3 *Priorities.* (1) repair when the master's health is at or under `repairWhenBelowHealthPercent`; (2) with `attackRange`, fly to the master's `attackObject` victim: to the target if it is within `attackRange` of the drone, else `attackRange` from the master toward it, plus a random point on the `attackWanderRange` circle, and set the master's `droneSpotting` weapon bonus when within `distToTargetToGrantRangeBonus` (cleared at the start of every decision); (3) with `scoutRange`, hover over the end of the master's path when that is more than half the guard range from the master; (4) repair a master that is below full health; (5) guard: when idle and more than 15 from the pinned point (master + offset), or farther than 2 x `guardMaxRange` from the master whatever it is doing, go to the pinned point (with a guard wander range the offset is drawn again on the `guardMaxRange` circle, EA's own choice).
- R4 *Repair states* (EA frames): none -> unpacking (15) -> ready (random in the ready range) -> extending (5) -> welding (random in the weld range; healing `repairRatePerSecond / 30` a tick only while welding) -> retracting (5, and a move to a new repair spot on the repair range circle with the `panic` locomotor set) -> ready.
- R5 *Death of a slave* tells the master's `spawn` module at once (replacement delay counts from the death).

## Interactions

Slots: `ai` (`moveTo`), `locomotion` (`path`, `state`, `useSet`), `weapons` (`setBonusCondition('droneSpotting')`), `body`. Hooks: `onDie`, `onSlaverDie` (called by `spawn`).

## Argent's Mesh gate (`attackWithinAura`, FI-3)

`SlavedConfig.attackWithinAura` (default off, so no other object changes). When on, an armed slave attacks and hovers over the master's victim only where a joined Mesh node reaches it (`auraCovers`, `combat/aura.ts`); outside, it flies back to the master's position plus its guard offset and holds there. The Conductor's drone (`support.drone.gun`) carries it with `ai.drone`, whose jet AI does not auto-acquire, so a drone fires only at the master's target inside the Mesh. See `docs/components/mesh.md`.

## The hook for M8's Drone Operator

`docs/units/drone-operator.md` needs a drone count raised by an upgrade. That is `spawn`'s `spawnCountUpgrades` (docs/components/spawn.md). Drones follow, guard and attack through `slaved`; they die with the operator through `SpawnedRequireSpawner` (spawn) or the master-gone rule (R2).

## Vectors

`tests/drones/drones.test.ts` (upgrade drone enslaved by the OCL seam, attack-range hover, master death, repair), scenario `m6b-c-drones`. Mutation 18 (slaves neither freed nor killed when the master dies) fails `drones.test.ts` "when the master dies the drone ..." and `m6b-c-drones` (a drone at tick 110).

## Not covered

The prone reaction to master damage (`onSlaverDamage`, GLA), the stealth grant, `MobMemberSlavedUpdate` (Angry Mob, GLA).
