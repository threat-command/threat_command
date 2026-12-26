# Component: `blink` and `override` (`docs/components/blink-override.md`)

**Owner:** 2050 faction identity plan task FI-6a-7 (`docs/plans/2050-faction-identity.md`) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only)

## What they do

The Argent Wraith's two powers. **Blink** places the Wraith at a visible, standable point up to 200 away, over whatever lies between. **Override** turns an enemy defence to the Wraith's owner for 20
seconds, then gives it back. Both are special powers (`power.ability` plus a `SpecialPowerUpdate`); each carries its own reload (Blink 20 s, Override 60 s), started only by an accepted press.

Two pieces are shared and reused: `teleportTo` / `legalSpot` (`spatial/teleport.ts`; the Mender's Recall and the Recall power use them) and `startOverride` + the `OverrideLedger`
(`combat/override.ts`; the Fray Jack, FI-6c-3, reuses them with `requireKinds: ['machine']`).

## Configuration

| Component | Field | Unit | Meaning |
|---|---|---|---|
| `blink` | `specialPower` | power id | the power it serves |
| `blink` | `range` | world units | farthest point, centre to centre (200) |
| `override` | `specialPower` | power id | the power it serves |
| `override` | `range` | world units | farthest target, centre to centre (180) |
| `override` | `seconds` | s | how long the target stays turned (20) |
| `override` | `requireKinds` / `excludeKinds` | kinds | the target must have all of the first and none of the second (`structure`, `canAttack`, `fsBaseDefense` / `defensiveWall`, `fsSuperweapon`) |

## State

Only the ledger has state, held by the combat runtime (`runtime.overrides`), saved with it. One entry per turned object: `target` (u32), `original` owner (u8), `by` (u8, the owner it was turned to),
`until` (u32 tick). `writeHash` writes the count and the entries in order, and nothing while the ledger is empty, so a world that never overrides hashes as before.

## Behaviour

1. **Verdict.** `queries.powerTargetVerdict(world, player, cmd, target, source)` asks the component's `targetVerdict` (the control bar, the sim and the AI all use it). A `Vec2` target is a position.
2. **Blink verdict** (`invalidTarget` otherwise): the caster is free (not contained, dead or under construction); the point is within `range` (squared compare); the owner's vision cell at the point is
   `clear`; `legalSpot` is non-null (on the map, no cliff, no impassable or water cell, no overlap).
3. **Blink.** `teleportTo` clears the AI queue, stops the AI and locomotion, releases the path goal, scrubs physics, places the object (partition re-bucketed) and emits `teleported {id, from, to}`;
   then the power slot's `markTriggered` starts the reload. A refused press does not.
4. **Override verdict** (`invalidTarget` otherwise): the caster is ready; the target is a finished, alive, enemy (not neutral) object with all `requireKinds` and none of `excludeKinds`; within `range`;
   visible to the caster's owner; not already in the ledger.
5. **Override.** `startOverride`: foreign garrison occupants are put out, production is cancelled and refunded, the owner changes (`world.changeOwner` with reason `override`, which moves power draw, AI
   idle and `onOwnerChanged`), the ledger records `{target, original, by, until = now + seconds}`, and every owner's Mesh is swept (`sweepAllAuras`).
6. **End** (the ledger step, each tick while non-empty, in id order). When `until` is reached: a dead target, or one now owned by someone other than `by`, leaves no revert; an object whose original
   owner is **defeated** is destroyed (`world.kill`); otherwise it is cleared as in 5, returned with reason `revert`, and the Mesh is swept again.
7. A caster that dies does not end the Override; the ledger outlives it. No random draw anywhere.

## The Jack's Override (FI-6c-3)

The Fray Jack carries the same `override` component, configured `{ range: 200, seconds: 30, requireKinds: ['machine'], excludeKinds: [] }` (template `jackOverride`, `tools/content/archetypes/components.json`). Its power is `jackOverride` (`abilities.json`): reload 45 s, button label "Override", no rank gate. The verdict is the one above; only the kinds differ. A crewed unit has no `machine` kind, so it is refused.

- `machine` is a per-entry kind set by the `machine` list of each faction in `tools/content/assignments.json` (the same way `powered` works). It covers every Null Directive unit, the Argent Kite and Shrike, and the Fray Tick and Trojan. The Conductor's swarm drone (`support.drone.gun`) and the Shade's loitering munitions (`loiterSwarm`) carry it on their own definitions. The Shade aircraft does not. Kiln has none, so the Jack does nothing against Kiln.
- A turned machine's upkeep follows the faction, not the owner (`docs/components/power-upkeep.md`, "Who pays"), so Fray pays nothing for it.
- AI: `aiplayer/doctrine/jack.ts` (a pass of the seam, `ai-doctrine-passes.md`): the most costly enemy unit within the Override range that the power's own verdict accepts (so a crewed unit is never picked), pressed while the Jack's wave is engaged or when the Jack is still. Test `packages/sim/tests/aiplayer/jackAbilities.test.ts`.
- Proof: `packages/sim/scenarios/u2050/units/fray/jack-override.json` with `tools/content/tests/jackOverride.scenario.test.ts`. The Marrowdyke witness (`packages/sim/scenarios/u2050/witness/jack-witness-marrowdyke.json`, `tools/content/tests/jackWitness.scenario.test.ts`) runs four Jacks through three cycles with the Null Directive and Kiln AIs on.

### The theft switch (mission only, Five Fingers P1)

`setOverrideTheft(world, { power, kinds })` (sim `combat/override.ts`, exported from the sim index) is set by a mission at its start, before the first press; `null` clears it. While set, the named power also takes enemy objects of any of `kinds` in place of its `requireKinds` (the Jack takes `vehicle`: Kiln's Hauler, Ram, Thresher, and the other Kiln vehicles), and every object that power turns stays turned: its record ends at `KEPT` (never), so it reverts only by death. Other powers (the Wraith) are unchanged, and with no switch set nothing differs: no hash, verdict or revert changes. The switch is saved with the ledger and hashed only while set. Proof: `packages/sim/tests/combat/overrideTheft.test.ts` and `packages/sim/scenarios/probe-only/jack-theft-marrowdyke.json` (switch set by `tools/content/tests/jackTheftProbe.ts`, since the scenario format has no field for it).

The mission field is `setup.overrideTheft: { power: "u2050.Ability_JackJackOverride", kinds: ["vehicle"] }` (docs/formats/mission.md), applied by `placeMission` with `setOverrideTheft` at the mission's start; Five Fingers uses it. Note the switch keeps everything the named power takes, machines included, for the mission's length. A named check (the Stalker's owner at tick 1850) fails when the Stalker has no `machine` kind.

## Vectors and proofs

- Scenarios `u2050.abilities.wraith-blink` and `u2050.abilities.wraith-override` (`packages/sim/scenarios/u2050/abilities/`), with a checkpoint taken inside the Override (tick 2100) and a replay.
- Unit tests `packages/sim/tests/combat/blinkOverride.test.ts` (verdict tables, exact timing, power draw, garrison, deaths, defeated owner, Mesh for both owners, RNG) and
  `packages/sim/tests/aiplayer/wraithAbilities.test.ts` (the AI rules).
- Hand mutations, each failing a named check and restored: ledger not stepped (scenario "owner b at tick 2500" and the 20-second unit test); ledger not saved (`persistTransient` on `records`: the tick
  2100 checkpoint conformance, "differs at: service combat"); no Mesh sweep (the two Mesh tests); no defeated branch (the defeated-owner test); no `clearForNewOwner` (the garrison test).

## AI

`blink` and `override` unit rules (`aiplayer/doctrine/abilities.ts`). Override: the most costly enemy defence in range+200 with at least two own units inside its weapon range; in Override range it
presses, past it the Blink rule's approach brings the Wraith in. Blink escape: below 40% health with an armed enemy within 150, to the legal point of eight directions farthest from the armed enemies.
Every point goes through the same verdict, so the AI makes no refused press.

## Known limits

- The Wraith sees 180, so a blink of 180 to 200 needs sight from another unit.
- During the 20 seconds the AI of the original owner may count the defence as lost; no hold is placed on it.
