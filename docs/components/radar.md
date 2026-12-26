# Components: `radar` and `upgrade.radar` (`docs/components/radar.md`)

**Owner:** WP-A · **Status:** ported (radar on and off only; the minimap is Milestone 6) · **Phase:** normal (sleeps until the dish extends)
**Zero Hour modules:** `RadarUpdate.cpp:55-130`, `RadarUpgrade.cpp:45-140`, `Player.cpp:3164-3245` (`addRadar`, `removeRadar`, `hasRadar`) · **Plan:** `docs/plans/milestone-5.md` 3.1, 6.8

## What it does

`upgrade.radar` counts one more radar facility for its owner when it fires (the USA command center through `onCreate.grantUpgrade`, the China one bought for 500 in 20 s); `radar` animates the dish. The player has a radar when the count is above 0 and
it is not disabled; a brown-out disables it unless a disable-proof radar is owned (`Economy.hasRadar`).

## Configuration

`radar`: `radarExtendTimeTicks`. `upgrade.radar`: the mux fields and `disableProof`. Unconverted configs are inert.

## State (hashed)

`radar`: `doneAt` (f64), `complete` (bool). `upgrade.radar`: `executed`, `applied` (bool).

## Behaviour

- **R1.** Firing: `economy.addRadar(owner, disableProof, true)` (count, and disable-proof count, +1) then `radar.extend()`: `radarExtending` set, done at tick + `radarExtendTimeTicks`.
- **R2.** The dish is done when `tick > doneAt` (EA `frame > extendDoneFrame`): `radarExtending` clears, `radarUpgraded` sets. With a 30-tick dish bought at tick 600 that is tick 631.
- **R3.** A destroyed or killed building takes its radar back (`releaseEconomy`); `radarChanged` is emitted when `hasRadar` flips.
- **R4 (brown-out).** In the economy: on a brown-out edge the radar is disabled (`radarChanged false`), restored on power; a disable-proof radar ignores it.

## Vectors

`tests/power/power.test.ts` (dish timing, count 0 to 1, two radars and the loss of one, disable-proof, destruction), scenario `m5-a-radar-brownout` (radar false at tick 599, true at 600, off the tick the plant is killed, back the tick a plant completes; mutation 11, the brown-out not disabling radar, fails both).

## Not covered

Radar events, the minimap, jamming.
