# pack and unpack (2050, FI-6b-8)

Plan: `docs/plans/2050-faction-identity.md` section 7 and `docs/plans/fi-6c-fray.md` (6c-13a, 6c-13b). Code: `packages/sim/src/combat/pack.ts`, `upgrades/replaceObject.ts`. Tests: `packages/sim/tests/combat/pack.test.ts`, `tests/aiplayer/teamReplaced.test.ts`, scenarios `u2050/units/hive/hive-deploy` (`tools/content/tests/hiveDeploy.scenario.test.ts`) and `u2050/units/fray/fray-cache-relocate`, `fray-ark-camp`, `fray-quick-hitch` (`tools/content/tests/frayCaravan.scenario.test.ts`).

An object turns into another one, in place, after a delay. The Kiln Hive unpacks into a Drill Yard where it stands; a Drill Yard made that way packs back into a Hive. A Drill Yard built in the base does not pack. The same two components serve the Fray Caravans: a Cache packs into a Caravan (the `u2050.Caravan` template, which has no art of its own and uses the Ark's), which unpacks back into a Cache; an Ark unpacks into a Camp, which packs back into an Ark.

## Components

| Component | Config | Notes |
|---|---|---|
| `unpack` | `specialPower`, `into` (null: the carried template), `seconds` 6, `always` true, `fastUpgrade` (null), `carry` (false) | no-target special power, reload 0 |
| `pack` | same, `always` false | with `always` false only works on an object an unpack made (`packable`) |

`fastUpgrade` (FI-6c-13a, Quick Hitch): the name of a player upgrade. While the owner holds it the change takes half `seconds`, read at the press. Null (the default) means no upgrade halves it.

Gate: the factories register only when the ruleset has the component, so Zero Hour hashes are unchanged.

`carry` (FI-6c-13b, the Hideout): the structure that packs holds, in the Caravan, what an id change would lose, and the Caravan gives it back to the structure it unpacks into. It is set on the Hideout's `pack` and on the Caravan's `unpack`; the Cache's `pack` leaves it false, so a Cache holds nothing.

## The Hideout (FI-6c-13b)

The Hideout packs into the same `u2050.Caravan` as the Cache (6 seconds, half with Quick Hitch) and the Caravan unpacks into what it was packed from (`carried`). The HQ rules:

- **Powers keep their remaining time exactly.** At the pack every non-shared power slot of the Hideout (the Street Hack and the `power.spawn` powers) is read as the ticks it still needs, and held on the Caravan (`heldTimers`: power, remaining, locked). The time is frozen while packed. At the unpack the new Hideout's slots are set to `now + remaining`. A hack power that was unlocked is unlocked again first (a new slot starts locked, and its own unlock would make it ready now). A power the player shares (`sharedSynced`) is the player's table, not the structure's, and is not held (the Fray hosts none). The Caravan has no power, so none can be launched while packed (`notInCommandSet`).
- **Object upgrades come back.** The object upgrades the Hideout held (Base Stealth, the base shield) are held (`heldUpgrades`) and given again to the new Hideout, which re-runs its upgrade modules. The upgrade is not bought again.
- **Radar is off while packed.** The Hideout's radar count is released with it and counted again by the new one (`radarChanged` false, then true).
- **Hackers step out and are not carried:** the Caravan has no container. A Tap on the Hideout is let out alive at its edge (`tapEnded`, `released`). Production is cancelled and refunded at the press.
- **The Caravan counts for victory** (kind `caravan`), so a player whose only structure is packed stays in the game; killing the Caravan ends it.
- Saved state: `heldTimers` and `heldUpgrades` on the Caravan's `unpack` component, hashed only while they hold something (a Cache's Caravan hashes as before). A checkpoint taken while packed restores both.

Scenarios (`tools/content/tests/frayHideout.scenario.test.ts`): `fray-pack-hideout` (powers, Tap, hackers, radar, refund; fails without `carry` and without the pack), `fray-hideout-shield` (Base Stealth; fails without `carry`), `fray-hideout-victory` (fails when the Caravan has no `caravan` kind). A checkpoint taken while packed that leaves out `heldTimers` or `heldUpgrades` fails at the checkpoint, naming the unpack component.

## Behaviour

- Press: refused `invalidTarget` when contained, dead, under construction, mid-change, disabled, or not packable; refused `illegalLocation` when the new footprint is a structure and is illegal where the object stands (terrain and overlap only, the build radius is ignored) or an enemy unit stands in it. The press stops the object, cancels and refunds its production, and starts the clock.
- A move order, a disable or death cancels the change. At the tick it completes it re-checks the footprint; if the spot was taken nothing changes.
- The change is `replaceObject` (destroy, create, `buildComplete`) with: owner, place, heading, name and health RATIO carried over, and `objectReplaced {from, to}` emitted.
- Passengers are put out first and step back in when the new object can carry them. Production is cancelled and refunded again. Own and neutral units in a new footprint are walked out along the line from its centre; enemy units are never moved.
- The replacement is built with `buildComplete(obj, replacement = true)`, which skips the one-shot `spawn` components (the Kiln Hive's Drill Yard spawn, the Cache's free Tinker): a change does not make a second free unit. Other components still run.
- What survives or ends, each with a named test: an Override record follows the new id (owner, original and end tick unchanged, so the caster cannot escape by unpacking); a Tap is let out alive at the edge (`tapEnded`, reason `released`, sent to the tapper); AI team membership ends on purpose (`Teams.forget`, no death event, its on-unit-destroyed script does not run); the client selection follows `objectReplaced`; a checkpoint inside the change restores to the same hashes.
- Saved state (hashed only while it holds something): `carried`, `packable`, `until`, and the Hideout's `heldTimers` and `heldUpgrades`.
- No random draw, no `**`, no sin/cos.

## AI (FI-6c-AI R9a)

`doctrine/caravan.ts` is one doctrine pass (`docs/components/ai-doctrine-passes.md`) with a reusable mission engine: pack (when the unit is a structure), drive to a legal spot found by an outward ring search in a fixed order (`isLegalToBuild` for the template it unpacks into), unpack. The unit is reserved, `objectReplaced` re-keys the mission, it ends at 3000 ticks, and a mission that runs out unpacks at the nearest legal spot of where its unit stands. Two rules use it:

- **Cache relocation** (`cacheRelocate`): a supply centre that packs, with no supply pile with stock within 500, packs and goes to the nearest pile with stock that has no enemy structure within 600 and no own supply centre within 500. It never packs while an own harvester is on its way to dock at it. The AI relocates the emptied centre and does not build a second one.
- **Forward Camp** (`forwardCamp`): a unit that unpacks into a structure, in a team with an attack order whose target is more than 800 from the nearest own production, unpacks when it is within 900 of the target and no armed enemy is within 300 (G: 400 kept an Ark idle 388 from a Kiln unit that could not reach it). A unit that has no team order left (its team is gone, or its order ended) takes the nearest perceived enemy structure within 900 as the target, so an Ark that arrived and went idle still makes its Camp. (FI-6c-AI G: 800, not 1500, because the generated small maps put the bases 1366 to 1529 apart and the Ark stops about 900 from home, so no target there was ever 1500 from every own production.) A carrier with riders aboard is left alone (Fray's Wave Assault Ark boards Partisans and fights). It serves the Ark, and Kiln's Hive by data. The AI never packs a forward base back.

- **Hideout escape** (`hideoutEscape`, FI-6c-AI R9b): the Hideout (a structure whose `pack` has `carry`) below 70% health (the forward retreat of a forward base keeps 35%) with at least 2000 of enemy value within 600 (the threat picture's value: armed units and defences) packs. It goes to the own structure with the least enemy value within 600, at least 800 away (ties to the lower id), or else 800 straight away from the threat's value-weighted centre, to the first legal spot. It unpacks there, keeps its power times and object upgrades (the carry above), and does not pack again for 180 s (`hideoutLock`, saved and hashed only while set). The Caravan keeps the side in the game while it is packed.

Tests: `packages/sim/tests/aiplayer/caravanAbilities.test.ts` (Cache, Ark) and `packages/sim/tests/aiplayer/hideoutEscape.test.ts` (the escape, the 40% control, the straight-away case, the side not defeated while packed, the 180 s lock, the checkpoint mid-escape, and the omitted missions failing inside `CaravanPass.writeHash`).

## Not built

The AI rule that sends a Kiln team on from a forward Hive is 6b-AI. The AI does not pack a forward base back. A science bought while the Hideout is packed does not make its power ready on unpack (the held time is used). Claim, hack and disable ledgers keyed by object id are not carried over.

Supply delivery to a relocated Cache is not shown by any scenario: the sim has no Fray supply truck, so the scenario proves the Tinker's dock order is accepted (no `commandRejected`), not the supply it carries.
