# Component: `contagion` (`docs/components/contagion.md`)

**Owner:** 2050 faction identity plan task FI-7 slice S3 (`docs/plans/2050-fi7-powers.md`) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures the type, so Zero Hour hashes are unchanged).

## What it does

The seed of the Fray's Contagion superweapon. The Hailstorm structure's power (`u2050.Power_Contagion`, a point target with a cursor radius of 120, reload 210 s) makes one helper object, `u2050.ContagionSeed`, at the target through its creation list. The seed carries this component and a `death.powerCompletion`.

- **Infection.** On its first update the seed infects every machine (kind `vehicle` or `machine`: vehicles, aircraft, drones, robots; `isVirusTarget`) within `radius` of it, in the open, that is an enemy or a neutral of the seed's owner: generation 0. The owner's own units and its allies' are never infected. Soldiers (human infantry), structures, helpers, wrecks and missiles are untouched.
- **Shutdown.** Infection disables the machine for `disableSeconds` (timed-disable table, type `hacked`): it cannot move or fire. A Faraday field stops the shutdown but not the damage.
- **Damage.** An infected machine takes `damagePerSecond` (unresistable) once a second for `durationSeconds`: the hit lands on the infection tick + 30 k for k = 1 .. `durationSeconds`. The infection then ends and the `infected` status clears (it also clears on death).
- **Spread.** At each of those hits a machine of a generation below `maxGenerations` infects up to `spreadPerSecond` uninfected, eligible machines within `spreadRange` of it, nearest first (ties to the lower object id), as the next generation. A machine is infected at most once: the seed keeps the ids it has infected.
- **In buildings.** A machine inside a building or a transport neither catches the virus nor spreads it (the partition does not list a contained object, and the spread step checks the carrier too). One already infected keeps taking damage inside.
- **End.** The seed dies when no infection is live (at once when nothing was in reach); its `death.powerCompletion` then starts the power's reload (`specialPowerCompleted`).

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `radius` | world units | the cast radius the seed infects within (matches the power's cursor radius) |
| `damagePerSecond` | health | unresistable damage of each hit |
| `durationSeconds` | integer, at least 1 | how many hits an infection lasts |
| `spreadRange` | world units, 0 or more | how far an infected machine reaches (0: no spread) |
| `spreadPerSecond` | integer, 0 or more | the most machines one infected machine infects at each hit |
| `maxGenerations` | integer, 0 or more | the last generation that spreads further; generation `maxGenerations` is infected but does not spread |
| `disableSeconds` | seconds, 0 or more | how long an infected machine is shut down (0: none) |

Numbers (superweapons v2, solar.io 2026-11-25): 120, 20, 12, 80, 2, 4, 3. The AI fires it only at a crowd of machines worth 2000 or more (`doctrine/contagion.ts`, same predicate).

## State

Whether the seed has started, the ids ever infected (ascending) and, per live infection, the machine, its generation, the tick of its next hit and the tick of its last. Saved with the class; hashed only while an infection is live. No random draw: infected machines are visited in ascending id order and the candidates come from the partition sorted by (distance squared, id).

## Client

The `contagion` look (`docs/client/strike-powers.md`) draws the seed's area. It marks every unit the seed has damaged recently as infected, and draws each new infection as a jump from the unit it most likely came from. Visuals are unchanged for the machine virus.

Retaliation never names the seed: `ai/retaliate.ts` `worthRetaliating` skips an aggressor of an `unattackable` kind or `masked` status, as EA's `getAbleToAttackSpecificObject` does for the friends (`WeaponSet.cpp:469-476`). Before this, a soldier whose owner retaliates (every AI player, and a human with Retaliation on) shot back at the 1 HP seed and killed it, and the contagion stopped after about one hit. Test `contagion.test.ts` (skirmish AI).

## The AI

`aiplayer/doctrine/contagion.ts`, fired from `firePowers` for the power use `infantry` (a name kept from the soldiers' virus): the spot is the position of one of the enemy's machines in the open (the enemy the AI is currently attacking), chosen for the highest summed build cost of such machines within the cast radius, a tie to the lower id. Which units count is the sim's `isVirusTarget` (shared). The press is made when that worth is at least 2000 and `powerTargetVerdict` accepts the spot; an infantry-only army is never a target. Test: `packages/sim/tests/aiplayer/contagionAbilities.test.ts`.

## Tests

- `packages/sim/tests/u2050/contagion.test.ts` (the real 2050 rules): a vehicle crowd is infected, shut down for 3 s, and takes exactly 12 hits of 20; soldiers, buildings and the caster's own machines beside it are never infected; a line of vehicles 70 apart is infected one generation a second and the fourth generation stops the spread; a Faraday field stops the shutdown but not the damage; a machine that boards a transport keeps taking damage and does not spread; a cast at nothing ends at once.
- `packages/sim/scenarios/u2050/powers/fray/contagion.json` with `tools/content/tests/fi7-s3.scenario.test.ts`: the crowd of 8, the second group outside the radius reached by the spread, the Ram and the Stalker unhurt; the run on a copy of the rules with the spread distance 0 fails on the second group's deaths, and with the Stalker no longer a machine it fails on the Stalker's health; a checkpoint mid-spread and mid-infection restores to the same hashes, and one that leaves out `contagion.live` fails.
