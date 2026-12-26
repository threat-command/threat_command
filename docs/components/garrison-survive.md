# Component: `garrisonSurvive` (`docs/components/garrison-survive.md`)

**Owner:** 2050 Fray plan task FI-6c-2 (`docs/plans/fi-6c-fray.md`) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only)

## What it does

The Fray infantry's in-building rule (Partisan, Barb, Tinker, Wire, Snoop, Jack, Nomad). Two parts, both read by the garrison and nothing else:

1. **Survive the fall.** A building falls with a garrison: `container.garrison` `onDie` damages the occupants by `damagePercentToUnits` (100 on the Blockhouse) and puts everyone out. An occupant
   with `garrisonSurvive` is skipped by the damage. It is put out like the others, at the edge of the ruin (`placeAround`). Kiln, Argent and Null Directive infantry have no such component and die as before.
2. **Hard Cover.** With the player upgrade `clearImmuneUpgrade` (`u2050.Upgrade_HardCover`, bought at the Workshop) the owner's occupants are not killed by garrison-clearing damage
   (`killGarrisoned`: the Argent Needle's garrison shot, flame, and a `GarrisonHitKill` projectile). Without the upgrade they die to it as any occupant does. Two readers: `Garrison.killOccupants`
   (`contain/garrison/index.ts`) and the projectile's hit-kill (`combat/projectileCollide.ts`); both skip such a unit and do not count it among the killed.

Occupants already take no damage while the building stands (engine, unchanged).

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `clearImmuneUpgrade` | upgrade id | the player upgrade that gives immunity to garrison-clearing damage; an empty id gives none |

## State

None: the component is stateless and writes nothing to the hash. The upgrade is read from `world.players[owner].upgrades` at the moment of the damage, so a save needs nothing extra.

## Zero Hour

The importer never writes `garrisonSurvive`, so every Zero Hour object takes the old branch in both readers (`garrisonSurviveOf` returns `undefined`). The 187 Zero Hour scenario hashes are unchanged.

## Proof

`tools/content/tests/frayInBuilding.scenario.test.ts`: `survive-fall` (a Fray Blockhouse and a Kiln Blockhouse are destroyed: the Partisans stand at the edge, the Levy dies; fails with the component removed)
and `hard-cover` (a Needle's garrison shot kills the Partisans of a player without the upgrade and none of the player with it; fails when the component reads another upgrade).

## AI

The Fray build order (`tools/content/ai/build-orders/fray.json`) buys Hard Cover at the Workshop, the last of its three upgrades (Tow Winch, Quick Hitch, Hard Cover; FI-6c-AI B). `mechanics.ts` keeps an engine row: the AI does not garrison on purpose to use the rule, so in AI games Hard Cover changes little until a later task adds that (`docs/plans/fi-6c-ai.md` question 1).
