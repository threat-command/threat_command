# Component: `container.overlord` and the Helix portable structure (`docs/components/overlord-contain.md`)

**Owner:** WP-C · **Status:** ported (the contain redirect, the experience sink and firing; see Not covered for the damage and weapon redirect) · **Phase:** final · processes `held`
**Zero Hour module:** `OverlordContain` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Contain/OverlordContain.cpp`: `createPayload` 117, `getRedirectedContain` 181, `onDie` 209, `addToContain` 293, `onContaining` 365, `isValidContainerFor` 436, `isPassengerAllowedToFire` 577), `HelixContain.cpp` (`update` 122, `addToContainList` 250, `isPassengerAllowedToFire` 364) · **Plan:** `docs/plans/milestone-5.md` section 6.10
The shared container rules (R1 to R16) are in `contain.md`.

## What it does

The Overlord tank carries one portable structure (a Gattling cannon, a bunker or a propaganda tower) as a rider; once it does, everything that is asked of the Overlord's container is asked of the rider's own container instead, so infantry board the Overlord and end up inside the bunker, and the rider's veterancy goes to the Overlord. The Helix helicopter keeps its portable structure outside its passenger list and carries infantry in the normal way.

## Configuration

`ContainOverlordConfig` = `ContainCoreConfig` + `payloadTemplateName` (made on `onBuildComplete`) + `experienceSinkForRider`. `ContainHelixConfig` = `ContainTransportConfig` + `payloadTemplateName`.

## State

As `contain.md`; for the Overlord `redirectionActive` is on while the rider rides, for the Helix the `portable` id is the structure.

## Behaviour

- R1 *Payload.* `payloadTemplateName` is made for the container's owner on `onBuildComplete` and added; the upgrade-made rider (`upgrade.spawn` with `containInsideSourceObject`, WP-A) comes in through `add` the same way (GEN-C-V1).
- R2 *Activation.* The first rider of kind `portableStructure` goes into the Overlord's own list (so it is held and follows the Overlord) and switches the redirect on; with `experienceSinkForRider` the rider's experience sink is the Overlord. From then on `capacity`, `used`, `passengers`, `canContain`, `add`, `remove`, `evacuate` and entering wants are the rider container's (OverlordContain 293-350, 436-490) (GEN-C-V1).
- R3 *Experience.* Points the rider earns go to the Overlord's tracker (`ExperienceTracker::addExperiencePoints`, ExperienceTracker.cpp:148); the rider stays regular (GEN-C-V2).
- R4 *Firing.* The Overlord lets infantry and portable structures fire when its `passengersAllowedToFire` is on and it is not itself inside something (nested containment voids firing); a bunker on an Overlord defers to it for its infantry (OverlordContain 577-593, TransportContain 594-623) (GEN-C-V3).
- R5 *Death.* The redirect is switched off, the rider is killed first (its own passengers then come out by `contain.md` R10), and the Overlord's remaining riders are put out (OverlordContain 209-229) (GEN-C-V5).
- R6 *Evacuate.* Goes to the rider container: its passengers leave, the structure stays (GEN-C-V4).
- R7 *Helix.* A `portableStructure` is held in `portable` (not in the list, not counted in `used`) while the slot is free; it takes the helicopter's position and yaw every tick, always may fire, and dies with the helicopter; passengers are valid by the transport rules, ride 8 above the helicopter, and may fire only with `passengersAllowedToFire` and when the helicopter is not inside something (HelixContain 122-148, 213-240, 364-384) (GEN-C-V6 to V8).

## Interactions

As `contain.md`; also `experience` (`setExperienceSink`).

## Vectors

`tests/contain/overlord.test.ts` (GEN-C-V1 to V8). Vector V2: 150 experience points make the Overlord a veteran (threshold 100) and leave the bunker at 0.

| Vector | Pins | Fails when |
|---|---|---|
| GEN-C-V1 | R2 redirect | `add` is not forwarded to the bunker |
| GEN-C-V2 | R3 | the sink is not set |
| GEN-C-V7 | R7 follow | the portable structure is left behind |

## Not covered

The redirect of damage and of weapon choice (`OverlordContain` forwards body damage state and some weapon queries to the rider), the Overlord's rider changing sides on capture, stealth sharing, and the control bar pips are not done; the Overlord's own gun keeps firing as usual.
