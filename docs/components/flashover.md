# Component: `flashover` (`docs/components/flashover.md`)

**Owner:** 2050 faction identity plan task FI-6b-4 (`docs/plans/2050-faction-identity.md`, decision 6: it replaces Meltdown, which assumed enemies carry heat) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only)

## What it does

The Kiln Vesper's third power. It marks one enemy object for a while; the shots of Kiln weapons (every object with the `heat` component) aimed at the marked object build no heat. Nothing else about a shot changes: damage still follows the heat the shooter already has, the reload and the ammunition are as before. A Kiln crowd that cannot afford heat on a target (a Depot it has to burn through, a hero that outranges it) can stand and fire without burning itself.

A press is a special power with an object target (`power.ability` plus a `SpecialPowerUpdate`); its reload starts only on an accepted press. A refused press starts nothing.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `specialPower` | power id | the power it serves |
| `range` | world units | farthest target, centre to centre (300) |
| `seconds` | s | how long the mark lasts (10) |

The Vesper's Flashover: range 300, 10 s, reload 40 s (`tools/content/archetypes/abilities.json` `flashover`). A new Vesper starts the reload, so its first press is ready 40 s after it appears, as for every other ability.

## State

Held by the combat runtime (`runtime.flashovers`, `combat/flashover.ts`), saved with it: per mark `target` and `until` (the end tick), in the order the marks were made. `writeHash` writes the count and the marks, and nothing while there are none, so a world that never casts it hashes as before. The component holds no state.

## Behaviour

1. **Verdict** (`targetVerdict`, asked by `powerTargetVerdict` for the control bar, the sim and the AI; `invalidTarget` otherwise): the caster is free (not contained, dead, under construction or disabled); the target is a finished, alive, enemy (not neutral) object, outside any container, within `range`, visible to the caster's owner, and not marked now. Any enemy object will do: a unit, a structure or a hero.
2. **Press.** `startFlashover` records the mark until `seconds` from now; the power's `markTriggered` starts the reload.
3. **Each tick** (the combat step, scheduler step 6): a mark whose end tick has come, or whose target is gone or dead, is dropped.
4. **The reader.** `heat` wraps its weapons component's `fire`; a shot that went out at an object (`Target.kind === 'object'`) that carries a mark adds no heat and does not restart the cooling delay, so the shooter keeps cooling while it fires. A shot at a point (`forceFire`) is never flashed.
5. **The caster dies:** the mark stays; it is the target's for its seconds.

## Determinism

No random draw. Marks keep their order of making and every scan is over a short list. Zero Hour is untouched: the factory is registered only when a template configures `flashover` (`parts/u2050.ts`), the ledger is empty and writes nothing, and `heat` is itself registered only for 2050 content.

## Known limits

- The mark is on the object id: a structure that packs or unpacks while marked (the Hive and the Drill Yard) is a new object and loses it.
- "Hitting" is "a shot aimed at it": the heat is added where the shot goes out, not where it lands, so a shot that misses a marked target is flashed too, and splash that hits a marked object from a shot aimed elsewhere is not.
- The AI presses Flashover (`doctrine/vesper.ts`) on the enemy object that most own heat-bearing units are shooting, when at least 3 are (2 when the object costs 700 or more).

## Proof

`packages/sim/scenarios/u2050/units/kiln/vesper-flashover.json`, run with named-check mutations by `tools/content/tests/vesperAbilities.scenario.test.ts` (no component: the Ram of the marked Depot burns; a mark that never ends: the Depot takes the cold shots' lower damage); unit tests in `packages/sim/tests/combat/vesper.test.ts`.
