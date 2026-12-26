# 2050 generals: building Fray (Wreckers, Ghost Cell, Sky Rats, Fray Standard)

Status: build plan for track `generals-fray` (base `main` 217b48fa2). The product design is approved and does not change: `docs/plans/2050-generals-kiln-fray-null.md` (Fray section, shared conventions, "What the build needs", art row). The machinery is Argent's (`docs/plans/2050-generals-build.md`, on main) plus the shared pieces Kiln wrote on `track/generals-kiln` (`docs/plans/2050-generals-kiln-build.md` on that branch). This page says what Fray adds, where each new number is read, how Fray takes Kiln's shared code without conflicts, and how the work splits.

**Recommendation:** ready to implement. F0 (taking Kiln's shared machinery) goes first and is a merge plus one cherry-pick plus one file hunk, no new code. Three slices carry a default for an open question (section 7): F2, F3 and F8. Each can be built on its default and changed by data if solar.io answers otherwise.

## 1. Findings

### 1.1 What Fray has today

- **Wrecks.** A Fray-killable unit with `wreckOnDeath` leaves a neutral wreck (owner 0) holding `floor(cost.money × 0.25)` scrap, and records `deadTemplate` and `deadOwner` (`packages/sim/src/scrap/index.ts:97-102`; `scrapFraction` 0.25 at `tools/content/archetypes/components.json:291`). **No aircraft has `wreckOnDeath`, so aircraft leave no wreck and no scrap** (`docs/components/scrap.md:8`).
- **Tinkers strip.** Once a second a Tinker takes `min(wreck scrap, perSecond 20)`, banks it to its owner and pays 0.5 money per scrap (`scrap/index.ts:201-208`; config `components.json:292`). The War Rig's sweep does the same while it drives (`scrap/sweep.ts:25-42`). A Bandit's towed wreck delivered at a Chop Shop banks `yieldFactor` 1.5 × its scrap (`scrap/tow.ts:140,156`).
- **Kits.** `fitKit` charges the kit's scrap price (`ScrapKits.priceOf`, `scrap/index.ts:321-323`) and fits it **at once**: there is no fitting time (`scrap/index.ts:362-377`). A unit must stand within `fitRange` 150 of a Chop Shop, War Rig or Tinker (`fitsHere`, `:326-328`).
- **Powers.** Scrap Rain (five piles of 60 scrap), Ghost Army (ten `u2050.Ghost` decoys) and Bolt-on (`power.scrapRepair`, area repair paid in scrap) are hosted on the Hideout (`tools/content/assignments.json:538-540`). Bolt-on already repairs aircraft: it selects by kind `vehicle`, which aircraft carry (`combat/scrapRepair.ts:78`).
- **Decoys** are real objects that die from any hit and expire after `lifetimeSeconds` 45, set once at creation (`combat/ghost.ts:28-29`, `:36-43`). The enemy AI counts each as a 400-value vehicle (`aiplayer/doctrine/threat.ts:23-24`).
- **The Jack does not hijack.** Its "hijack" is **Override**: an enemy *machine* within 200 is the Jack's for 30 s, reload 45 s (`docs/skins/2050/fray.json:84-101`; `components.json:318`; `combat/override.ts:127-137`). Crewed vehicles are immune (`docs/plans/2050-faction-identity.md:228`). The GLA `infiltrate/hijack.ts` is not on the Jack. See open question 3.
- **Snare Post** (slug `tripwire`, `fray.json:406-416`) is a stealthed auto-tether that pins a vehicle for 5 s. **Camp** is built by a Tinker or made by unpacking an Ark (`combat/pack.ts:179-224`; `upgrades/replaceObject.ts:42` calls `buildComplete` on the new Camp, so a build-complete hook fires on every unpack too).
- **Modes.** Aggressive gates the War Rig's production (`assignments.json:542`) and its AI team (`tools/content/ai/build-orders/fray.json:57`). Defensive gates the Tinker's wreck walls (`wreckTow.requiresUpgrade: u2050.Upgrade_ModeDefensive`, `components.json:293`) and its `modeLook` row (`assignments.json:521`). Wreck cover is not mode-gated.
- **Fray has no aircraft** and no air structure (`fray.json:6`). The `aircraft.heli` archetype (hover, `ai.heli`, no airfield) exists and is used by the Mantis and Bison (`tools/content/archetypes/aircraft.json:31-35`; `assignments.json:217,384`).
- **The Tick.** A Razor carries one in its transport (`inside: ["latcher"]`, `assignments.json:397`) and throws it with `launchPassenger` up to 250; it latches onto a vehicle where it lands (`latch/index.ts:13-16`; `assignments.json:486`).
- **Disguise machinery exists.** `slots.disguise` is a plain slot (`contracts.ts:670-674,707-708`). The snapshot shows a non-allied viewer the disguise's template and owner (`snapshot/encode.ts:126-133`). Only the GLA Bomb Truck's stealth module fills it today (`vision/stealth.ts:117-119`). Auto-targeting only consults it for stealthed, undetected objects (`combat/weaponSet.ts:306`). The game draws a template-less wreck as a scrap heap (`apps/game/src/render/units.ts:838`).
- **Line targeting.** Strike Corridor (`combat/strikeCorridor.ts`) spawns `cfg.template` aircraft that fly a drawn line and leave at the map edge. Template, spacing and length are data, but **the count is capped at 8 in code** (`strikeCorridor.ts:250,260`), and the template needs a `strikeRun` component (`:255`).
- **Fray today:** two-rank promotions (`fray.json:567-570`), no `ranks` table of its own (Argent's is at `assignments.json:15-21`: 0/80/260/580/1200), AI sciences `[["ScrapRain","BoltOn"],["GhostArmy","BoltOn"]]` (`ai/build-orders/fray.json:78`), no `generals` overlay. Main has `setup.generals` for Argent only (`content/games/2050.json:23-27`), and the lobby gives a faction with generals a General picker and no Mode with no code change (`apps/game/src/ui/theme2050/setupModel.ts:155-161,176-179`).

### 1.2 The seven Fray factors, plus three helpers: where each is read

Every factor is per-player, read with `playerFactor` (`player/factors.ts:24-31`, 1 when nothing names it). A value of exactly 1 changes nothing: x × 1 and x ÷ 1 are exact, so Standard Fray and every other world hash as before. The one presence factor uses Kiln's `playerFactorNamed`, which F0 brings in.

| factor | used by | reader site | meaning in code |
|---|---|---|---|
| `scrap.yield` | Wreckers 1.5, Salvage Rights ×1.25, Salvage Crews 1.25, Scrap Kings ×1.25 | a new `bankScrap(world, player, taken, wreck)` helper used by the Tinker take (`scrap/index.ts:204-208`), the sweep (`sweep.ts:37-40`) and the tow delivery (`tow.ts:156`) | the wreck still loses `taken`; the stripping player banks `taken × factor` scrap, and the salvage money is paid on that amount. It is read for the **stripping** player, because a wreck is neutral and its yield depends on who strips it. Scrap Rain piles are wrecks and follow it. Dock takes are not wrecks and do not |
| `scrap.yield.air` | Sky Rats 2 | the same helper, when the wreck's `deadTemplate` has kind `aircraft` | multiplies again on aircraft wrecks. With the default for open question 1, aircraft wrecks hold half the usual fraction (0.125), so 2 returns "all their scrap" |
| `scrap.strip` | Strip Crews 1.5 | Tinker take, `scrap/index.ts:203` | `perSecond × factor`: 20 becomes 30 a second |
| `kit.cost` | Wreckers 0.67, Everything Bolts On ×0.7, Cheap Kits 0.8, Scrap Kings ×0.85 | `fitKit` price, `scrap/index.ts:362-377` through `priceOf` | price × factor, rounded to whole scrap; the refusal check and the charge use the same number |
| `decoy.duration` | Ghost Cell 2 | `Ghost` constructor, `combat/ghost.ts:29`, for the owner at creation | lifetime × factor (45 s becomes 90 s). Mirage's decoys are Ghosts, so they follow it too. A restored checkpoint keeps its saved `until` |
| `mirage.radius` | Wide Mirage 1.3 | the Mirage projector (F6) | 150 × factor |
| `hijack.speed` | Quick Hands 1.5 | `OverrideBody.initiate`, `combat/override.ts` (after `markTriggered`) | Override has no channel to speed up. The Jack's Override reload is divided by the factor (45 s becomes 30 s) through `slot.setReadyTick` (`contracts.ts:2806`), and it is called only when the factor is not 1 |
| `steal.veteran` | Hot-wired 1 (presence) | `playerFactorNamed` in a shared `hotWire(world, obj, player)` helper, called after Override's owner change and by Turncoat | a vehicle that switches to a player naming it is raised to Veteran (`combat/experience.ts:82` `setLevel`, never lowered). This is the "new hook" of the design |
| `tick.restock` | Tick Racks 0.5 | the Buzzard's `tickRestock` component (F5) | the wait for the next Tick × factor (20 s becomes 10 s) |
| `rig.sweep` | Rolling Yard 1.3 (default for open question 2) | War Rig sweep, `sweep.ts:25` | the sweep's `perSecond` × factor |

The last three are helper names in the Kiln manner (`crawler.train`, `heat.start.plant`). `KNOWN_FACTORS` (`tools/content/lib/generals.ts`, after F0 one line per faction) gains each Fray name on its `// fray` line in the slice that adds its reader, never earlier.

### 1.3 Mode units move in, and Fray's modes go

- **War Rig to Wreckers.** `production.war-rig.requiresUpgrade: Mode Aggressive` (`assignments.json:542`) goes; Wreckers' `adds: [{ slug: war-rig, from: start }]` replaces it. "Only Aggressive commanders can build it" (`assignments.json:402`, and `fray.json`) becomes "Only Wreckers commanders can build it"; the sweep line loses "(Aggressive mode)". The AI's War Rig team (`ai/build-orders/fray.json:57`) moves into the Wreckers overlay.
- **Wreck walls to Ghost Cell.** `wreckTow.requiresUpgrade` (`components.json:293`) becomes `u2050.Upgrade_GeneralGhostCell`, and the Tinker's `modeLook` row moves to Ghost Cell's `grants` (Kiln's Ironclad shape: `"grants": { "upgrade": { "on": ["tinker"], "effects": [{ "use": "modeLook" }] } }`). The Bandit's own tow (`wreckTowBandit`) is ungated and stays.
- **Mode picker.** No code: once `setup.generals` holds Fray entries, a Fray slot takes a General (Standard, Wreckers, Ghost Cell, Sky Rats; AI slots also Random, never Standard). A stored Fray mode decodes as Standard. After Fray only the Null Directive has modes.
- **Five ranks.** Fray states its own `ranks` in `assignments.json`, first values copied from Argent's (0/80/260/580/1200); F14 tunes them. `fray.json` `promotions` go to `{}`; all four ladders come from `generals.json`.

### 1.4 Ghost Cell's hooks

- **Hot-wired** (see `steal.veteran` above). Assumption A1: a machine taken by Override keeps Veteran when it reverts after 30 s. Veterancy belongs to the object, and restoring it would need new ledger state.
- **A free Snare Post per Camp.** A new `campSnare` component on the Camp, with `requiresUpgrade: u2050.Upgrade_GeneralGhostCell` (the `wreckTow` gate precedent). On build complete, unpack included, it makes one Snare Post beside the Camp **while the owner's free Snare Posts number fewer than its Camps**. The rule is count-based, so it adds no hashed state, an Ark cannot farm Posts by packing and unpacking, and a lost Post comes back with the next Camp. Free Posts are a hidden copy of the Snare Post (`u2050.SnarePostFree`, same art and stats, not on any bar), so they can be counted and Snare Web's health and build-time traits reach them too.
- **Mirage: units look like wrecks, nothing is hidden.** A new `wreckGuise` component on Fray ground units fills `slots.disguise` with `{ template: u2050.Wreck, player: 0 }`. It is driven by a `mirage` projector on the Mirage truck, which scans every 15 ticks. A unit is covered while it is within `150 × mirage.radius` of its own running Mirage, has not fired for 3 s, and moves at no more than 40% of its top speed (assumption A2). The existing snapshot path then shows the enemy a scrap heap owned by nobody, while the owner and allies see the unit. Two small gated hooks make the enemy act on what it sees:
  - auto-acquire in `combat/weaponSet.ts` (beside `:306`) skips a victim whose disguise slot is marked `guise: 'wreck'`;
  - the enemy AI's threat count and victim picks skip such a unit.
  An explicit attack order still lands, as on any wreck. Detectors do not reveal it, because it is not stealth. The Bomb Truck's slot carries no `guise` mark, so Zero Hour does not change.
- **The decoy column.** The Mirage's "Project" ability spawns four Ghosts in a column ahead of it, reload 60 s (assumption A3, data only: Ghost Army's OCL with a count of 4).

### 1.5 Capstones

| capstone | build | state |
|---|---|---|
| **Scrap Detonation** (every wreck within 250 of a point explodes; cooldown 4 min) | new `power.scrapDetonation`, hosted on the Hideout (`byCard`). For each wreck within 250, in ascending id order, it fires a blast weapon at the wreck (`combat/radiusDamage.ts:48` `dealWeaponDamage`; first value 150 damage in radius 50, enemies only, assumption A4), then destroys the wreck. Scrap Rain piles count as wrecks | none (instant) |
| **Turncoat** (up to six enemy vehicles below a third of their health within 200 of a point switch to you; cooldown 5 min) | new `power.turncoat`. Candidates are enemy ground vehicles (kind `vehicle`, not `aircraft`, assumption A5) that are finished and below 1/3 health. It takes the six lowest health fractions, ties by id, through `world.changeOwner(…, 'capture')` (`core/world.ts:586-612`), then `hotWire` | none (instant; permanent change) |
| **Locust Run** (ten Gnats fly one pass along a drawn line and leave; cooldown 5 min) | data on Strike Corridor's module: `power.strikeCorridor` with template `u2050.LocustGnat` (the Gnat plus `strikeRun`, not buildable), count 10, `needTargetLine:600`. The one code change replaces the hard cap of 8 (`strikeCorridor.ts:250,260`) with an optional `maxCount` config (default 8), so Strike Corridor's numbers and hash do not move. The Gnats force-fire their guns at the run's points (a strafing pass) | none beyond Strike Corridor's |

### 1.6 Computer player

- **Plan choice** is on main (`aiplayer/index.ts:23-24`, `build-ai.ts` `resolveGeneral` at `:244-251`). The overlays go in `ai/build-orders/fray.json` `generals.<key>`. The Standard `sciences` become sets of `Card_Fray_R<n>_<Card>` wrappers.
- **Wreckers, Economist.** The War Rig team moves in. A cheap early team trades freely (small `mass` and an early fallback). Then Heap teams, bought with scrap, and the existing `scrapKits` doctrine spends the rest.
- **Ghost Cell, Turtle (ambush).** The army and its Mirages hold at the front-defence point on the enemy's side (`stayHome`, the Ironclad precedent). They Override what comes in (`doctrine/jack.ts`) and Turncoat damaged columns (new pass). The army attacks at a mass value or once it holds stolen vehicles (F14: `mass.stolenAtLeast: 1`; at 2 it never decided a launch in 16 local games, at 1 it launched the army alone in 2 of 8 Argent games, at 7:12 and 8:52; the AI notes units taken from an enemy by Override or Turncoat from the `ownerChanged` event, `AiPlayer.stolen`, and the `stolenUnits` condition counts the live ones; any unit counts, not only vehicles). Ghost Army keeps its decoy rule (`doctrine/powers.ts:71,78-100`).
- **Sky Rats, Raider.** Gnat teams in flights of two to three, with `attackFirst: ["harvester", "supply"]` (Kiln's K15 field, which F0 brings in), so harvesters and Caches come first. Buzzard teams throw Ticks at vehicles (the Razor's launch rule).
- **New passes:** Scrap Detonation (the 250 circle with the most enemy value next to wrecks), Turncoat (the 200 circle with the most enemy vehicles under a third of their health), and Locust Run (Strike Corridor's pass taught the `locustRun` power kind, with a harvester bias). Each power kind and each new component needs a row in `doctrine/mechanics.ts`; the check refuses one without.
- **Heap scrap price.** The AI's production must check scrap, not just money, before it queues a Heap, or the refused order repeats.

### 1.7 New units and stand-in art

| unit | build | stand-in (`tools/content/art-scale.json`: `artOf`, `grow`, `tint`) |
|---|---|---|
| **Heap** (Wreckers, card) | Fray heavy tank at the Chop Shop. **Price: 500 scrap, no money** (assumption A6). It needs a scrap price in production (F4). Heavy scrap cannon. New `wreckRepair` component: while within 30 of a wreck it heals 2% of its health a second and drains 10 scrap a second from that wreck (lost, not banked) | `artOf` the Magpie, `grow` about 1.3, `tint` |
| **Mirage** (Ghost Cell, card) | Fray truck at the Chop Shop, unarmed, `mirage` projector plus the Project ability | `artOf` the Bandit, `grow` about 1.1 |
| **Gnat** (Sky Rats, start) | `aircraft.heli` at the Chop Shop, light gun against ground and air, clip 0 (no ammo, so it never rearms). `wreckOnDeath` at fraction 0.125 (open question 1) | `artOf` the Tick, `grow` about 1.6 |
| **Buzzard** (Sky Rats, card) | slow `aircraft.heli` at the Chop Shop, no gun. Transport for three `latcher`s with `launchPassenger` (the Razor's Launch), plus a new `tickRestock` component that puts a new Tick aboard every 20 s while it holds fewer than three, free. Same wreck rule as the Gnat | `artOf` the Tick, `grow` about 2.4, `tint` |
| **Rotor pad** | Sky Rats aircraft leave from the Chop Shop's existing exit and rise; there is no rearm (the Gnat has no ammo, and Buzzard Ticks restock in the air) | the art pad point replaces the exit when the model lands |

**Muzzle rule:** every armed 2050 model needs a muzzle point, and a test fails without one (`npm run content -- muzzles`). The Heap and Gnat take theirs through `tools/content/muzzle-overrides.json` (a `derive` entry from their stand-in, or one placed by hand), and each unit slice runs `npm run content -- muzzle-report`.

## 2. Taking Kiln's shared machinery (no conflicting copies)

Kiln wrote, on its branch, every shared helper Fray needs. Writing our own copies guarantees conflicts in `lib/generals.ts`, `factors.ts`, `contracts.ts`, `production.ts` and `build-cards.ts`. **Recommendation: take Kiln's exact commits so the parent sees one history.** I checked each step with `git merge-tree` against both live branches.

| step | what | gives Fray | why this route |
|---|---|---|---|
| F0.1 | `git merge --ff-only 15f4a013e`. This takes Kiln's `8c7e923c5`, the commit the Null track merged and asked Fray to merge too. `15f4a013e` is `track/generals-null`'s merge of it, and its first parent is our base, 217b48fa2 | from Kiln K0, K1, K4 and the fixes (`740dfd16d`, `d68a89460`, `6039d50a6`, `a0ce365b9`, `711fa65ff`, `8c7e923c5`): `playerFactorNamed`; `KNOWN_FACTORS` split with a `// fray` line; card `label`; `PRESENCE_FACTORS` and `factorValueOk`; `PlayerEffectsDef.quantity`; the K4 production lines `production.ts` later needs as context | The same commit as the Null track, so Fray and Null share it: their mutual conflicts stay at **0 files** (checked). Against Kiln's tip it **removes** two conflicted files the parent would otherwise face (`production.ts`, `simComponentsV2.ts`), because Null already resolved main's newer `production.ts` |
| F0.2 | `git cherry-pick -x 48ee3eac7` (Kiln K7) | trait `cost` (Cheap Rotors: aircraft 20% cheaper) and refunds at the price paid (`paidFactor`, hashed only when it is not 1) | Applies cleanly on F0.1 (checked). The hunks are byte-identical to Kiln's, so the later merge takes them once; no Kiln commit after K7 touches them. Its test (`generalsK7.test.ts`) uses Argent fixtures only |
| F0.3 | apply only the `tools/content/build-ai.ts` hunk of `2a125e852` (Kiln K15): `git show 2a125e852 -- tools/content/build-ai.ts \| git apply` | the overlay field `attackFirst` for Sky Rats' Raider | 0 new conflicts against Kiln or Null (checked). Leave that commit's `buildAi.test.ts`, `kiln.json` and `abilities.ts` hunks behind: they are Kiln content. F13 writes Fray's own `attackFirst` test |

After F0, the conflicted-file count against Kiln's tip is **78**, against **80** from plain main. All 78 conflicts already exist between main and Kiln: generated packs, test saves, re-recorded scenario hashes, `docs/qa` rosters. Against Null's tip it is **0**.

**Why fast-forward to `15f4a013e` rather than merge `8c7e923c5` directly.** The Null track asked Fray to merge the same Kiln commit, `8c7e923c5`, so the shared hunks stay identical. F0.1 does exactly that: `15f4a013e` is that merge. Merging `8c7e923c5` onto main ourselves would hit four conflicts that Null has already resolved (`production.ts`, `simComponents2050.ts`, `simComponentsV2.ts`, `packages/packs/tests/sim2050.test.ts`). A second, different resolution would then conflict with Null. Fast-forwarding to Null's merge takes Kiln's commit and Null's resolution together. If `track/generals-fray` has commits by then, `git merge 15f4a013e` does the same.

**Player hash tags (`core/world.ts` player hash).** The parent has set the ranges: Kiln 0x65/0x66, Null Directive 0x70-0x72, **Fray 0x67-0x6f**. As planned, Fray needs **no new `PlayerState` timer and no tag**: all three capstones are instant or live on objects. If a slice does need player state, it takes the next free tag from 0x67 and names it in its commit.

**Not taken:** `GENERAL_UPGRADE_PREFIX` (K10; Fray adds its generals in the same slice that renames the gates), K2/K3/K5/K6 (Kiln-only sim) and K12/K13's test rewrites.

**Conflicts the parent will still see when Kiln and Fray both land** (none of them can be avoided by cherry-picking):
- Generated files and hashes (`content/packs/u2050-rules/*`, `skirmishAi.json`, `setup.generals`, scenario hash pins, test saves): rebuild from the merged tree, never hand-merge.
- `tools/content/generals.json`: Kiln and Fray both append to `generals`, `cards` and `ladders`. Keep both blocks, in the order argent, kiln, fray, null-directive.
- Mode tests (`tools/content/tests/modes*.test.ts`, `packages/mapkit/tests/aiModes.test.ts`, `apps/game/tests/theme2050/setupModeScreen.test.ts`). Kiln's K12 moved its cases **to Fray**, and F11 retires Fray's modes. Resolve to Null Directive cases only. Fray's own mode payoffs (wreck wall, War Rig sweep) become generals scenarios in F11.
- `tools/content/tests/helpGenerals.test.ts` (Kiln made it per faction in K13), `buildAi.test.ts`, `packages/mapkit/tests/aiFray.test.ts` `KNOWN_OPEN` (Kiln's `8d92a601a`), and `doctrine/mechanics.ts` rows: keep both sides.
- **Landing order:** Kiln, then Fray. If Kiln reaches main before F11 starts, F11 first merges main and inherits Kiln's test rewrites, which removes most of the list above.

## 3. Slices

Each slice is about two hours of coder time, lands on `track/generals-fray` on its own, and runs its package's tests (never the full suite on hoth). Generated files are rebuilt after each merge into the track. Risk: **R** means shared with Zero Hour, saves or legality, and each R slice gets its own tester in the coder's worktree and runs the Zero Hour scenario suite (`AGENTS.md` Commands). **O** slices are tested once per group, after the group merges.

| id | slice | owns | depends on | done when (observable; each check can fail) | risk |
|---|---|---|---|---|---|
| F0 | Kiln machinery intake | git only (section 2) | none | `npm run content -- build` passes; `generalsK7.test.ts` and `tools/content/tests/generals.test.ts` pass; `git merge-tree` against `track/generals-null` shows no conflict, and against `track/generals-kiln` shows no file outside the main-vs-Kiln list; Zero Hour scenario hashes unchanged | R |
| F1 | Fray contracts | `packages/packs/src/simComponents2050.ts` (configs for `wreckRepair`, `wreckGuise`, `mirage`, `campSnare`, `tickRestock`, `power.scrapDetonation`, `power.turncoat`; strikeCorridor `maxCount`; a template scrap price, either a `scrapPrice` component or `cost.scrap`, coder's choice), `validateRules.ts`, `rules.ts`/`validate.ts` if the price lives on the template | F0 | a pack with each new config validates; a negative radius, count or price is refused; a pack with none of them validates as before; Zero Hour hashes unchanged | R |
| F2 | Scrap factors | `scrap/index.ts` (`bankScrap`, strip, kit price), `scrap/sweep.ts`, `scrap/tow.ts` delivery, `lib/generals.ts` `// fray` line (`scrap.yield`, `scrap.yield.air`, `scrap.strip`, `kit.cost`, `rig.sweep`) | F1 | hand-built scenarios: under `scrap.strip` 1.5 a Tinker takes 30 a second; under `scrap.yield` 1.5 a 100-scrap wreck banks 150 and still empties; an aircraft wreck under `scrap.yield.air` 2 banks double; a 100 kit costs 67 under `kit.cost` 0.67, and a player holding 66 is refused; a War Rig under `rig.sweep` 1.3 sweeps 30% more; the Fray mode and scrap scenarios with no factor keep their hashes (`fray-war-rig`, `fray-wreck-wall`, `fray-cover`) | R |
| F3 | Decoys and theft | `combat/ghost.ts` (lifetime), `combat/override.ts` (`hijack.speed` reload, `hotWire` helper and its call), `lib/generals.ts` (`decoy.duration`, `hijack.speed`, `steal.veteran`) | F1 | a Ghost lives 90 s under `decoy.duration` 2 and 45 s without; a Jack's Override is ready again after 30 s under `hijack.speed` 1.5 and 45 s without; an overridden machine is Veteran under `steal.veteran` and Regular without, and a Veteran is never lowered; a Null Directive Wraith's Override with no factor keeps its scenario hash; a checkpoint mid-decoy reloads to the same hash | R |
| F4 | Scrap-priced production | `production/production.ts` (check, charge and refund the scrap price), `commands/availability.ts` (refusal when scrap is short), the client cost line on the bar button and tooltip (`packages/client`, a small text change) | F0, F1 | a test that fails on today's code: with 400 scrap a scrap-priced unit is refused, with 600 it queues and leaves 100, and a cancel gives back 500; a money-priced unit's queue and refund are unchanged; Zero Hour production scenarios unchanged | R |
| F5 | Fray small components | new `scrap/wreckRepair.ts`, `production/campSnare.ts` (or `combat/`), `combat/tickRestock.ts`; registration in `parts/u2050.ts`; `lib/generals.ts` (`tick.restock`) | F1 | hand-built: a damaged heavy tank with `wreckRepair` beside a wreck heals 2% a second and the wreck drains, and away from it nothing happens; a Camp with `campSnare` under the gating upgrade makes one Snare Post, a second Camp a second, and packing and unpacking a Camp with both Posts alive makes none; without the upgrade none; a transport with `tickRestock` regains one Tick in 20 s and in 10 s under `tick.restock` 0.5, never above three | O |
| F6 | Mirage guise | new `combat/wreckGuise.ts` (guise plus projector), the auto-acquire hook in `combat/weaponSet.ts`, threat and victim skips in `aiplayer/doctrine/threat.ts` (and the AI's victim pick), registration, `lib/generals.ts` (`mirage.radius`) | F1 | hand-built: an enemy tank beside a covered infantry unit does not open fire; the enemy's snapshot row shows `u2050.Wreck` owned by 0 and the owner's shows the unit; the unit fires and the tank engages within 1 s; moving at full speed drops the cover; under `mirage.radius` 1.3 a unit at 190 is covered; an explicit attack order still hits; the Zero Hour Bomb Truck disguise scenarios are unchanged | R |
| F7 | Capstones (sim) | new `combat/scrapDetonation.ts`, `combat/turncoat.ts`, `strikeCorridor.ts` `maxCount`, registration | F1, F3 (`hotWire`) | hand-built: Scrap Detonation blows three wrecks within 250 and hurts an enemy tank beside one, while a wreck at 260 stays and an own unit beside a wreck is unhurt; Turncoat switches the six weakest of eight enemy vehicles under a third of their health, not one at 40% and not infantry, and under `steal.veteran` they are Veteran; a strike power with count 10 and `maxCount` 12 launches ten; Strike Corridor's scenario hash is unchanged | O |
| F8 | Heap and Mirage | `docs/skins/2050/fray.json` entries, Fray rows of `assignments.json`, `archetypes/vehicles.json`/`weapons.json`, `art-scale.json`, `muzzle-overrides.json`, mechanics rows for `wreckRepair`, `wreckGuise` and `mirage` | F4, F5, F6 | made visible in a scenario: a Heap costs 500 scrap, fires, and heals on a wreck; a Mirage covers a Partisan as above and its Project makes four Ghosts; muzzle report lists the Heap | O |
| F9 | Gnat, Buzzard and Locust Gnat | as F8 for aircraft (`archetypes/aircraft.json`), wreck rule for both (open question 1), Chop Shop exit, `abilities.json` Locust Run power and `u2050.LocustGnat`, mechanics row for `tickRestock` | F8 (same files), F7 | a Gnat from the Chop Shop rises, hits ground and air, and never flies off to rearm; a Buzzard throws three Ticks that latch and restocks; Bolt-on repairs a hovering Gnat; a Gnat wreck holds 0.125 of its cost; Locust Run on a 600 line sends ten Gnats down it that strafe and leave, and a 700 line is refused; muzzle report lists the Gnat | O |
| F10 | Fray AI passes | new `aiplayer/doctrine/scrapDetonation.ts`, `turncoat.ts`; the `locustRun` kind in `doctrine/strikeCorridor.ts`; Mirage Project and Buzzard throw rules in `doctrine/abilities.ts` (Razor launch rule reused); rows in `doctrine/mechanics.ts`, `passes.ts` | F7 | unit tests on a doctrine world: Scrap Detonation pressed on the circle of four wrecks with enemies and not on an empty one; Turncoat when three or more enemy vehicles are under a third; Locust Run along the harvester line; none on cooldown alone | O |
| F11 | Fray's three generals | `generals.json` Fray `generals` entries (adds, removes, grants, tilt; `waitsFor` until F8 and F9 merge), Fray mode rows, `wreckTow` gate and `ranks` in `assignments.json`, `fray.json` ability lines, mode tests turned into generals scenarios (section 2), `content/help/u2050/modes.md`/`ranks.md`. First merge main if Kiln has landed | F2, F3, F5 (+F8/F9 to drop `waitsFor`) | a scenario per general: Wreckers builds the War Rig, cannot build the Ark or Mire, and its infantry cost 10% more, kits a third less, and scrap from wrecks 1.5×; Ghost Cell's Tinker tows wrecks, a Camp brings a Snare Post, Jacks cost 33% less and build 30% faster, Ghosts last 90 s, and it cannot build the Sling or Magpie; Sky Rats builds the Gnat from the start, cannot build the Rattler or Trojan, and its ground vehicles cost 10% more. Standard Fray has no War Rig and no wreck walls; in the lobby a Fray slot shows General, not Mode; Fray has five ranks | O |
| F12 | Fray cards and ladders | `generals.json` Fray `cards` and four `ladders`; capstone power rows (`byCard`) for Scrap Detonation, Turncoat and Locust Run; `fray.json` `promotions` `{}`; `helpGenerals.test.ts` per faction; card-icon list | F11, F7, F9 | every Fray ladder has three cards at ranks 2 to 5 in the rules; one scenario per ladder buys a power, a unit and a trait card and sees each work (Cheap Rotors makes a Gnat 20% cheaper, and a Gnat queued before the card refunds its paid price); the Field Manual's Fray page lists the generals and ladders | O |
| F13 | The computer plays them | `ai/build-orders/fray.json` (three overlays, Standard `sciences`, `notBuilt`/`notBought`), AI scrap check for the Heap team, an `attackFirst` test | F12, F10 | `npm run content -- check` passes coverage; `npm run balance -- --generals fray:<key> --seeds 2` for each of wreckers, ghost-cell, sky-rats and standard (on kamino, not hoth) shows added units built, removed units never built and cards bought. Each style is visible: Wreckers fields a Heap; Ghost Cell holds near home and turns at least one enemy unit; Sky Rats' first attacks hit harvesters or Caches | O |
| F14 | Tune and gate (merge owner, kamino) | tilt and card numbers, unit first values, Fray rank thresholds | all | each Fray general wins 40 to 60% against Argent, Kiln and the Null Directive in the gate set; Fray reaches ranks at about 3, 7, 12 and 18 minutes; test saves regenerated; `npm run test:full` green on the hand-over commit | O |

### Parallel groups (at most three at once, file-disjoint)

| group | slices | why these together |
|---|---|---|
| 0 | F0 | git only; everything starts from it |
| 1 | F1 | contracts every sim slice types against |
| 2 | F2, F3, F4 | scrap files; ghost and override; production, availability and client |
| 3 | F5, F6, F7 | new files each. They share only `parts/u2050.ts` registration (one line each, at separate spots) and the `// fray` line of `lib/generals.ts`, where each appends its own names. The weaponSet hook is F6's only; `strikeCorridor.ts` is F7's only |
| 4 | F8, F10, F11 | F8 is unit data; F10 is new doctrine files plus the registries; F11 edits the generals and the mode rows. F8 and F11 both touch the Fray block of `assignments.json` and `fray.json`, in different hunks (the Kiln K9 and K12 precedent) |
| 5 | F9, then F12 | F12 can draft its cards while F9 lands, and merges after it |
| 6 | F13, then F14 | |

The unit slices F8 and F9 share the faction document, archetypes, `art-scale.json` and `muzzle-overrides.json`, so they run one after the other.

## 4. What moves hashes and saves

| change | 2050 | Zero Hour |
|---|---|---|
| F0 (Kiln K0, K1, K4, K7 code) | none by itself. Every new field is absent or 1, and `paidFactor` is hashed only when it is not 1 | none (proof: the Zero Hour scenario suite) |
| any rules change (new units, components, generals, cards, Fray's five ranks) | content hash: **all 13 test saves** in `content/test-saves` refuse until regenerated | none: its packs are untouched |
| sim source changes (F1 to F7) | `simVersion`: saves replay from the start | same. World hashes do not move, because each reader multiplies by an exact 1 or is gated on data only 2050 Fray writes |
| Fray Standard loses the War Rig and wreck walls and gains five ranks; Fray AI slots draw a random general | every 2050 world and scenario hash with a Fray player that reaches a rank or used a mode: the Fray rows of `modes.scenario.test.ts`, `aiFray`/`aiModes` matches, `generals/sim-other-factions-untouched`, Fray balance baselines | none |
| scrap and decoy readers with no factor | Fray scrap, kit and decoy scenarios **should keep** their hashes; a moved one is a bug unless ranks explain it | none |

The test saves (`argent-*` ×5, `domination-2v2-mid`, `fray-*` ×3, `kiln-*` ×3, `nulldirective-1v1-normal-mid`) are regenerated once by the merge owner from the merged tree (`npm run test-saves`, then `-- --check`). Their Fray slots name no general, so they play Standard (`scripts/testSaves/specs.ts:12-13`). Slices re-record only what their own tests need and say so in the commit.

## 5. Shared files

Kiln and Null Directive faction files are untouched (`docs/skins/2050/kiln.json`, `null-directive.json`, their build orders, their doctrine passes). These shared seams are touched, each with an additive, data-gated hunk:

- `tools/content/generals.json` (Fray blocks in each array), and `tools/content/lib/generals.ts` (the `// fray` line only).
- `packages/packs/src/simComponents2050.ts`, `validateRules.ts`, `parts/u2050.ts`, `doctrine/mechanics.ts`, `doctrine/passes.ts`, `doctrine/abilities.ts` (Mirage and Buzzard rules). These are registries; append, don't reorder.
- Sim files the `combat` track owns, also used by Zero Hour: `combat/weaponSet.ts` (F6, one gated skip), `production/production.ts` and `commands/availability.ts` (F4, gated on a scrap price). Sim files other 2050 factions use: `combat/override.ts` (Null's Wraith; F3's hooks do nothing without a factor) and `combat/strikeCorridor.ts` (Argent; `maxCount` defaults to today's 8).
- `tools/content/archetypes/*.json`, `components.json` (`wreckTow` gate, new configs), `abilities.json` (two powers), `art-scale.json`, `muzzle-overrides.json`.
- Mode tests and `helpGenerals.test.ts`: see section 2. Whichever generals track merges last owns their final form.
- `content/help/u2050/ranks.md` and `modes.md`.

## 6. Risks

- **The guise is new rules ground.** An enemy that cannot see a unit as a threat is close to stealth in effect. If the gate shows Ghost Cell winning on ambushes no one can read, the first lever is the break rules (any movement, damage), not the radius. F6 must include a browser look check: the enemy client draws a scrap heap where the unit stands, and the owner sees the unit.
- **Ghost Cell's theft is narrow before rank 5.** Override takes machines only, so against Argent and Kiln crewed vehicles the Jack steals little until Turncoat. The AI style "steals what you send" depends on open question 3.
- **Hot paths.** `bankScrap` and the guise scan run often. Read each factor once per take or scan, never per neighbour. The Mirage, not every unit, does the scan.
- **Scrap-priced production touches shared code** that Zero Hour runs. F4's test must show a money-only unit's queue, cancel and refund unchanged, and the Zero Hour production scenarios must pass.
- **Aircraft from a ground factory.** No 2050 aircraft is produced at a vehicle factory today. F9's first check is that a Gnat leaves the Chop Shop and flies. If the exit code assumes a pad, the fix is gated to `aircraft.heli` made at a non-airfield.

## 7. Open questions for solar.io (product)

1. **Aircraft leave no wrecks today**, so `scrap.yield.air` ("aircraft wrecks return all their scrap") has nothing to act on. **Default:** only Fray's own aircraft (Gnat, Buzzard) leave a wreck where they fall, holding half the usual fraction (0.125 of cost). Sky Rats' factor 2 makes such a wreck pay the full fraction. Every other faction's aircraft stays as it is. The alternative, every 2050 aircraft leaving a wreck, changes every match with air.
2. **Rolling Yard's "kits fitted at it 30% faster"**: fitting a kit is instant, so there is nothing to speed up. **Default:** the War Rig's scrap sweep collects 30% faster (`rig.sweep` 1.3), plus the +25% health as designed. The alternative is to drop that half of the card.
3. **"Stolen vehicles" and `hijack.speed`.** The Jack's steal is Override: machines only, 30 s, from range. Crewed vehicles have been immune since the faction-identity pass. **Default:** read the design onto Override. `hijack.speed` shortens its reload, Hot-wired makes overridden machines and Turncoat's vehicles Veteran, and Turncoat is Ghost Cell's way of stealing crewed vehicles. The alternative is to give Ghost Cell's Jacks the Zero Hour hijack (permanent theft of a crewed vehicle on contact) through its general upgrade. That is mostly data (`infiltrate/hijack.ts` exists), but it reverses an identity decision.

Assumptions (built as stated unless solar.io says otherwise):

- **A1.** A machine overridden under Hot-wired keeps Veteran when it goes back to its owner.
- **A2.** The Mirage covers its owner's ground units (not structures or aircraft). Cover breaks on firing, or on moving above 40% of top speed, and returns after 3 s still. Detectors do not reveal it.
- **A3.** The Mirage's decoy column is four Ghosts ahead of it, reload 60 s.
- **A4.** Scrap Detonation hurts enemies only: 150 damage in radius 50 per wreck.
- **A5.** Turncoat takes ground vehicles only.
- **A6.** The Heap costs 500 scrap and no money.

## 8. Art still needed (for the art track; stand-ins ship until it lands)

| item | notes |
|---|---|
| **Heap** model | welded heavy tank, mismatched plates, front scoop; muzzle at the gun |
| **Mirage** model | truck with a projector mast and dish |
| **Gnat** model | one-seat scrap gyrocopter with a gun pod; muzzle at the pod |
| **Buzzard** model | two-rotor gyro bomber with a rack for three Ticks; a release point for the throw |
| **Chop Shop rotor pad** | a pad point on the roof for the aircraft exit |
| **"Disguised as wreck" look** | a burnt-out shell sized to the covered unit (the generic scrap heap stands in), reusing wreck meshes |
| FX | Scrap Detonation (a blast per wreck), Turncoat flip, Mirage projection shimmer, Locust Run strafing |
| Card icons | 28 Fray trait cards (`tools/skin-art/card-icons.json`): Wreckers 7, Ghost Cell 7, Sky Rats 7, Standard 7 (Welded Plating and Hair Trigger counted once); 3 capstone power icons (Scrap Detonation, Turncoat, Locust Run) |

Card keys follow Kiln's `label` rule. Keys that clash with existing ones get a faction prefix, and the player still reads the design's name: `Fray Field Command` and `Ghost Cell Field Command` (a `startVeterancy` trait sits on one ladder only, `build-cards.ts:152`), `Fray Seasoned Crews` and `Ghost Cell Seasoned Crews`, `Fray Long Barrels` (Kiln holds `Standard Long Barrels`). `Welded Plating` and `Hair Trigger` are one key each on two ladders.
