# Leaflet drop: `leafletDrop`

**Owner:** WP-A · **Status:** ported · **Phase:** normal
**Zero Hour source:** `LeafletDropBehavior.cpp` · **Plan:** `docs/plans/milestone-6b.md` section 12.1
Code: `power/effects/leafletDrop.ts`.

## Rules
- L1 The module sleeps forever until `delayTicks` have passed, so in practice the effect happens when the bomb dies (it lands, `HeightDie`); an update at or after the start tick also runs it.
- L2 Every enemy infantry or vehicle (an aircraft that is also a vehicle included) within `affectRadius` of the bomb, 3-D bounding spheres, is disabled with the `emp` type for `disabledDurationTicks`. Not structures, projectiles, `spawnsAreTheWeapons`, allies, the caster's own or neutral objects.

## Vectors
`tests/power/effectTables.test.ts` (9 who-rows, 3 distance rows), scenario `m6b-a-leaflet-drop`.

Live content: every config field is `restart` (the M7 registry whitelists only `body.*` component fields as live); the descriptor is in `packages/packs/src/simComponentsV4.ts`.
