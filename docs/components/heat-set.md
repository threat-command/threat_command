# Component: `power.heatSet` (`docs/components/heat-set.md`)

**Owner:** 2050 faction identity plan task FI-7 slice K1 (`docs/plans/2050-fi7-powers.md` section 4, K1) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures the type, so Zero Hour hashes are unchanged).

## What it does

A point special power that sets the heat of the caster's owner's Kiln objects (the objects carrying a `heat` component, `docs/components/heat.md`) inside a radius. Two powers use it, configured by `mode`:

- **Coolant Burst** (`mode: zero`): every such object inside the radius goes to no heat. It stops overheating and burning at once, and its next shot is a cold one.
- **Stoke** (`mode: nearCap`): every such object inside the radius goes to the cap less one shot's heat. Its next shot takes it to the cap, so that shot is a hot one (the top weapon tier).

The component holds no state. The heat objects hold their own heat, and the kernel holds the power's reload.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `specialPower` | power id | the power it serves (null: none) |
| `startsPaused`, `scriptedSpecialPowerOnly` | bool | the kernel's registration flags |
| `radius` | world units, above 0 | the press radius, measured from the target point (squared distances) |
| `mode` | `zero` or `nearCap` | what the members' heat is set to (see Behaviour) |

The 2050 rules set `radius` 150 and `mode` per power in `tools/content/archetypes/abilities.json` (`coolantBurst`, `stoke`), with `reloadMs` 120000 for both. The reload is a placeholder until the balance pass.

## State

None. `writeHash` writes nothing. A checkpoint needs nothing from the component: `onCreate` registers the power again on the rebuilt object. The class is registered with `persistClasses` so a checkpoint may hold it.

## Behaviour

- **R1 (verdict).** The press is refused (`targetVerdict`, asked by the control bar, the sim and the AI alike) unless the caster is alive, finished, not disabled, not in a container, the target is a finite point, and there is no object target. The verdict does not need a heat object in the radius: a press on cold ground is a legal press that changes nothing.
- **R2 (members).** A member is an object with the same owner as the caster, not destroyed, dying or under construction, that carries a `heat` component, and whose centre is within `radius` of the target point (`dx*dx + dy*dy <= radius*radius`).
- **R3 (zero).** Each member's heat is set to 0 (`setHeat(0)`).
- **R4 (nearCap).** Each member's heat is set to `nearCap()`: the cap minus one shot's `perShot` (12 for the Ram), never below 0.
- **R5 (timing).** The effect is immediate, on the press tick. Members are visited in the world's object order. No random draw, no trig.
- **R6 (heat bookkeeping).** Setting heat through `setHeat` also restarts the cooldown (the object's last shot is this tick), settles the heat tier bonus and wakes the object, as for a shot.

## Interactions

- Slots: none of its own. It reads each member's `heat` component through `heatOf` (`combat/heat.ts`).
- Hooks: `onCreate` (registers the power with `world.powers`). Its verdict is `targetVerdict`; its effect is `initiate`. Both are reached through `addSpecialPowerUpdate` (`power/updateSlot.ts`).
- Events: the kernel's `specialPowerFired` on a press.
- Other components: `heat` (`setHeat`, `nearCap`, `cap`), through `heatOf`.

## AI rule (`packages/sim/src/aiplayer/doctrine/heatPowers.ts`, `doctrine/powers.ts`)

The AI picks the spot from the members that are in a fight (an attack, attack-move, guard or hunt with a victim), scanning candidates in its object order (a tie goes to the earlier candidate):

- **Coolant Burst.** The spot with the most in-fight Kiln objects at 90% of their cap or more. Pressed when there are at least 3.
- **Stoke.** The spot with the most in-fight Kiln objects in the radius. Pressed when there are at least 4, their mean heat is 30% of the cap or less, and their build cost totals at least 600.

Mechanics rows: `POWERS` has `coolantBurst` and `stoke` (use `heat`); `COMPONENTS` has `power.heatSet`. Purchase worth: `POWER_WORTH.heat` = 2000.

## Tests

- `tools/content/tests/fi7-k1.scenario.test.ts` runs `packages/sim/scenarios/u2050/powers/kiln/heat-powers.json` on the 2050 rules. Named checks: the Rams' health at 3720 (Coolant Burst holds them cold for 2 s; their next burn comes after about nine more shots), depotE and depotF at 3620, ramE at 3800 (Stoke makes the first shot a 130 percent one). The test also replays the command log to the same final hash, runs a copy of the rules with the two modes swapped (each named check must then fail), and restores a checkpoint taken after the press (tick 3650).
- `packages/sim/tests/aiplayer/heatPowersAbilities.test.ts`: the Kiln AI, driven tick by tick, presses Coolant Burst at the middle of three hot units and Stoke at the middle of four cold ones, and does not press either in the control layouts (two hot units; three at 80 percent with the foe out of reach; mean heat 50 percent).
- `packages/packs/tests/sim2050.test.ts`: the component type and its descriptor are listed.

## Not covered

- The Kiln's in-game help and skin text already describe both effects and need no change.
- `reloadMs` 120000 for both powers is a placeholder for the balance pass.
- Stoke's first shot lands only if the unit is in range when the press lands: the scenario places ramE within range of depotE, because a Ram that has to walk in cools by the time it fires.
