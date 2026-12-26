# Component: civilian modules (`docs/components/civilian.md`)

**Owner:** WP-B · **Status:** ported (FX lists, shudder, drawable matrices are presentation) · **Phase:** normal
**Zero Hour modules:** `StructureCollapseUpdate`, `StructureToppleUpdate`, `KeepObjectDie`, `CrushDie`, `FloatUpdate`, `FireWeaponWhenDamagedBehavior` · **Plan:** section 5.4

## What it does

The civilian buildings and cars of the stock maps. Without these modules a map object dies wrongly (a building with no die module stays as the ruin it is) or never plays its fall. Types: `structureCollapse`, `structureTopple`, `death.keep`, `death.crushed`, `float`, `fireWeapon.whenDamaged`.

## Configuration (selected)

- collapse: `minCollapseDelayMs`, `maxCollapseDelayMs`, `collapseDamping`, `maxShudder`, `minBurstDelayMs`, `maxBurstDelayMs`, `bigBurstFrequency`, `ocls[]` (INITIAL, DELAY, BURST, FINAL).
- topple: delay, integrity, decay, crushing weapon and its OCLs.
- crushed: front/back/total crush state flags. float: enable flag and water offset. whenDamaged: reaction and continuous weapons per damage state.

## State (hashed)

Each module hashes its state machine (state, deadline ticks, velocity/angle, height) in declaration order.

## Behaviour

1. R1 collapse (CV1): on death wait `Min..MaxCollapseDelay`, then sink: update k lowers the building by (k-1)a with a = gravity (1 - damping); when sunk by its own height the FINAL OCL runs and the module sleeps. Bursts every `MinBurstDelay..MaxBurstDelay`: BURST one time in `bigBurstFrequency`, else DELAY. The INITIAL list goes off at death.
2. R2 a collapsed building stays as a ruin and its garrison walks out alive (CV2: EA's `DamagePercentToUnits` default is 0; the plan text says occupants die and conflicts with EA, EA is followed).
3. R3 topple (CV3, CV4): falls away from its killer (within PI/8) with `v += 0.02 sin(a)(1 - integrity); a += v`, sweeping the ground with the crushing weapon; done when flat.
4. R4 `death.keep` leaves the object where it fell (CV5).
5. R5 crushed (CV6): front/back/total crush state decides which end goes flat.
6. R6 float (CV7): sits on the water surface; left alone on dry ground.
7. R7 whenDamaged (CV8): leaks its weapon at itself when a hit lands, once per weapon delay; ruined leaks continuously.

## Interactions

OCL runner, combat damage, `body` damage states, terrain water height. Hooks `onDie`, `onDamage`.

## Vectors

`tests/vectors/civilian.json`, `tests/civilian/civilian.test.ts` (CV1..CV8). Hand-computed: the Bank sinks 54 updates (54 x 53 = 2862 >= 2812.5), the Tower falls in 114 updates.

| Vector | Pins | Fails when |
|---|---|---|
| collapse | 54 sink updates, delays 15..30, bursts 8..24 | the sink recurrence or the ms conversion changes |
| topple | 8-tick delay, 114 fall updates | the recurrence changes |
| crush cases | which end goes flat | the state table changes |

## Not covered

FX lists, shudder, bursts' presentation draws (they come from the client stream in EA), GLA.
