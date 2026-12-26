# Component: `upgrade.replaceObject` (`docs/components/fake-buildings.md`)

**Owner:** WP-A · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.14
**Zero Hour module:** ReplaceObjectUpgrade (`src/upgrades/replaceObject.ts`)

A fake building becomes real when `Upgrade_BecomeReal*` is applied: the fake is destroyed and the `replaceObject` template is created finished at the same place, yaw and owner, then `buildComplete` runs on it. The order runs the fake's death first so its name and slots are free for the real one.

Tests: `tests/production/fakeBuildings.test.ts`; scenario `gla-a-fake-buildings`. Mutations: `scripts/gla-a-mutations.mjs` (named per behaviour).
