# Component: `ai.assaultTransport` (`docs/components/assault-transport.md`)

**Owner:** WP-C · **Status:** ported · **Phase:** normal (processes `held`)
**Zero Hour module:** `AssaultTransportAIUpdate` (`AssaultTransportAIUpdate.cpp:57-486`), the `deploy` damage type (`Weapon.cpp:2519`) · **Plan:** `docs/plans/milestone-6b.md` 5.10

## What it does

The Troop Crawler's AI. Told to attack an object or attack-move, its dummy `deploy` weapon fires at the target (`beginAssault`); the healthy passengers then leave and attack that target, wounded ones (health ratio under `MembersGetHealedAtLifeRatio`) go back in to be healed, an idle order calls everyone home, and the members of a dead transport are given the original order.

## Configuration

The AI common fields and `membersGetHealedAtLifeRatio`. A weapon of damage type `deploy` is a weapon although it does no damage (`combat/weaponSet.ts` `chooseFor`). Live content: `restart`.

## State (hashed)

Member ids with their wounded / new flags, the attack-move goal, the designated target, `isAttackMove`, `isAttackObject`, `newOccupantsAreNew`.

## Behaviour

- R1 *Orders* (wrapping `AiSlot`): attack-move arms `isAttackMove` with its goal, attack-object arms `isAttackObject`, stop calls the members back and resets; any other order resets. The module's own orders go to the raw slot.
- R2 *Members.* Dead members and members outside the transport that were given another order are dropped; passengers not in the list are added (at most 10); passengers that arrive after the first pass are "new members" and stay inside until the next attack order.
- R3 *Attack is pointless* (the transport still attacks but every member is new): the transport stops.
- R4 *Designated target alive:* a contained healthy (full health), non-new member is told to exit (`ContainSlot.exitOne`); an outside wounded member is sent back in; an outside healthy member that is not moving and is not already on the target attacks it. *No target:* an attack-move is re-issued if the transport left that state; an attack-object calls the members back.
- R5 The module never sleeps.

## Vectors

`tests/ai/assaultTransport.test.ts`, scenario `m6b-c-troop-crawler` (three `released` events, the building hurt).

## Not covered

`setAllowedToChase` (our attack states always pursue); the "keep near the troops" block (commented out in EA).
