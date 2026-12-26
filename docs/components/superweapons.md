# Superweapons: `particleUplinkCannon`, `neutronMissile`, `slowDeath.neutronMissile`, `neutronBlast`, `missileLauncherBuilding`

**Owner:** WP-A · **Status:** ported (no player-drive command for the beam) · **Phase:** normal
**Zero Hour source:** `ParticleUplinkCannonUpdate.cpp`, `NeutronMissileUpdate.cpp`, `NeutronMissileSlowDeathBehavior.cpp`, `NeutronBlastBehavior.cpp`, `MissileLauncherBuildingUpdate.cpp` · **Plan:** `docs/plans/milestone-6b.md` section 12.1
Code: `superweapon/{particleUplink,neutron}.ts`.

## Particle cannon
- P1 Charge (`beginChargeTicks`), then the beam is born at tick B, fires 300 ticks and narrows for 60 (death at B + 360).
- P2 `totalDamagePulses` (40) pulses; pulse k goes off at `trunc(B + fround(fround(k / 40) * 360))`, EA's float32 arithmetic on the absolute birth frame. It is B + 9 k except where the float lands a tick off (k = 7, 14, 23, 28 early; for B = 7375, k = 13, 21, 26 are on time where a plain double product would be early).
- P3 Pulse damage radius = beam width x width scalar x `damageRadiusScalar`; the scalar is t/60 while widening, 1 up to 300, then 1 - (t - 300)/60.
- P4 The beam sweeps the S-curve swath with EA's quirky rotation.

## Neutron missile
- N1 The launcher opens its doors, the missile launches, climbs by force-and-damping and the climb curve, turns after `distanceToTravelBeforeTurning`, flies 500 above the target and dives. The collide pass ignores structures while the missile is above flight height.
- N2 On death it spawns nine blast rings (`blasts`); damage at distance d is `maxDamage * (1 - (d - inner) / (outer - inner + 0.01))`, floored at `minDamage` (inner radius: full damage).
- N3 `neutronBlast` (the Nuke Cannon shell): kills infantry and cliff jumpers, spares drones, structures, allies and airborne; vehicles go unmanned (owner 0, `unmanned` disable).

## View (snapshot v7)
`PlayerBlock.uplinks` (`UplinkView { source, status, x, y, beam }`) carries each living cannon's EA `PUCStatus` name and the live beam ground point (`ParticleUplinkHandle.target()`, `beaming()`), in every player block; see `docs/client/superweapon-tells.md`. Read-only: it adds no state and no bytes to the world hash. Test: `tests/snapshot/snapshotV7.test.ts`.

## Vectors
`tests/superweapon/vectors.test.ts` (40 pulse rows, 12 `blastDamage` rows), `particleUplink.test.ts`, `neutron.test.ts`, `tests/power/effectTables.test.ts` (shell rows); scenarios `m6b-a-particle-cannon` (37 hit pulses x 50 = 1850) and `m6b-a-neutron-missile` (3500; 1750.117).

| Vector | Pins | Fails when |
|---|---|---|
| pulse rows | P2 schedule | pulse count doubled (mutation 8) or double arithmetic |
| blast rows, scenario | N2 inner radius | inner radius changed (mutation 9) |

## Deviations
WP-D must map `beamWidth` (the outer beam width of the `ParticleBeamLaserName` object).

Live content: every config field is `restart` (the M7 registry whitelists only `body.*` component fields as live); the descriptor is in `packages/packs/src/simComponentsV4.ts`.
