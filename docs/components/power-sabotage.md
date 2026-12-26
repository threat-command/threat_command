# Component: power sabotage (`docs/components/power-sabotage.md`)

**Code:** `packages/sim/src/player/economy.ts` (`sabotagePower`, `step`) (REAL, phase 0) · **Zero Hour:** `Energy::getEnergySupplyRatio`, `Player::update` · **Tests:** `tests/player/powerSabotage.test.ts`

`economy.sabotagePower(player, untilTick)` sets `powerSabotagedUntil`; while set, the energy supply ratio is 0 and the player is browned out (`brownOut` includes sabotage). `economy.step` clears it when the tick is past `until`. `sabotagePower(player, 0)` changes nothing. `powerSabotagedUntil` is hashed only when non-zero. The module that calls it (`infiltrate.powerPlant`) is WP-C's.

# Component: `transferAttackers` (same page)

**Code:** `combat/runtime.ts`, `ai/machine.ts` · **Zero Hour:** `AIUpdateInterface::transferAttack` · **Tests:** `tests/combat/transferAttackers.test.ts`

`combat.transferAttackers(from, to)` retargets every unit attacking `from` to `to` (a dead building and the hole it leaves). The AI machine registers a live `Engagement` on `start` and removes it on `stop`; `machine.transferAttack` rewrites the goal object and the engagement, a guard's object goal follows too, and the call returns how many units moved (0 when nobody needed it).
