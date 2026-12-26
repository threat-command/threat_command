# FI-7: powers, promotions, superweapons and tech edges

Plan for task FI-7 of `docs/plans/2050-faction-identity.md` (§9 design, §11 components, §12 row). Written 2026-11-17 against main `fcb66271` (FI-0 to FI-6c and FI-6c-AI merged). It follows the FI-6c and FI-6c-AI pattern: one framework slice first, then independent slices in their own worktrees, then a close-out slice that re-records and closes the AI gate.

**Recommendation: ready to implement.** 19 slices (plus an optional U), about 47 coder-days. F0 and F1 go first, in parallel (about 5 d). After them, 15 slices run in parallel, and each owns its own component, scenarios and AI rule. E follows the effect slices, and G closes. Three questions go to solar.io (§7). Each has a recommendation, the build assumes it, and none blocks the start.

**Coordination (not for solar.io):** the two remaining mechanic twins are the superweapon buildings: `u2050.OrbitalLance` (component `orbitalBeam`) and `u2050.FusionSilo` (`missileLauncherBuilding`). Removing those components is the core of S1 and S2 below. If the coder clearing "the last FI-6 twins" is removing them, S1 and S2 rebase onto that work. `u2050.Upgrade_Hammerfall` modifies the Thermobaric Strike that F0 removes. The Argent upgrade work owns that row, but it must go in the same merge batch as F0, or `content -- check` reports an upgrade with no effect.

## 1. Done when (FI-7 as a whole)

1. `npm run content -- roster-map`: powers on the Zero Hour list are 0 for Argent, Kiln, Fray and the Null Directive. The ratchet in `tools/content/tests/originality-ratchet.json` reads `powers` 0/0/0/0.
2. `npm run content -- originality`: 0 findings. `component` drops from 3 to 0 because `orbitalBeam`, `blastMissile` and `slowDeath.blastMissile` are gone. `ZH_SIGNATURE_COMPONENTS` and `ZH_GENERAL_POWER_KINDS` are not shortened.
3. **Promotions (plan done-when 6).** Each faction has two levels, and each level offers two cards. A test buys card A at level 1, and the sim then refuses card B with the reason `excluded`. The refusal survives a save and load. The same test with the exclusion removed from the rules fails at the named check `card B refused`. No unit, upgrade or superweapon requires a rank science (`rankGates` stays 0).
4. **Superweapons (plan done-when 7).** Drone Cloud, Deep Bore and Contagion each have a scenario that shows the effect and fails when the mechanism is removed (S1 to S3).
5. Every new power and card is fired by the computer player: the `aiPowers` pooled gate passes with `KNOWN_OPEN` empty, or each remaining item goes to solar.io with its numbers (the FI-6 rule).
6. The Zero Hour scenario suite (187 today) passes with unchanged hashes, and nothing under `packages/importer` changes.
7. `npm test`, `npm run typecheck`, `npm run content -- check` and `npm run test-saves -- --check` pass on the merged branch.

## 2. What exists, and what FI-7 removes

**Powers on the Zero Hour list today (roster-map, main `fcb66271`):**
- Argent: Drop Pods, Nanite Repair, Orbital Lance, Satellite Scan, Signals Intercept, Thermobaric Strike.
- Kiln: Barrage, EMP Strike, Field Repair, Mine Scatter, Overdrive, Sunfall, Thermite Strike.
- Fray: Blight Bomb, Hailstorm, Patch Job, Signal Scramble, Uprising.
- Null Directive: Overclock (`frenzy`), Reclaim (`repairVehicles`), Surge (`empPulse`).

**What stays:** the four hack powers, the Sensor Stake (a Dart ability), the Null Directive's Blackout, and Stalker Firmware (a Null Directive level 1 card in §9).

**Old sciences that go:** the 3-level power sciences, Hammerfall, and Levy Training, Artillery Training and Bandit Training (`startsVeteran`; Zero Hour's Red Guard and Artillery Training shape). The eight ZH-style ranks become three (start, level 1 and level 2).

**Reused, do not rebuild:**

| Need | Exists | Where |
|---|---|---|
| Line-target order, verdict, cursor, footprints | FI-6a-10 | `commands/availability.ts` `lineVerdict`, `client/ui/lineTarget.ts` (`lineMarksFrom` waits for FI-7 entries), `docs/components/line-run.md` |
| Aura on enemies or own units, by condition or status | FI-3, FI-6a-3 | `combat/aura.ts`, `docs/components/aura.md` |
| Heat, with `setHeat` | FI-2 | `combat/heat.ts` |
| Teleport and placing units around a building | FI-6a-7, FI-6a-8 | `spatial/teleport.ts` (it names the FI-7 Recall), `spatial/findPosition.ts`, `combat/recall.ts` |
| Timed hard-light wall object | FI-6a-8 | `combat/projector.ts`, `u2050.VigilWall` |
| Pack and unpack, including the HQ | FI-6b-8, 6c-13 | `combat/pack.ts` |
| Wrecks, scrap, gathering | FI-4 | `packages/sim/src/scrap/` |
| Power upkeep and brown-out tiers | Null Directive | `upkeep/index.ts`, economy |
| A 2050 power as a component (`power.blackout`) | Null Directive WP7 | `hack/blackout.ts`, `docs/components/blackout.md` |
| Power kernel, `power.spawn` creation lists, `power.ability` | M6b | `docs/components/special-powers.md`, `power-kernel.md` |
| AI powers by mechanic (`POWER_USE`), doctrine passes, science worth | R6, FI-6c-AI A0 | `aiplayer/doctrine/powers.ts`, `passes.ts`, `purchases.ts` |
| Pooled AI gate with `KNOWN_OPEN` | FI-6c-AI | `packages/mapkit/tests/aiArgent.test.ts`, `aiFray.test.ts`, `cli/balance/factionUse.ts` |
| Ability icon renders | 24bc7fce | `tools/skin-art/ability-renders.json`, `render_ability_icons.py`, `scripts/make-2050-icon-index.ts` |

## 3. Rules for every slice

- **Zero Hour does not move.** A slice that touches `packages/sim` runs the Zero Hour scenario suite on the stock import with `nohup … & disown` (AGENTS.md). Every hash stays byte-identical. New factories register in `parts/u2050.ts` behind `has(type)`, new config types go at the end of `SIM_COMPONENT_TYPES_U2050`, and new statuses, conditions, reject reasons and command fields go at the end of their lists. A shared seam is reached only through a field the importer never writes. Slices marked **ZH** below touch one.
- **Rules come from `tools/content`:** the archetypes, `assignments.json` and `docs/skins/2050/<faction>.json`. `content -- build` regenerates `content/packs/u2050-rules`, which is never hand-edited.
- **Proof follows the Kiln pattern:**
  - Scenarios go in `packages/sim/scenarios/u2050/powers/<faction>/`, one directory per faction.
  - Each slice has a `tools/content/tests/fi7-<slice>.scenario.test.ts`. It runs the scenarios on the committed rules with `--replay`. It then runs them on a copy of the rules with the mechanism removed or loosened, and requires a **named** check to fail.
  - A checkpoint is taken inside every timed effect, and the run restores from it to the same hashes.
  - Risky slices also run one persistence break (`--checkpoint-omit`), which fails a named check.
- **The AI fires everything.** Each slice adds its rule as a doctrine pass, in its own file under `aiplayer/doctrine/`, or as a `POWER_USE` row when an existing use fits. It also adds a fixed-layout test in `packages/sim/tests/aiplayer/` (the `wraithAbilities.test.ts` shape): one positive layout and one control layout in which the rule stays quiet. Every order goes through the sim's verdict first. The slice moves its `mechanics.ts` row from `planned` to `existing` and runs the `aiPowers` gate once on its branch, reporting its rows.
- **Determinism:** no random draw. Ties go to the lower id, scans run in ascending id order, distances are compared squared, and trig goes through `dmath`. State is saved, and hashed only while it is non-empty.
- **Numbers are placeholders.** Ranges, durations and costs in this plan are starting values. Only G retunes them, from the balance harness (`npm run balance`). FI-8 owns the 40 to 60% duel band.
- **Merging:** coders build in parallel on the integration branch `fi7` (§6). Each slice re-records the 2050 hashes and test saves on its own branch so its suite is green. Generated and recorded files are resolved by regenerating them, never by hand-merging.
- **Docs:** each slice adds a `docs/components/<name>.md` for each new component, updates its faction's `.json`, `.md` and `content/help/u2050/factions/<faction>.md` text for its powers, and drops its line from `tools/unit-guide/notes.json` if one exists.

Files every slice touches, not repeated below: `tools/content/archetypes/{abilities,components}.json`, `tools/content/assignments.json`, the faction design file, `content/packs/u2050-rules/**` (generated), `content/packs/u2050-rules/ui/strings/en.json`, `aiplayer/doctrine/mechanics.ts` (its own row), `packages/mapkit/tests/aiPowers.test.ts` (its own items, append-only), and new sim components touch `packages/packs/src/simComponents2050.ts` and `parts/u2050.ts` (append-only).

## 4. Slices

Sizes: S is up to a day, M two to three days, L four to six days. "Tier" is the tester's risk tier.

| Slice | Builds | Depends on | Size | Tier | Ratchet it lowers |
|---|---|---|---|---|---|
| F0 | Cards framework, removals, tech edges, AI card choice, `aiPowers` gate | – | L | ordinary, **ZH** | powers argent 6→1, kiln 7→1, fray 8→1, nullDirective 3→0; preservedEdges 18→17 |
| F1 | `power.lineSpawn`: objects laid along a drawn line, with a per-step delay | – | S | ordinary | – |
| S1 | Drone Cloud (Argent superweapon) | F0 | L | ordinary, **ZH** (armour) | powers argent 1→0; component 3→2; twins argent 1→0 |
| S2 | Deep Bore (Kiln superweapon) | F0 | M | ordinary | powers kiln 1→0; component 2→0; twins kiln 1→0 |
| S3 | Contagion (Fray superweapon) | F0 | M | ordinary | powers fray 1→0 |
| A1 | Relay Drop | F0 | S | ordinary | – |
| A2 | Hardline | F0, F1 | S | ordinary | – |
| A3 | Recall (selected units) | F0 | M | ordinary, **ZH** (command field) | – |
| V | Blind (Argent) and Smoke Line (Kiln): the 2050 vision hook | F0, F1 | L | **risky**, **ZH** (vision) | – |
| K1 | Coolant Burst and Stoke | F0 | S | ordinary | – |
| K2 | Conscription | F0 | S | ordinary | – |
| R1 | Scrap Rain and Bolt-on | F0 | M | ordinary (economy) | – |
| R2 | Ghost Army | F0 | M | ordinary | – |
| R3 | Pack Up | F0 | M | **risky** (HQ) | – |
| N | Lean Draw, Reroute, Overclock (Null Directive) | F0 | M | **risky** (economy) | – |
| P | Card panel (designer) | F0 | M | ordinary (UI) | – |
| I | Icons: one render per new power | F0 | S | trivial | – |
| E | Effects: cloud, bore, contagion, smoke, blind, ghosts (designer) | S1 to S3, V, R2 | M | ordinary (UI) | – |
| G | Close: merge, re-record, tune, gate | all | M | ordinary | ratchet final |

Slice U, the rest of the §8 upgrade list for Kiln and Fray (Smog Stacks, Salvage Rigs, Kit Racks), was deferred to FI-7 by `fi-6c-fray.md` §1. It is not in FI-7's done-when. It is listed at the end and can run in parallel or be dropped without blocking anything.

### F0. Cards framework, removals, tech edges (goes first)

**Builds:**
- **Choose-one science (ZH seam).** The rules science row gets an optional `excludes: string[]`. Add it to the rules schema and to `validateRules`, and check it is symmetric. `canPurchaseScience` refuses with a new reason, `excluded`, appended to `CommandRejectReason`, when the player owns a science the row excludes. The importer never writes the field, so Zero Hour is unchanged.
- **Two levels.** In `defaults.json`, `ranks` becomes three entries: Rank 1 at 0 skill points with no purchase point, Rank 2 (level 1) with 1 point, and Rank 3 (level 2) with 1 point. Starting thresholds: level 1 when the harness's mean player reaches it at about 6 minutes, and level 2 at about 14 minutes. F0 reads the skill-point curve from one T0 balance run and writes those two numbers. G retunes them.
- **Promotions data.** The faction design files' `promotions` become `{"Level 1": "Relay Drop or Blind", "Level 2": "Hardline or Recall"}`, from the §9 table. `parsePromotions` reads "A or B" as a pair that excludes each other, and `build-abilities.ts` replaces `RANK_SET` with the two levels. Each card is one science (cost 1, prerequisites: the faction science and the level's rank) that unlocks its power.
- **Placeholder powers.** Each new power's row is added to `assignments.json` and the design file with `defer: "FI-7 <slice>"`, so the toolchain lists it as not encoded with a reason, and the card science exists before its power does. Each slice replaces its own row's `defer` with the real `use`. `abilities.test.ts` and `abilitiesFG.test.ts` accept `defer` rows naming an FI-7 slice; G removes that allowance.
- **Removals.** Every power listed in §2 except the three superweapons (S1 to S3 own those), and the old sciences. This covers their objects (shells, pods, fields, markers), their command sets and shortcut buttons, the build-order `sciences` and `powers` lines, the `make-scenarios.ts` `bought(...)` lines, and the `aiAbilities` bounds that counted them. The scenarios `power-barrage`, `power-drop-pods`, `power-emp`, `power-frenzy`, `power-mine-scatter`, `power-repair-field`, `power-ambush`, `power-poison-bomb`, `power-reveal-area`, `power-spy-vision`, `power-stealth-field`, `power-fire-strike` and `power-bomb-run` are deleted with their mutation rows in `abilities.scenario.test.ts`. Their render art stays in the release, unused.
- **Tech edges (§7).**
  - The Foundry requires the Muster Point instead of the Depot.
  - The Vesper requires the Assembly Plant instead of the Forge Works, so the hero no longer shares a gate with the superweapon.
  - Deep Bore stays behind the Forge Works.
  - No other edge changes: each faction already has at least one edge its counterpart lacks (argent 7, kiln 7, fray 1).
- **AI cards.** `purchases.ts` already ranks sciences by worth and stops at the sim's verdict. With `excluded` in the verdict it buys one card per level. The card is chosen by power worth: a `POWER_WORTH` entry per new use, and against an enemy with no human infantry Contagion's worth is 0, so it is never bought there. Ties go to the lower id. The harness `Row` gets an optional `cards` (per faction, the card to take at each level), which the gate uses to cover the card the AI would not pick by default.
- **AI gate.** `packages/mapkit/tests/aiPowers.test.ts` lists every new power and card science (§5). `KNOWN_OPEN` is set to what F0 measures, which is expected to be every item. It has a completeness test against `rosterIndexOf()`. The FI-7 exemptions in `aiArgent.test.ts` and `aiFray.test.ts` move to it.
- **Mechanics rows.** Add `'FI-7'` to `PlanTask`. Each new power kind gets a `planned('FI-7', '<slice>')` row, so `content -- check` names any slice that forgets its row.

**Test `fi7-cards.test.ts` (unit, real 2050 rules) and scenario `powers/cards/choose-one.json`:**
- At level 1 Argent buys Relay Drop, and Blind is then refused `excluded`.
- After a checkpoint and restore, Blind is still refused.
- At Rank 1 no card can be bought (`noPurchasePoints`).
- **How it can fail:** with `excludes` stripped from a copy of the rules, the named check `card B refused` fails. With the verdict's `excluded` branch removed, the unit test fails.
- `doctrinePurchases.test.ts` gains one case: given both level 1 cards and one point, the AI buys exactly one, and never presses the other.

**Done when:** the ratchet is lowered as in the table. Every 2050 test is green or re-recorded with the reason stated. The Zero Hour suite is unchanged (it touches `player/science.ts` and the rules schema). `aiPowers` passes with the measured `KNOWN_OPEN`, and fails when a power is removed from its item list.

### F1. `power.lineSpawn` (parallel with F0)

**Builds:** a 2050 power component for a line-target power. It creates `count` objects of a template evenly from A to B (or one every `spacing`), each turned to the line's direction. Object `i` appears after `i × stepTicks`, so a line can "run". It is saved while a run is under way. The client draws one footprint per object through `lineMarksFrom` (the footprint size comes from the template's box). No content uses it in F1.

**Test:** `packages/sim/tests/combat/lineSpawn.test.ts` with a synthetic template.
- A line of 400 with spacing 50 makes 9 objects at the expected points, facing the line.
- With `stepTicks` 10, object 5 appears on tick 50 and not before.
- A checkpoint taken mid-run restores to the same hashes.
- **How it can fail:** an off-by-one in the spacing, or a run that does not resume after restore, fails a named row.

### S1. Drone Cloud (Argent superweapon; replaces the Orbital Lance)

**Design (§7.1, §9):** a slow, steerable cloud that strips armour while it lasts. The launcher keeps its id (`u2050.OrbitalLance`), model and Ops Center gate. The power becomes `u2050.Power_DroneCloud`.
- The power creates a **cloud object** at the target point: owned by Argent, selectable, untargetable, no weapon, a slow hover locomotor (placeholder speed 30), a 40 s lifetime, and radius 150.
- **Steering:** the owner selects the cloud and gives it move orders like a unit. This is unlike the Particle Cannon, whose beam follows the cursor.
- **Armour strip:** enemy objects (units and structures) inside the cloud get the status `stripped`. While they have it, every damage type counts at least 100% against them, so armour is ignored and weaknesses stay. It uses `aura` with `side: enemy` and `status`. The armour lookup reads the status. That is the **ZH** seam, keyed on a status bit the importer never sets.
- Remove `orbitalBeam` and `power.ability` from the Orbital Lance object, and the beam's weapon.
- **Component:** `cloud` (lifetime, steering, the aura host). The reload and price are placeholders (4400 and 270 s today), retuned by G.

**Scenario `powers/argent/drone-cloud.json`:**
- An enemy Kiln Anvil under the cloud takes more damage from a Sabre's shot than an Anvil outside it.
- A move order moves the cloud 200 in about 7 s.
- The cloud is gone at 40 s.
- A checkpoint taken mid-cloud restores.
- **How it can fail:** with the aura removed from a copy of the rules, the named check `stripped damage` fails. With the cloud's locomotor removed, `cloud moved` fails.
- Zero Hour: the `stripped` read is behind a 2050-only bit. The suite is unchanged.

**AI (`doctrine/droneCloud.ts`):**
- **Fire:** at the enemy cluster (the existing worth search, units weighted over structures) where own units are engaged, or where an own wave will arrive within 30 s, when the enemy value inside 150 is at least 2000.
- **Steer:** every 60 ticks, move the cloud to the point of greatest enemy value within 600 of it.

**Test `droneCloudAbilities.test.ts`:**
- It fires on an engaged cluster.
- It stays quiet with no fight.
- It moves the cloud after a cluster that moves.

### S2. Deep Bore (Kiln superweapon; replaces Sunfall)

**Design:** a charge bores along a drawn path underground and collapses the structures along it. The launcher keeps its id (`u2050.FusionSilo`), model and Forge Works gate. The power becomes `u2050.Power_DeepBore`, a line target with a placeholder maximum of 1200.
- A **bore object** is created at A. It travels under the ground to B at a placeholder speed of 60 per second, after a 3 s drill-in at A.
- Every structure (any owner except the launcher's own and its allies) whose footprint lies within 50 of the bore's path takes one collapse hit (placeholder 2500, unresistable) as the bore passes under it.
- Units are untouched.
- Its surface trail is an ordinary visible object, so anyone with vision sees it coming.
- Remove `missileLauncherBuilding` from the silo, and remove `u2050.SunfallMissile` with its `blastMissile` and `slowDeath.blastMissile` components.
- **Component:** `bore`. Its path and progress are saved while it runs.

**Scenario `powers/kiln/deep-bore.json`:**
- Three Argent structures in a row on the line are each hit once.
- A structure 120 off the line is not hit.
- A Sabre standing on the line is unhurt.
- A checkpoint taken mid-bore restores.
- **How it can fail:** with the collapse weapon zeroed in a copy of the rules, the named check `structures hit` fails. If the bore hits a structure twice, the `hit once` check fails.

**AI:** the line that crosses the most enemy structure value. Candidates are three lines through each of the three most valuable enemy structure clusters, approached from the AI's base (the `lineRun` chooser shape). It fires at 3000 or more, after the line verdict accepts. Test `deepBoreAbilities.test.ts`: it picks the line through the production row over the one through walls, and stays quiet below 3000.

### S3. Contagion (Fray superweapon; replaces the Hailstorm)

**Design:** a virus that kills human infantry in an area and jumps between soldiers. Machines, vehicles and structures are untouched. The launcher keeps its id (`u2050.Hailstorm`), model and Workshop gate. The power becomes `u2050.Power_Contagion`, a point target with radius 120.
- **Infection.** Human infantry (`infantry` and not `machine`) inside the radius are infected. An infected soldier takes placeholder damage of 15 per second for 12 s, unresistable.
- **Spread.** Each second, an infected soldier infects up to 2 uninfected human infantry within 60. The spread stops after 4 generations, and a soldier is infected at most once.
- **Who it reaches:** enemies and neutrals only (Q2).
- **In buildings:** infantry inside a building or transport neither catch it nor spread it. One already infected keeps taking damage.
- Remove `u2050.HailstormMissile` and the `missileBarrage` power.
- **Component:** `contagion` on the seed helper, plus the `infected` status. The infection record (generation, end tick) is saved, and hashed while any infection is live.

**Scenario `powers/fray/contagion.json`:**
- A Kiln Levy crowd of 8 at the target dies within 15 s.
- A second group of 4, 50 from the first group's edge and outside the cast radius, is reached by the spread and dies.
- A Kiln Ram and a Null Directive Stalker in the cast radius are untouched.
- A checkpoint taken mid-spread restores.
- **How it can fail:** with the spread distance set to 0 in a copy of the rules, the named check `second group infected` fails. With machines no longer immune, `Stalker unhurt` fails.

**AI:** a point target with the most enemy human infantry value within 120, at least 800 (an infantry-only worth search). Test `contagionAbilities.test.ts`: it fires on an infantry crowd, and stays quiet on a tank column.

### A1. Relay Drop (Argent, level 1)

**Design:** a Relay Pylon and two Kites land at a point. This is `power.spawn` with a creation list. The pylon and Kites appear above the point and fall in (`createAboveLocation`). The target must be a legal spot for the pylon. By Q1, the dropped pylon is a temporary Mesh anchor: it joins the Mesh on its own for 90 s, then becomes an ordinary pylon. That needs one aura change: an anchor flag with a lifetime.

**Scenario `powers/argent/relay-drop.json`:**
- A Longbow 1500 from the Hub gains its Mesh range inside the dropped pylon's radius for 90 s, and loses it after.
- **How it can fail:** with the anchor flag removed, `Mesh range at the front` fails. With an unlimited anchor time, `range lost at 90 s` fails.

**AI:** when an own wave of at least 3 units that use the Mesh is engaged outside the Mesh, drop at the legal spot nearest the fight's centre. Test `relayDropAbilities.test.ts`: positive layout, and a control with the fight inside the Mesh.

### A2. Hardline (Argent, level 2)

**Design:** a temporary hard-light wall along a drawn line, up to 400 long. It uses F1 with the `u2050.VigilWall` template (or a longer variant), spacing equal to the segment length, 20 s life, and a short step so the wall runs from A to B.

**Scenario `powers/argent/hardline.json`:**
- A Kiln Ram's path across the line is blocked until 20 s.
- A shell aimed through it hits the wall.
- **How it can fail:** with the segments' `structure` and `defensiveWall` kinds removed, `Ram blocked` fails.

**AI:** base defence. When at least 1500 of enemy ground value is within 900 of an own structure and moving toward it, place the line across the approach, 250 ahead of that structure. Test `hardlineAbilities.test.ts`.

### A3. Recall (Argent, level 2)

**Design:** up to 6 selected units return to the Command Hub. The button has no cursor: pressing it sends the current selection.
- **Command field (ZH seam, additive):** `PowerTarget.objs?: ObjectId[]`. The verdict refuses the press when any of these holds:
  - more than 6 ids, duplicates, or a non-number;
  - an id that is not an own, alive, uncontained ground unit or infantry;
  - no own Command Hub.
- Units are placed around the nearest Hub with `teleportTo` and `findPositionAround`. The id list arrives from replays and the network, so the verdict checks it before any lookup.

**Scenario `powers/argent/recall.json`:**
- Six Sabres 2000 away stand within 120 of the Hub the tick after the press.
- A seventh id is refused.
- An enemy id in the list is refused.
- **How it can fail:** with the ownership check removed from the verdict, the named check `enemy id refused` fails. That is the risky-shaped check on this slice.

**AI:** in a losing fight (enemy value within 400 at least 1.5 times own), up to 6 own units below 40% health and over 800 from the Hub (1200 until 2026-12-12), most valuable first. Test `recallAbilities.test.ts`.

### V. Blind and Smoke Line: the 2050 vision hook (risky)

One slice, because both change what players see, through the same new hook in `VisionService`.
- **Blind (Argent, level 1).** A point power. A helper with a 10 s life and an enemy `aura` sets status `blinded` within 200.
  - A blinded object's sight (its shroud clearing range) is cut to 25%.
  - Its weapon range is cut by 50% (a `blinded` weapon bonus row on `range`).
- **Smoke Line (Kiln, level 1).** A line power up to 600 long, using F1 to lay smoke segments 60 wide for 25 s.
  - No player's lookers clear cells inside the band, so anything inside it is hidden from every other player and cannot be targeted from outside.
  - Units inside still see out.
  - True line-of-sight blocking (hiding what is behind the line) was rejected: it needs a ray test per looker cell in the shared vision path, and this engine has no occlusion at all today.
- **The hook:** a 2050-only list of "sight modifiers" and "no-clear bands" that `VisionService` consults only when a 2050 component registered one. With none, the vision step runs exactly as today.

**Scenarios `powers/argent/blind.json` and `powers/kiln/smoke-line.json`:**
- A Kiln Rotary Turret blinded by Argent loses its target at 60% of its range and regains it at 10 s.
- A Fray Rattler inside the smoke is not visible to the Argent player, and is visible again at 25 s.
- A checkpoint restores both.
- **How each can fail:** with the `blinded` bonus row removed, `range cut` fails. With the band removed, `hidden in smoke` fails.
- **Risky-tier proof:**
  - Break the hook so it stays active after the band expires, and the named check `visible again` fails.
  - The Zero Hour suite proves the vision path is unchanged.
  - The fog tests (`fog.scenario.test.ts`, `aiplayer/fog.test.ts`) stay green.

**AI:**
- **Blind:** at the centre of enemy units and defences engaged with own units, at 1000 of enemy value or more within 200.
- **Smoke Line:** when an own wave is within 600 of enemy defences, across the wave's path, halfway between them.
- Tests: `blindAbilities.test.ts`, `smokeLineAbilities.test.ts`.

### K1. Coolant Burst and Stoke (Kiln)

**Design:** two point powers on one component, `heatSet` (radius 150, own Kiln units with `heat`, mode `zero` or `nearCap`). Coolant Burst (level 1) sets heat to 0. Stoke (level 2) sets it to the cap minus one shot's heat. Both use `setHeat`.

**Scenario `powers/kiln/heat-powers.json`:**
- Four Rams at the cap drop to 0 and take no overheat damage for the next 2 s.
- Four cold Rams jump to just below the cap, and their next shot does at least 125% of the cold damage.
- **How it can fail:** with the mode swapped, both named checks fail.

**AI:**
- **Coolant Burst:** at least 3 own Kiln units in a fight, within 150, at 90% of the cap or more.
- **Stoke:** at least 4 own Kiln units in a fight, within 150, averaging 30% of the cap or less, worth 600 or more.
- Test `heatPowersAbilities.test.ts`.

### K2. Conscription (Kiln, level 2)

**Design:** two Levy training batches (4 Levies today) appear at once at the exit of a target own Drill Yard or Hive. The target is an own object, using `needTargetAllyObject` if it accepts the player's own objects, or else a new `needTargetOwnObject` option. It uses `power.spawn` at the target's exit, with the count read from the Levy's batch.

**Scenario `powers/kiln/conscription.json`:**
- 4 Levies stand at the Drill Yard the tick after the press.
- A press on an Assembly Plant is refused.
- **How it can fail:** with the target filter loosened, `Assembly Plant refused` fails.

**AI:** the own Drill Yard or Hive nearest to at least 800 of enemy value within 700 of own structures, or a forward Hive whose team is engaged. Test `conscriptionAbilities.test.ts`.

### R1. Scrap Rain and Bolt-on (Fray)

**Scrap Rain (level 1):** a point power. Five scrap piles (placeholder 60 scrap each) fall at the target and lie there as FI-4 wrecks, with the wreck lifetime but without blocking movement. Fray collects them in the usual ways. Other factions cannot, because they have no scrap.

**Bolt-on (level 2):** a point power that repairs own vehicles within 150 over 5 s. It is paid from scrap at a placeholder 1 scrap per 10 health restored, and it stops when scrap runs out. The press is refused below 50 scrap. It is a new kind, `scrapRepair`, not `repairVehicles`: the cost per health point makes it a different decision from Emergency Repair.

**Scenarios `powers/fray/scrap-rain.json` and `bolt-on.json`:**
- A Tinker gathers 300 scrap from the piles.
- A Rattler at 50% health returns to full, and scrap falls by the amount restored ÷ 10.
- With 40 scrap, the press is refused.
- A checkpoint taken mid-repair restores.
- **How each can fail:** with the scrap charge removed, `scrap spent` fails. With the piles given no yield, `scrap gathered` fails.

**AI:**
- **Scrap Rain:** when scrap is below 300 and a Tinker or War Rig exists, at the free spot nearest the Chop Shop within 300.
- **Bolt-on:** a `POWER_USE` `own`/`damaged`/`vehicle` row; the verdict covers the scrap.
- Test `scrapPowersAbilities.test.ts`.

### R2. Ghost Army (Fray, level 1)

**Design:** a fake army on the enemy's radar and minimap.
- **The ghosts:** the power creates 10 ghost objects at the target point. Each mimics a Fray vehicle for the radar and minimap and for every enemy's perception, the computer player's included. The ghosts drive toward the nearest enemy structure for 45 s.
- **What they are not:** they have no weapon and no collision. (Changed after the first cut: they were untargetable, which told an enemy they were fake. Now enemies fire at them and any hit makes a ghost vanish; none leaves a wreck. See `docs/components/ghost.md`.) They are not drawn in the 3D view for enemies (the owner sees them translucent).
- **Scouting:** a ghost vanishes when any enemy non-ghost object comes within 150.
- The game runs in lockstep, so the client flag that hides ghosts in 3D reveals nothing a client does not already hold.
- **Component:** `ghost`. The snapshot carries a `ghost` bit, so the client leaves ghosts out of the 3D view and draws them on the minimap.

**Scenario `powers/fray/ghost-army.json`:**
- The Argent player's radar view counts 10 Fray vehicles moving toward its base.
- An Argent Sabre brought within 150 removes them.
- An Argent defence never fires at them.
- **How it can fail:** with the scout distance at 0, `ghosts removed` fails. With ghosts targetable, `no shots` fails.

**AI:** when an own wave launches, fire at the point 600 from the enemy base on the side opposite the wave's approach. A test in the AI's perception shows that the enemy AI counts the ghosts as a threat. Test `ghostArmyAbilities.test.ts`.

### R3. Pack Up (Fray, level 2; risky)

**Design:** every own packable structure within 300 of the target packs into its caravan at once, the Hideout included. It reuses `pack`: the HQ rules of 6c-13b (power timers carried, Taps released, hackers out) apply unchanged. Structures under construction are skipped.

**Scenario `powers/fray/pack-up.json`:**
- A Hideout, Cache and Camp within 300 all become caravans on one press.
- A Camp at 400 does not.
- The hack power's remaining time survives the pack.
- **Risky-tier proof:**
  - Make the press pack only the first structure: `all packed` fails.
  - Omit the pack record from a checkpoint: the restore check fails.

**AI:** the FI-6c-AI R9b escape condition across a group. When at least 2 own packable structures within 300 have at least 2000 of enemy value within 600 and average below 50% health, fire Pack Up at their centre. Each caravan then runs the `doctrine/caravan.ts` mission. Test `packUpAbilities.test.ts`: the group escapes, and a single damaged Cache is left to the existing Cache rule.

### N. Null Directive cards (risky: economy)

**Design (§7.4, §9):** level 1 is Stalker Firmware (kept) or **Lean Draw**. Level 2 is **Reroute** or **Overclock** (redesigned, Q3). All three are player-level timed effects with no target. They are held in one saved record per player, hashed only while active.
- **Lean Draw:** the player's units (not structures) draw half their upkeep for 60 s.
- **Reroute:** no brown-out penalties for 20 s, at any tier. Power demand and supply are unchanged; only the penalties are off.
- **Overclock (as recommended in Q3):** the player's power output is doubled for 30 s. Its power plants then go offline for 15 s.
- Remove the `frenzy`, `repairVehicles` and `empPulse` powers. F0 already removed them, which takes the Null Directive's count to 0.

**Scenarios `powers/null-directive/{lean-draw,reroute,overclock}.json`:**
- **Lean Draw:** a tier-1 deficit made by units goes to no deficit for 60 s, then returns.
- **Reroute:** at tier 3, defences fire for 20 s, then stop.
- **Overclock:** supply doubles for 30 s, then reads 0 for 15 s.
- A checkpoint inside each restores.
- **Risky-tier proof:** break the end tick of Reroute so it never expires. The named check `penalties back at 20 s` fails.

**AI:**
- **Lean Draw:** at brown-out tier 1 or worse for 5 s.
- **Reroute:** at tier 2 or worse while at least 1000 of own value is engaged.
- **Overclock:** in deficit while engaged, and not within 30 s of a Blackout launch.
- Test `nullCardsAbilities.test.ts`.

### P. Card panel (designer)

**Builds:** the 2050 promotion panel shows two levels of two cards, with the level progress bar.
- A taken card shows as owned.
- Its rival shows as locked with the reason "you took X" (the new `excluded` phase in `promotionModel.ts` `sciencePhase`).
- A level not reached shows the rank needed.
- Each card draws its power's picture (`book.ts` already maps a science to its power's icon) and has a tooltip saying what the power does.
- The Zero Hour panel (ranks 1, 3, 5) is unchanged.

**Files:** `packages/client/src/ui/promotionModel.ts`, the 2050 HUD (`apps/game/src/ui/powerUi.ts`, `theme2050/hud.css`), and `tooltips.test.ts` gains the panel.

**Test:**
- `promotionModel.test.ts` gains an `excluded` cell.
- One VM-browser screenshot per faction at level 1 with a card taken.

### I. Icons

**Builds:** one Nano Banana 2.1 Advanced render per new power, in `tools/skin-art/ability-renders.json`: the faction's unit or building doing the action, as in 24bc7fce. There are 18 (12 faction powers, 3 Null Directive cards, 3 superweapons), at about $0.07 each. The cards reuse their power's picture. The old powers' renders leave the icon index, and their files stay.

**Test:** `art.test.ts` pins each new power id to its own render. On the F0 index it fails, because the power has no render.

### E. Effects (designer, after S1 to S3, V and R2)

**Builds:** the looks that each mechanic slice ships as a generic placeholder:
- the drone cloud (a swarm volume that follows the cloud object);
- the bore's surface ripple and the collapse dust;
- the infected tint and the jump arc of Contagion;
- the smoke band;
- the Blind dome;
- the falling scrap piles, made from existing wreck or prop art;
- the owner's translucent ghosts.

No new models. Sounds go to the audio hand-off (`docs/audio-handoff.md`): the cloud, bore, contagion, smoke and drop cues.

**Test:** one VM-browser screenshot of each effect in its scenario (`?scenario=`), compared with the placeholder.

### G. Close (after everything merges into `fi7`)

- Regenerate the rules. Re-record the 2050 scenario hashes and the test saves once.
- Run the Zero Hour suite.
- Run `aiPowers` over the full rows. Set `KNOWN_OPEN`; after two attempts at any item, its numbers go to solar.io.
- Retune the placeholders and the two level thresholds from one balance run (`npm run balance -- --pairings all --seeds 3`), inside the rules-pass gates. The duel band itself is FI-8's.
- Remove the `defer: FI-7` allowance from the abilities tests. No `mechanics.ts` row may still be `planned('FI-7', …)`.
- Set the ratchet to the final counts.
- Add a `docs/decisions.md` entry, and regenerate `docs/qa/2050-ai-roster.md` and the unit guide.
- Merge `fi7` into main.
- **Done when:** §1 items 1 to 7 hold, and per-tick time at 10 minutes is within 10% of main with a cloud, a bore and a contagion live (the FI-4 measure).

### U. §8 upgrades for Kiln and Fray (optional, carried from FI-6c)

Smog Stacks (a larger smog field, Defensive mode only), Salvage Rigs (+scrap per wreck) and Kit Racks (two kits per unit). Argent's Relay Reach stays with the Argent upgrade work. Each upgrade gets one scenario that fails when its effect row is removed. Independent of every FI-7 slice except the shared files.

## 5. AI gate (`aiPowers`)

**Items:** every new power (fired, by `specialPowerFired` for the side), each card science (bought), and the Drone Cloud's steering (rule `cloudSteer`). Exempt with a reason: Stalker Firmware (an existing passive science, proven by today's tests).

**Rows** (all ordinary skirmish settings, `--jobs 2`):

| Row | Matches | Why |
|---|---|---|
| default | the 6 faction pairings × seeds 1–2 × 20 min, default cards | every level 1 and level 2 card the AI picks, and the superweapons, which come late |
| alt | the same, with `cards` set to the other card at each level | the card the AI would not pick |

That is 24 matches. Each match exercises both sides.

**Invariants on every match and side:**
1. at most 2 refused power presses;
2. every steering or caravan mission ends in time;
3. determinism (the same spec played twice);
4. at most one card bought per level.

## 6. Order and merges

- **Start:** create the integration branch `fi7` from main. F0 and F1 build in parallel and merge into `fi7` first.
- **Then:** S1, S2, S3, A1, A3, K1, K2, R1, R2, R3, N, P, I and U in parallel. A2 and V start once F1 is in `fi7`. E starts after S1 to S3, V and R2.
- **Integration branch:** F0 removes every old power before its replacement exists, so main does not take FI-7 until G.
- **Merge conflicts:** the faction design files and `assignments.json` are touched by several slices. Each slice changes only its own power's row (F0 created them all), so a conflict is two adjacent rows: keep both. Generated rules, recorded hashes and test saves are regenerated, never hand-merged.
- **Other work:** the AI economy plan (`plan/2050-ai-economy`) and the Argent upgrade work also edit build orders and Argent rows. Whichever lands second rebases.

## 7. Questions for solar.io (the build assumes each recommendation)

1. **Relay Drop and the Mesh's reach.**
   - **The conflict:** you limited the Mesh to a distance from the base (2026-11-12): nodes join only within 400 of a Command Hub, and do not chain. §9 says Relay Drop lands anywhere. Under that rule a pylon dropped at the front adds nothing to the Mesh.
   - *Recommended:* the dropped pylon is a temporary anchor. It joins the Mesh on its own for 90 s, so Relay Drop is a short forward Mesh, and the reach rule stays for everything built.
   - *Alternative:* keep the rule as it is. Relay Drop is then only for rebuilding the Mesh near the base after a raid.
2. **Does Contagion jump to Fray's own soldiers?**
   - *Recommended:* no. It spreads to enemy and neutral infantry only, so a superweapon fired into a melee does not wipe the Fray's own army.
   - *Alternative:* it spreads to anyone's human infantry, like the Trojan's pulse. That is riskier, more chaotic, and very Fray.
3. **What Overclock does now.** It is a `frenzy` field today (units attack faster), which is Zero Hour's Frenzy, so it must change for the Null Directive to reach 0. §7.4 asks for upkeep-themed cards.
   - *Recommended:* the Null Directive's power output is doubled for 30 s, then its power plants go offline for 15 s. It pairs with Reroute at level 2: more power now and pay later, against ignoring the penalties briefly.
   - *Alternative:* name a different effect.

**Decided here (solar.io can overrule):**
- **The cards:** two levels, about 6 and 14 minutes for an average player, retuned by G.
- **Drone Cloud:** steered by selecting it and giving a move order. It ignores armour and does no damage of its own.
- **Deep Bore:** hits structures only, each once, and its trail is visible.
- **Smoke Line:** hides what is inside the band and does not occlude what is behind it.
- **Recall:** acts on the current selection with no cursor.
- **Ghost Army:** fools the computer player the same way it fools a human, until scouted.
- **Bolt-on:** paid per health point restored.
- **Tech edges:** only the two §7 edges change (Foundry, Vesper). The other preserved edges are allowed shared roles.
- **The integration branch `fi7`:** main does not take the power removals until their replacements exist.

## 8. Risks (where testing effort goes)

1. **The vision hook (V).** It touches the fog every player and the AI read. The proof is the Zero Hour suite, the fog tests, and the break that leaves the band on.
2. **Pack Up (R3).** Several replacements on one tick, the HQ included. It reuses 6c-13b's proven rules, and the persistence break covers the record.
3. **Null Directive economy (N).** Brown-out timers in saved player state. The end-tick break covers it.
4. **Recall's id list (A3).** Untrusted input on a command. The verdict checks ownership before any lookup, and a named check proves it.
5. **The armour seam (S1).** It is in the shared damage path. A 2050-only status bit and the Zero Hour suite cover it.
6. **AI coverage.** Contagion against the Null Directive, Pack Up and Reroute are situational. They are the likely `KNOWN_OPEN` items, and the `alt` row and the opportunity counts show this early.
7. **Saves.** Every 2050 save made before FI-7 stops loading, as in earlier steps. G regenerates the ten test saves.
