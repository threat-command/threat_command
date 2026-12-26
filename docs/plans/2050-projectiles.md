# 2050 projectiles and ground fire (review step 3)

Plan for step 3 of `docs/reviews/2026-11-11/HANDOFF.md`: make the 2050 munitions that something acts on fly as objects, run the weapon creation lists that leave fire and corrosive ground, and switch on what both unblock (point defence, missile jamming, the bunker buster, decontamination). Written 2026-11-11 against main `cbb42949`, which has steps 1 and 2. Zero Hour does not change.

Inputs: `docs/reviews/2026-11-11/` (`threat-command-review.html`, `completeness-2050.md` G1 and G13, `balance-dynamics.md`), `docs/plans/2050-abilities.md` section 5 (gaps G1, G2, G13), `docs/plans/2050-rules-pass.md`, the shipped rules (`content/packs/u2050-rules/rules/*.json`: 102 weapons, 101 with `projectile: null`), `tools/content/` and the sim in `packages/sim/src`.

## 1. Done when

A tester can check each of these.

1. **Flying munitions.** Exactly the weapons in section 4.1 have a projectile; every other 2050 weapon has none apart from `SunfallLaunch` (which already has one). A content test enforces the list.
2. **Flight matters.** In a scenario, an Ember shell aimed at a Sabre that drives off after the launch does no damage to it, and the same shell at a parked Sabre does. A Lancer missile follows its moving target and hits.
3. **Point defence.** A Longbow volley at a Sabre parked beside a Vigil: at least one missile is shot down, and the Sabre takes less damage than in the same scenario without the Vigil. The same holds for Lancer missiles against a Lumen.
4. **Jamming.** Lancer missiles fired at a unit inside a Static's field: at least one is lost to jamming. Without the Static, none are.
5. **Ground fire.** Ember, Pyre and Flint impacts leave a burning field that damages an enemy infantry unit standing in it after the impact, ends within its lifetime, and (if solar.io picks option FF-A, section 5) does not damage friendly units.
6. **Fire Wall.** The Brand's Fire Wall button lays a burning line at the chosen spot; an enemy infantry unit walking across it takes damage.
7. **Corrosive ground.** With Corrosive Shells bought, a Magpie shell leaves a corrosive pool that poisons infantry; without the upgrade it leaves none. The Mire's Contaminate button poisons the ground around it.
8. **Unhidden.** Penetrator Warheads, Corrosive Shells and the Sweeper are buildable again, and the `hidden` rows for them are gone from `assignments.json`. With Penetrator Warheads, Shade missiles kill the infantry inside a garrisoned building; without it, they do not. A Sweeper clears a corrosive pool before its lifetime ends and takes no poison damage.
9. **Nothing deferred on G1, G2 or G13.** `draft-report.json` lists no `notEncoded` line whose reason names G1, G2 or G13, and the Mire's Contaminate and the Sweeper's and Mender's Decontaminate lines are encoded.
10. **Zero Hour unchanged.** All 185 Zero Hour scenarios pass with unchanged hashes on the stock import; nothing under `packages/importer` changed; a unit test shows a synthetic weapon with a `zh.` id and a `fireOcl` still creates nothing when it fires. *Superseded 2026-11-12 (solar.io): the gate of 3.2 was removed, so a `zh.` weapon's lists run and the unit test says so (`packages/sim/tests/combat/weaponOcl.test.ts`); the Zero Hour hashes that moved were re-recorded.*
11. **Saves.** The new scenarios pass `npm run scenario -- packages/sim/scenarios/u2050/projectiles --checkpoint 4`: a checkpoint taken with missiles in flight and fields alive restores and runs on with the same hashes.
12. **Looks.** In the browser, missiles, rockets and shells are seen flying from the muzzle to the impact, with no second tracer drawn for the same shot; each field is visible for exactly its lifetime.
13. **Performance.** Sim time per tick on the latest test save is within 10% of the baseline (task T0), and the peak count of live projectiles is reported.
14. **Balance.** Duels: every faction-against-faction win rate stays between 40% and 60%. Units that become flagged `strong-vs-game` or `weak-vs-game` against the T0 baseline are listed with the reason.
15. **Re-recorded once.** The 2050 scenario hashes, pinned counts and ten test saves are re-recorded; `npm run test-saves -- --check` passes; one test save loads and plays in the browser. The originality checker still reports 47 component findings and 0 of every other kind.

## 2. What is true today

- **The projectile machinery exists and is Zero Hour-proven.** `combat/projectiles/dumb.ts` (shells on a Bezier arc), `combat/projectiles/missile.ts` (homing, fuel, lock), `combat/pointDefense.ts`, `combat/countermeasures.ts`, `combat/projectileCollide.ts`, the `bunkerBuster` module (`payload/smartBomb.ts`), `fire/firestorm.ts` (growing burn area, the Dragon's fire wall), `fire/periodic.ts` (a field object that fires its weapon at itself), `combat/lifetime.ts`, `hazard/index.ts` (`poisoned`, `cleanupHazard`) and `fire/afterCooldown.ts`. `weaponSet.ts` `fireAt` already launches a projectile object when a weapon names one; otherwise it queues delayed damage that always lands on the victim.
- **The 2050 toolchain never sets a projectile.** `tools/content/build-rules.ts` `weaponRow` writes `projectile: null` for every library weapon. A weapon's `native` block can override it, which is how `SunfallLaunch` has one.
- **Weapon creation lists never run, for either game.** `fireOcl` and `projectileDetonationOcl` are imported and validated (`packages/packs/src/rules.ts`) but nothing in `packages/sim/src` reads them (`docs/components/fire-field.md`, "Not covered"). 61 Zero Hour weapons carry one (toxin shells, napalm, the Dragon's fire wall, radiation fields). No 2050 weapon does yet.
- **EA's placement rule** (`Weapon.cpp:967-973`): a fire list is created at the firing object; a detonation list is created at the projectile when it detonates. An instant weapon therefore cannot leave ground at its target, except as the death weapon of a falling object (the Hailstorm missile, the bombs of the powers), where the firer is at the impact point. So ground at an impact needs a projectile: G13 depends on G1.
- **Jamming is half there.** A projectile whose body is subdued by `subdualMissile` damage is lost (`combat/body.ts:337`). EA re-aims it at a scattered point instead; that part is unported. A field of `subdualMissile` damage around the Static is enough for "jamming protects nearby units".
- **Hidden in step 1** for this reason: the Sweeper (nothing to decontaminate), Penetrator Warheads (no missile to bust a bunker) and Corrosive Shells (no detonation list runs).
- **Visuals.** Every 2050 shot is drawn as a tracer at fire time from its weapon kind (`docs/client/look-generic.md`, `packages/client/src/fx/weaponLook.ts`). A helper object with no art is listed under `noModel` in `unit-bindings.json`. `projectileLaunched` attaches a weapon's `projectileExhaust` system to the projectile object; `weaponDetonated` is already emitted where a projectile detonates.

## 3. Key decisions

### 3.1 A munition flies only when something acts on it

A 2050 weapon gets a projectile object when something in the game acts on its munition in flight (point defence, jamming, the bunker buster) or where it lands (a field). Everything else keeps the instant hit with its flight delay. That gives section 4.1: missiles and rockets (point defence, jamming, Penetrator, Thermite pods), long-range artillery shells (Vigil's "missiles and artillery shells", Ember and Pyre ground), and the Magpie's shell only once Corrosive Shells is bought.

Rejected: **every rocket, missile, shell and cannon flies** (about 40 weapons, Zero Hour's way). It looks more alive, but tank shells already read as shells, nothing acts on them, and they would add objects, hash churn and balance movement (shells hitting walls in between) for no rule. It stays open as a later visual pass (question 2).

### 3.2 One sim hook (gate removed 2026-11-12)

The sim gains EA's two weapon creation lists in one place: every path that fires a weapon (a weapon set shot, a death weapon, a field's periodic weapon, an OCL `fireWeapon` step) runs the weapon's `fireOcl` at the firer, and every projectile detonation (`dumb.ts`, `missile.ts`) runs the weapon's `projectileDetonationOcl` at the projectile, through `World.services.ocl`. Both ran only for weapon ids that start `u2050.` while the 2050 work was in progress, so Zero Hour's 61 weapons stayed inert and no Zero Hour hash moved. **solar.io switched Zero Hour on (2026-11-12):** the prefix test is gone and the lists run for every pack's weapons (toxin shells, napalm, the Dragon's fire wall, radiation fields, and the historic-bonus firestorm).

Rejected: **an "impact list" for instant weapons** (the abilities plan's G13 wording, "instant hits included"). It is not EA's rule, and section 3.1 already gives every weapon that needs ground a projectile. Turning the lists on for Zero Hour was first rejected as a fidelity fix that moves Zero Hour hashes (question 4); solar.io then chose it, see above.

### 3.3 2050 missiles fly the kinematic path

`missile.ts` has two flights: EA's thrust flight (a `physics` component and a `thrust` locomotor) and the kinematic flight the synthetic fixtures use. 2050 missiles use the kinematic one: no locomotor per missile to tune, and nothing in 2050 needs the EA arc. Guided missiles follow their target; unguided rockets, the Longbow and the Sling fly to the aim point. Shells use `dumbProjectile` with no aim correction, so a target that moves after the launch is missed.

### 3.4 Helpers come from the toolchain, not by hand

New archetypes for projectile helpers (guided missile, unguided rocket, ballistic missile, artillery shell, flat shell) and field helpers (fire field, heat zone, corrosive pool, fire wall segment), each with a small body. Missiles and shells carry the kinds the point-defence modules list and a subdual cap so they can be jammed; corrosive pools carry the kind `cleanupHazard` targets. Weapon archetypes gain `projectile`, `fireOcl` and `detonationOcl`; `build-rules` emits the helpers, the lists and the weapon fields, and lists every helper under `noModel`. **With no weapon pointed at a helper, the build is byte-identical to main.** Helper and list ids use no Zero Hour noun (the `token` check covers it).

### 3.5 Field budget

A field adds at most half its weapon's direct damage per second against a target that stays in every field one shooter makes. Fields are not affected by damage upgrades (White Thermite, Blight Strain B) in this step; `docs/decisions.md` says so. Starting numbers are in section 4.2. Task B may move any of them by up to 25% without re-planning, provided the budget holds.

### 3.6 Visuals: the shot's existing look, drawn at the object

A flying munition is drawn with the look its weapon kind already has (missile, rocket, shell), at the projectile object's interpolated position and heading, starting at the muzzle the client already finds (the sim launches from the unit's centre; the client eases the first few ticks from the muzzle). The fire-time tracer is dropped for those weapons only (`make-generic-look.ts`). Fields get a ground look per kind (burning ground, heat shimmer, green corrosive pool, fire wall) and are hidden under shroud like any object. No new models: the helpers stay `noModel`, and the looks are procedural, so `docs/licensing.md` is not touched. This is `designer` work.

## 4. The numbers

### 4.1 Weapons that fly

| Group | Weapons (units) | Helper | Notes |
|---|---|---|---|
| Guided missiles | AaMissile (Veto), PacketRocket (Packet), DartSpikeMissile (Dart), DroneMissile (Strike Drone), InterceptorLinked and LinkedMissile (Interceptor), JetMissile (Shrike), LancerPaintTarget and SmartMissile (Lancer), ShadeStrike (Shade), NestRockets (Flak Nest), MandateRockets (Mandate), PrintedRocket (Barb), ShapedCharge (Breaker), Launcher (Razor rider), RattlerRocket (Rattler) | guided missile | Point defence and jamming targets. Shrike and Shade helpers carry the bunker buster (task P) |
| Unguided rockets | RocketSalvo and SkitterAmmo (Skitter), MantisRocketPods (Mantis), GunshipRocket (Bison), ThermitePods (Flint) | unguided rocket | Fly to the scattered aim point; ThermitePods leaves a fire field |
| Ballistic missiles | MissileArtillery (Longbow), SlingMissile (Sling) | ballistic missile | Land at the aim point; two point-defence shots each; not jammed |
| Artillery shells | Artillery (Ember), HeavyArtillery and PyrePurgeShells (Pyre), BunkerArtillery (Rail Battery) | artillery shell | High arc, no aim correction; Ember leaves a fire field, Pyre a heat zone |
| Upgraded shell | ScrapCannon with Corrosive Shells (Magpie) | flat shell | A weapon-set swap on the upgrade; the base ScrapCannon stays instant |

Stay instant: bullets, machine guns and autocannons, sniper rifles, lasers, flak, flame sprays, pulses and melee, tank cannons, the Comet and power bombs, mines, traps, suicide blasts and every death weapon. 27 of today's 102 weapons change, plus the one new corrosive Magpie shell.

### 4.2 Fields, point defence, jamming (starting numbers)

| Effect | Made by | Radius | Lifetime | Damage | Budget check |
|---|---|---|---|---|---|
| Fire field | Ember shell | 25 | 3.5 s | flame 4 per 500 ms | 28 per 4 s shot = 7/s against 13.75/s direct |
| Heat zone | Pyre shell (not the purge shell) | 40 | 7 s | flame 5 per 500 ms | 70 per 8 s shot = 8.75/s against 20/s |
| Fire field, small | Flint pod | 20 | 4 s | flame 2 per 500 ms | 64 per 4-pod sortie against 138 direct |
| Corrosive pool, small | Magpie with Corrosive Shells | 15 | 4 s | poison 3 per 500 ms (infantry only) | – |
| Corrosive pool | Mire, Contaminate (button, reload 20 s) | 50, at the Mire | 10 s | poison 3 per 500 ms | – |
| Fire wall | Brand, Fire Wall (button, range 150, reload 30 s) | 5 segments of 20, 30 apart, across the line of fire | 8 s | flame 5 per 500 ms per segment | – |
| Point defence | Vigil: missiles and artillery shells; Lumen: missiles | 120 / 160 | – | one shot per 600 / 400 ms | kills a small missile or shell per shot, a ballistic missile in two |
| Jamming field | Static, always on | 120 | – | a pulse every 500 ms | a guided missile or rocket is lost after two pulses |

Corrosive pools and the fire wall use the existing `poisoned` and `firestormDynamicGeometryInfo` behaviour; the other fields are `fire/periodic.ts` with `lifetime`. Penetrator Warheads puts the `bunkerBuster` module, with the upgrade required, on the Shrike and Shade missile helpers. The Sweeper gets `cleanupHazard` and poison immunity; the Mender's Decontaminate is the existing clean-area power.

## 5. Parts that wait on solar.io

- **FF: friendly fire from fields.** FF-A (recommended): fields hurt enemies only. The AI does not path around fields, so friendly burning would mostly punish the AI. FF-B: fields hurt everyone, as in Zero Hour. Either is one field on the field weapons; tasks G and F assume FF-A until told.
- **Corrosive Shells scope.** Recommended: the Magpie only, because it is the Fray's one cannon. The Rattler's autocannon fires every 500 ms, and a pool per shot is too many objects; adding it means a projectile on the Rattler too.

Neither blocks the start: tasks T0, K, H and S do not depend on them.

## 6. Tasks

"Hash" means the task moves 2050 scenario hashes. No task moves a Zero Hour hash. Sizes: S is up to a day, M is two to three days.

| ID | Task | Depends on | Hash | Size |
|---|---|---|---|---|
| T0 | **Baseline.** Cut `feat/2050-projectiles` from main. Record duels on full rosters (3 seeds) and one AI-against-AI run with the rules-pass options into `.scratch/balance/p0-*`; sim time per tick on the latest test save; peak object count. | – | no | S |
| K | **Sim hook** (decision 3.2). Fire list at the firer on every firing path, detonation list at the projectile, every pack (the `u2050.` gate was removed 2026-11-12). Unit tests: a synthetic weapon creates its list on fire and on detonation, under a `u2050.` id and under a `zh.` id. Run the Zero Hour suite. | – | no | S |
| H | **Toolchain helpers** (decision 3.4). Projectile and field archetypes, the three weapon fields, the lists, `noModel` rows. Content tests: the section 4.1 list, every helper has `noModel`, every field has a lifetime. An unused helper set builds byte-identical rules. | – | no | M |
| S | **Projectiles on.** Point the section 4.1 weapons at their helpers. Re-pin the scenarios that move; never relax an expectation. New scenarios under `packages/sim/scenarios/u2050/projectiles/`: dodge (gate 2), homing, mid-flight checkpoint (gate 11). Run the perf check (gate 13). | K, H | yes | M |
| V | **Looks** (`designer`, decision 3.6). Munitions drawn at the object from the muzzle, no double tracer, field looks, shroud. Can start on H's helpers before S lands. | H | no | M |
| G | **Ground fire.** Ember fire field, Pyre heat zone, Flint pods, the Corrosive Shells weapon swap and unhide, the Mire's Contaminate. One scenario each (gates 5 and 7). | S | yes | M |
| F | **Fire Wall.** The Brand's button and the line of segments (gate 6). | G | yes | S |
| D | **Point defence and jamming.** Vigil and Lumen lasers, the Static's field, the Longbow line encoded (gates 3 and 4). | S | yes | S |
| P | **Penetrator Warheads.** The bunker buster on the Shrike and Shade helpers, the unhide, a garrison scenario and a Warren (tunnel) case (gate 8). | S | yes | S |
| W | **Sweeper and Decontaminate.** Sweeper `cleanupHazard` and immunity, the Mender's Decontaminate, the unhide (gate 8). | G | yes | S |
| B | **Balance check.** Duels against T0 (gate 14); one AI run, reported but not gated (step 5 owns AI balance). Tune inside decision 3.5's band. **At most two rounds, then report the remaining flags to solar.io.** | G, F, D, P, W | yes | S–M |
| R | **Re-record and document.** Final hashes and pinned counts, `npm run test-saves`, the Zero Hour suite (185, stock packs, `nohup … & disown`), the originality run. Docs: a `docs/decisions.md` entry (the 3.1 rule, the field budget, FF, the before and after balance tables), the G1, G2 and G13 rows of `docs/plans/2050-abilities.md`, the "Not covered" lines of `docs/components/fire-field.md`, `missile.md` and `weapon.md`, `DRAFT.md` regenerated, `docs/qa/test-saves.md`. | B | yes | S |
| Q | **Tester pass** (`quality-assurance-tester`, `cwd` = the branch worktree). Gates 1 to 15. One walkthrough in the VM browser (`docs/qa/vm-browser.md`): a Kiln game against the Argent AI, watching Longbow missiles fly and a Vigil shoot one down, Ember and Pyre ground, a Brand Fire Wall, a Static jamming field, and a test save loading. | R, V | – | S |

**Order.** T0, K, H in parallel. Then S. Then V (designer) in parallel with G → F → D → P → W, run by one coder, because they all edit `assignments.json`, the archetype files and the faction documents. Then B → R → Q, and one merge to main. About two weeks of elapsed time with the designer in parallel.

The branch works as the rules pass did: every commit keeps `npm test`, `npm run typecheck` and `npm run content -- check` green and re-records the hashes it moves, and the ten test saves are regenerated once, in R.

**The AI economy plan (`docs/plans/2050-ai-economy.md`) is being written at the same time** and also moves 2050 hashes. Whichever branch merges second rebases and re-records in its own R. The two plans should not edit the same files apart from `assignments.json`; this plan touches no AI build order.

## 7. Risks and where testing should concentrate

- **Zero Hour bleed (highest).** K edits shared files (`weaponSet.ts`, `dumb.ts`, `missile.ts`, the death and field weapon paths). Proof: the `zh.` unit test in K, then the 185 scenarios with unchanged hashes after K and again in R. Break the gate once (drop the prefix test) and watch the `zh.` test fail.
- **Saves.** Projectiles and fields in flight at save time are the new state. Gate 11's checkpoint run is the proof. Every 2050 save made before the merge stops loading, as in steps 1 and 2.
- **Radius damage and projectiles.** The jamming field needs the radius damage to reach projectile objects, and ordinary blasts must not start killing friendly missiles. The coder checks the Zero Hour behaviour of `radiusDamage.ts` against EA before relying on it.
- **Fields as obstacles.** Field helpers must not block movement, building placement or targeting, must not be selectable, and must not count toward victory. One scenario walks a unit through a field and places a structure next to one.
- **Artillery weakens against moving targets.** That matches the design text ("strong against structures, static defences, slow groups"), but it moves the duels. Task B watches the Ember, Pyre, Longbow, Sling and Rail Battery rows.
- **Performance.** Rocket salvos (Skitter 10, Mantis 8) are the peak. Gate 13 measures it.
- **The AI does not use the new buttons.** Fire Wall, Contaminate and Decontaminate are human-only until step 5, and AI units walk into fields.

## 8. Not in this step

The Sling's warhead switch; pools from the Hailstorm, the Blight Bomb and the Trojan's Blight Payload (their text promises a corrosive blast, not ground); Decoy Swarm as real flares (today an armour set that works); EA's scatter-on-jam re-aim; weapon creation lists for Zero Hour; the AI using the new abilities (step 5); Kiln's heat signature rule (step 4; the Pyre's heat zone is a field, not that rule).

## 9. Questions for solar.io

1. **Friendly fire:** fields hurt enemies only (FF-A, recommended), or everyone (FF-B)?
2. **Which shots fly:** only what something acts on (recommended, 27 weapons), or every rocket, missile, shell and cannon for the look (about 40, more balance and performance risk)?
3. **Corrosive Shells:** the Magpie only (recommended), or the Rattler too?
4. **Zero Hour:** the same creation lists are missing for 61 Zero Hour weapons (toxin shells, napalm, the Dragon's fire wall, radiation). Fix that as a separate Zero Hour task (it moves Zero Hour hashes), or leave it?
5. **Saves:** your 2050 saves from before this merge will not load afterwards. Acceptable, as in steps 1 and 2?
