# Component: `stealth` and `upgrade.stealth` (`docs/components/stealth.md`)

**Owner:** WP-B (disguise: WP-C) · **Status:** ported · **Phase:** normal
**Zero Hour module:** `StealthUpdate` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Update/StealthUpdate.cpp:131-940`), `StealthUpgrade` · **Plan:** `docs/plans/milestone-6b.md` section 5.2

## What it does

Makes its object invisible to everyone who is not its ally once it has done nothing forbidden for `StealthDelay`. It owns two object statuses: `stealthed` (hidden) and `detected` (a detector or the object itself revealed it). The visibility rule is in `VisionService.sightOf` (`docs/components/vision.md`), the attack rule in `weapons.chooseFor` (a stealthed, undetected object is not a legal target, WeaponSet.cpp:496).

## Configuration (`gen.rules/4` native fields)

| Field | Unit | Meaning |
|---|---|---|
| `stealthDelayMs` | ticks | quiet time before the object hides again |
| `stealthForbiddenConditions` | list | conditions that drop stealth: `moving`, `attacking`, `firingPrimary/Secondary/Tertiary`, `usingAbility`, `takingDamage`, `ridersAttacking`, `noBlackMarket` |
| `moveThresholdSpeed` | units/s | below this speed `moving` does not count |
| `innateStealth` | bool | may stealth from creation; otherwise `upgrade.stealth` or a grant gives `canStealth` |
| `grantedBySpecialPower` | bool | dormant until `receiveGrant(true)` |
| `revealDistanceFromTarget` | distance | while attacking within this distance of the target the object counts as detected |
| `useRiderStealth` | bool | a container lends its riders' stealth to itself |
| `friendlyOpacityMin/Max`, `pulseFrequencyMs` | | allied pulse (snapshot presentation only) |
| `orderIdleEnemiesToAttackMeUponReveal`, `disguise*` | | carried; GLA disguise is not ported |

## State (hashed, in this order)

`enabled`, `dormant`, `stealthAllowedTick`, `detectionExpiresTick`, the revealed flags; an untouched module writes one `i32(-1)` so a world whose stealth modules never run hashes as in Milestone 6.

## Behaviour

1. R1: an update that finds a forbidden condition clears `stealthed` and pushes the next allowed tick `delay` ticks out.
2. R2: the first update that finds none waits for that tick, then sets `stealthed`.
3. R3: `detected` is set while `detectionExpires > now`; a detector or `markAsDetected` extends it.
4. R4: `moving` is false below `moveThresholdSpeed`; `firing` reads the weapons' last shot tick (>= now - 1); `attacking` is the AI in an attack state with the target in reach.
5. R5: a `grantedBySpecialPower` module does nothing until `receiveGrant(true)` (optionally for N ticks).
6. R6: `upgrade.stealth` sets `canStealth` when its upgrade is executed.

## Interactions

`VisionService.sightOf` hides stealthed, undetected objects from non-allies; `weapons.chooseFor` rejects them; `stealthDetector` marks them; a garrison may lend a rider's stealth. Statuses `canStealth`, `stealthed`, `detected`.

## Vectors

`packages/sim/tests/vectors/stealth.json`, read by `tests/vision/stealthM6b.test.ts`.

| Vector / test | Pins | Fails when |
|---|---|---|
| ST1..ST3 | delay: Sneaker 30 ticks (stealthed at tick 31), Pathfinder 0, Fighter 45 | the delay is dropped |
| ST4 | hidden while it stands, visible while it moves, back after the delay | forbidden conditions are ignored (mutation 12) |
| ST5 | a shot drops stealth; it returns delay + 1 ticks after the last | the firing test changes |
| ST6 | dormant until the grant | the dormancy gate is removed |
| ST7, ST8 | `upgrade.stealth`; `revealDistanceFromTarget` 40 | the permission / reveal rule changes |

## Disguise (GLA milestone, WP-C)

**Zero Hour:** `StealthUpdate::disguiseAsObject` / `changeVisualDisguise` / `markAsDetected` (:640-690, 898, 939-1121), `WeaponSet::getAbleToAttackSpecificObject` (:485-520), `SpecialAbilityUpdate` (:1597) · **Tests:** `tests/vision/disguiseGla.test.ts`, `tests/snapshot/disguiseReal.test.ts`, `synthetic/gla-c-disguise`, `zh/gla-c-disguise`

Config: `disguisesAsTeam`, `disguiseTransitionTimeMs`, `disguiseRevealTransitionTimeMs`, `revealDistanceFromTarget`. The module starts asleep; the ability `disguiseAsVehicle` (target must be a ground vehicle: not an aircraft, boat or cliff jumper) calls `disguiseAsObject(target)`.

1. D1 The disguised template and player are taken at once (`isDisguised()`; the target's own disguise if it has one). The module switches on (the truck is `stealthed` after its delay).
2. D2 After half the transition the model changes: status and condition `disguised`, `slots.disguise.disguised()` shows the copy, event `disguised {id, as, asPlayer}`. Before that an enemy sees nothing of the stealthed truck.
3. D3 `markAsDetected` (a detector, or `revealDistanceFromTarget` = 100 from the AI's engaged victim, a hunt's included) drops a disguise whose model has changed: the template goes at once, the model after half the reveal transition (`undisguised {id, reason}`: `detected`, `nearTarget`, `orders`), then the module switches off and clears `stealthed` and `detected`. A reveal while the first half is still running does nothing (EA).
4. D4 Attack rule (`vision/disguise.ts` `stealthPreventsAttack`): a stealthed, undetected `disguiser` is attackable unless it is disguised as a unit the attacker does not take for an enemy. Everything else stealthed stays unattackable.
5. D5 Perception (`perceivedAs`): the owner and its allies see the truck; everybody else sees the copy and its player. The snapshot sends an enemy the copy as template and owner.

State hashed once a disguise was ordered: template index, disguised player, transition ticks, the flags. Deviation: a transition time of 0 applies the change at once. Not covered: force-fire at a disguised unit (the sim has no force-attack flag).

## Not covered

The pulse is a function of the tick only.
