# 2050 AI roster: the computer uses everything it has

Review step 5 (`docs/reviews/2026-11-11/HANDOFF.md`, `WORKSTREAMS.md` row #Threat_Command_AI). solar.io, 2026-11-11: "let's move forward with implementing these changes". This plan makes the 2050 skirmish AI use its whole roster: unit abilities, powers, upgrades and sciences; garrisons, transports, detectors and anti-air; and an army that answers what the enemy fields. It also carries AI economy steps 3 to 5 (`docs/plans/2050-ai-economy.md`), which this workstream owns once core merges steps 1 and 2.

The machinery works for any faction and reads the rules data. Step 4 (#Threat_Command_Design) will redesign the Argent, Kiln and Fray rosters, so nothing here names a unit, a power or an upgrade. Zero Hour's AI and its 185 scenarios do not change.

**Status: ready to implement.** R1 can start now. Each later task says what it waits for.

## Where the AI stands (main `b426a96e`)

From `completeness-2050.md` section 2 and the code:

- **The plans are hand-written per faction.** `tools/content/ai/build-orders/<faction>.json` names units by slug, and `tools/content/build-ai.ts` compiles them into Zero Hour's script vocabulary (`docs/components/skirmish-ai.md`). Every unit, science, power and upgrade the AI uses is listed by hand.
- **Most of the roster is never used.** Argent builds no aircraft, Orbital Lance, Drop Pad, Rail Battery, Mender, Kite, Hush or Forward Relay. Kiln never builds Flint, Bison, its Airstrip, Hark, Hive, Splicer or Forge Crawler. Fray never builds the Hailstorm, Warren, Tripwire, Flak Nest, Glitch, Jack, Snoop, Razor, Ark or War Rig. Null Directive never builds the Ripper or Sentinel.
- **One power each, no buffs, little hacking.** Argent fires Swarm Strike only, Fray Ambush only. No AI fires a buff on its own units, although the action exists (`skirmishFireSpecialPowerAtOwn`, `packages/sim/src/aiplayer/powers.ts:130`). Only the Null Directive AI hacks.
- **No unit ability is used** except the Nomad's jet pack, which has its own action (`skirmishFireJetPack`). Capture, laser paint, charges, disable, steal cash, disguise, thermite and hijack are never pressed.
- **Composition is fixed.** One response exists: an anti-air team that waits for enemy aircraft (`requiresEnemyAir`). Enemy aircraft are picked out by archetype name (`airOf`, `build-ai.ts:264`). Nothing answers stealth, armour mix or garrisons.
- **Stealth hides enemies from the AI** (`skirmish-ai.md`, "Fog of war"), so an AI with no detector cannot fight a stealthed army. 32 objects carry a stealth component, most of them Fray's.

The rules data already holds what a generic AI needs. In the compiled pack (`content/packs/u2050-rules/rules/`), weapons list what they can hit (`targets`) and their damage type, armours give percent per damage type, abilities are special powers with a mechanic (`power`) and command options (`needTargetPos`, `needUpgrade` ...), upgrades are linked to the objects they change (`triggeredBy` on `upgrade.*` components), sciences list their prerequisites, and containers, detectors, stealth, heal and power draw are components.

## What must be true when this is done

A tester can check each of these on the 768-game set (below) or in a named scenario:

1. Every buildable 2050 unit and structure is built by the AI in some game, except mechanics solar.io exempts. The harness's "never built" list is empty.
2. Every unit ability the AI knows how to use is used in at least half the games where the unit was fielded long enough to use it.
3. Every power the AI owns is fired, and its buffs land on its own units.
4. Upgrades are bought for what the AI owns, and sciences are spent.
5. The AI answers the enemy: anti-air when enemy aircraft appear, a detector when stealthed enemies attack, and more anti-armour against armour.
6. The AI garrisons its defensive structures when its base is attacked, and loads infantry into transports for an attack when it has both.
7. A faction that exists only in a test, with invented units, gets a working AI with no AI-specific data beyond its roles. This is the proof that nothing is hard-coded.
8. The AI with the new machinery beats the hand-written plan of the same faction.
9. Zero Hour is unchanged: all 185 scenarios pass with their recorded hashes, and the Zero Hour AI tests pass untouched.

## Design

### The shape: keep the plan engine, add a layer on top

The compiled plan and its engine stay. They already handle base building, team production, recruiting, waves, the attack sequence and the economy fixes. A new **doctrine** layer, `packages/sim/src/aiplayer/doctrine/`, runs inside the same controller and decides what the plan engine cannot express: which unit fills a team slot, when to press an ability, which upgrade, science or power is worth it, and who garrisons or rides.

The doctrine switches on only when the compiled plan carries a `doctrine` block. The 2050 compiler writes one and the Zero Hour importer never does. With no block, the controller runs and hashes exactly as today, the same pattern `teamSizePct` and the GLA state already use (`player.ts`, `writeHash`).

Alternatives rejected:

- **Extend the hand-written build orders.** This is what exists. It breaks every time step 4 renames or replaces a unit, and it is the per-faction scripting solar.io asked to avoid.
- **Generate richer scripts at compile time only.** Zero Hour's script vocabulary cannot pick a target per unit for an ability, or weigh a counter against what the enemy fields, without the condition explosion `savesFor` already shows (`build-ai.ts:209-221`). It would also miss mod changes made in the mod app.
- **Replace the engine with a new utility AI for 2050.** That throws away proven production, wave and base code and the economy fixes in flight, for no gain the layer cannot give.
- **Learn unit strength offline from the duels.** The duels leave out upgrades, veterancy and structures (`docs/tools/balance.md`, "Known limits of the duels") and go stale after each rules change. Strength is computed from the live rules instead; the duels are used to check that computation.

### 1. Roster index: what each object can do, read from the rules

One pure function over the loaded content turns every template the player may build into a capability record. It reads only rules data:

- cost, build time, producer structures and prerequisites;
- what its weapons can hit (ground, air), damage per second by damage type, range, and splash;
- its armour, health and speed;
- whether it detects stealth or has stealth, carries passengers (seats, kinds allowed, whether riders fire), can be garrisoned, heals, draws or supplies power, gathers, or builds;
- the special powers it hosts, with each power's mechanic and command options.

It also lists the upgrades and sciences: what each upgrade changes (the objects whose `upgrade.*` components it triggers, and the kind of change), what each science unlocks (units, powers, upgrades), and their costs.

The sim, the content tools and the balance harness call this same function, so there is one reading of the rules. It runs on the content the game actually loaded, so a mod's changed costs and stats are seen. It replaces `airOf`'s archetype-name guess.

**Mechanics, not units.** How the AI uses something is keyed on the engine mechanic: the special power's `power` kind (`infantryCaptureBuilding`, `remoteDisableVehicle`, `timedCharges` ...) or the component type (`stealthDetector`, `container.garrison`, `jetPack` ...). Those are engine vocabulary, shared by every faction. A coverage check lists every 2050 buildable object, power, upgrade and science with the mechanic the AI uses it by, or "not used" with the reason. A mechanic the AI has no rule for **fails the check** until it gets one or solar.io exempts it. That is how step 4's new signature mechanics stay visible: Design adds a mechanic, the check names it, and this workstream teaches the AI.

Engine tokens that the originality review wants renamed (`a10ThunderboltStrike`, for example) are keys here too. Renaming one means renaming its key, and the coverage check catches a missed one.

### 2. Threat picture: what the enemy fields

Every few seconds the doctrine sums the enemy's live objects as the AI perceives them: value in aircraft, armour by armour class, infantry, artillery, base defences, garrisoned buildings and detectors. It also records stealth evidence: damage taken from an attacker the AI cannot see, and enemy objects seen to carry stealth.

Perception goes through one function. Today it is the AI's current rule (it sees everything except undetected stealth). If solar.io adopts the 2050 spotter rule (a review step-1 decision), only that function changes, and scouting (task R7) becomes needed.

### 3. Spending ledger, shared with economy steps 3 and 4

Spending today is first come, first served, which is why a lost harvester waits for full price (economy plan C2) and why Null Directive banks money behind its power gates (C3). The ledger holds money back for ordered claims before an army team may train:

1. replacing a lost harvester or supply centre (C2);
2. power ahead of what queued production will draw (C3);
3. a tech structure, superweapon or upgrade the AI is saving for (today's `savesFor`);
4. the army.

A claim is released when it is afforded or no longer wanted. The ledger is consulted only when the doctrine is on. Economy steps 3 and 4 are written as ledger rules that read the roster index (harvester price and load, power draw), so they hold for any faction.

### 4. Composition: team slots filled by role

Waves stay teams. A team line in the doctrine plan names a **role and a budget** instead of a template, for example "core, 2,400 credits" or "anti-air, 1,200 credits, while enemy aircraft are seen". When the team is built, the line is filled with the buildable template that scores best for that role against the current threat picture. The count is the budget divided by the unit's cost. This hooks in where team lines are already resolved (`Teams.lines`, `packages/sim/src/aiplayer/teams/index.ts:183`).

The score is computed from the rules: damage per second per credit against the enemy's mix, weighted by what the enemy can do back, and limited to what the AI can build now. Two things raw damage misses are counted, generically: a shot that changes no health does no damage (a designator's status shot), and an innate stealth the unit keeps while it fights (no firing or ability breaks it, no disguise an order starts) cannot be hit while the enemy fields no detector. A unit that dies when it fires (a suicide blast that reaches its own firer, from the weapon's `suicide` flag and blast radius) counts its one shot once, not per second, and only if it lives to fire. Roles:

- **core:** best value against the whole enemy mix;
- **counter:** best against the enemy's largest single class (armour, infantry, air);
- **anti-air:** can hit aircraft, while enemy aircraft value is above a threshold;
- **detector escort:** one detector per wave while there is stealth evidence;
- **siege:** outranges defences, while the enemy holds defences worth more than a threshold;
- **support:** healers and shield or field carriers, scaled to the wave.

The base defence is chosen the same way from the faction's defence structures: anti-air when the enemy has aircraft, a detector when stealth is in play, otherwise anti-ground.

The library supplies the generic team set (`tools/content/archetypes/defaults.json`, `ai`), not the faction files. Arithmetic follows the sim's determinism rules (`docs/components/dmath.md`): no transcendental functions, and iteration in sorted order.

### 5. Unit abilities

Every half second, spread across ticks, each owned unit with a ready ability checks for a target its mechanic wants, within reach. If one scores well enough, it gets the ordinary `specialPower` command, then goes back to its team's current order. One rule per mechanic, for example:

| Mechanic | Uses it when |
|---|---|
| capture building | an enemy or neutral structure is in reach and not defended |
| disable vehicle or building | a valuable enemy vehicle or defence is in the fight |
| steal cash | an enemy supply or headquarters structure is in reach |
| paint target | the unit's victim is a vehicle |
| timed or remote charge | an enemy structure is in reach (a remote charge is set off once the unit is clear) |
| area drop or bomb | enemy value packed inside the radius |
| jet pack | the existing rule (`skirmishFireJetPack`), moved under the doctrine |
| disguise | the unit is moving toward the enemy and is not fighting |
| hijack | an enemy vehicle with no escort is in reach |
| hunt with a button (saboteur) | an infiltration target is in reach |

Hacking from the headquarters (`skirmishFireHack`) and the Blackout (`skirmishFireBlackout`) move under the same registry, keyed on their mechanics, so every faction that can hack does.

### 6. Powers, upgrades and sciences from data

The hand-written `powers`, `upgrades` and `sciences` lists go away.

- **Powers** are fired by what their mechanic does. Damage at the enemy uses the existing worth search (`skirmishFireSpecialPowerAtMostCost`). Buffs and repairs use `skirmishFireSpecialPowerAtOwn`. Summons (drop pods, ambush, gunship) go to where the current wave fights. Recon goes where the AI took unseen damage, or ahead of a wave. Mines go across the enemy's approach. Battle-plan doctrines switch with the AI's posture.
- **Upgrades** are scored by the value of the AI's own objects they change, against their cost. For upgrades that exclude each other (roof add-ons), the one that best answers the threat wins. The ledger saves for the best one.
- **Sciences** are scored by what they unlock: a power by its use, a unit by the role demand it fills. Prerequisites are honoured, so purchase points are spent instead of following a fixed list.

### 7. Support duties: garrison, transports, detectors, healing

- **Garrison:** when the base is attacked, idle home-guard infantry enter the AI's own garrisonable structures nearest the attack. They leave when the structure falls below a health share. Neutral buildings are used when defending near them.
- **Transports:** a wave with infantry and a transport loads before it leaves (`teamLoadTransports` exists) and unloads short of the target. Healing transports take damaged infantry.
- **Detectors:** a detector rides with each wave while there is stealth evidence, and a static detector goes up at home if the faction has one.
- **Healers and aura carriers** follow the wave's centre instead of hunting.
- **Scouting,** only if the spotter rule is adopted: the cheapest fast unit or a recon power finds the enemy before the first wave.

### 8. Structures by role

The build order names roles, not slugs. `assignments.json` already gives each faction's structure roles (hq, power, infantry, vehicles, air, supply, tech). The AI's role list grows to cover superweapon, income structure (for example a crate pad), and defences. The structures a wanted unit needs are planned from its prerequisites in the rules. The base layout stays per faction, keyed by role. The faction file ends up holding only that layout and optional style weights (below).

### Difficulty and style

- **Difficulty:** every difficulty uses the full roster. Easy and Easiest react more slowly (a longer doctrine interval, a reaction delay before abilities and counters), set in `defaults.json`. The existing handicaps on the human are unchanged.
- **Style:** an optional per-faction block of weights (air-heavy, raid-heavy, turtle) that tilts the role scores. It defaults to neutral. Its values are step 4's call, and the AI does not need them to work.

### Zero Hour, determinism, saves and cost

- **Zero Hour:** doctrine code lives in new files. The shared files (`player.ts`, `teams/index.ts`, `economy.ts`) get one gated call each, active only when the plan has a doctrine block. Proof: the 185 Zero Hour scenarios with unchanged hashes, plus a test that no Zero Hour plan carries a doctrine block.
- **Determinism:** the doctrine draws only from `ctx.rng`, iterates in sorted order, and writes its state into the controller hash only when it is on. The harness's replay check covers it.
- **Saves:** new classes are registered with `persistClasses`, so a game saved mid-wave reloads into the same next tick.
- **Cost:** the doctrine runs on spread intervals. Budget: the AI controller's p95 per tick stays under 1.5 ms per AI on hoth in a long 2050 game, measured with the scenario runner's profiler (today 0.3 to 0.67 ms).
- **Feature switches:** the doctrine block lists its active features (`ledger`, `composition`, `abilities`, `powers`, `purchases`, `support`). Code merges with its feature off, so no 2050 hash moves. Features are switched on in two batches, each with one re-record. Tests and the harness can switch a single feature on.

## How it is measured

All gates use the 768-game set from the economy plan: generated maps, seeds 1 to 8, size S, sim seeds 1 to 6, both starts, Normal. That is 96 games per cross pairing and 48 per mirror, about 7 minutes at 10 jobs on hoth. Economy step 1 adds it as a harness option; until then:

```
npm run balance -- --pairings all --mapseeds 1,2,3,4,5,6,7,8 --mapsize S --simseeds 1,2,3,4,5,6 --jobs 10
```

For iteration, use 48 games per pairing (half the sim seeds).

The harness gains a **roster-use section** (task R2), counted from sim events: `specialPowerReady`, `specialPowerFired`, `contained`, `released`, `garrisoned`, `stealthRevealed`, `upgradeCompleted` and `sciencePurchased`, plus the roster index for capabilities. The gate per faction:

| Gate | Passes when |
|---|---|
| RU1 built | the "never built" list is empty except exempt mechanics, and in games over 15 minutes the median side fields at least half of its buildable units |
| RU2 abilities | each ability with a rule is used in at least 50% of sides that held the unit for 2 unit-minutes or more |
| RU3 answers | anti-air is fielded within 90 s of enemy aircraft worth 1,500 or more being alive for 60 s, in at least 90% of cases. A detector is fielded within 120 s of the first unseen damage, in at least 90% of cases where the faction has one |
| RU4 powers | each owned power is fired in at least 90% of sides where it was ready for 2 minutes, and the median use is at least half of what its reload allows |
| RU5 purchases | the median side ends with at most one unspent purchase point, and at least 90% of upgrades are bought while owning affected objects worth at least the upgrade's cost |
| RU6 garrison and transport | a garrisonable own structure is manned in at least 80% of base attacks where one stands. Infantry ride in at least 50% of waves that have both infantry and a transport |
| RU7 better than the old plan | the doctrine AI beats the same faction's hand-written plan in at least 60% of 96 games, with the Wilson lower bound above 50%. Run before R9 deletes the old plans |
| RU8 no harm | timeouts within the economy plan's rule, the determinism replay passes, the cost budget holds, and the 185 Zero Hour scenarios pass with their hashes |

Balance itself (the 65/35 pairing flag) is not this plan's pass condition. It is judged after these gates, in economy step 5. Balancing an AI that ignores half its roster measures the AI, not the factions (`docs/tools/balance.md`, "Known limits").

## Tasks

Each lands on its own from its own worktree, rebased on the latest main. Every task runs `npm test`, `npm run typecheck` and `npm run content -- check`. A task that touches `packages/sim` also runs the 185 Zero Hour scenarios (`AGENTS.md`, Commands), which need `nohup … & disown`.

| # | Task | Waits for | Risk | Done when |
|---|---|---|---|---|
| R1 | Roster index and coverage check, plus a `content` command that writes the AI coverage report to `docs/qa/2050-ai-roster.md`. Pure: no behaviour change. | nothing, start now | low | The report lists every 2050 buildable object, power, upgrade and science with its mechanic or "not used: reason". The check fails on an unknown mechanic. The synthetic test faction indexes correctly. No hash moves. |
| R2 | Harness roster-use section (RU1 to RU6), and an option that plays one side with the hand-written plan (for RU7). Baseline today's AI on the 768 set. | economy step 1 merged (it edits `packages/mapkit/cli/balance/record.ts`) | low | The report shows RU1 to RU6 per faction. The baseline is recorded in `docs/decisions.md`; most gates are expected to fail. |
| R3 | Doctrine skeleton: the plan block, the gated hooks in `player.ts`, `teams/index.ts` and `economy.ts`, the ledger, the hash, persistence and feature switches. All features off. | R1, and economy step 2 merged (it changes the harvester and dock code R3 sits next to) | **risky surface:** shared AI code, hashes, saves | No 2050 or Zero Hour hash moves with features off. Save and reload mid-game with features on matches. The 185 Zero Hour scenarios pass. |
| E3 | Economy step 3 (C2) as ledger rules: harvester replacement holds team spending, supply centres are re-planned, and the harvester count follows the harvester's price and load. | R3 | ordinary | The economy plan's step 3 done-when, with the feature on in the harness. |
| E4 | Economy step 4 (C3) as ledger rules: power is planned ahead of the queued draw for any faction whose units draw power, a second builder past a set point, and power structure count from projected draw. | E3 | ordinary | The economy plan's step 4 done-when. |
| B1 | Batch 1: switch on `ledger` in the compiled 2050 plans, re-record the 2050 scenarios and `npm run test-saves`. | E4 | ordinary | 768 set: the economy plan's steps 3 and 4 gates hold. Zero Hour hashes unchanged. |
| R4 | Threat picture, role lines and scoring, defence choice. | R3 | ordinary | With `composition` on: RU1 and RU3 pass. The synthetic faction builds its counter unit when the test enemy fields aircraft. |
| R5 | Ability registry: every mechanic the coverage check lists, the jet pack, hack and Blackout moved under it. | R3 (can run beside R4) | ordinary | With `abilities` on: RU2 passes, and the coverage check shows no ability mechanic without a rule or exemption. |
| R6 | Powers, upgrades and sciences from data. Remove the hand lists from the compiler input. | R3 (can run beside R4 and R5) | ordinary | With `powers` and `purchases` on: RU4 and RU5 pass. |
| R7 | Support duties: garrison, transports, detector escort, healers; scouting if the spotter rule is adopted. | R4 | ordinary | With `support` on: RU6 passes, and RU3's detector half passes. |
| B2 | Batch 2: switch on the remaining features, one re-record, full gate. | R4 to R7, B1 | ordinary | RU1 to RU8 pass on the 768 set. |
| R9 | Build orders by role: delete the slugs; only the layout by role and optional style weights remain. `content -- check` rejects a slug in AI files. | B2 (run RU7 first) | low | No AI file names a unit. The synthetic faction plays a full headless game to a result. |
| E5 | Economy step 5: re-measure on the 768 set and judge Fray (C4) with the AI now using its roster. Tune only after this. | B2 | ordinary | The economy plan's step 5. |

Rough size: R1 1 day; R2 1; R3 2; E3 and E4 2 together; R4 3; R5 3; R6 2; R7 2; batches and R9 2. About three weeks of coder time. R4, R5 and R6 can run in parallel in separate worktrees once R3 is merged, because they live in separate doctrine files.

**Testing scale.** R3 is the risky surface. Break the doctrine gate and watch a named Zero Hour scenario fail, and save and reload mid-game. The rest are ordinary: one real check per done-when, then the touched package's suite. User-visible behaviour (the AI garrisons, rides, uses abilities) gets one watched game in the VM browser at B2 (`docs/qa/vm-browser.md`), using a test save against an AI (`AGENTS.md`, `npm run test-saves`).

## Sequencing with the other workstreams

- **Core (economy steps 1 and 2):** R1 starts now and touches neither. R2 waits for step 1 (same recorder file). R3 waits for step 2 (same AI economy and dock area). Nothing here edits dock, harvester or locomotion code. E3 edits the AI's harvester ordering in `economy.ts` only after step 2 is merged.
- **Economy steps 3 to 5:** they are tasks E3, E4 and E5 above, built on the ledger instead of build-order edits. That way they hold for any faction after step 4.
- **Design (step 4):** this plan needs nothing from Design to start. R1's coverage report is the hand-off: each new mechanic Design adds appears as "no rule" until R5 or R6 covers it. The style weights are Design's to set. If step 4 lands before R9, the hand-written build orders need a slug update to keep compiling, and RU7's old-plan comparison runs on the updated files.
- **Hashes and test saves:** two re-records (B1, B2), not one per task. Whoever merges second re-records, as `WORKSTREAMS.md` says.
- **Ship and deploy:** core only. Ask in #Threat_Command when B2 should go live.

## Risks

- **Units pulled out of a wave for an ability stop fighting.** After an ability, a unit must rejoin its team's current order. Otherwise waves dissolve and RU2 passes while the win rate falls. RU7 catches this.
- **Scores that read well on paper and lose.** The analytic score ignores terrain and focus fire. Check it against the duels matrix once in R4, and if the two disagree, adjust the score, not the gate.
- **Exemptions that become descoping.** Only solar.io exempts a mechanic. The coverage report lists each exemption with who approved it.
- **The spotter decision changes perception.** Run the RU gate after solar.io decides, or run it twice.
- **Per-tick cost.** Ability scans over every unit can grow. Spread the scans and hold the budget in RU8.

## Decisions for solar.io

1. **Gate.** Adopt RU1 to RU8 on the 768-game set as review step 5's "AI uses its roster" gate. *Recommend yes.*
2. **Mechanics the AI skips until step 4 rules on them.** Decoy buildings, demo traps, the tunnel network and walls. The first three are on the originality audit's Zero Hour list and may be redesigned. Walls need placement work that is wasted if they change. *Recommend skipping these four, and teaching the AI everything else now.*
3. **Easy AI.** All difficulties use the full roster, and Easy and Easiest react more slowly. The alternative is a simpler AI on Easy. *Recommend the full roster: you play Easy, and variety is what you would see.*
4. **Faction style weights.** An optional, data-only lean per faction (air, raids, turtling), set by Design. *Recommend yes, neutral until step 4.*
5. **The hand-written build orders.** Delete them at R9 once RU7 passes, or keep them as a "classic AI" option. *Recommend delete: keeping them means keeping slugs that step 4 will break.*
