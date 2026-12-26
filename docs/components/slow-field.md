# slowField

Owner: 2050 (Kiln Pyre Slag). A field helper that slows the enemy ground vehicles inside it. Source: `packages/sim/src/combat/slowField.ts`; type and validation: `packages/packs/src/simComponents2050.ts`; registered by `packages/sim/src/parts/u2050.ts` only for content that configures it, so a ruleset without it (Zero Hour) builds no factory and keeps its hashes.

## Config

| field | meaning |
|---|---|
| `radius` | distance from the helper, centre to centre, in world units (above 0) |
| `speedPercent` | the share of its top speed a held vehicle keeps (above 0, below 100); the sim reads it as `speedFraction` |
| `scanMs` | time between scans (becomes `scanTicks`) |

Slag uses `radius` 40, `speedPercent` 50, `scanMs` 250 (8 ticks) (`tools/content/archetypes/components.json`, `slowField`).

## Slag as a whole

The Pyre's `Weapon_HeavyArtillery` names the detonation list `slagList`, so every shell that lands makes `u2050.Field_Slag` at the impact. The helper carries, besides `slowField`:

- `lifetime` 7000 ms;
- `fireWeapon.periodic` firing `Weapon_FieldSlagBurn` every 500 ms: 6 damage of type `particleBeam`, radius 40, enemies only. The armours list `particleBeam` as 0 for soldiers, vehicles, aircraft and drones, 100 for structures, 85 for defences, 70 for fortified defences and 40 for walls, so only structures take it: up to 12 a second.

Slag is passive: every shell leaves one, nothing is pressed, so the computer needs no rule for it.

## Behaviour

- Every `scanTicks` it takes the objects in range that are ground vehicles (kind `vehicle`, not an aircraft, on the ground layer, not inside a transport) and enemies of the field's owner, and caps their locomotors with `Locomotor.capSpeedPercent`.
- A vehicle that is no longer in range is freed at the next scan; when the field dies every held vehicle is freed at once.
- Infantry, aircraft, structures, allies and the owner's own vehicles are never touched.
- The held ids are written into the world hash and saved (`persistClasses`).

## Limits

- The cap is the locomotor's per-instance speed override, the one the Fray's wreck tow also writes. Two Slag patches over one vehicle set the same cap, so the first to end frees the vehicle until the other's next scan (up to `scanTicks`); a Tinker towing a wreck inside Slag takes whichever wrote last.
- The computer does not steer around or away from Slag.
- Structures do not catch fire (the 2050 structures carry no `flammable` component): "burns" is the particle-beam damage above.

## Proof

`packages/sim/tests/combat/slowField.test.ts` (the component on the real rules), `packages/sim/scenarios/u2050/kiln/pyre-slag.json` (a Pyre shell: a Sabre crawls through the patch at half speed, a Workshop burns, a Cipher in the patch takes nothing), run with its mutations by `tools/content/tests/kiln6b1.scenario.test.ts`.
