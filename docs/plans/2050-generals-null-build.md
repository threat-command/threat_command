# 2050 generals: building the Null Directive (Swarm, Colossus, Grid, Null Directive Standard)

Status: build plan for track `generals-null` (base `track/generals-null` 15f4a013e: main's Null Directive pass plus Kiln's K0, K1 and K4 machinery). The product design is approved and does not change: `docs/plans/2050-generals-kiln-fray-null.md` (Null Directive section, shared conventions, "What the build needs", art row). The machinery is Argent's, as `docs/plans/2050-generals-build.md` describes and main ships it, plus what Kiln already added (`playerFactorNamed`, `playerEffects.quantity`, card `label`, the per-faction `KNOWN_FACTORS` lines, `upgrade.speed`, a producer's `trainFactor`). This page says what the Null Directive adds, where each new number is read, and how the work splits. It follows the Kiln plan (`docs/plans/2050-generals-kiln-build.md` on `track/generals-kiln`) and how Kiln built K12, K13 and K15.

**Recommendation:** ready to implement. Groups 1 and 2 can start now. Three slices (N4, N8, N9) carry a default for an open question (end of page); they are built on the default and changed by data if solar.io answers otherwise. The Null Directive needs fewer slices than Kiln (13 against 17): it has no heat or fire machinery, its power cards already exist, and most of its cards are data.

## 1. Findings

### 1.1 What already exists

- **Lean Draw and Overclock exist.** Both are `power.nullCard` (`packages/sim/src/upkeep/cards.ts`), effects `leanDraw` and `overclock`, run by `Economy.startPowerCard` (`player/economy.ts:281`) on `PlayerState.powerCards`. Their rows are `tools/content/assignments.json:648-649` (hosted on the Core, science `Lean Draw` / `Overclock`); the computer presses them in `aiplayer/doctrine/nullCards.ts`. Today they are bought as promotion items (the document's `promotions`, `docs/skins/2050/null-directive.json`, "Level 1/Level 2"). "Reactor Overclock" is a power card whose `power` is `Overclock`; its key already differs from Argent's trait `Overclock`, so it needs no `label`.
- **Stalker Firmware exists, as a promotion row**: `assignments.json:651` `promotions: { "Stalker Firmware": { "use": "startsVeteran", "on": ["stalker", "ripper"] } }`. It becomes trait cards with `startVeterancy` (section 1.5). No other Null Directive card exists.
- **Per-player batch size exists** (K4): `playerQuantity` (`production/production.ts:38`, read at `:108`) serves Swarm's Stalker 2 and Ripper 2 at every producer, the Batch included. The toolchain already compiles a `quantity` on an entry the general does not add into `playerEffects.quantity` (K1).
- **A producer's own build-time factor exists** (K4): `ProductionConfig.trainFactor` (`production.ts:32`, read at `:242`). Batch Lines' "prints 25% faster" is the Batch naming `batch.print` (Kiln's `crawlerFactory` ability archetype is the precedent for writing it into data).
- **A mobile factory exists**: the `fieldFactory` ability (`archetypes/abilities.json:20`, production plus a rear `exit.queue`), and an entry's document `at` naming a unit makes it a producer (`build-rules.ts:429`, the Forge Crawler's "Assembly Plant, Forge Crawler"). The Batch is the same with `"at": "Fabricator, Batch"` on the Stalker and the Ripper.
- **An untargetable-and-undamageable rule exists**: the Comet's `dropCover` (`combat/dropCover.ts`), with seams in `WeaponSet.chooseFor` (`combat/weaponSet.ts:310`) and `Body.attemptDamage` (`combat/body.ts:244`). Final Notice uses the same two seams.
- **An own-object power target exists**: `needTargetOwnObject:<ids>` (FI-7 K2, Conscription; `client/src/ui/powerModel.ts:30`). Final Notice targets `u2050.Decree` with it.
- **A weapon that feeds the grid exists**: the Auger's `drillFeed` (`upkeep/drillFeed.ts`) wraps the weapons component's `fire` and holds a supply while it shoots structures. The Lien is the same seam, with the Tap's charge rule added (section 1.6).
- **A per-type unit limit exists**: `maxSimultaneousOfType` from the archetype (`build-rules.ts:290`). The Decree's "at most two" is its archetype's `maxSimultaneousOfType: 2`; its document line is `covered` (the ability reader only knows "Limit one per player", and is not changed).
- **What does not exist:** any reader for the six Null factors, Rapid Print Surge, Final Notice, Foreclosure, the Lien's drain, and the Batch, Decree and Lien themselves.

### 1.2 Conflicts with Argent's and Kiln's machinery (each has a decided fix)

| conflict | where | fix (slice) |
|---|---|---|
| Power is integer bookkeeping. Each living unit adds its whole `draw` to `energyConsumption` once (`PowerUpkeep.start`, `upkeep/index.ts:54`, through `Economy.upkeep`, `economy.ts:274`) and takes the same number back when it dies. A factor applied per unit (`round(draw × 0.5)`) gives a Ripper (draw 1) either 1 (no saving) or 0 (free); a fractional per-unit draw would not add and subtract back exactly. And a card bought mid-match (Zero Draw) must change draws that are already counted | `upkeep/index.ts`, `player/economy.ts` | N1 keeps a **per-player draw ledger**: the raw unit draws summed by size class (small, large, other), and the draw it last put into the demand. The effective unit draw is `Math.round(small × f_all × f_small + large × f_all × f_large + other × f_all)` (float32 products). A unit joining or leaving, and a player upgrade that names one of the factors, changes the demand by the difference, with one brown-out re-evaluation. The ledger exists only for a player who owns an upgrade naming `upkeep`, `upkeep.small` or `upkeep.large`; everyone else runs today's path |
| `power.output` meets the same problem on the supply side, and Grid Lease takes a Reactor's output off the grid by its template number (`leaseProduction`, `economy.ts:278`) | `economy.ts` `adjust` (:200), `addPowerBonus` (:270), `leaseProduction` (:278) | N1: a plant ledger in the same record (raw plant output, applied output). A leased Reactor leaves the raw sum, so the whole scaled output goes with it |
| Lean Draw halves "the units' draw" from a sum it seeds by scanning objects (`unitDrawOf`, `economy.ts:285`) and then keeps by the `unit` flag of each change | `economy.ts`, `upkeep/index.ts:112` | N1: while the ledger exists, the unit changes it passes on are the scaled ones, and `unitDrawOf` returns the ledger's applied draw. Lean Draw then halves the scaled draw |
| `startVeterancy` traits sit on one ladder only (`build-cards.ts:152`). Stalker Firmware is on all four Null ladders and Field Command on three. Argent already owns the keys `Field Command` and `Long Optics`, and a trait belongs to one faction | `cards` table | Data only, with K1's `label`: keys `Stalker Firmware` (Standard), `Swarm Stalker Firmware`, `Colossus Stalker Firmware`, `Grid Stalker Firmware` (label "Stalker Firmware"); `Null Field Command`, `Swarm Field Command`, `Grid Field Command` (label "Field Command"); `Null Long Optics` (label "Long Optics", one key on three ladders: it is not a `startVeterancy` trait) |
| Lean Draw and Overclock are promotion items. A card may grant only a power whose row says `byCard: true`, and a faction with ladders may keep no promotion rows (`build-cards.ts:77,110`) | `assignments.json:648-651`, `null-directive.json` `promotions` | N9: both power rows gain `byCard: true`; the document's and the assignments' `promotions` go to `{}` |
| "Small" and "large" units are not a thing in the data | toolchain, `powerUpkeep` | N0: a Null `largeFrame` list in `assignments.json` (Mandate, Writ; N5 adds the Decree) becomes the object kind `largeFrame` (`build-rules.ts:254`, next to `machine`). Small is kind `infantry`. Selectors and the ledger read the kinds (section 1.3, open question 1) |
| The Lien's "range" must reach Long Lien (+30% range), which is a `weaponBonus` trait | Lien | N2/N7: the drain is driven by a weapon (zero damage, structures only), so attack orders, auto-acquire, the AI and the range bonus all work as for any gun |

### 1.3 The Null factors: where each is read, and what its number means

"Named" means `playerFactorNamed`: `undefined` when no owned upgrade names the factor. In that case nothing changes and no float operation runs, so Standard Null Directive and every other world hash as before. Size classes: **small** = kind `infantry` (the eight Null infantry-class machines: Mite, Stalker, Ripper, Packet, Audit, Spindle, Phalanx, Auger); **large** = kind `largeFrame` (Mandate, Writ, Decree); **other** = the rest (Assembler, Tote, Herald, Batch, Lien). Open question 1.

| factor | used by | reader site | meaning in code |
|---|---|---|---|
| `upkeep` | Efficient Cores 0.85, Zero Draw ×0.75 | N1 ledger in `player/economy.ts`, fed by `PowerUpkeep.start/stop` (`upkeep/index.ts:54-67`, now passing the size class) | every **unit's** positive base draw × value. Not structures (Sentinel, Veto), not the Herald's supply (a negative draw), not the Overdraw and High-Draw surcharges (`poweredWeaponMode.ts:35`, a flat cost), not Tap charges: the same set Lean Draw halves (assumption A1) |
| `upkeep.small` | Swarm 0.5 | same | the small class's draw × value, on top of `upkeep`. Swarm's pair of Stalkers draws 2, as one Stalker does today |
| `upkeep.large` | Colossus 0.67, Titan Cores ×0.5 | same | the large class's draw × value. A Colossus Writ draws 6 × 0.67 = 4.02, about 4 |
| `power.output` | Deep Reactors 1.2 | N1 plant ledger: `adjust` for `energy.production > 0` (`economy.ts:200`), `addPowerBonus` (:270), `leaseProduction` (:278) | the output of the player's power-producing structures (Reactors and the Core's 4) × value. Not the Herald, not Tap takes, not the Auger's feed. Overclock still doubles the whole supply, so the two multiply (assumption A2) |
| `tap.take` | Grid 1.5, Tap Mastery ×1.33 | `Tap.wantedPower` (`tap/index.ts:292-295`), and the Lien (N2) | a power Tap in a plant takes `floor(output × min(100, percent × value) / 100)`: Grid's Mite takes 75% of a Reactor, with Tap Mastery all of it. The idle draw from a non-plant building is `floor(idleDraw × value)`. The Tap reconciles every `FLUSH_SCAN_TICKS`, so a card bought mid-match applies within half a second |
| `blackout.duration` | Grid 1.5 | `hack/blackout.ts:54` (`length`) | the Blackout's `seconds` × value: the shipped 10 s becomes 15 s, the design's "+5 s" (assumption A3). The economy sabotage, the object disables and the `blackoutStarted` duration all follow `length` |
| `batch.print` | Batch Lines 0.75 | `production.ts:242`, the Batch's `trainFactor` (exists) | the time of each unit the Batch prints × value |

`KNOWN_FACTORS` (`lib/generals.ts:29`, the null-directive line) gains a factor in the slice that adds its reader, never earlier. None of the seven is a presence factor: 0 stays refused.

**Cost, health and weapon tilts** need no new reader. In `generals.json` "small units" is `{ "kinds": ["infantry"] }`, "large units" is `{ "kinds": ["largeFrame"] }`, "all units" is `{ "kinds": ["infantry", "vehicle"] }`, and the Writ is `{ "objects": ["writ"] }`. Grid's −10% health is the second negative `upgrade.maxHealth` after Firestorm's. "N% faster" is a build time of −N% (Argent's Rapid Assembly and Kiln's Forward Forges read it the same way).

### 1.4 Mode units move in, and the mode picker goes

- **Herald to Grid.** `production.herald.requiresUpgrade: Mode Aggressive` (`assignments.json:569`) goes; Grid's `adds: [{ "slug": "herald", "from": "start" }]` replaces it. The document's `support` entry says "from": "Grid" and the ability text "(Aggressive mode)" becomes "(Grid)" (`archetypes/abilities.json:28` `heraldField` kind text too). The AI team `Heralds` (`ai/build-orders/null-directive.json:54`, `requiresUpgrade: Mode Aggressive`) moves into the Grid overlay.
- **Linked Sentinels to Grid.** The `Mode Defensive` upgrade row (`assignments.json:643`, `armorLattice` on Sentinel and Veto) becomes Grid's `grants.upgrade` (`{ "on": ["sentinel", "veto"], "effects": [{ "use": "armorLattice" }] }`). The share itself is the `lattice` component, whose default `requiresUpgrade` is `u2050.Upgrade_ModeDefensive` (`archetypes/components.json:278`): the Null Sentinel and Veto ability rows set it to `u2050.Upgrade_GeneralGrid` with `with` (Kiln's scorch precedent). The default stays for anyone else.
- **Mode picker.** No code. When `content/games/2050.json` `setup.generals` holds Null entries (written by the toolchain), a Null slot takes a General (Standard, Swarm, Colossus, Grid; AI slots also Random, never Standard) and no mode (`apps/game/src/ui/theme2050/setupModel.ts`). A stored Null mode decodes as Standard.
- **Five ranks.** The Null Directive states its own `ranks` in `assignments.json` (Argent's table as the first value: 0 / 80 / 260 / 580 / 1200, one point at each of ranks 2 to 5; N12 tunes it as K16 did for Kiln). Its ladders come from `generals.json`, Standard included.
- **What it means for the mode tests.** Once Kiln (K12) and the Null Directive both take generals, **only Fray keeps modes.** Every mode test that loops over "the factions with modes" becomes a Fray-only test, and every test that used the Null Directive as the second mode faction (Kiln's K12 moved several Kiln cases onto it: `challenges.test.ts`, `slotGeneral.test.ts`, `lobbySettings.test.ts`, `contentSet.test.ts`, `setupModeScreen.test.ts`) moves those cases to Fray. The Null mode scenarios move to `generals/` and key on Grid's upgrade: `modes/null-directive-lattice.json` → `generals/grid-linked-sentinels.json`, `null-directive-modes.json` → `grid.json` (Herald plus lattice), `null-directive-herald-prerequisite.json` → `grid-herald-prerequisite.json` (Standard cannot build the Herald). The sim tests that read the real pack's lattice gate (`tools/content/tests/lattice.scenario.test.ts`, `nullDirectiveAi.test.ts`'s Herald team) re-key the same way; sim unit tests that build their own packs (`packages/sim/tests/combat/lattice.test.ts`, `vetoLattice.test.ts`) need no change. `generals/sim-other-factions-untouched.json` drops its Null match (the Null Directive is no longer "other"). The mode machinery itself (`modeView.ts`, `modeLookRules.ts`, the top-level `modes` in `assignments.json`) stays for Fray. **Merge rule:** merge the latest `track/generals-kiln` (or main, once Kiln lands) into `track/generals-null` before N8 starts, so these tests are rewritten once, against "Fray is the only mode faction". If Fray's generals land first, its track owns the removal of the mode machinery and the Null track only drops its own cases.

### 1.5 Cards

Every Null card in the design, and what it is:

| card | kind | build |
|---|---|---|
| Batch, Decree, Lien | unit | the general's `from: card` add |
| Lean Draw | power | exists; row gains `byCard` |
| Reactor Overclock | power | `power: "Overclock"` (exists); row gains `byCard` |
| Rapid Print Surge, Final Notice, Foreclosure | power | new (section 1.6) |
| Stalker Firmware (×4 keys) | trait | `startVeterancy` veteran on `objects: [stalker, ripper]` (replaces the promotion row) |
| Field Command (×3 keys) | trait | `startVeterancy` veteran on `kinds: [infantry, vehicle]` |
| Mass Print | trait | `buildTime` small −25 |
| Hardened Frames | trait | `health` small +15 |
| Batch Lines | trait | `health` `objects: [batch]` +30; `factors` `batch.print` 0.75 |
| Null Long Optics ("Long Optics") | trait | `weaponBonus` range +10 on `canAttack` |
| Packet Volley | trait | `weaponBonus` range +20 on `packet` (its rocket; the 220 point-defence radius is the ability's own and does not grow) |
| Zero Draw | trait | `factors` `upkeep` 0.75 |
| Heavy Frames | trait | `health` `objects: [mandate, writ, decree]` +15 |
| Siege Optics | trait | `weaponBonus` range +20 on `writ` |
| Deep Reactors | trait | `factors` `power.output` 1.2 |
| Escort Protocol | trait | `health` `phalanx` +20 |
| Titan Cores | trait | `factors` `upkeep.large` 0.5 |
| Heavy Rounds | trait | `weaponBonus` damage +20 on `largeFrame` |
| Tap Mastery | trait | `factors` `tap.take` 1.33 (Grid and Standard share the key) |
| Herald Plating | trait | `health` `herald` +25 |
| Long Lien | trait | `weaponBonus` range +30 on `lien` |
| Sentinel Reach | trait | `weaponBonus` range +20 on `sentinel` (a defence: Argent's Fortress Grid is the precedent) |
| Efficient Cores | trait | `factors` `upkeep` 0.85 |
| Hardened Chassis | trait | `health` `kinds: [infantry, vehicle]` +10 |
| Rapid Print | trait | `buildTime` `kinds: [infantry, vehicle]` −20 |
| Overclocked Weapons | trait | `weaponBonus` rateOfFire +15 on `canAttack` |

No trait needs a price change, so nothing waits on Kiln's K7 (paid-price refunds).

### 1.6 Capstones and the Lien

| item | build | state |
|---|---|---|
| **Rapid Print Surge** (Fabricators and Batches print four times as fast for 20 s; cooldown 4 min) | `power.nullCard` gains effect `printSurge` (no target, on the Core, `byCard`). A production config flag `printSurge` marks the Fabricator (set next to its `buildRate`, `build-rules.ts:337`, from `tuning.json`) and the Batch (its ability archetype). While the owner's timer runs, a marked producer's front **unit** entry gains 4 frames a tick instead of 1 (`production.ts:235`), so the entry speeds up from now and does not jump; a Tap's slow still skips the tick. Upgrades are not sped up | `PlayerState.printSurgeUntil` (hash tag `0x70`, written only while present), cleared in the economy step beside `standFastUntil` (`economy.ts:251`). A launch while it runs keeps the later end |
| **Final Notice** (one Decree is untargetable and walks through anything for 15 s; cooldown 5 min) | `power.finalNotice` on the Core, `needTargetOwnObject:u2050.Decree`. A `finalNotice` marker component on the Decree holds the end tick. While it runs: `WeaponSet.chooseFor` refuses it as a target and `Body.attemptDamage` drops weapon and field damage to it (the `dropCover` seams, `weaponSet.ts:310`, `body.ts:244`, extended to "or the object's notice runs"; healing and unresistable damage pass), and it has status `noCollisions` so units neither block it nor are blocked by it. Buildings, walls and cliffs still stand in its way (open question 2) | on the Decree's marker: `until`, saved, written to the object's hash only while running. No player tag |
| **Foreclosure** (for 30 s every unpowered enemy building takes damage; cooldown 5 min) | `power.nullCard` effect `foreclosure`. While the owner's timer runs, once a second (when `(until − tick) % 30 === 0`) every finished enemy structure that is **unpowered** takes `percentPerSecond` of its max health, ignoring armour (assumption A4). Unpowered = disabled `underpowered` (its owner's brown-out took it offline: any deficit for a one-tier faction, tier 3 for the Null Directive) or its owner's power is sabotaged now (a Blackout or a power hack). Open question 3 | `PlayerState.foreclosureUntil` (tag `0x71`), the sweep in the economy step |
| **Lien drain** | new `lienDrain` component (`upkeep/lienDrain.ts`), the `drillFeed` seam: each shot of the Lien's drain weapon at an enemy structure holds a drain of `floor(drain × tap.take)` (first value `drain` 3) for `seconds` after it. The drain is demand on the structure's owner and supply to the Lien's owner, moved with `Economy.upkeep` exactly as the Tap's `reconcilePower` does (`tap/index.ts:306-316`); a new target moves the hold; death, capture and the end release it. Against an owner whose grid makes nothing (Fray), nothing is taken and nothing is fed (assumption A5) | on the component: held amount, the player it was taken from, end tick; written only while holding |

Ledger record: `PlayerState.nullGrid` (tag `0x72`): the raw unit draws by class, the raw plant output, and the applied draw and output, written only while present (section 1.2).

**Hash tags:** the Null track takes player tags **`0x70`, `0x71`, `0x72`** in `core/world.ts`. Kiln holds `0x65` and `0x66`; `0x67` to `0x6f` are left for the Fray track (its plan is not written yet; tell it). `0x61` and `0x62` are free in the player section but used in the config section below it, so they are avoided.

### 1.7 Computer player

- **How a general's plan is chosen** is unchanged (`aiplayer/index.ts:22-23`, `build-ai.ts` `resolveGeneral`): `ai/build-orders/null-directive.json` gains `generals.swarm|colossus|grid` overlays on the Standard order. Coverage requires each to name its added units and buy its ladder, or say why not.
- **Standard.** The `Heralds` team leaves the base order (the Herald is Grid's). `sciences` (today `[["LeanDraw","Overclock"],["StalkerFirmware","Overclock"]]`) become sets of four `Card_Standard_R<n>_<Card>` wrappers.
- **Swarm = Swarm.** No Mandate or Auger teams. Bigger Stalker/Ripper waves (they come in pairs), the Batch team (`requiresScience`, bought first at rank 2 in every set) joining the waves, so units are printed at the front; a short `mass` value and early fallback so waves leave often. Rapid Print Surge pass.
- **Colossus = Turtle.** No Ripper or Spindle teams (Stalkers and Phalanxes take their places). More Reactors and Sentinels before the first push; Writ and Decree teams (Decree bought first at rank 2). "Sits on its Reactors until two giants are ready, then walks them in together" needs one new overlay field, `mass.needs: { slugs, atLeast }`: the toolchain makes an object list of the slugs and adds `hasObjectCount(list) ≥ atLeast` to every launch condition group (`build-ai.ts:421`, fallback included). Colossus: `{ slugs: [decree, writ], atLeast: 2 }`. No sim change.
- **Grid = Economist.** The Herald team (from the base order), extra Reactors early, Grid Lease and Hack Uplink sooner, the Hackers (Mite Taps) team sooner, Liens (bought first at rank 2) going with the waves, Blackout sooner; no Auger or Phalanx teams. Foreclosure pass follows its own Blackout.
- **Doctrine.** The Null plan runs `abilities` and `powers` (`null-directive.json` `doctrine`); a general inherits them. New passes (the `standFast.ts`, `strikeCorridor.ts`, Kiln `unbroken.ts` precedent), each with a row in `doctrine/mechanics.ts` and `passes.ts`: `rapidPrintSurge.ts` (press when two or more marked producers have unit entries queued and a wave is forming, not at brown-out tier 2 or worse), `finalNotice.ts` (on a Decree in a fight under half health, or entering the reach of two or more enemy defences, then order it at the enemy base), `foreclosure.ts` (when three or more enemy buildings are unpowered now, or within 2 s after the side's own Blackout), `lien.ts` (a Lien with the army or idle attacks the enemy structure in reach with the most power output, away from defences). `nullCards.ts` must leave the two new `power.nullCard` effects alone. Mechanics rows: `lienDrain` (engine), `finalNotice` (marker), `printSurge` (production flag).

### 1.8 New units and stand-in art

Null troop sizes are solar.io-approved; no existing Null `grow` changes. Stand-ins borrow the nearest Null model through `tools/content/art-scale.json` (`artOf`, `grow`, `tint`).

| unit | build (first values) | stand-in |
|---|---|---|
| Batch | Null vehicle (other class), unarmed; `batchFactory` ability archetype (`fieldFactory` + `trainFactor: "batch.print"` + `printSurge`); Stalker and Ripper `at` "Fabricator, Batch"; hp 900, cost 1400, draw 3; hidden until Swarm's card | `artOf` the Herald (four-legged walker with a drum), `grow` about 2.3, `tint`. Unarmed: no muzzle |
| Decree | Null vehicle, `largeFrame`; archetype `vehicle.machineColossus` (from `machineWalker`) with `maxSimultaneousOfType: 2`, `legsSiege` or slower; one heavy gun against everything (first value range 300) plus the Writ's shell role kept to the Writ; hp about 2.5× the Writ, cost 3200, draw 10; `finalNotice` marker; hidden until Colossus's card | `artOf` the Writ, `grow` about 2.8 (a third larger than the Writ's 2.1), `tint`. Collision radius about 1.2× the Writ's, not scaled with the model, so it still fits the gaps a Writ fits (risk 3) |
| Lien | Null vehicle (other class); drain weapon (zero damage, structures only, range 250); `lienDrain`; hp 450, cost 900, draw 2; hidden until Grid's card | `artOf` the Mandate (two-legged walker), `grow` about 1.5, `tint` |

**Muzzle rule:** every armed 2050 model needs a muzzle point, and a test fails without one (`AGENTS.md`, `npm run content -- muzzles`). The Decree and the Lien take theirs through `tools/content/muzzle-overrides.json` (a `derive` from the Writ and the Mandate, or a hand-placed point at the drain arm); N5 and N7 run `content -- muzzle-report`.

## 2. Slices

Each slice is about two hours of coder time, lands on `track/generals-null` on its own, and runs its package's tests. Generated files (`content/packs/u2050-rules/*`, `skirmishAi.json`, `content/games/2050.json` `setup.generals`) are rebuilt after each merge into the track, never hand-merged. Risk: **R** = shared with Zero Hour, saves or legality; **O** = ordinary. Each R slice gets its own tester in the coder's worktree. O slices are tested once per group, after the group merges.

| id | slice | owns | depends on | done when (observable) | risk |
|---|---|---|---|---|---|
| N0 | Contracts, tags, size kind | `contracts.ts` (`PlayerState.printSurgeUntil`, `foreclosureUntil`, `nullGrid`; `Economy.upkeep` size argument), `simComponents2050.ts` (nullCard effects `printSurge`/`foreclosure` and `percentPerSecond`; configs for `finalNotice`, `power.finalNotice`, `lienDrain`; production `printSurge`), `validateRules.ts`, `core/world.ts` (tags 0x70 to 0x72), `build-rules.ts` + Null `largeFrame` list in `assignments.json` | none | a pack with each new field validates and one with a bad value is refused; the rules show kind `largeFrame` on the Mandate and Writ and on nothing else; Zero Hour scenario hashes unchanged | R |
| N1 | Upkeep and output factors | `upkeep/index.ts` (size class, `unitDrawOf`), `player/economy.ts` (ledger, activation in `addPlayerUpgrade`, `adjust`/`addPowerBonus`/`leaseProduction`, Lean Draw seed), `KNOWN_FACTORS` + `upkeep`, `upkeep.small`, `upkeep.large`, `power.output` | N0 | scenarios: under `upkeep.small` 0.5, ten Rippers draw 5 and two Stalkers 2; under `upkeep.large` 0.67 a Writ draws 4; buying Zero Draw mid-match lowers the counted demand at once and one brown-out tier change at most is emitted; Lean Draw on top halves the scaled draw; under `power.output` 1.2 three Reactors' 18 becomes 22 (21.6 rounded) and leasing one takes its scaled share; a death and a capture return the demand exactly; save and reload mid-match give the same hash; Null upkeep scenarios without factors keep their hashes | R |
| N2 | Tap, Blackout and the Lien drain | `tap/index.ts` (`wantedPower`), `hack/blackout.ts` (`length`), new `upkeep/lienDrain.ts`, `parts/u2050.ts` registration, `KNOWN_FACTORS` + `tap.take`, `blackout.duration` | N0 | scenarios: a Mite Tap in a Reactor (output 6) takes 3 today, 4 under `tap.take` 1.5 and 6 at 2.0; its idle draw in a non-plant building is 3 under 1.5; a Blackout under 1.5 lasts 15 s and ends on tick T+450; a test Lien shooting an enemy Reactor moves 4 power (3 × 1.5) from its owner to the Lien's for as long as it fires and gives it back after `seconds`, on death and on capture; against a Fray building it moves nothing; save mid-drain reloads to the same hash | R |
| N3 | Rapid Print Surge (sim) | `production/production.ts` (`:235` frames, flag), `upkeep/cards.ts` (`printSurge` effect), `economy.ts` step (timer end, one hunk), `parts/u2050.ts` | N0 | scenario: during the surge a Fabricator unit finishes in a quarter of its time and an entry started before it does not jump; an upgrade at the same Fabricator is not sped up; a producer without the flag is unchanged; the record is gone at 20 s; save mid-surge reloads to the same hash; Zero Hour production scenarios unchanged | R |
| N4 | Final Notice and Foreclosure (sim) | new `combat/finalNotice.ts`, the `weaponSet.ts:310` and `body.ts:244` hooks (a generalised "covered" check beside `dropCovered`), `upkeep/cards.ts` (`foreclosure`), `economy.ts` step (sweep, timer end), registration | N0, N3 (same files, serial merge) | scenarios: a noticed test Decree is never chosen as a target and takes no splash, walks through a line of units, and is an ordinary target on tick `until`; un-noticed, it is hit; during Foreclosure an enemy Reactor offline from a deficit loses `percentPerSecond` of its health each second and a powered one loses none; a Blackout victim's buildings take it; save mid-power reloads to the same hash | R |
| N5 | Decree | Decree entry in `docs/skins/2050/null-directive.json`, Null rows in `assignments.json` (+ `largeFrame`), `archetypes/vehicles.json`/`weapons.json`, `art-scale.json`, `muzzle-overrides.json` | none (N0 adds the list it joins; serial with N6, N7) | made visible in a scenario: it walks, fires, a third cannot be queued while two live; muzzle report lists it; hidden from the bar without the card science | O |
| N6 | Batch | as N5, plus `archetypes/abilities.json` `batchFactory`, `tuning.json` Fabricator `printSurge`, Stalker/Ripper `at` | N3, N5 (same files, serial) | scenario: a Batch walking forward prints Stalkers and Rippers at its rear; under `batch.print` 0.75 they come in three quarters of the time; under Rapid Print Surge four times as fast | O |
| N7 | Lien | as N5, drain weapon and `lienDrain` row | N2, N6 (same files, serial) | scenario: ordered at an enemy Reactor it stops at 250, drains and the enemy's demand rises; with Long Lien's +30% it starts from 325; it never damages; muzzle report lists it | O |
| N8 | The three generals | `generals.json` Null `generals` entries (adds with `waitsFor` until N6/N7 land, removes, grants, tilt), Null mode rows and `ranks` in `assignments.json`, Lattice `requiresUpgrade` on the Sentinel/Veto rows, `null-directive.json`/`.md` doc lines, mode tests and scenarios moved (section 1.4), `content/help/u2050/ranks.md`, `modes.md`, `factions/null-directive.md` | N1, N2, N5; merge Kiln K12 first (section 1.4) | a scenario per general: Swarm cannot build the Mandate or Auger, an order of Stalkers gives two, its Stalker draws 1 and a Writ costs 15% more; Colossus cannot build the Ripper or Spindle, its Writ costs 15% less, large units have 15% more health and small ones cost 20% more; Grid builds the Herald, its Sentinels share damage, its Taps take 75% and its Blackout lasts 15 s, its units have 10% less health. Standard Null builds no Herald and its Sentinels do not share; in the lobby a Null slot shows General, not Mode; the Null Directive has five ranks | O |
| N9 | Cards and ladders | `generals.json` Null `cards` and four `ladders`; `byCard` on Lean Draw and Overclock; capstone power rows (Rapid Print Surge, Final Notice, Foreclosure) and `archetypes/abilities.json` entries; document and assignments `promotions` to `{}`; `helpGenerals.test.ts` per faction | N8, N3, N4, N5 to N7 (merges after N7) | every Null ladder has three cards at ranks 2 to 5 in the rules; one scenario per ladder buys a power, a unit and a trait card and sees each work (Zero Draw lowers demand, Deep Reactors raises supply, Field Command units start Veteran); the four Stalker Firmware keys print "Stalker Firmware"; the Field Manual's Null page lists the generals and ladders | O |
| N10 | Capstone and Lien AI | new `doctrine/rapidPrintSurge.ts`, `finalNotice.ts`, `foreclosure.ts`, `lien.ts`; rows in `doctrine/mechanics.ts` and `passes.ts`; `nullCards.ts` effect filter | N2, N3, N4 | unit tests on a doctrine world: each pass presses in its situation and not on cooldown alone or outside it; the Lien rule picks the highest-output structure in reach and skips one under two defences; Lean Draw and Overclock rules are unchanged | O |
| N11 | The computer plays them | `ai/build-orders/null-directive.json` (`generals` overlays, Standard `sciences`, Heralds out of the base), `build-ai.ts` (`mass.needs`), `notBuilt`/`notBought` reasons | N9, N10 | `npm run content -- check` passes coverage; `npm run balance -- --generals null-directive:swarm --seeds 2` (and colossus, grid, standard) shows added units built, removed ones never, cards bought, and the style visible: Swarm's Batch at the front by its first rank 2 wave; Colossus's first push leaves with two giants together; Grid's Liens drain and Foreclosure follows its Blackout | O |
| N12 | Tune and gate (merge owner, kamino) | tilt and card numbers, Null rank thresholds | all | each Null general 40 to 60% against Argent, Kiln and Fray in the gate set; Null ranks at about 3, 7, 12 and 18 minutes; test saves regenerated; `npm run test:full` green on the hand-over commit | O |

### Parallel groups (at most three at once)

| group | slices | why these together |
|---|---|---|
| 1 | N0, N5 | contracts and the size kind; the Decree is data in disjoint files (N0 adds `largeFrame` with Mandate and Writ, N5 adds the Decree to it after N0 merges) |
| 2 | N1, N2, N3 | disjoint readers: upkeep and economy power, Tap/Blackout/Lien, production. N3's economy hunk is the step's timer end only; merge N1 first |
| 3 | N4, N6, N8 | combat seams, the Batch's data, the generals. N6 and N8 both edit the Null block of `assignments.json` and the document, in different hunks (Batch entry against mode rows and `ranks`) |
| 4 | N7, N9, N10 | the Lien's data, the cards (drafted now, merged after N7), the doctrine passes in new files |
| 5 | N11, then N12 | |

Unit slices N5 to N7 share the faction document, archetypes, `art-scale.json` and `muzzle-overrides.json`, so they run one at a time across groups 1, 3 and 4.

## 3. What moves hashes and saves

| change | 2050 | Zero Hour |
|---|---|---|
| any rules change (new units, upgrades, cards, five Null ranks, the `largeFrame` kind) | content hash: **all 13 test saves** in `content/test-saves` refuse until regenerated | none: its packs are untouched |
| sim source changes (N0 to N4) | `simVersion`: saves replay from the start | same; world hashes do not move, because every new field and hook is absent or `undefined` in its packs (no `playerEffects`, no `printSurge`, no `finalNotice`, no Null powers). Proof: the Zero Hour scenario suite plus each R slice's own check |
| Null Standard loses the Herald and the lattice, gains five ranks and ladders; Null AI slots draw a random general | every 2050 world and scenario hash with a Null player in a match that reaches a rank or used a mode: the Null match of `generals/sim-other-factions-untouched`, the moved mode scenarios, `nullDirectiveAi`/`nullWritAi` matches, `null-directive-2p.json`, `s-2p-12`/`s-4p-22` if they hold a Null side, Null balance baselines | none |
| Null power code gains hooks | Null scenarios with no factor **should keep** their hashes (`upkeep/*` once re-keyed, `taps/null-directive-power*.json`, `power/blackout-*.json`, `powers/null-directive/*`); a moved one is a bug unless ranks or the mode removal explain it | none |

The test saves are regenerated once by the merge owner from the merged tree (`npm run test-saves`, then `-- --check`). The Null save's slot names no general, so it plays Standard (`scripts/testSaves/specs.ts:12`). Slices re-record only what their own tests need and say so in the commit.

## 4. Shared files (other live tracks)

The Kiln and Fray files (their faction documents, build orders, faction-specific sim and doctrine) are untouched. These shared seams get small, additive, data-gated hunks:

- `tools/content/generals.json`: Null entries in one block per array (generals, cards, ladders).
- `tools/content/lib/generals.ts`: the `// null-directive` line of `KNOWN_FACTORS` only.
- `packages/sim/src/contracts.ts`, `packages/packs/src/simComponents2050.ts`, `validateRules.ts`, `core/world.ts` (tags 0x70 to 0x72), `player/economy.ts` (ledger hunks; step: two timer ends and the Foreclosure sweep), `parts/u2050.ts` registration.
- Sim files Zero Hour shares: `combat/body.ts:244` and `combat/weaponSet.ts:310` (one "covered" check each), `production/production.ts:235` (frames step). Each does nothing unless 2050 data turns it on.
- `tools/content/build-rules.ts` (the `largeFrame` kind beside `machine`; the Fabricator `printSurge` flag beside `buildRate`), `build-ai.ts` (`mass.needs`, plus `GENERAL_KEYS` if it needs listing), `archetypes/abilities.json`, `components.json` (no default changes), `archetypes/*.json`, `art-scale.json`, `muzzle-overrides.json`.
- `aiplayer/doctrine/mechanics.ts` and `passes.ts` (registries).
- Mode tests and `content/help/u2050/ranks.md`, `modes.md` (section 1.4); `tools/content/tests/helpGenerals.test.ts` (per faction, as Kiln left it).

## 5. Risks

- **Ledger drift (N1, the riskiest slice).** The ledger must stay equal to what it put into the demand across join, death, capture, Override (the owner's faction stops running upkeep: `stop()` releases), Lean Draw seeding, Overclock and a save in the middle of each. N1's tester checks "demand equals the sum of the parts" after each of these, and a save/load hash at each.
- **Paired printing doubles object counts.** Swarm fields twice the Stalkers and Rippers. If the balance harness's run time on a Swarm pairing rises by more than 10%, report it before tuning; the AI's team sizes must count units, not orders.
- **Decree size.** A building-scale model with a footprint to match would not pass the gaps a Writ uses and would stall the pathfinder's group moves. Keep its collision radius near the Writ's and let only the model be large; check that it crosses each shipped map type in N5.
- **Final Notice and Foreclosure stack with Blackout.** Grid can black out a base for 15 s and then Foreclose it. That is the design's intent ("then switches yours off"); N12 watches it against the 40 to 60% band.
- **Negative health tilt.** Grid's units −10%: N8 checks current health scales down and never reaches 0.
- **Merge order with Kiln's mode tests** (section 1.4): rewriting them twice is the likely waste.

## 6. Open questions for solar.io (product)

1. **What "small" and "large" units are.** The design names them but does not list them. **Default:** small = the Null infantry-class machines (Mite, Stalker, Ripper, Packet, Audit, Spindle, Phalanx, Auger); large = Mandate, Writ, Decree (Heavy Frames' own list); the Assembler, Tote, Herald, Batch and Lien are neither. The alternative, small = Stalker and Ripper only, would make Swarm's small-unit cards and Colossus's +20% small-unit cost much narrower.
2. **Final Notice "walks through anything".** **Default:** through units (it neither blocks nor is blocked by them) while untargetable and untouched by weapons; buildings, walls and cliffs still stand in its way. Walking through buildings needs a pathfinder change in code Zero Hour shares, plus a rule for a Decree whose 15 s end inside a building; it can be added as its own slice.
3. **Foreclosure: what "unpowered" means and how hard it hits.** The design gives no number. **Default:** a building is unpowered while it is offline for want of power (a brown-out that switched it off) or while its owner's power is cut (Blackout, power hack); it loses 2% of its max health a second, so 60% over the full 30 s, and it can die of it. Fray, with no grid, is hit only under a Blackout.

Assumptions (built as stated unless solar.io says otherwise):

- **A1.** `upkeep` factors apply to units' base draw only: not the Sentinel's and Veto's draw, not the Overdraw/High-Draw surcharges, not Tap charges (the set Lean Draw already halves).
- **A2.** `power.output` scales power-producing structures (Reactors, the Core), not the Herald, Taps or the Auger's feed.
- **A3.** Grid's "Blackout +5 s" is `blackout.duration` 1.5 (10 s to 15 s). Retuning the Blackout's base length later changes the bonus with it.
- **A4.** Foreclosure damage ignores armour: a fixed share of max health, the same for every faction's buildings.
- **A5.** A Lien feeds only what it drains: against a player whose grid makes no power, it does nothing.

## 7. Art still needed (for the art track; stand-ins ship until it lands)

| item | notes |
|---|---|
| **Batch** model | walking fabricator with a print bay at the rear; an exit point for printed units; unarmed |
| **Decree** model | super-heavy walker, visibly larger than the Writ, building-scale; muzzle points for its gun |
| **Lien** model | walker with a drain arm and a cable to its target; muzzle (beam origin) at the arm's tip |
| FX | Rapid Print Surge glow on Fabricators and Batches; Final Notice phasing on the Decree; Foreclosure sparks on enemy buildings; the Lien's drain beam and cable |
| Card icons | 22 Null trait card names (`tools/skin-art/card-icons.json`: Stalker Firmware, Mass Print, Hardened Frames, Batch Lines, Long Optics, Packet Volley, Zero Draw, Field Command, Heavy Frames, Siege Optics, Deep Reactors, Escort Protocol, Titan Cores, Heavy Rounds, Tap Mastery, Herald Plating, Long Lien, Sentinel Reach, Efficient Cores, Hardened Chassis, Rapid Print, Overclocked Weapons; Long Optics and Field Command may reuse Argent's icons); 3 capstone power icons (Rapid Print Surge, Final Notice, Foreclosure); Lean Draw and Reactor Overclock keep their existing power icons |
