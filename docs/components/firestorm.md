# Component: `firestormDynamicGeometryInfo` (`docs/components/firestorm.md`)

**Owner:** WP-C · **Status:** ported (particles / scorch are skin) · **Phase:** normal
**Zero Hour modules:** `FirestormDynamicGeometryInfoUpdate` (`FirestormDynamicGeometryInfoUpdate.cpp:100-266`) over `DynamicGeometryInfoUpdate` (`DynamicGeometryInfoUpdate.cpp:77-150`) · **Plan:** `docs/plans/milestone-6b.md` 5.10

## What it does

The black napalm's firestorm and the Dragon's fire wall: the object's geometry grows from the initial to the final height and radius over `TransitionTime`, optionally runs back (`ReverseAtTransitionTime`), and every `DelayBetweenDamageFrames` ticks burns everything within its bounding circle.

## Configuration (`FirestormDynamicGeometryInfoConfig`)

`initialDelay`, `initialHeight`, `initialMajorRadius`, `finalHeight`, `finalMajorRadius`, `transitionTime`, `reverseAtTransitionTime`, `delayBetweenDamageFrames`, `damageAmount` (all times ticks). The minor radius follows the major (one radius in the descriptor); `MaxHeightForDamage` is EA's default 20. Live content: `restart`.

## Behaviour

- R1 *Ramp.* After `max(initialDelay, 1)` ticks the geometry is set every tick to `initial + (timeActive / transition) x (final - initial)`; after `transition + 1` steps it turns round (swapping initial and final) or finishes. Update number k has been active k - 1 ticks.
- R2 *Damage.* Once started, every `delayBetweenDamageFrames` ticks (the first at that tick), every object within the bounding circle (`boundingCircle2d`), not itself, not more than 20 above the firestorm, takes `damageAmount` of type `flame`, death `burned`, from the firestorm.

## State (hashed)

delay, time active, started, finished, reverse, switched, fired, the current initial / final height and radius, last damage tick.

## Vectors

`tests/fire/firestorm.test.ts` (radius 10 at tick 1, 35 at 16, 60 at 31, 10 at 62; a tank 40 away takes 20 at ticks 15, 30, 45: 340; nothing above 20, never itself), scenario `m6b-c-firestorm`.
