# Component: `visionHook` (`docs/components/vision-hook.md`)

**Owner:** FI-7 slice V · **Status:** ported (2050 only) · **Phase:** normal
**Zero Hour module:** none (a 2050 addition) · **Plan:** `docs/plans/2050-fi7-powers.md` section 4 (V)
**Code:** `packages/sim/src/combat/visionHook.ts` (the component), `packages/sim/src/vision/hook2050.ts` (the registry), `packages/sim/src/vision/index.ts` (the reads)

## What it does

Lets an object change what the vision service shows. Two kinds, one per power:

- **blind** (Argent's Blind): the object is a Blind sight helper. While it stands, an object with the `blinded` status looks with `blind` times its shroud-clearing range.
- **band** (Kiln's Smoke Line): the object is a smoke segment. While it stands, no player's lookers clear the cells within `band` of it, so anything inside the band is hidden from every other player. A unit inside still sees out: the cells outside the band that it looks at are clear for its owner.

## Configuration (`gen.rules/1` native fields)

| Field | Unit | Meaning |
|---|---|---|
| `blind` | fraction | The sight factor of a blinded object while this helper stands (Blind: 0.25). The smallest factor among standing helpers applies. |
| `band` | world units | The radius of the no-clear circle around the object (Smoke Line segment: 30). |

One of the two is required. The pack validator rejects an empty config and a non-positive value.

## State

None is saved or hashed. The registration is derived from the object: made in `onCreate` (a checkpoint load runs it again for every restored object) and removed in `onDie` and `onDestroy`. The service's `blindFactor` and
`bandCover` tables are derived from the registered objects and are neither saved nor hashed. The registry is a per-world `WeakMap` (not module-global), so one world's hook cannot reach another world, and
Zero Hour never has an entry.

## Behaviour

1. **R1: nothing registered, nothing changes.** With no registered object the service reads no table and every grid is what it always was (Zero Hour, and a 2050 game before a power is used).
2. **R2: a registered object stands** while it is not destroyed, dying or under construction. A change of registration, or of what stands, marks the registry dirty and the tables are rebuilt at the next step; while any hook stands they are rebuilt each step.
3. **R3: Blind.** The looking range of an object with the `blinded` status is multiplied by the factor. The status comes from the helper's own aura (enemy side, radius 200); the status alone, with no helper standing, changes nothing.
4. **R4: Smoke Line.** A cell touched by a band circle is not clear for any player, so `sightOf` for an object in it reads `hidden` (and `obscured` on an open map) for every other player. Reveals marked `permanent` still show it.
5. **R5: end.** When the last helper or segment dies or is removed, the next step restores the grid. A removal that is not a death takes the registration out too.

## Interactions

- `helper.field` objects of the powers carry the component (Blind uses two helpers: one aura per object, one for the `blinded` status and the `visionHook`, the other for the `blinded` weapon bonus that cuts the range).
- The sim already refuses an order on an object it cannot see (`targetNotVisible`); the AI treats a hidden target the same way (`shieldHides`).
- `power.lineSpawn` lays the Smoke Line segments (`docs/components/line-spawn.md`); this component is consumed by it, not changed.
- The AI rules for both powers are in `packages/sim/src/aiplayer/doctrine/visionPowers.ts` (see `docs/components/ai-doctrine-passes.md`).

## Tests

`packages/sim/tests/combat/visionHook.test.ts` (the sight cut, the band, the inside-out view, the end, no leak between worlds), `packages/sim/scenarios/u2050/powers/argent/blind.json` and `kiln/smoke-line.json`
(run by `tools/content/tests/fi7-v.scenario.test.ts`, with the mutations that make them fail).
