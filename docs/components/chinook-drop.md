# Component: Combat Chinook drop (`ai.chinook` extension, `docs/components/chinook-drop.md`)

**Owner:** WP-C · **Status:** ported (ropes are skin) · **Phase:** normal
**Zero Hour module:** `ChinookAIUpdate` combat drop (`ChinookAIUpdate.cpp:343-675`, `privateCombatDrop` 1225), `AIRappelState` (`AIStates.cpp:505-650`) · **Plan:** `docs/plans/milestone-6b.md` 5.10

## What it does

The `combatDrop` command flies a Chinook to a point (or over a building), holds it there and lets its riders that can rappel down ropes, `numRopes` ropes with a random delay between riders on a rope. The drop is part of `ai.chinook` (`supply/chinook.ts` builds a `ChinookDrop` when the config has `numRopes`; `ai/chinookDrop.ts`).

## Configuration (`AiChinookConfigV4` extra fields)

`numRopes`, `perRopeDelayMin` / `Max` (ticks), `ropeFinalHeight` (skin), `rappelSpeed` (units a second), `minDropHeight`. Live content: `restart`.

## State (hashed only while a drop runs, so older Chinooks hash as before)

phase (flying there / dropping), target id, destination, per rope: next drop tick and its rappellers.

## Behaviour

- R1 *Order.* Moves to the destination (a building's position, or the given point) through the flight wrapper (so a landed Chinook takes off first).
- R2 *Start* when within 20 (2D) of the point and at least `minDropHeight` above the ground: the Chinook is `held`, loses its supply boxes, each rope's first drop is `now + rand(min, max) - min`.
- R3 *Each tick:* riders that are down, dead or gone leave the rope lists; each rope past its next drop time takes the first passenger of kind `canRappel` out (`ContainSlot.remove`; `exitOne` would land the helicopter), places it at the rope's spot round the helicopter and runs the `rappel` behaviour, and the rope waits `rand(min, max)` (ropes are not limited to one rider at a time, as in EA).
- R4 *Done* when no rope is in use and no rappeller is left: `held` is cleared. A dead Chinook lets its riders go.
- R5 *Rappel* (the rider): down at `rappelSpeed / 30` a tick, to the ground or to the roof of the building dropped on. On a building: up to two enemy occupants are killed (and the rider with them when it kills two); otherwise the rider goes in if the building can take it, or is put on the ground beside it and walks off.

## Vectors

`tests/ai/chinookDrop.test.ts`, scenario `m6b-c-combat-chinook` (four `released` events, four riders alive, Chinook free).

## Not covered

Rope drawables and the model's `RopeStart` / `RopeEnd` bones (rope points are spread round the helicopter), `WaitForRopesToDrop`.
