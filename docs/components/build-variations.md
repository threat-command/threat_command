# Component: build variations and template equivalence (`docs/components/build-variations.md`)

**Code:** `packages/sim/src/core/world.ts` (`create`), `content/equivalent.ts` (REAL, phase 0) · **Zero Hour:** `ThingFactory::newObject`, `ThingTemplate::isEquivalentTo` · **Tests:** `tests/content/buildVariations.test.ts`

- A template with `buildVariations` (the Technical and its three chassis) draws `rng.int(0, n-1)` at creation and builds that template instead; a template without variations draws nothing, so hashes of existing games do not move.
- `isEquivalentTemplate` / `equivalentDefs`: same id, reskinned from the other (or both from one parent), or a build variation of the other either way round. The AI's `countOf`, structure prerequisites, `maxSimultaneousOfType` and `economy.countCompleted` count by this rule.
