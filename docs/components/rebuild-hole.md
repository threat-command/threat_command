# Component: `death.rebuildHole`, `rebuildHole` (`docs/components/rebuild-hole.md`)

**Owner:** WP-A · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.3
**Zero Hour module:** RebuildHoleExposeDie, RebuildHoleBehavior (`src/rebuild/index.ts`)

`death.rebuildHole` (on the building): when it dies it creates the hole template at its place with the same geometry, moves its name to the hole (`World.transferName`), sets the hole's max health (`HoleMaxHealth`, current kept), records the rebuild template, transfers attackers (`combat.transferAttackers`) and booby traps (`transferBoobyTraps`, a no-op until the infiltration WP provides the accessors). Event `holeCreated`.

`rebuildHole` (on the hole):
- Waits `WorkerRespawnDelay` (ticks), then spawns the worker beside the hole (deviation: EA spawns inside; here the pathfinder cannot leave a footprint) and orders `construct(template, pos, yaw, reconstruct = true)`: the Barracks is rebuilt free (`isRebuild`). Events `rebuildStarted`, then `rebuilt`.
- The hole and worker are `masked` and `unselectable`; targeting skips `masked`.
- Heals `HoleHealthRegen%PerSecond` (stock 10, INI percent) of max health per second, computed in float32 as EA does.
- When the worker starts the site, every sticky bomb that rides the hole is retargeted at the site (`transferBoobyTraps`, rule R5 of `booby-trap.md`).
- If the hole dies first, nothing is left; if the worker dies, a new one comes after the delay. A reconstructing site is found from the hole via `reconstructingId` (`holeOfSite`), since the site's `producer` is overwritten by the dozer.

G-S1: GLA has no power, so the rebuild takes twice the INI build time (600 ticks for a Barracks).

Tests: `tests/rebuild/hole.test.ts`; scenarios `gla-a-hole-rebuild`, `gla-a-hole-killed`, `gla-a-hole-regen`. Mutations: `scripts/gla-a-mutations.mjs` (named per behaviour).
