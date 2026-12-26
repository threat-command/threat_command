# The strike powers' looks

What the 2050 powers aimed at a place draw. The rules are `packages/client/src/fx/strikeLook.ts` (no Babylon, `packages/client/tests/fx/strikeLook.test.ts`); the drawing is `apps/game/src/render/fx/strikeRenderer.ts`, made by the `particles` subsystem next to the field looks. The launch flash and the lane of a line strike are `superweapon-tells.md`.

Each look is a function of the clock and of facts that do not change once they happened, so a paused frame and a replay show the same picture. It reads the public cast event, and the events and objects in the viewer's own sight. Nothing is stepped and nothing is written to the sim.

## Primitives

- **Bolts** (1600): one strip mesh instanced per bolt; its vertex shader bends it into lightning (`BOLT`), or draws it as a streak with a bright head (`STREAK`), a square of light (`SQUARE`), or a tongue of flame standing on its foot (`FLAME`), and widens it toward the camera with a minimum of about two pixels, so it reads fully zoomed out. One draw call.
- **Rings** (256): one instanced quad, the ring or soft disc in its fragment shader. One draw call.
- **Ground patches**: a mesh laid on the terrain per patch and a shader per kind; one draw call each, a handful at once.
- **Sprites**: the field looks' layers (flame, smoke, spark, haze, glint, mote), counts scaled by the quality governor's particle share.

Buffers are made once and written in place. There is no texture or render target of its own, so a lost context comes back with the scene.

## The looks

| Power | What is drawn | From |
|---|---|---|
| Contagion | Green lightning strikes the point; a wave of square cells runs out to the 120 it infects and goes on failing at random behind it for 14 s. Everything it has is caged in jumping lightning over a green ring that flares with each bite, pixels coming off it, and a live bolt with a packet running down it stands from each infector to each victim for as long as the victim has it | the seed object; `damaged` events whose source is the seed (`FieldTracker.infected`, `arcs`) |
| Deep Bore | Drawn by the field looks (`bore` in `fieldLook.ts`): the hazard lane from A to B with arrows whose tips lead toward B (`BORE_CHEVRON`), the charge throwing up earth, the seam cooling behind it | the trail object and the launch |
| Scrap Detonation | A spark runs from the point to each wreck in reach, nearest first, and each goes up on its own: flash, a fireball that throws hull plates and streaks, a short shock ring, then black smoke. All ten within a third of a second (`SCRAP_FUSE`) | the cast; each wreck's `weaponDetonated` (`scrapDetonation`) |
| Turncoat | Lightning in the caster's colour leaps from the point to each vehicle it turns. A ring closes on the vehicle, its old side's colour is shaken off as pixels and its new side's colour stands over it for 3.5 s (`TURN_HOLD`). The HUD says in words who took what from whom (`ui/turncoatNotice.ts`) | `ownerChanged` (`capture`) in the tick of the cast; a capture by hand is not this |
| Locust Run | Twin exhaust trails on every Gnat of the run; each shot draws a thin tracer to the ground, a burst of sparks and a puff of dust that hangs, so the run leaves a line of dust down its lane | the Gnats in sight; `weaponFired` (`Weapon_LocustRunGun`) |
| Coolant Burst | Everything cold and outward: a white front bursts out to the 150 it reaches, vapour rolls with it, ice veins the ground and melts, and each machine it cools throws up a column of steam | the cast; the caster's own machines with heat in reach |
| Stoke | The opposite: everything hot and inward. A ring of heat closes on the point, the ground it crossed splits into glowing cracks, and flame stands off each machine stoked | as Coolant Burst |
| Bolt-on | Plates of scrap fly in from all round and slam on to each hurt vehicle, and torches strobe blue-white over it in a rain of orange sparks for as long as its health is going up (`WELD_HOLD`) | the cast; the caster's hurt vehicles in reach and their health |
| Sensor Stake | It drops in as a streak and a puff of dust, then a radar beam turns over the 150 it feeds, ringed in the owner's colour, with a beacon on the stake, until it runs out | the stake in sight (an enemy who does not see the stake gets nothing) |
| Relay Drop | The pylon and what comes with it arrive as white-hot streaks from the sky: flash, ring of dust, sparks. Then the pylon lights and its Mesh runs out twice to its reach. A pylon that was built does none of this | the cast; `objectCreated` in the same tick beside it |
| Firebreak | One curtain of fire from end to end: two rows of tall tongues (`FLAME`) closer together than they are wide, a lit bed, embers, and a bank of black smoke along the top. It rises piece by piece along the line and dies down in the last 2 s | the segments in sight |

## What the client is not told

- **Contagion:** no `infected` flag in the snapshot and no event that names who gave it to whom. The first hit comes 30 ticks after the infection, so a cage appears a second late, and the giver is the nearest infected machine.
- **Bolt-on:** no event says when the repair of a vehicle stops, so the torches follow its health and go out eight ticks after it last rose.
- **Coolant Burst and Stoke:** no event names the machines they changed. The look takes the caster's own machines with heat inside the reach at the press, so a machine in a heat set but out of reach changes without a mark.
- **Line strikes:** the second point (B) is not in the cast event. The caster's page remembers its own order; anyone else reads the direction from an aircraft they can see (`superweapon-tells.md`).
