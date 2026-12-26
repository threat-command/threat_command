# Component: `perch`, `meshReload` and field landing (`docs/components/perch.md`)

**Owner:** 2050 faction identity plan task FI-6a-9 (`docs/plans/2050-faction-identity.md`, Argent "New" items) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the jet controller change is behind config `fieldLanding`, which no Zero Hour content writes)

## What they do

- **Field landing** (`JetControl.landAt`, `ai/jet/control.ts`). An aircraft with `fieldLanding` true in its `ai.jet` config comes straight down where the caller says, stands there on layer `ground` (so ground weapons hit it), and
  rises again to the height it came down from when told to. It reuses the helicopter's vertical legs (`heliLegUpdate`). It is the shared base of the Mantis's Perch, the Breaker's drag-down (6b-3) and the Flint's rough field (6b-7).
- **Perch** (`perch`, the Mantis). A toggle special power. A press in the air lands the Mantis where it hovers; it carries the weapon bonus condition `perched` for as long as it stands (game data: range +40 percent). A
  second press, or any order that moves it, lifts it again and ends the condition.
- **Mesh reload** (`meshReload`, the Shrike). The Shrike's missile has `autoReload: no`, so the controller never sends it home for ammo. Inside the Mesh (the weapon bonus condition `mesh`, set by the `aura` component) and
  in the air, it regains one round every 5 seconds.

## Configuration

| Component | Field | Unit | Meaning |
|---|---|---|---|
| `ai.jet` | `fieldLanding` | bool | optional; only the literal `true` turns `landAt` on (a missing key is false: every Zero Hour aircraft) |
| `perch` | `specialPower` | power id | the power it serves |
| `perch` | `searchRadius` | world units | farthest from the hover point a legal landing spot may lie (40) |
| `perch` | `condition` | weapon bonus name | the condition on while standing (`perched`) |
| `meshReload` | `intervalSeconds` | seconds | one round per this long inside the Mesh (5) |
| `meshReload` | `condition` | weapon bonus name | the Mesh condition (`mesh`) |

## State

- Jet controller (saved with the `ai.jet` component, hashed only while landing, landed or rising): `fieldSpot`, `fieldRise` (the height it came down from), `fieldLanded`, `fieldRising`, and the new flight state `fieldLand`
  (appended last to `FLIGHT_STATES`, so no existing state index moves). While landed the locomotor's preferred height is 0 (a hover locomotor has no taxiing set and would climb back); it is restored at the end of the rise.
- `perch`: a phase (idle, landing, perched), hashed only while not idle. The weapon condition is the weapon slot's own state.
- `meshReload`: the tick the current stretch began, hashed only while counting.

## Behaviour

1. **Landing.** `landAt(spot)` is accepted when `canFieldLand()`: configured, airborne, `allowAir`, no take-off or landing under way, not already down. It remembers the height above ground, then flies two vertical legs
   (to the spot at the current height, then down). At the end the layer is `ground`, `allowAir` false, the locomotor `taxiing` (or the same one, with preferred height 0).
2. **Take-off.** `takeOff()` lifts it with nothing to follow. Any order that is not a stop, reaching `submit()` while landed, starts the rise and keeps the order as the pending command: the order runs when it is up. A
   rise puts the layer back to `air` at once.
3. **Perch verdict** (`targetVerdict`, asked by the control bar, the sim and the AI alike): landed and not rising: accepted (the press lifts); airborne and free with a legal spot (`legalLandingSpot`, `findPositionAround` with a
   fixed start angle) within `searchRadius`: accepted; otherwise `invalidTarget`. A refused press does not start the reload.
4. **Condition.** The component polls the controller each tick while landing or perched and sets `perched` exactly while the controller says it is landed.
5. **Mesh reload.** Every 10 ticks the component looks; with a non-full clip, in the air and inside the Mesh it starts a stretch, and after `intervalSeconds` it adds one round (`setClipPercentFull`). Leaving the Mesh, a full
   clip or being on the ground ends the stretch; the next stretch starts from zero. The Shrike's missile is its own archetype (`shrikeMissile`) because only that weapon has `autoReload: no`.
6. No random draw anywhere. No `**`, no trigonometry beyond what the controller already used.

## AI

`perch` unit rule (`aiplayer/doctrine/abilities.ts`): an idle Mantis with no victim, or one fighting a ground target, perches when no perceived enemy anti-air stands within its range x 1.4 + 100 and the verdict allows it;
the Mantis then stays down (`TOGGLES`: a team order does not re-press it). `meshRefill`: a Shrike in the air with an empty clip and no Mesh on it flies (`walkTo`) to the nearest joined own Mesh node, is not given team
orders on the way (`reserved`), and rejoins its team with half a clip or after 60 seconds. With no joined node it stays where it is.

## Vectors and proofs

- Scenarios `u2050.abilities.mantis-perch` and `u2050.abilities.shrike-mesh-reload` (`packages/sim/scenarios/u2050/abilities/`). Perch: a landed Mantis wears an enemy Hauler 200 away (cannon 160, perched 224) down without
  moving; a Ram (ground cannon only) hurts a landed Mantis and never an airborne one. Shrike: four missiles, then one more at about every 150 ticks inside the Mesh, never outside; the Shrike never lands. Checkpoints mid-landing,
  just landed and perched (60, 100, 125, 200) and inside the Mesh wait (150, 205, 420) conform.
- Unit tests `packages/sim/tests/combat/perch.test.ts` (the gate, landing, lift, order lift, save mid-landing and mid-perch, the save that drops a field is refused at restore, no change to the RNG stream) and
  `packages/sim/tests/aiplayer/perchMeshAbilities.test.ts` (the AI rules).
- Scenario mutations in `tools/content/tests/abilities.scenario.test.ts`: no `ab.MantisPerch.` components (fails the landed altitude), no `perched` row in the game data (fails the Hauler's health at tick 200), the
  `fieldLanding` gate closed (fails the second Mantis's landed altitude), no `ab.ShrikeMeshReload.` (fails the shot in ticks 201 to 300), and `autoReload yes` on the Shrike's missile (fails the count of the far Shrike's shots).

## Known limits

- Any order other than a stop lifts a landed aircraft, including an attack order; a landed Mantis fires at what it auto-acquires without being lifted.
- A Shrike that kills its target or is told to stop still flies home like any jet: only the ammo-driven return is removed.
- The Perch AI has no rule that lifts the Mantis when an anti-air arrives later; the next team order lifts it.
- A Shrike's stretch in the Mesh restarts when its orbit takes it out of the Mesh's radius for a moment.
