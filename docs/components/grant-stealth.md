# Component: `grantStealth` (`docs/components/grant-stealth.md`)

**Owner:** WP-A · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.13
**Zero Hour module:** GrantStealthBehavior (`src/stealth/grant.ts`)

The GPS Scrambler's marker. The scan radius starts at `StartRadius`; each update it grows by `RadiusGrowRate` (up to `FinalRadius`), then grants stealth to ALLIED objects of its owner inside the radius whose kind matches `KindOf`. On the update that reaches `FinalRadius` it scans one last time and destroys itself. Enemies are never granted. `grantStealthOf(obj)` is the test view (`scanRadius`).

Tests: `tests/stealth/grant.test.ts`, `tests/power/glaPowers.test.ts`; scenario `gla-a-gps-scrambler`. Mutations: `scripts/gla-a-mutations.mjs` (named per behaviour).
