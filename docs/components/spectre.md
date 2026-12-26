# Spectre gunship: `spectreGunship`, `spectreGunshipDeployment`

**Owner:** WP-A · **Status:** ported (no player command steers the reticle) · **Phase:** normal
**Zero Hour source:** `SpectreGunshipUpdate.cpp`, `SpectreGunshipDeploymentUpdate.cpp` · **Plan:** `docs/plans/milestone-6b.md` section 12.1
Code: `airstrike/spectre.ts`.

## What it does
The deployment update creates the gunship at the closest map edge and flies it to the orbit; the gunship orbits the target, a gunner (the config's `gattlingWeapon` template) fires from inside it at objects in the reticle, and it leaves when its time is up.

## Rules
- G1 Orbit insertion uses EA's unnormalised mix, so the effective radius is 190.39, not the configured 250.
- G2 The gunship orbits at `gunshipOrbitRadius`; the gunner engages targets inside the reticle's bounding circle.
- G3 The gunner is infantry with no locomotor, so it can fire from a container.
- G4 `specialPowerCompleted` is emitted when the gunship is gone.

## Vectors
`tests/airstrike/spectre.test.ts`, scenario `m6b-a-spectre`.

## Deviations
WP-D must map `gattlingWeapon` (an object reference) in the importer.

Live content: every config field is `restart` (the M7 registry whitelists only `body.*` component fields as live); the descriptor is in `packages/packs/src/simComponentsV4.ts`.
