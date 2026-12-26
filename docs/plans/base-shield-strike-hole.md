# The base shield opens where a superweapon strikes (D6 groundwork)

Status: built, 2026-12-13 (D6 of `docs/plans/2050-go-forward.md`); the groundwork note of 2026-12-12 follows, and "What was built" at the end says how it differs.

solar.io: "for any superweapon I want the shield to clear where the action is taking place."

## What is there

- The hole exists in the sim. `computeShields` (`packages/sim/src/vision/index.ts:431`) rebuilds every viewer's shield cover each step, and clears it for the owner and allies of any object for which `superweaponSight` (`:416`) gives a circle, at the circle's radius times `holeScale` (2.5 in the 2050 pack).
- `superweaponSight` knows three shapes: the particle beam, the neutron missile, and a power's falling missile with a death blast. Those are Zero Hour's and the 2050 powers of before FI-7. Today's 2050 strikes are none of them: Drone Cloud (`u2050.DroneCloudSwarm`, 20 s), Contagion (`u2050.ContagionSeed`, alive while an infection is), Deep Bore (the `bore` component on the Fusion Silo, a line, 3 s). **So no 2050 superweapon opens a hole today.** `docs/decisions.md:1489` cites `packages/sim/tests/vision/superweaponSight.test.ts`, which is not in the repo.
- The picture needs no work. The frost is drawn from the cover grid (`apps/game/src/render/shroudLayer.ts:145-152`), so a cleared patch shows as a soft-edged hole the step it opens.
- The victim sees its own base at all times. The 2050 map is open, so the shield frost is the only thing between the attacker and the strike; blasts and deaths inside it already draw, blurred.

## What it takes

1. **A strike says where it lands (sim and content, small).** A declared strike sight on the strike object (radius) for Drone Cloud and Contagion, and from the `bore` component for Deep Bore (circles along the line). `superweaponSight` reads it. It is derived from live objects each step, like the rest of the cover, so the save format does not change; the cover grid is in the open-map hash, so 2050 hashes move and Zero Hour's do not.
2. **It stays open long enough to see the result.** The hole dies with the strike object, and Deep Bore's is over in 3 s. Cheapest: the strike object outlives its effect by 5 s (the same 5 s a unit's hole stays open, plan line 188). A separate timer would be new saved, hashed state; not worth it.
3. **Tests.** The missing sim test, written against the three 2050 strikes: cover is 0 for owner and ally inside the circle during the strike and 5 s after, and back afterwards; an enemy third party's cover is unchanged.

## Decisions for solar.io

- **See, or see and shoot?** A cleared cell is not only visible: objects in it stop being `obscured`, so the attacker's units can target them and auto-acquire for those seconds (`core/world.ts:316`, `combat/targeting.ts:27`). That is how the built hole works and is the recommendation. See-only needs a second grid and about half a day more.
- **How wide.** At `holeScale` 2.5 a 150-radius strike clears 375, nearly the whole 400 shield. "Where the action is" reads as the strike area: recommend the strike radius times 1.25 for strikes, leaving 2.5 for units.
- **Who.** Owner and allies, as built. A third player at war with the victim sees frost. Recommend keeping that.

## Cost and risk

About half an agent-day: sim, content, tests. The merge owner regenerates the test saves; the 2050 hashes move. No stat changes, but targets inside the hole become acquirable, so run `npm run balance -- --gate` once. Not included: a camera cue, minimap ping or announcer line when a strike launches (none exists today; the launch marker of `apps/game/src/render/tells.ts` is all both sides get).

## What was built

solar.io: "all three are yes for the shield" (see and shoot, strike radius times 1.25, owner and allies only).

- **Declared sight.** The `strikeSight { radius }` component (`packages/sim/src/vision/strikeSight.ts`) on `u2050.DroneCloudSwarm` (150) and `u2050.ContagionSeed` (120); `bore` gets `strikeSight()` returning circles of `reach` (50) every 50 units along the whole drawn line from the press to the end of the run. Content sets them in `tools/content/archetypes/abilities.json`; they are open-map content (`tools/content/lib/openMap.ts` takes them out of a fog build).
- **Width.** `gameData.vision.strikeHoleScale` 1.25 in the 2050 pack (absent: `holeScale`). Zero Hour's three shapes in `superweaponSight` still use `holeScale`, and a shroud map runs none of this code.
- **Five seconds after.** Not by keeping the object alive: the cloud would keep damaging, and a seed or a power kept alive would delay `death.powerCompletion`, which starts the power's reload. Instead `computeShields` keeps a record per declared strike (owner, last circles, the tick it closes), saved as a second state record of the vision service and created only on an open map. A record is made while the object strikes, gets `until` = the first tick it does not strike + `unlookPersistTicks`, and is dropped then. Hashed only while any exists.
- **Who.** Owner and allies, through the existing hole loop; a third player at war with the victim keeps its cover.
- **Tests.** `packages/sim/tests/vision/strikeHole.test.ts` (hole during, 5 s after, closed again, edge cell outside, third player, see-and-shoot, a checkpoint mid-glow, and the no-declared-sight hashes).
