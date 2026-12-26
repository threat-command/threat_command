# Component: booby traps (`docs/components/booby-trap.md`)

**Owner:** WP-C · **Status:** ported · **Code:** `specialAbility/boobyTrap.ts`, `specialAbility/index.ts` (`StickyBomb`, the `boobyTrap` mode), hooks in `contain/open.ts`, `contain/garrison/index.ts`
**Zero Hour:** `Object::checkAndDetonateBoobyTrap` (Object.cpp:932-975), `StickyBombUpdate` (:152, :279), `OpenContain::addToContain` (:289), `SpecialAbilityUpdate` (:1022, 1337, 1437, 1534) · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.8 · **Tests:** `tests/specialAbility/boobyTrapGla.test.ts`, `synthetic/gla-c-booby-trap`

The Rebel's `boobyTrap` ability makes a sticky bomb (template kind `boobyTrap`) that rides its target; `StickyBomb.init` gives the target the status `boobyTrapped` and makes the target the bomb's `producer`.

## Rules
1. R1 `checkAndDetonateBoobyTrap(host, victim)`: false unless `host` has `boobyTrapped`. The bomb is the nearest object of kind `boobyTrap` within `BOOBY_TRAP_SCAN_RANGE` (25) + the host's bounding radius whose `producer` is the host. A victim allied with (or owned by) the bomb's owner sets nothing off ("friends don't touch friends' boobies"). Otherwise it emits `boobyTrapDetonated {target, victim}` and the bomb detonates.
2. R2 Detonation: the geometry-based weapon hurts everything within host radius + its primary radius (primary damage) and + its secondary radius (secondary damage); the status is cleared; the bomb dies.
3. R3 Callers: a unit entering the host (`add` of the open and the garrison contain; the entry is cancelled if the host or the rider is dead afterwards), an infantry capture starting and reaching its trigger, TNT / timed charge / booby-trap placement, remote charges, the car bomb.
4. R4 The host dying: EA calls the check from `Object::onDie`; here the bomb notices on its next update that its host is gone or dying and blows up where the host stood (its last place and radius are kept), `victim` null.

5. R5 Moved with a rebuild hole (`transferBoobyTraps`, `rebuild/index.ts`; EA `RebuildHoleBehavior::transferBombs`): when the hole's worker starts the site, every `mine`-kind sticky bomb whose `targetObject()` is the hole gets `setTargetObject(site)`. Like EA (`StickyBombUpdate::setTargetObject` changes only the target id) the bomb's producer stays the hole and the site gets no `boobyTrapped` status, so `checkAndDetonateBoobyTrap` cannot find it: the moved trap rides the site, never goes off, and is removed without a blast when the site dies. The R4 blast applies only while the bomb is still its host's producer.

## State (hashed)
`StickyBomb`: target id, armed; for a booby trap also the host's last position and radius (only while armed).

## Vectors
`tests/rebuild/boobyTrapTransfer.test.ts` (R5, on the real `StickyBomb`): a trap on the hole is retargeted to the site at `rebuildStarted` and one on another building is not (mutation: `setTargetObject` a no-op fails it); the moved trap is removed without `boobyTrapDetonated` when the site dies (mutation: drop the producer guard of R4 fails it); an unmoved trap still blasts when its host dies.
`boobyTrapGla.test.ts`: set (status, producer, scan range 25 + 35.36), enter by an enemy detonates (mutation 18: remove the check from `garrison add` and it fails), an ally does not, capture reaching a trapped hut kills the capturer and the hut is not taken, host death, the blast rings (100 inside radius + 10, 40 out to + 30, 0 beyond).
