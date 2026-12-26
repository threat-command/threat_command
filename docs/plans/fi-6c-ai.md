# FI-6c-AI: the Fray computer player uses its new units and powers

Follow-up to `docs/plans/fi-6c-fray.md` §5. Written 2026-11-16 against main `dcb66634` (every FI-6c slice merged). It follows the Argent pattern: `.scratch/fi6-ai-architect.md` §3–§4 (a fixed-layout test per rule, plus a pooled real-match gate with `KNOWN_OPEN`), `packages/mapkit/tests/aiArgent.test.ts`, and the harness `packages/mapkit/cli/balance/factionUse.ts`.

**Recommendation: ready to implement.** 13 slices, about 18 coder-days. A0 goes first and alone (about 2 d). After it, 10 slices (B, R1 to R8, R9a) run in parallel worktrees, and each one owns its own files. R9b waits for R9a. G closes the gate after the batch merges. Two questions go to solar.io (§6). Each has a recommendation, and neither blocks the start.

## 1. What exists, and the gaps that shape the slices

- **Every power is an `engine` row naming FI-6c-AI** in `aiplayer/doctrine/mechanics.ts`. The power kinds are `tickDetonate`, `razorLaunch`, `jackOverride`, `resurrect`, `hop`, `sellScrap`, `pack` and `unpack`, plus the components `latch`, `launchPassenger`, `wreckTow` (Bandit) and `garrisonSurvive`. None of these kinds has a rule in `UNIT_RULES`. The Jack's `jackOverride` is a separate kind from the Wraith's `override`, so the Wraith rule never fires for the Jack.
- **The Tick already hunts** (`HUNT_TARGET.latch`, any vehicle), but only through `teamRules`. That pass asks idle units only, and Ticks in waves are attack-moving, so they are almost never idle.
- **A latched Tick or a carried Tick is `containedBy` something**, so `eligible()` skips it. Detonate needs its own pass, the way `medevac` and `meshRefill` have theirs.
- **`abilities.ts` is 1,598 lines, and every mission added so far** has added a class field, an `update()` call and hash and save lines at the same few places. Ten parallel coders would collide there on every merge. A0 adds a seam to stop that.
- **The build order** (`tools/content/ai/build-orders/fray.json`, still `draft`) has no Jack, Razor, Ark, Snare Post or Workshop upgrade. It has a single `defense` slot, and the Bandit sits in "Wave Raiders". Ticks are in "Wave Bombs" (3–4).
- **The harness** hardcodes normal-vs-normal and the generated S map. It has no evidence kind for upgrades, latches, pins or packing. The mission-time invariant reads only Tap missions.
- **No engine event exists** for a latch, a Snare Post pin or a pack (only `objectReplaced`). `upgradeCompleted` exists.
- **The Trojan's Detonate is a `fireWeapon` command** (`Cmd_TrojanDetonate`, primary slot), not a special power.
- **No sim change is expected.** All of this work is in `aiplayer/`, `tools/content/build-ai.ts` (the 2050 compiler) and `packages/mapkit`. A slice that finds it must touch `packages/sim` outside `aiplayer/` reaches the seam through a 2050-only field and runs the 187 Zero Hour scenarios (AGENTS.md command).

## 2. Rules for every slice

- **Determinism:** no random draw, ties go to the lower id, scans run in ascending id order at `(id + tick) % SCAN_TICKS`, distances are compared squared, and trig goes through `dmath`. Each pass gets a test that a run with nothing to decide leaves the controller's stream untouched (the `scriptedRng` harness throws on a draw).
- **State:** saved, and hashed only while non-empty (the existing doctrine rule). A mission slice includes a checkpoint taken mid-mission that restores to the same hashes (the `doctrineSave.test.ts` pattern).
- **Every order goes through the sim's own verdict first** (`powerTargetVerdict`, `enterVerdict`, or the tow verdict), so the AI asks only for what the sim accepts.
- **Rules name mechanics, not units** (house rule). A rule for `unpack` serves Kiln's Hive as well as Fray's Ark (§4, R9a).
- **Fixed-layout test:** one file per slice in `packages/sim/tests/aiplayer/`, using the real `AiPlayer` and the real 2050 rules (the `wraithAbilities.test.ts` shape). Each test has a positive layout, in which the rule picks its target and the sim does not refuse, and a control layout, in which the rule stays quiet.
- **Merging (as in FI-6c §7):** coders build in parallel. Rule slices do not edit `KNOWN_OPEN`, the 2050 AI scenario hashes, the test saves or `docs/qa/2050-ai-roster.md`. G does all of that once, after the batch. Each slice runs the aiFray invariants test once on its own branch and reports its row of the pooled table.
- **Each slice moves its `mechanics.ts` rows** from `engine` to `existing` and updates the "AI" section of its component doc.

## 3. Slices

| Slice | Builds | Own files (beyond its test, its mechanics rows and its component doc) | Depends | Size | Tier |
|---|---|---|---|---|---|
| A0 | Doctrine seam, harness extensions, `aiFray` spec | `doctrine/passes.ts` (new), `abilities.ts` (seam only), `factionUse.ts`, `tests/aiFray.test.ts` (new) | – | M | ordinary |
| B | Build order: teams, Snare Posts, upgrades | `build-orders/fray.json`, `build-ai.ts` (defence list) | A0 | M | ordinary |
| R1 | Tick latch hunt and Detonate threshold | `doctrine/latch.ts` | A0 | S | ordinary |
| R2 | Razor loads a Tick and launches it | `doctrine/razor.ts` | A0 | M | ordinary |
| R3 | Jack Override target rule | `doctrine/jack.ts` | A0 | S | ordinary |
| R4 | Nomad Resurrect | `doctrine/resurrect.ts` | A0 | M | ordinary |
| R5 | Bandit tow missions: wreck to the Chop Shop, disabled friendly home | `doctrine/salvage.ts`, a read-only export of the wall's claimed wrecks from `abilities.ts` | A0 | M | ordinary |
| R6 | Skitter Hop where the ground path is blocked | `doctrine/hop.ts` | A0 | S | ordinary |
| R7 | Trojan detonates when enemy value beats own value | `doctrine/trojan.ts` | A0 | S | ordinary |
| R8 | Scrapyard Sell Scrap toggle | `doctrine/scrapyard.ts` | A0 | S | ordinary (economy) |
| R9a | Caravan mission engine; Cache relocation; Ark forward Camp | `doctrine/caravan.ts` | A0 | M | ordinary |
| R9b | Hideout escape | `doctrine/caravan.ts` (Hideout branch) | R9a | M | **risky** (the HQ: victory, powers, production) |
| G | Close the gate | `aiFray.test.ts` `KNOWN_OPEN`, hashes, saves, roster doc, decisions | all | M | ordinary |

The only shared line every rule slice touches is its one entry in the pass list in `doctrine/passes.ts`. Those are one-line, append-only merges.

### A0. Seam, harness, spec (hash-neutral)
- **Seam:** a `DoctrinePass` interface (update, write hash, save and restore), with an ordered pass list that `Abilities.update` runs after its existing passes, hashed in list order. Each rule slice adds a class in its own file and one line to the list. The existing Argent passes stay where they are.
- **Harness (`factionUse.ts`, additive):**
  - `Row` gets an optional `difficulties` and `map`.
  - New `Signal` kinds:
    - `upgrade`: an `upgradeCompleted` for the side;
    - `latched`: half-second samples of an own Tick whose latch holds a vehicle;
    - `pinned`: samples of an enemy vehicle pinned by an own `auto` tether.
  - The mission-time invariant reads every pass's open missions through one view on the seam, not only Tap missions.
  - The stranded invariant covers every unit a pass reserves, not only hackers.
  - A new contract invariant: no AI Caravan stays packed longer than 120 s.
  - `DOCTRINE_COMMANDS`, both the harness's copy and the one in `abilities.ts`, gains `fireWeapon` and `enter`.
- **Spec (`aiFray.test.ts`):**
  - the §4 items, and an exemption with a reason for every other Fray roster object and hosted power;
  - the §5 rows;
  - `KNOWN_OPEN` set to the failing set A0 measures, which is expected to be every item.
  - It also prints the opportunity counts of §5, so later slices and G can see when a row cannot create a rule's situation.
- **Done when:**
  - Every 2050 AI scenario hash and test save is unchanged (`npm run test-saves -- --check`). The seam moves nothing.
  - `aiArgent` produces the same pooled table as main.
  - The aiFray completeness test passes, and fails when a Fray power is removed from the spec.
  - The gate passes with exactly the measured `KNOWN_OPEN`.

### B. Build order (data, plus one compiler field)
- **Wave Infantry** gains a Jack (min 0, max 1).
- **"Wave Bombs" becomes "Wave Razor":** Razor 1–2 and Tick 2–3, so each Razor has a Tick to carry and a spare Tick hunts.
- **New "Salvage" team:** Bandit ×1, stay-home, requires the Chop Shop. The Bandit leaves Wave Raiders, and Skitters stay in it.
- **New "Wave Forward" team:** Ark ×1, after escalation 8, with a credit gate. It joins attack waves.
- **Snare Posts:** `defense` may be a list. The 2050 compiler writes one "Build Defense" script per entry; the existing single object stays valid. Add Snare Post ×2 on the front after escalation 4, next to the Flak Nest.
- **`upgrades`:** Tow Winch (once a Bandit exists), Quick Hitch and Hard Cover (Q1), each gated at the Workshop by escalation and credits.
- Update the `HARPOON_AI` text in `mechanics.ts`.
- **Done when:**
  - In B's pooled run (B merged with A0), every new unit, structure and upgrade is built at least 5 times.
  - Invariants hold on every match.
  - Per-tick time at 10 minutes is within 10% of main.
  - `aiInertAddition` stays green.

### R1. Tick: latch hunt and Detonate
- **Hunt:** a Tick, idle **or moving with its wave**, picks the most valuable enemy ground vehicle within `REACH` that `enterVerdict(latch)` accepts, at a cost of at least 500 (`VALUABLE`). It issues a directed `enterAndCollide` order. Cheaper vehicles are left alone. Hijack, sabotage and car-bomb hunts are unchanged.
- **Detonate:** a pass over own latched Ticks presses Detonate when either of these holds:
  - the host's health is at or below the blast damage, so the blast kills it now rather than leaving time for a repair;
  - enemy value other than the host, within the blast radius (40), is at least 500.

  Otherwise the 15 s hold runs, because the disable is the value. The blast hits enemies and neutrals only, so no own-unit check is needed.
- **Test `tickLatchAbilities.test.ts`:**
  - It latches a Ram and ignores a Razor (cost 325).
  - On a Ram with two enemy Rattlers within 40, it detonates before 15 s.
  - Alone on a full-health Ram, it does not press; the hold runs to 15 s.
  - On a Ram below 270 health, it presses.
- **Pooled:** no refused `enterAndCollide` or Detonate (invariant 1).

### R2. Razor: load, then launch
- **Load (a mission, medevac shape):** a Razor with room orders the nearest free Tick of its own team within 300 to `enter` it. The Tick is reserved until it is aboard, or until 600 ticks pass.
- **Launch:** a loaded Razor launches at an enemy ground vehicle that the landing latch would accept. The target must cost at least 500, be within 250, and be checked by `powerTargetVerdict`. The aim point is the vehicle's position now. A miss lands a free Tick, which R1 then uses.
- **Test `razorAbilities.test.ts`:**
  - A free Tick boards.
  - A loaded Razor with a Ram at 200 launches, and the Ram is disabled.
  - With no vehicle worth 500 in range, nothing is launched.
  - An empty Razor never presses.
  - A checkpoint taken during boarding restores to the same hashes.
- **Pooled:** Launch is never refused, the load mission ends in time, and no Tick is stranded.

### R3. Jack: Override
- **Rule:** the most costly enemy `machine` within the Override range (200) that `fits`. Crewed units are never picked, because the verdict refuses them. It fires while the Jack's wave is engaged, or when the target is in range and the Jack is still (it is stealthed then).
- **Test `jackAbilities.test.ts`:**
  - Given a Null Directive Stalker and an Argent Sabre, it turns the Stalker and never the Sabre.
  - Given two machines, it turns the costlier one.
  - With only crewed units in range, it does not press.
- **Pooled:** no Override is refused.

### R4. Nomad: Resurrect
- **Rule (a mission):** the most costly ground-vehicle wreck that the verdict accepts, within 300, with no armed enemy within 250.
  - The Nomad walks to within the power's range (100), presses, and is reserved for the 5 s channel, so no team order breaks it. Then it rejoins its team.
  - The mission is dropped after 450 ticks, or when the wreck is gone.
  - The Wave Hero's `holdForJetPack` is respected: the rule runs only when the Nomad is not on a jet-pack launch.
- **Test `resurrectAbilities.test.ts`:**
  - Given a Kiln Ram wreck and a Hub wreck, it rebuilds the Ram and ignores the Hub.
  - With an armed enemy at 200, it does not start.
  - A team order given mid-channel does not reach the Nomad.
  - A checkpoint taken mid-channel restores to the same hashes.
- **Pooled:** the channel mission ends in time, and no Resurrect is refused.

### R5. Bandit: tow missions
- **Salvage:** an idle Salvage Bandit takes the vehicle wreck with the most scrap. The wreck must:
  - lie within 900 of its Chop Shop;
  - have enough life left for the trip at the capped speed;
  - have no enemy gun within 300;
  - not be claimed by the Tinker wall (it reads the wall's claims and does not write them).

  The Bandit hitches the wreck, drives to within 80 of the Chop Shop, and releases it. It emits `aiRule` `banditSalvage` when the wreck is broken up.
- **Rescue:** the Bandit hitches an own ground vehicle that is disabled (not `held`), lies within 600 of the Bandit, and has an armed enemy within 300. It drags the vehicle toward the Chop Shop and releases it there. The engine lets go first if the disable ends. It emits `banditRescue`.
- **Shared rules:** one mission per Bandit, a 3600-tick limit, and a refused release steps the Bandit forward, as the wall's does.
- **Test `banditTowAbilities.test.ts`:**
  - A wreck at 500 is broken up, and scrap rises.
  - A wreck claimed by the wall is left alone.
  - A wreck under an enemy gun is left alone.
  - A subdued Rattler beside an enemy is dragged toward base.
  - A checkpoint taken while hitched restores to the same hashes.
  - The existing `towWall` tests stay green.
- **Pooled:** the tow mission ends in time, no tow or release is refused, and no Bandit is stranded.

### R6. Skitter: Hop
- **Rule:** a Skitter whose team goal or engaged victim is not `queries.reachable` on the ground from where it stands. It picks the legal point, within 250 and toward the goal, from which the goal is reachable, and presses Hop there. If no such point exists, it does nothing.
- **Test `hopAbilities.test.ts`:**
  - With the goal behind a Kiln Wall line, it hops.
  - On open ground, it does not.
  - With the goal beyond 250 of any reachable landing point, it does not.
- **Opportunity:** measured on the base rows. If it is under 5, R6 proposes the `map` row (§5) with its numbers, and G adds it.
- **Pooled:** no Hop is refused.

### R7. Trojan: Detonate
- **Rule:** the sum of enemy cost within 120 that is not already disabled and not in a Faraday field is at least 1000, and is at least 1.5 times the own cost within 120, the Trojan itself excluded. The Trojan then issues the `fireWeapon` Detonate and emits `trojanDetonate`.
- **Test `trojanAbilities.test.ts`:**
  - With three Kiln Rams and one own Rattler in range, it detonates.
  - With own value equal to or above enemy value, it does not.
  - With every enemy inside a Static's field, it does not.
- **Pooled:** no Detonate is refused.

### R8. Scrapyard: Sell Scrap
- **Rule (hysteresis):**
  - Toggle on when scrap is at least 700 (reserve 300 plus 400).
  - Toggle off when scrap is at most 400 while the side owns a Sling, which needs 20 a shot.
  - At most one press per 30 s.
- **Test `scrapyardAbilities.test.ts`:**
  - At 800 scrap it turns on, and money rises.
  - It turns off with a Sling and 400 scrap.
  - Scrap that oscillates around one threshold makes at most 2 presses in 60 s.
- **Pooled:** fewer than 20 presses per side per match.

### R9a. Caravan missions; Cache relocation; Ark forward Camp
- **Mission engine:**
  - pack, or use an Ark;
  - drive to the destination;
  - find a legal spot with `isLegalToBuild` for the unpacked template, in an outward ring search in fixed order;
  - unpack.

  It is reserved throughout, ends at 3000 ticks, and when it times out it unpacks at the nearest legal spot. `objectReplaced` re-keys the mission. Team membership ending on replace (`Teams.forget`) is expected.
- **Cache relocation:**
  - When no supply pile within 500 of the Cache has stock, the Cache packs.
  - It goes to the nearest pile with stock that has no enemy structure within 600 and no own supply centre within 500.
  - Emits `cacheRelocate` on unpack.
  - It never packs while a harvester is docked at it.
- **Ark forward Camp (generic `unpack` rule):** an Ark in an attacking team unpacks when all of these hold:
  - the team's target is more than 1500 from the nearest own production;
  - the Ark is within 900 of the target;
  - there is no armed enemy within 300.

  The Camp then trains through the normal production path. Emits `forwardCamp`. The AI never packs a forward Camp back. The same rule covers Kiln's Hive whenever Kiln's build order fields one (6b-AI reuses it by data).
- **Test `caravanAbilities.test.ts`:**
  - An exhausted Cache moves 800 and takes a delivery.
  - A Cache with stock stays.
  - An Ark 1800 from base unpacks and trains a Partisan.
  - An Ark under fire does not unpack.
  - A checkpoint taken while packed restores to the same hashes.
- **Pooled:** invariant 4 (Caravan packed at most 120 s), and the mission ends in time.

### R9b. Hideout escape (risky)
- **Rule:**
  - The Hideout is below 35% health with at least 2000 of enemy value within 600.
  - It packs and goes to the own structure with the least enemy value within 600, at least 800 away. With none, it goes 800 straight away from the threat, to the first legal spot.
  - It unpacks there, and never packs again within 180 s. Emits `hideoutEscape`.
  - Hackers stepping out, Taps released, power timers carried and production refunded are the engine's, and are already proven in 6c-13b.
- **Test `hideoutEscape.test.ts`:**
  - Under siege it moves 800, and the hack power's remaining time is unchanged after the unpack.
  - At 40% health it stays.
  - The side is not defeated while packed.
  - It does not pack a second time within 180 s.
- **Risky-tier proof:** a persistence break on the mission record (omit it from the checkpoint) fails a named check. Making the 180 s lock 0 makes the "second pack" test fail.
- **Pooled (pressure row):** invariant 4, no side defeated with a live Caravan, and determinism.

### G. Close the gate
- Merge the batch, run aiFray once, set `KNOWN_OPEN`, re-record the 2050 AI scenario hashes and the test saves, and update `docs/qa/2050-ai-roster.md`.
- Add a `docs/decisions.md` entry.
- No `mechanics.ts` row may still name FI-6c-AI. The shared `PACK_AI` text keeps only its FI-6b-AI half.
- **Done when:**
  - Every item is built and used at least 5 times in the recorded pooled run.
  - `KNOWN_OPEN` is empty, or each remaining item goes to solar.io with its numbers after two attempts (the FI-6 rule: no added rules, no loosened gate).
  - The invariants hold on every match.
  - Per-tick time at 10 minutes is within 10% of main.

## 4. Gate items (`aiFray`)

| Item | Unit | Evidence | Row |
|---|---|---|---|
| tickLatch | Tick | `latched` | base (v Kiln, v Argent) |
| tickDetonate | Tick | power `Ability_TickLatch` | base |
| razorLaunch | Razor | power `Ability_RazorLaunch` | base |
| jackOverride | Jack | power `Ability_JackJackOverride` | base (v Null Directive, v Argent) |
| resurrect | Nomad | power `Ability_NomadResurrect` | base, long |
| banditSalvage | Bandit | rule `banditSalvage` | base |
| banditRescue | Bandit | rule `banditRescue` | base (v Null Directive, v Argent: their disables) |
| skitterHop | Skitter | power `Ability_SkitterHop` | base, or `map` (R6) |
| trojanDetonate | Trojan | rule `trojanDetonate` | base |
| snarePost | SnarePost | `pinned` | base |
| sellScrap | Scrapyard | power `Ability_ScrapyardSellScrap` and `cash` | base, long |
| cacheRelocate | Cache | rule `cacheRelocate` (also covers `Ability_CachePack`, `Caravan`, `Ability_CaravanUnpack`) | long |
| hideoutEscape | Hideout | rule `hideoutEscape` (also covers `Ability_HideoutPack`) | pressure |
| forwardCamp | Ark | rule `forwardCamp` (also covers `Ability_ArkUnpack`, `Ability_CampPack`) | base, long |
| towWinch, quickHitch, hardCover | Workshop | `upgrade` for each | base, long |
| slingSlug | Sling | `fought` (engine: scrap per shot) | base |

Exempt, each with its reason in the spec: Tinker wall (Defensive mode only, proven by `towWall`); the in-building rule (engine, no order; see Q1); Wire (Tap, proven by `aiTaps`); the Nomad's Jet Pack (existing plan rule); War Rig, Hail, Mire, Snoop, Magpie, Rattler, Barb, Partisan (kept as is); Hailstorm (FI-7); Barricade and Tank Trap. A0's completeness test enumerates the rest from `rosterIndexOf()`.

## 5. Rows (all ordinary skirmish settings)

| Row | Matches | Why |
|---|---|---|
| base | v Argent, v Kiln, v Null Directive × seeds 1–3 × 12 min | every item by default |
| long | the same × 20 min | Cache piles run dry, and the late items (Nomad, Workshop upgrades, Ark). solar.io, 2026-11-13: long games count |
| pressure | Fray easy v each opponent hard, seed per opponent (3) × 12 min | Hideout escape. solar.io, 2026-11-13: easy-v-hard games count |
| map (only if R6 needs it) | v Kiln × seeds 1–3 on a committed core map with cliffs | Skitter Hop |

That makes 21 matches, or 24 with the map row, about the Argent budget. No mirror row: Null Directive and Argent supply the Jack's machines, and Kiln and Argent supply the Tick's vehicles.

**Invariants on every match and side:**
1. at most 2 refused doctrine orders;
2. every mission of every pass ends within its timeout;
3. no reserved unit idle outside its base for 60 s;
4. no AI Caravan packed longer than 120 s;
5. determinism (the same spec played twice).

## 6. Questions for solar.io (the build assumes each recommendation)

1. **Hard Cover with no garrisoning.**
   - **The problem:** the AI does not garrison on purpose, so Hard Cover, which you asked it to buy, changes nothing in AI games. The `garrisonSurvive` row names "garrisoning on purpose" as FI-6c-AI, but your list does not.
   - *Recommended:* buy it, last of the three, and leave garrisoning on purpose to a later AI task, with the row saying so.
   - *Alternative:* add a small rule (R10, S): a stay-home Partisan squad garrisons the nearest garrisonable building within 400 of its base when enemies come.
2. **Cache relocation against the AI economy plan (`plan/2050-ai-economy` step 3, "an emptied supply centre is re-planned").** Both plans react to an emptied Fray Cache.
   - *Recommended:* for a faction whose supply centre can pack, the AI relocates it (R9a) and does not build a second one. Step 3's re-plan covers only a centre that was destroyed. Whichever lands second adapts its code.
   - *Alternative:* build a second Cache and leave the first standing, and drop Cache relocation from the gate.

**Decided here (solar.io can overrule):**
- **The doctrine seam (A0):** rules are added as passes in their own files. It is hash-neutral and proven by the unchanged hashes.
- **The forward-base rule is generic over `unpack`** and serves Kiln's Hive in 6b-AI.
- **The Tick hunts only vehicles worth at least 500**, now including Ticks moving with their wave.
- **Detonate presses early** only to kill the host or to catch at least 500 of other enemy value.
- **The Trojan detonates** at enemy value of at least 1000 that is also at least 1.5 times the own value within 120.
- **The Hideout goes to the safest own structure**, and does not pack again for 180 s.
- **The AI never packs a forward Camp back.**
- **No mirror row.**
- **Thresholds are placeholders**, retuned only by G, from the pooled table.

## 7. Risks (where testing effort goes)

1. **The Hideout escape (R9b):** the AI moving its own HQ. Victory, carried powers and team forgetting across an id change. The 120 s Caravan invariant and the pressure row are the net.
2. **The A0 seam:** a refactor of the doctrine's save and hash order. The proof is that every 2050 AI hash and test save is unchanged. Any movement is a bug, not a re-record.
3. **Missions that reserve units (R2, R4, R5, R9):** a unit stuck in a mission that never ends. Invariants 2 and 3 cover this. One look at a long-row match in the game (`?game=2050&autopilot=normal`) confirms it.
4. **Chance items:** `banditRescue` needs an own vehicle disabled near a Bandit, `cacheRelocate` needs dry piles, and `skitterHop` needs a blocked path. These are the likely `KNOWN_OPEN` candidates. A0's opportunity counts show this early, and G brings any shortfall to solar.io with its numbers.
5. **Overlap with the AI economy plan.** That plan's step 5 retunes Fray compositions. Whichever plan merges second rebases `fray.json`. Q2 covers the overlap between Cache relocation and its step 3.
