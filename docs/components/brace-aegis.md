# Components: `brace` and `shield`, the Warden's Brace and the Sabre's Aegis

**Owner:** 2050 faction identity plan task FI-6a-5 · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only)
Code `packages/sim/src/combat/brace.ts` and `shield.ts`, asked from `dealWeaponDamage` (`combat/radiusDamage.ts`) and the pierce/chain hit (`combat/lineHit.ts`); shared arc and direct-shot tests in `combat/coverShield.ts`; config `BraceConfig`, `ShieldConfig` (`packages/packs/src/simComponents2050.ts`); data `tools/content/archetypes/components.json` and `abilities.json` (`brace`, `aegis`). Tests `packages/sim/tests/combat/braceAegis.test.ts`; scenarios `warden-brace`, `warden-brace-standup`, `sabre-aegis` in `packages/sim/scenarios/u2050/abilities/`.

## `brace` (Warden)

A no-target special power (`Ability_WardenBrace`, reload 1 s, so the first press is possible 1 s into the game). One press braces, the next stands the unit up at once.

- **Braced**: a direct shot from an enemy inside the front `arcDegrees` (120) does nothing. "Direct" is what `coverShield` already means: a weapon with no radius that hurts health. Area weapons, flame, poison and radiation still hurt it, and so does a shot from the flank or the back.
- **Cannot move**: a move order (or any order that walks) first stands it up, holds it for `standUpSeconds` (0.5 s, 15 ticks), then takes up the order. An order given while it stands replaces the held one.
- State is saved, and hashed only while braced or standing. The braced look is the existing model condition `deployed`.
- **AI** (`doctrine/abilities.ts`, rule `brace`, a toggle): braces a unit that is not walking, with at least one perceived enemy ground unit within 300 inside its front arc. The rule never presses a second time; the unit stands up when the team moves it.

## `shield` (Sabre)

A pool of `capacity` (150) that takes weapon damage before health. After `delaySeconds` (6) without a hit it refills `rechargePerSecond` (50) a second, up to the capacity. Only damage that has a weapon and hurts health is absorbed; healing, unresistable damage and damage with no weapon go straight to health. The remainder of a hit that empties the pool goes through. The pool is computed lazily from the last hit tick, so a full shield costs nothing per tick.

## Rules

- Both seams are asked only in a world where some object carries the component (`braceActive`; `shield` wraps the body in `onCreate`), so Zero Hour content pays for nothing and its hashes do not move.
- No random draw. Angles use the deterministic `cos` from `math/dmath`.
- A shield added to every Sabre moves every 2050 scenario that has one. FI-8 tunes the numbers.
- **Sabre price of the shield (FI-6a):** the Sabre's base health went from 380 to 240 (`tools/content/tuning.json`), cost unchanged at 1050. The shield is a one-time pool in a sustained fight (it refills only after 6 s without a hit), so 240 + 150 gives the 390 effective hit points the value formula (`npm run content -- value`) rated at 380: 126 per $1,000 against the Argent mean of 123, from 125 before. A scenario that needs a hurt Sabre must out-damage the pool, or use a source the shield does not absorb (unresistable damage).
