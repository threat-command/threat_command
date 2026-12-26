# `latch`

The Fray Tick's attack (plan `docs/plans/fi-6c-fray.md` slice 6c-8, Q4). Code: `packages/sim/src/latch/index.ts`. Registered only for 2050 content that configures it (`parts/u2050.ts`); a Zero Hour ruleset registers nothing of it.

A Tick ordered onto an enemy ground vehicle runs in, clamps on and rides inside it. The vehicle is disabled while the Tick holds. The Tick lets go by blowing up: when its owner presses Detonate, by itself 15 seconds after the clamp, or when the vehicle dies. A Tick that is not latched has no attack at all (the old run-and-explode weapon is gone), and its blast exists only while it is latched.

## Config

| Field | Meaning |
|---|---|
| `specialPower` | the no-target power Detonate (`u2050.Ability_TickLatch`, token `tickDetonate`, no reload) |
| `seconds` | how long the Tick holds before it blows by itself (15) |
| `landRange` | how close a thrown Tick must land to an enemy ground vehicle to clamp on (25, 6c-9) |

The blast is the Tick's death weapon, a `death.fireWeapon` with `requiredStatus: ["masked"]` and the weapon `Weapon_TickBlast` (from the archetype weapon `tickBomb`: 270 explosion damage, radius 40, enemies and neutrals, fired at the Tick's own place). Only a latched Tick is `masked`, so only a latched Tick has a blast.

## Entering

Enter-collide kind `latch` (command `enterAndCollide`, button action `latchOnto`, option `needTargetEnemyObject`), appended to `ENTER_COLLIDE_KINDS` so the Zero Hour kinds and the Tap keep their hashed index. The verdict is one function (`LatchBody.refusal`) for the order, the cursor, the contact and the AI. It refuses (`invalidTarget`):
- a target that is not an enemy vehicle: a structure, a soldier, an aircraft, a boat, an own or allied vehicle, one under construction, one inside a container;
- a vehicle that already carries a Tick (one Tick to a vehicle);
- a vehicle standing in its owner's Faraday field (`inFaradayField`, the same rule as the Tap), because the hold is a `hacked` disable, one of the types the field keeps off (`FARADAY_IMMUNE` in `core/world.ts`);
- any target, when this Tick is already latched.

## While it holds

- **Hidden, but selectable.** The Tick gets the statuses `noCollisions` and `masked` and leaves the partition, so no weapon and no scan can pick it (`combat/targeting.ts` leaves out `masked`; `snapshot/encode.ts` leaves a `masked` object out of every other player's snapshot). It does not get `unselectable`: its owner still sees it and can select it to press Detonate.
- **Rides.** Every tick it is put at the vehicle's place. An order to it does nothing (its goal is set idle again).
- **The vehicle** is disabled `hacked` through the timed-disable table (`disableUntil`) until the tick the Tick would blow by itself. When the hold ends the table entry goes, unless a later `hacked` disable from another source stands on the vehicle (the entry is only removed when its end is the latch's own).
- **State**, saved and hashed only while latched or thrown: `vehicle` (id, 0 when free), `until` (the tick it blows by itself) and `thrown` (in the air from a Razor's launch; hashed as one byte). The Tick updates every tick while latched or thrown and sleeps when free, so a checkpoint inside the hold or the flight restores to the same hashes. No random draw.

## Ending

| How | What happens |
|---|---|
| Detonate (`specialPower`, a button on the Tick) | the Tick is killed (unresistable, `killer` null), its blast fires where the vehicle is; the disable is cleared first |
| `seconds` after the clamp | the same |
| the vehicle is destroyed, dying or sold | the same, at the vehicle's last place |
| the vehicle passes to the Tick's side | the Tick lets go alive beside the vehicle (no blast) |
| the Tick dies some other way | `onDie` clears the vehicle's disable; no blast needed (it is not exploded by something that killed it) |

Detonate's verdict (`targetVerdict`) is `invalidTarget` for a Tick that holds nothing, so the button refuses and no reload starts.

## Landing (6c-9, the Razor's launch)

A Tick that a Razor throws is not on a vehicle yet. `LatchBody.armLanding` (called by `launchPassenger`, `docs/components/launch-passenger.md`) sets `thrown`, and the latch waits while the Tick's jet pack flies (`docs/components/jet-pack.md`). At touchdown it settles:
- it latches onto the **nearest** enemy ground vehicle whose bounding circle is within `landRange` of the Tick (its place to the vehicle's edge, so a Tick that lands against a vehicle's edge counts). Ties go to the lower id. A vehicle the verdict refuses (`refusal`: a Faraday field, a second Tick, a structure) is passed over, not chosen;
- otherwise it lands free: an ordinary Tick on the ground, with no hold and no blast.

`LatchBody.latchOnto(target)` is still the one entry that puts a Tick on a vehicle, and the landing uses the same `refusal`, so the order, the cursor, the contact, the AI and the launch cannot disagree on who may be latched. The latch factory runs under every disable (`disabledTypesToProcess: 'all'`): the flight holds the Tick `held`, and the latch must still wake when it lands.

## AI

A doctrine pass (`doctrine/latch.ts`, `TickLatch`, docs/components/ai-doctrine-passes.md) owns both halves, for every own Tick:
- **Hunt.** A free Tick, idle or marching with its wave, picks the most valuable enemy ground vehicle within 350 that `enterVerdict(latch)` accepts, at a cost of 500 or more, and is ordered onto it (`enterAndCollide`). Cheaper vehicles are left alone. The Tick takes no team order while the hunt runs (`holds`); the hunt ends when the Tick clamps on or dies, when the target dies or the verdict turns, or after 15 s. The enter-button hunt of `teamRules` skips the `latch` button so the two do not compete.
- **Detonate.** A latched Tick presses Detonate when the host's health is at or below the blast damage (the blast kills it now, so no repair can follow), or when the enemy value other than the host within the blast radius of the host is 500 or more. Otherwise the 15 s hold runs, because the disable is the value.

Test: `packages/sim/tests/aiplayer/tickLatchAbilities.test.ts`. `mechanics.ts` rows `latch` and `tickDetonate` are `existing`.

## Client

`latchOnto` is wired like the Tap's button: `ENTER_ACTIONS`, the `latch` click rung (`input/context.ts`, an enemy ground vehicle), the cursor label "Latch", and the host's target verdict (`simHost.ts` `ENTER_KINDS`). The control bar's click table (`controlBarModel.ts`) also lists `tapBuilding`, which it had left out. The Tick's two buttons have their own renders, the Tick clamped on a tank and the Tick blowing up on it (`fray/ability-latch`, `fray/ability-tick-detonate` in `tools/skin-art/ability-renders.json`).

## Proof

`packages/sim/scenarios/u2050/units/fray/razor-launch.json`, run by `tools/content/tests/razorLaunch.scenario.test.ts` (on the committed rules, and with the launch removed, the landing range 0 and 100, each failing a named check; checkpoints in the air at tick 135 and while holding at 170; `latch.thrown` left out of a save fails at the flight's checkpoint).

The Tick's own scenarios:

`packages/sim/scenarios/u2050/units/fray/tick-latch.json`, `tick-latch-timeout.json` and `tick-latch-faraday.json`, run by `tools/content/tests/tickLatch.scenario.test.ts`: each on the committed rules (with `--replay`) and on a copy with the mechanism taken out (no latch component; the hold raised to 60 seconds; the Static without its aura), each failing a named check; a checkpoint inside the hold (tick 100) and after the blast (250) restores to the same hashes; a save that leaves out `latch.until` or `latch.vehicle` fails at the checkpoint naming the latch. `packages/sim/tests/latch/latch.test.ts` pins the verdicts, the hiding, the ride, each way out and the gate with hand-written numbers.
