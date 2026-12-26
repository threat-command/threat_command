# Component: `lattice`, the Sentinel's Lattice Protocol (`docs/components/lattice.md`)

**Owner:** Null Directive completion plan WP5 (`docs/plans/null-directive-completion.md`) · **Phase:** normal · **Zero Hour module:** none (2050 only) · **Precedent:** `body.hive` (`docs/components/hive-body.md`)
Code `packages/sim/src/combat/latticeBody.ts`; config `{ range, requiresUpgrade }` (`simComponents2050.ts`).

## What it does

While its owner holds `requiresUpgrade` (the Grid general's upgrade `u2050.Upgrade_GeneralGrid`; it was the Defensive mode's before N8), the health damage a Sentinel takes is shared equally among it and every other Sentinel of the same owner that is finished, online and within `range` (200) of the **struck** one. Direct neighbours only: a Sentinel two links away shares nothing, so a player can read who shares. With three Sentinels in range, a shot of 90 is 30 from each, each through its own armour.

- **Offline Sentinels** (any disabled flag: tier-3 brown-out, hack, a later Blackout) neither share nor take a share. Struck itself, an offline Sentinel takes the whole shot.
- **Health damage only.** Subdual, status, kill-pilot (`isNonHealthDamage`) and healing are not shared.
- **Kill credit and experience** go to the original shooter: each share is the original `DamageInfo` with a smaller amount, so `source` is unchanged.
- **Area damage is shared like any other**: it is dealt to each object it reaches, and each Sentinel hit shares what it takes. (A blast that reaches three Sentinels deals the damage of each share to all three, so it hurts the lattice more than a single shot would; this is the cost of standing close.)
- **More armour.** The Grid general's upgrade switches on an `upgrade.armorSet` on the Sentinel: the derived armour `u2050.Armor_DefenseLattice` (the `defense` row scaled to 80 percent for the damage types that hurt a defence). It replaces the old +25 percent Sentinel health placeholder; the other factions' defences keep their health bonus.
- Without the grant (Standard, or any other general) the component does nothing.

## How

The component wraps the body slot's `attemptDamage` in `onCreate` (a checkpoint load runs `onCreate` again on every rebuilt object, so the wrap is rebuilt; the saved function is `persistTransient`). Peers are found by scanning the world's objects for the component, in ascending id, so a share that kills resolves in a fixed order. Each share is delivered through the receiver's **unwrapped** damage path, which is also what stops a share being shared again.

The factory is registered by `parts/u2050.ts` only when some template configures `lattice`, so no other game gets a wrapped body. The component has no state of its own.

## Proof

- `packages/sim/tests/combat/lattice.test.ts`: 90 into 30 + 30 + 30; no grant; out of range and no chains; offline; another owner; non-health damage; credit; the registration gate.
- Scenario `u2050/generals/grid-linked-sentinels` with its three mutations in `tools/content/tests/lattice.scenario.test.ts`: c1 (no grant) loses 29.4, each of a's three Sentinels 7.84 (29.4 x 0.8 / 3), the far one nothing.
