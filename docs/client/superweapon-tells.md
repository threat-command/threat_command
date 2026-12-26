# Superweapon tells and the Rabble crowd (2050 game)

Source: `apps/game/src/render/{tellRules,tells,crowd,instanceBatch}.ts`, wired in `app.ts` (`updateTells`, the `specialPowerFired` and `specialPowerCompleted` events). Test: `apps/game/tests/superweaponTells.test.ts`. Drawn only in the 2050 game (`skinAudioOnly`).

## What the sim gives, and what is drawn from it

| Look | From the sim |
|---|---|
| Pip ring filling with the charge, beacon column, chase when ready | `PlayerBlock.publicTimers` rows (`readyTick`, `paused`, `unpowered`, `percent`), sent in every player block, so an enemy's structure shows the same |
| Unpowered (the ring broken into four red arcs, the no-power sign on the structure's body, no pips, no column) | a paused row with `unpowered` (brown-out); the frozen time is in the timer list |
| Disabled (frozen fill flickering cold on a whole ring, no sign) | a paused row without `unpowered` (EMP, hack, subdue) |
| Nothing drawn | no row and no uplink: no timer yet (building, science hidden) or destroyed. There is no guess from the template kind any more |
| Orbital Lance ring | `PlayerBlock.uplinks[].status` (EA `PUCStatus`): charging / preparing / almostReady fill the ring in quarter steps (the nodes spin up from preparing), readyToFire lights it under the beacon, prefire / firing / postfire run the fast ring; idle and packing leave the look to the timer row (packing lasts ~100 s after the shot while the power recharges). A paused row keeps its paused look |
| Target marker, the launch flash (a ring closing on the power's radius, four chevrons, a thin column; three quarters of a second in all, `ANNOUNCE_MS` + `FADE_OUT_MS`; its line widens with the radius, so a wide one is drawn dimmer) | `specialPowerFired` (`pos`, or the target object's position), public to every player; radius from `specialPowers[].radiusCursorRadius`. After the flash the power's own look is on the ground. No marker: a power with no area, a line of smoke, fire or wall (`power.lineSpawn`), and, for the players it is meant to fool, a power that makes decoys (`TellProfile.decoy`: Ghost Army, Project) |
| Danger lane of a line strike (Strike Corridor, Locust Run: rails, a lit floor, chevrons running to B), held until the last aircraft has passed and clearing behind it | `power.strikeCorridor` in the ruleset (aircraft, count, spacing in time, longest line) and the aircraft's own poses. The caster's page remembers the B it ordered (`SimClient.orderedLines`). Anyone else is told only A; the direction appears when an aircraft whose track runs through A is in his view, and the far end thins out because nobody told him the length |
| Structure's firing light ends | any power the sim announces (a `death.powerCompletion` module in the ruleset): `specialPowerCompleted`; a power with no end event after 20 s. The Lance: its uplink `status` leaving prefire/firing/postfire (`uplinkMarker`), which also ends its marker; it holds the fired point while arming and follows `(x, y)` from prefire. A power that sends out something that flies (`TellProfile.flies`: its object has a locomotor as well as the completion module; today only the Nanite Cloud) shows its marker for half a second (`ANNOUNCE_MS`) and fades it, because the thing leaves the fired point and draws its own edge; its structure keeps its firing light until `specialPowerCompleted`. A field or view power (Scan, repair fields...) has no end event: the 20 s cap is its only end. For every other marker 180 s is only a safety net |
| Orbital beam | `uplinks[].beam` decides whether it exists, `(x, y)` where it is, drawn live (steered or swathing); it widens over `widthGrowMs` from the frame `beam` turns true and narrows over the same time through `postfire`. Not drawn on `status` |
| Countdown list (HUD, 2050 only) | every `publicTimers` row: a paused row stays with its frozen mm:ss and a note, "No power" (red) or "Disabled" (cold blue). Zero Hour's list still shows only running rows |

Red markers are an enemy's launch, the owner's colour is your own. Pips use the owner's colour.

## Rabble crowd

A template with a `spawn` module whose members share its health (`aggregateHealth`, the Rabble) draws no figure of its own: `RabbleCrowd` puts up to 14 low-poly figures round the nexus, milling, hopping and raising an arm, thinning with its health. The ten real members are still drawn on top. Two thin-instance meshes and one lit material; positions are rewritten on the CPU each frame.

## Budget

Twelve thin-instance batches (tells ten, crowd two) and five materials, no textures, no render targets, no passes; instance counts are fixed at creation (structures 16, markers 8, figures 640). Memory is flat across a context loss (`context-loss-check`: 450.3 to 450.5 MB) and the picture gate passes.

## What the sim now gives for these (snapshot v7)

- **Lance beam point and status.** `PlayerBlock.uplinks[]`, one `UplinkView { source, status, x, y, beam }` per living Particle Uplink Cannon, in every player block (an enemy's beam is seen by all). `status` is EA's `PUCStatus`: `idle`, `charging`, `preparing`, `almostReady`, `readyToFire`, `prefire`, `firing`, `postfire`, `packing`. `(x, y)` is the live beam ground point (steered or the AI's swath) while the status is `prefire`, `firing`, `postfire` or `packing`, and the structure's own place otherwise. `beam` is true while the beam is down (born `beamTravelMs` after the order, gone when it has narrowed). `source` is the structure's object id.
- **Timers that are not counting.** (all used by the tells above) A paused superweapon keeps its `publicTimers` row: `paused: true`, `readyTick - tick` is the frozen time left, `percent` frozen. `unpowered: true` (implies `paused`) when the structure is `underpowered`; `paused && !unpowered` is EMP, hacking, subduing or a script. No row at all now only means "no timer yet" (the structure is building, or the power's science row is hidden) or "destroyed". The Zero Hour game never pauses a power on a disabled edge (`gameData.pausePowersWhenDisabled` is 2050 only), so its rows are as before; the 2050 countdown list shows the paused rows frozen, Zero Hour's still shows only running ones.
- **End of a power with objects in flight.** `specialPowerCompleted` (`player`, `power`, `creator` = the structure, `object`) now comes once per firing, when the last object has died, for Hailstorm (`u2050.Power_Hailstorm`), Barrage, Drop Pods, Sunfall, the Overwatch Gunship (when it flies off the map or dies) and the Recon Drone, as it already did for the bomber powers. Orbital Lance has no object: its end is `uplinks[].status` leaving `firing`/`postfire`. Field and view objects with a lifetime (Reveal, Scan, EMP pulse, Freeze, Frenzy, Stealth and Repair fields, Signals Intercept) leave nothing in flight and keep their data lifetime.

## Not in the sim yet (core lane)

- An end event or a duration for a power that leaves only a field or view object (Scan, Satellite Scan, repair fields, Signal Scramble...): the structure's firing light uses the 20 s cap.
- B of a line strike (`specialPowerFired.to` is sent only for the Deep Bore): an enemy's lane cannot show where it ends.
- `specialPowerFired` still carries the point of a decoy power to every player (and the launch sound is played there): the page does not draw it, but it is in the event.
- A real Rabble crowd model (the figure is a procedural stand-in).
