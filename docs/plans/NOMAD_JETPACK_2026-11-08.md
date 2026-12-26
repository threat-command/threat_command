# 2050: Nomad's jet pack

solar.io, approved in `docs/plans/2050-originality.md` §15 (2026-10-26): "Jet-pack hero: Fray's Nomad. A rickety rocket pack (visible on the model), fires at ground and air, and can launch to anywhere on the map and drop in." §16 confirms it: "Heroes: ... Nomad jet pack (§15)."

**Which version this builds.** §12 proposed a *jump pack*: a short hop over walls and cliffs, landing and running on. §15 says it supersedes §9 to §14 where they differ, and §16 points at §15. So this plan builds §15's version: **a launch to any point on the map, then a drop in.** It keeps one line from §12 that §15 does not contradict: anti-air can shoot him while he is up. That line is the counter to a map-wide hero insertion. §4.3's "No sniping, no crew kill" also stands. "Fires at ground and air" replaces the sniper rifle with a gun that hits both. **Resurrect** (§12, §4.3) is not part of this plan, because it needs the wreck system from §15, which does not exist yet.

2050 only. Zero Hour content never names the new component. The sim registers it only for content that configures it (`parts/u2050.ts`, the same gate as `coverShield` and `power.blackout`), so no Zero Hour hash can move.

## What must be true when it is done

1. The Nomad's command card has a **Jet Pack** button. It targets a point, and the point can be anywhere on the playable map, shrouded or not.
2. On the order he lifts straight up, flies a straight line to the point over walls, cliffs, water and buildings, and drops in. When he lands he stands idle, with stealth-while-still resuming as usual. On flat ground with the numbers below, a 1,200-unit jump takes 1 + (1,200 − 120) / 240 + 1 = **6.5 s**, give or take one tick.
3. In the air, weapons that hit aircraft can shoot him, and ground-only weapons cannot. If he dies in the air, his body comes down where he was.
4. In the air he does not fire, does not take orders (a move or stop order is refused), does not collide, and is not stealthed.
5. If there is no free standing spot within 150 of the point (deep water, inside a cliff mass, the middle of a base block), the order is refused and the power is **not** spent.
6. The power recharges for 90 s from each launch. His first launch is ready 90 s after he is trained.
7. His gun hits infantry, vehicles, helicopters, drones and jets. He no longer has the long-range kill or Crew Shot.
8. On the current Nomad model he shows exhaust from his back while flying. Once the new model with `NOZZLE01..` nodes ships, each nozzle gives off a plume along its node's **+X** axis (graphics stream: the nodes are parented to Spine02, and +X is the exhaust direction). No code change is needed when the model lands.
9. A Fray skirmish AI uses the jet pack (piece C).
10. No Zero Hour hash moves. 2050 hashes move only in scenarios that hold a Nomad, or anti-air near airborne infantry (listed in the commit). Test saves are regenerated.

## Mechanics (draft numbers, ours; the balance harness tunes them)

| | Value |
|---|---|
| Power | `u2050.Ability_NomadJetPack`, unit-hosted, target a position, map-wide (no range check), reload 90 s from launch |
| Lift | 1.0 s straight up to a cruise height of 80 above the ground. `jetAfterburner` condition |
| Cruise | 240 units/s in a straight line, holding 80 above the ground below him (climb or sink at most 120 units/s). `jetExhaust` condition. Worst case is the diagonal of an XL map, about 6,800 units, which takes about 28 s |
| Descent | Starts 120 units (2D) from the landing spot and touches down in 1.0 s. `jetAfterburner` |
| Landing spot | Resolved at launch with `findPositionAround`: infantry, ground surface, from radius 0 out to 150. None found means the order is refused. Re-checked at touchdown with the same search (something may have moved there) |
| In flight | `layer = 'air'`, status `airborneTarget`, `noCollisions`. Weapons off, orders refused, the flight can't be cancelled. Disables (EMP, jamming) don't stop it |
| Death in flight | Normal death, with the body placed at ground height under him |
| Weapon | `nomadCarbine` (replaces `nomadRifle`): armorPiercing, 30 damage, range 220, 800 ms, speed 500, targets `ground`, `airborneVehicle`, `airborneInfantry` |
| Kept | Stealthed while still, Limit one per player, cost and hp as now |
| Removed | Long-range infantry kill, Crew Shot (§4.3) |

**Anti-air must be able to reach him.** The sim classes a flying infantry unit as `airborneInfantry` (`combat/weaponSet.ts` `victimAntiMasks`), and no 2050 weapon lists that today, so as things stand nothing could shoot him down. Fix this with one build-rules rule rather than 13 archetype edits: every 2050 weapon that lists `airborneVehicle` also gets `airborneInfantry`. Side effect: riders rappelling from the one 2050 rappel transport become targets for anti-air, which is Zero Hour's behaviour too. Record it in `docs/decisions.md`.

## Design

**Sim: a new 2050 component `jetPack`.** It is an update module that serves its power through `addSpecialPowerUpdate`, with the standard `power.ability` module in front of it, the same pairing as `specialAbility`. On `initiate(power, pos)` it resolves the landing spot (or refuses), marks the kernel triggered, and pushes a flight `AiBehaviour` that places the object every tick. The model for that is `buildRappel` in `ai/chinookDrop.ts`: it uses `placeObject` and sets `layer` and `noCollisions` itself, so locomotion does not run during the flight. The phase, the tick counter, the launch point and the landing spot are hashed and persisted (`persistClasses`/`recipe`). A save made mid-flight must replay to the same hashes. Use `move/trig` and `dmath` only, never `Math.sin`/`Math.cos`. The config descriptor goes in `packages/packs/src/simComponents2050.ts`: `specialPower`, `liftSeconds`, `cruiseHeight`, `cruiseSpeed`, `climbRate`, `descentStart`, `descentSeconds`, `landingSearchRadius`. Spec: `docs/components/jet-pack.md`, from `TEMPLATE.md`.

*Rejected:* a locomotor-set switch to an air locomotor (§12's "locomotor switch ground ⇄ air"). It would send the flight through the air pathfinder and jet AI, with turn radii, minimum speeds and parking logic that a straight hop does not want, and it is harder to make deterministic across a save. The rappel pattern already proves direct placement in the air for infantry.

**Content.** `archetypes/abilities.json` gets a `jetPack` ability template with `power: {token, reloadMs: 90000}`, components `power.ability` and `jetPack`, and a `specialPower` button with `needTargetPos`. `weapons.json` gets `nomadCarbine`. In `docs/skins/2050/fray.md` and `fray.json`, the Nomad section gets a new role ("Hero raider"), a concept and look with the rickety rocket pack, and the ability lines "Jet Pack: launches to any point on the map and drops in; anti-air can hit him in flight", "Fires at ground and air", "Stealthed while still" and "Limit one per player". `assignments.json` maps them (`jetPack`, `covered: weapon map: nomadCarbine`). Then run `npm run content -- build`. Update the engine-generic `weapon-kinds.json` and `fx/objects.json` rows for the new weapon id, and `content -- muzzles` if the muzzle check asks.

**Client.** A pure rules module `apps/game/src/render/jetRules.ts`, like `damageRules.ts`, decides what a 2050 infantry object holding `jetAfterburner` or `jetExhaust` emits: a heavier flame and smoke at lift and descent, a lighter flame at cruise. `units.ts` emits it from every `NOZZLE0n` bone (`boneNode`, any case) along the node's world +X. With no such bone it emits one plume from the model's back at 0.6 × height, pointing down. The rule is 2050 only and infantry only, so 2050 and Zero Hour aircraft are unchanged. Pose: bind the two conditions to a flying clip when the Nomad binding has one; otherwise he holds his idle pose, so he never runs in the air. The button icon goes in the `iconIndex`. Sound ids follow abilities plan §2.6: `Ability_NomadJetPackLaunch` and `Ability_NomadJetPackLand` (the audio stream supplies the files). No new sim event is needed: launch is the existing `specialPowerFired`, and landing is the condition clearing.

**AI.** Today `skirmishFireSpecialPowerAtMostCost` would drop him on the most valuable enemy spot, which is the base core, and he would die there. Instead, add a 2050 action `skirmishFireJetPack <power> [maxDefence]`, following the precedent of `skirmishFireHack` and `skirmishFireBlackout` in `aiplayer/powers.ts`. Its target is the enemy gatherer, supply dock or power structure with the least enemy anti-ground weapon cost within 250 of it. It fires only below `maxDefence` (draft: the cost of one basic defence), only when the Nomad is above 60% health and not engaged, and lands 60 off the target. Add `jetPack` to `tools/content/ai/build-orders/fray.json`, built by `build-ai.ts`.

## Pieces (each lands on its own)

| Piece | Scope | Files |
|---|---|---|
| **A. Sim + rules** (playable headless and in game, without exhaust) | component, descriptor, gating, template, weapon, airborneInfantry rule, faction doc, rebuilt pack, scenarios, test saves, decisions | `packages/sim/src/jetPack/*` (new), `parts/u2050.ts`, `packages/packs/src/simComponents2050.ts`, `tools/content/{archetypes/abilities.json,archetypes/weapons.json,assignments.json,build-rules.ts}`, `docs/skins/2050/fray.{md,json}`, `content/packs/u2050-rules/*` (generated), `content/packs/engine-generic/{weapon-kinds.json,fx/objects.json}`, `docs/components/jet-pack.md`, `docs/decisions.md` |
| **B. Client look** | exhaust from the NOZZLE bones or the fallback, pose binding, icon, sound ids | `apps/game/src/render/{jetRules.ts,units.ts}`, unit bindings, `apps/game/src/ui/theme2050/iconIndex.json`, `packages/client/src/audio/cues.ts` |
| **C. AI** | `skirmishFireJetPack`, Fray build order | `packages/sim/src/aiplayer/{powers.ts,actions/index.ts}`, `tools/content/{build-ai.ts,ai/build-orders/fray.json}` |

## Tests and checks

- **Sim unit test** (`packages/sim/tests/jetPack/`): lift, cruise and descent timings on a flat map, with hardcoded tick counts. The landing spot is refused and the power not spent. Orders are refused in flight. A save mid-flight resumes to the same hashes.
- **Scenarios** (`packages/sim/scenarios/u2050/abilities/`): `nomad-jet-pack` (crosses a cliff wall onto a plateau, lands at the expected tick), `nomad-jet-pack-shot-down` (an anti-air unit under the path kills him in flight, and a ground-only rifleman beside it never fires at him), `nomad-carbine-air` (he shoots down a drone). Add them to `tools/content/tests/abilities.scenario.test.ts`.
- **Toolchain:** `npm run content -- check` is clean, and every 2050 weapon with `airborneVehicle` has `airborneInfantry`.
- **Client (B):** a `jetRules` unit test, plus one in-game look on the current model (the fallback plume) and, when the graphics stream's model is in the pack, on the NOZZLE model (one plume per node, pointing along +X).
- **Suites:** `npm test` with 0 failures and a count of at least 12,587; `npm run typecheck`; the Zero Hour scenario suite against the stock import with **no** hash moves (run under `nohup`, 10 to 30 min); 2050 scenarios re-recorded only where a Nomad is present, each listed in the commit; `npm run test-saves`.
- **Real skirmish** (in the VM browser, `docs/qa/vm-browser.md`): on `?game=2050&mapseed=…&mapsize=M`, play Fray against an Argent AI. Train the Nomad and jet him from your base over a cliff into the enemy's side of the map. Check that he lands, fights, hits a drone or helicopter, and that the enemy's anti-air shoots at him in flight. Take screenshots at lift, in the air and at landing. After piece C: `npm run balance -- --pairings Fray-Argent --spotlight u2050.Nomad --seeds 4` shows at least one AI launch and no stuck Nomads.

**Risky surfaces** (test harder here): determinism and save/load of mid-flight state; Zero Hour isolation (the `has('jetPack')` gate is the only thing standing between this and every Zero Hour hash); the airborneInfantry rule, which touches about 13 weapon rows and could move 2050 hashes outside the Nomad's own scenarios.

## Open questions for solar.io (defaults above; none blocks piece A)

1. **Firing in flight.** The default is no: he fights on the ground, and the flight is the moment he is exposed. If you want him strafing on the way in, it is one config flag.
2. **Crew Shot.** It is removed per §4.3. Keep it alongside the jet pack?
3. **Landing impact.** The default is none. A small knockdown on touchdown would make "drop in" hit harder.
