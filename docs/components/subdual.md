# Kernel addition: subdual, timed disables and timed statuses (`docs/components/subdual.md`)

**Owner:** WP-C · **Status:** ported · **Where:** `combat/body.ts`, `combat/subdual.ts`, `combat/timedDisable.ts`, `combat/runtime.ts`
**Zero Hour source:** `ActiveBody.cpp:485-520, 1256-1320`, `SubdualDamageHelper.cpp:48-70`, `Object::setDisabledUntil` · **Plan:** `docs/plans/milestone-6b.md` 5.10

- *Subdual.* Damage of the types `subdualMissile`, `subdualVehicle`, `subdualBuilding`, `subdualUnresistable` (after armour) adds to a pool capped at `subdualDamageCap`; a body with no cap cannot be subdued. When the pool reaches the MAX HEALTH the object is disabled `subdued` (a projectile is lost instead: EA re-aims a jammed missile, the missile AI's jam is not ported). Damage restarts the heal countdown (`subdualHealRate`); every period the pool loses `subdualHealAmount` until empty, which ends the disable (an Internet Center restarts its hackers). Health never changes.
- *Timed disables* (`TimedDisableTable`): a disabled type that ends at a tick, held on the combat runtime so it outlives the cause (the Hacker's building disable, EMP for WP-A). Cleared at scheduler step 6; written to the state hash only while non-empty.
- *Status damage* (`type status`, the amount is milliseconds): the victim carries the weapon's native `damageStatusType` (the Avenger's `faerieFire`) for that long; a faerie-fire mark gives every shot at it the `targetFaerieFire` weapon bonus.
- `surrender` and `deploy`: `deploy` is the Troop Crawler's dummy weapon type (docs/components/assault-transport.md); `surrender` (GLA) stays reported only.

Vectors: `tests/combat/subdual.test.ts` (a pool of 400 heals 50 per 30 ticks: free at tick 150, empty at 240), scenario `m6b-c-ecm-subdual`. Mutation 19 (cap reached, no disable) fails four subdual tests and the scenario at tick 120.
