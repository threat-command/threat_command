# Track `hacking-roster`: B8 (simplify the hacking upgrades) and C6 (cut three)

Status: plan, ready to implement. Base `75a58491c`. solar.io's decisions of 2026-12-12 (`docs/plans/2050-go-forward.md` section 1):

- **B8**, "Simplify the upgrades": free Tap clearing, one Firewall control per faction. The headquarters hack (Uplink, the hack power, its 15 parked hackers) is left exactly as it is.
- **C6**, "Upgrade, cut three": cut the Sweeper, the Barricade and the Scrapyard from game data. The art, icons, voices and sounds stay on disk.

**Finding that shrinks C6:** the Barricade and the Scrapyard were already cut on main by the Fray integration (`461860e43`, pinned by `tools/content/tests/frayCuts.test.ts`). The Tank Trap took the wall job and gained the infantry pass (400 hp). The Chop Shop took Sell Scrap with the same numbers. Only the Sweeper is left.

## 1. Where the 2050 rules come from, and what to rebuild

Authored (edit these):

| Source | Holds |
|---|---|
| `docs/skins/2050/{argent,kiln,fray,null-directive}.json` | entries, costs, `at`, ability lines, upgrades `[name, where, description]` |
| `tools/content/assignments.json` | how each ability line, upgrade and power is encoded, `upgradePrices`, hidden entries, archetype per slug |
| `tools/content/archetypes/*.json`, `tuning.json` | component defaults (`components.json` `tap`, `hackPower`), per-entry numbers |
| `tools/content/ai/build-orders/<faction>.json` | AI build lists, upgrades, `notBuilt` reasons |
| `tools/content/build-rules.ts`, `build-abilities.ts`, `build-ai.ts` | the compiler |
| `content/help/u2050/*.md` (not `factions/`) | hand-written Field Manual pages (`hacking.md`, `cards.md`) |
| `tools/content/help-known-faults.json`, `tools/unit-guide/notes.json`, `tools/content/tests/fixtures/roster-baseline.json` | hand-kept lists that name entries |

Generated (never hand-edit; `npm run content -- check` fails on drift): `content/packs/u2050-rules/**` (rules, `ui/strings/en.json`, `unit-bindings.json`, `draft-report.json`, `DRAFT.md`), `content/rosters/u2050-skirmish.json`, `content/help/u2050/factions/*.md`, `docs/qa/2050-ai-roster.md`, `apps/game/src/ui/theme2050/iconIndex.json`, scenario hashes, test saves.

Regeneration, in order, from the merged tree (section 4, step 3):

| # | Command | Pinned by |
|---|---|---|
| 1 | `npm run content -- build`, then `npm run content -- check` | `content -- check`; `tools/content/tests/*` (frayCuts-style "named in no generated file", `helpChecks`, `helpFactions`, `buildAi`, `upgradePrices`) |
| 2 | `npx tsx scripts/make-2050-icon-index.ts` | `apps/game/tests/theme2050/icons.test.ts` |
| 3 | `npm run scenario -- packages/sim/scenarios/u2050 --packs content/packs --map-refs packages/mapkit/cli/mapRefs.ts --record` | `*.scenario.test.ts` under `tools/content/tests`, the scenario runner tests |
| 4 | `npm run test-saves`, then `npm run test-saves -- --check` | `apps/game/tests/save/testSaves.test.ts` (names a stale save by id) |
| 5 | Hand pins, repaired as `npm run test:full` names them: `tools/content/tests/fi7-k1.scenario.test.ts` (replay hash), `apps/game/tests/assistMediumHash.test.ts`, the seed lists in `packages/mapkit/tests/balance*.test.ts` and `techBuildings.test.ts` | those tests |
| 6 | `GEN_UNIT_GUIDE_OUT=<your copy>.html npm run unit-guide` | none (solar.io's copy) |
| 7 | `npm run balance -- --gate` (768 games, about 30 min at 12 jobs on hoth) | judged by the merge owner (go-forward section 4) |
| 8 | `npm run typecheck`, `npm run test:full` | everything |

No Zero Hour hash may move. Only 2050 content configures `tap`, so if a `packages/sim/scenarios/zh` or ZH-pinned hash changes, stop and find out why. The originality ratchet (`tools/content/tests/originality-ratchet.json`) is lowered in the same commit if a count drops.

## 2. B8: the hacking upgrades

### Today (per faction: 4 upgrades, 4 buttons; 16 in all)

| Faction | Uplink ($1,500, 30 s, HQ) | Firewall I ($700, 30 s, HQ) | Firewall II ($1,200, 30 s, HQ) | Tap clearing ($400, 20 s, at the hacker's factory) |
|---|---|---|---|---|
| Argent (Command Hub) | `Upgrade_MeshUplink` | `Upgrade_MeshFirewallI` | `Upgrade_MeshFirewallII` | `Upgrade_TraceSweep` (Muster Point, Cipher) |
| Kiln (Command Bunker) | `Upgrade_WireUplink` | `Upgrade_AirGapI` | `Upgrade_AirGapII` | `Upgrade_BackTrace` (Drill Yard, Splicer) |
| Fray (Hideout) | `Upgrade_StreetUplink` | `Upgrade_ScramblerI` | `Upgrade_ScramblerII` | `Upgrade_SweepScript` (Camp, Wire) |
| Null Directive (Core) | `Upgrade_HackUplink` | `Upgrade_FirewallI` | `Upgrade_FirewallII` | `Upgrade_PurgeProtocol` (Fabricator, Mite) |

All ids carry the `u2050.` prefix. Who reads them:

- **Uplink:** the hack power's `requiresUpgrade` and the `needUpgrade` button option. Unchanged by this track.
- **Firewalls:** the hack module's `firewallUpgrades: [I, II]` and `firewallPercentPerLevel: 25` (`packages/sim/src/hack/index.ts:74`; a level counts only once the earlier ones are held). AI: `firewallUpgrades` comes from `assignments.json` `<Hack>.with`. The build orders buy step I only against an enemy Core (`requiresEnemyAny`), and II is `notBuilt` in all four. UI: plain `playerUpgrade` buttons on the HQ bar.
- **Tap clearing:** the hacker's `tap` component `flushUpgrade`. Readers:
  - sim: `packages/sim/src/tap/index.ts` `flushScan`, and the validator `packages/packs/src/simComponents2050.ts:1352`, which refuses `''`;
  - AI: `packages/sim/src/aiplayer/doctrine/abilities.ts` `hackerOf` (it finds the hacker by a non-empty `flushUpgrade`) and `flush()` (it buys the upgrade and waits for it);
  - UI: `apps/game/src/sim/tapFacts.ts`, `protocol.ts` `TapFacts.flush`, `apps/game/src/app.ts:3649`, `packages/client/src/ui/tapModel.ts` (the "buy X at Y" wording);
  - help and guide: the generated "Upgraded by / Researches" lines and `tools/unit-guide/mechanics.ts:140`.

### Target

**Tap clearing is free.** Remove `flushUpgrade` from `TapConfig` entirely (schema, validator, `components.json` default, the four `with` blocks in `assignments.json`). Every hacker always flushes: in the open within `flushRange` of an own structure, or inside its own HQ bay, as today, with no upgrade check. Delete the four upgrades from the faction documents, `assignments.json` (entries and `upgradePrices`) and the `notBuilt` lists. The AI's `flush()` keeps its trigger (a known Tap, or an enemy hacker near the base) but no longer buys anything or waits on an upgrade. `hackerOf` finds the hacker by its `tap` component. The tap panel stops naming an upgrade and says to send a hacker. Each hacker's document entry gains one ability line ("Clears enemy Taps from your buildings it stands beside or inside"), mapped in `assignments.json` as covered by the `tap` component, so the Field Manual says it. Add one matching line to `content/help/u2050/hacking.md`.

**One Firewall control, two steps. No new sim mechanism.** Keep both upgrade ids per faction, their prices ($700 then $1,200) and the hack module's `firewallUpgrades` as they are. Change only the bar:

- The HQ's base command set holds step I only. Step II leaves the base set, which frees one HQ slot.
- `build-rules` also emits `u2050.Set_<HQ>_<StepII>`: the same bar with step II's command in step I's slot.
- The HQ gets an `upgrade.commandSet` component triggered by step I that swaps to that set.

This is the module the generals already use on 15 structures (`packages/sim/src/upgrades/index.ts`). It already fans out to existing objects when a player upgrade completes (`economy.addPlayerUpgrade`), and it follows a change of owner. Because step II is not in any command set until step I is owned, the sim refuses it before then (`canResearch`, then `notInCommandSet`). That is the prerequisite, for free. Mark it in `assignments.json` with one field on the step II upgrade (e.g. `"secondStepOf": "Mesh Firewall I"`). The coder picks the name. No HQ is swapped by a general today (checked in the built `objects.json`). If a later general or doctrine swaps an HQ bar, `build-rules` must compose the two swaps. Leave a build error for that case rather than a silent wrong bar.

Keep the faction names (Mesh Firewall, Air Gap, Scrambler, Firewall). Step II's description says it is the second step of the same button. Recheck `build-rules.ts:414` (the HQ's wide layout): with one slot fewer the HQ may fit the narrow bar. Either layout is fine, as long as every button keeps its tooltip.

Result: 16 hacking buttons become 8. 16 upgrades become 12 (4 Uplinks, 4 two-step Firewalls stored as 8 ids).

**Rejected:**
- A real levelled upgrade (one id bought twice). It needs a count in `PlayerState`, the hash writer, the save format, the AI economy and every reader of `cmd.upgrade`.
- Two buttons with a "requires Firewall I" gate. That is still two controls, which is not what solar.io picked.

### Done when (B8)

1. No 2050 build sells Trace Sweep, Back-trace, Sweep Script or Purge Protocol. The four ids appear in no generated file except art/icon indexes that list unused art.
2. In a 2050 skirmish, an enemy Tap in your building is cleared by any of your hackers sent beside it (or sitting in your HQ, for a Tap on the HQ), with no upgrade bought. One check per faction's hacker.
3. Each HQ shows one Firewall button. Buying it shows the same slot offering step II at $1,200. After step II it reads as researched. Step II cannot be bought first, by click or by a sent command. Hacks against you are 25% then 50% shorter (the existing firewall scenarios, re-recorded).
4. A Fray Hideout packed and unpacked after step I still shows step II. A captured HQ shows its new owner's step.
5. The AI still clears Taps (`packages/sim/tests/aiplayer/flush.test.ts`, `ndFlush.test.ts`) and the Null Directive still buys Firewall I against an enemy Core.
6. Field Manual: no page names a removed upgrade. `hacking.md` says hackers clear Taps and that the firewall is one button with two steps. `npm run content -- check` is clean.
7. Break the protection: give a hacker's `tap` a flush range of 0 in a test and watch the flush scenario fail. Remove the `upgrade.commandSet` swap and watch the step II check fail.

Tests and scenarios B8 must rewrite:
- `tools/content/tests/{taps.scenario,hack.scenario,abilities,aiAbilities,buildAi,upgradePrices}.test.ts`;
- `packages/sim/tests/aiplayer/{flush,ndFlush,tapMissionsSave}.test.ts`;
- `apps/game/tests/taps/hostTaps.test.ts`, `packages/client/tests/ui/tapModel.test.ts`;
- scenarios `packages/sim/scenarios/u2050/taps/{flush,flush-from-hq-bay,null-directive-power-flush}.json` and `hack/{firewall-purchase,firewall-1,firewall-2,firewall-2-alone,hq-purchases,null-directive-firewall}.json` (`firewall-2-alone` either grants II directly or goes);
- spec text: `docs/components/tap.md` and `hack-power.md`. Add a `docs/decisions.md` entry.

Risk tier: **ordinary**, with two surfaces that need the real check rather than a unit test:
- the tap flush scan (sim determinism, every 2050 hash);
- the HQ bar swap (sim acceptance and the bar).

## 3. C6: the Sweeper (the Barricade and the Scrapyard are done)

| Item | Faction | Job it had | Who has the job now | State |
|---|---|---|---|---|
| Sweeper | Argent infantry, $250 | Decontaminate toxin/radiation fields; never had a working ability (no 2050 weapon left a field when it was hidden) | Nobody needs to. The only field today is Kiln Firestorm's burning ground (8 s, 16 s with Lasting fire), too short to be worth clearing | hidden (`buildable: no`), still in the document and the rules |
| Barricade | Fray wall, $50 | wall segment | Tank Trap: 400 hp, stops every ground vehicle, infantry walk through | cut on main (`frayCuts.test.ts`) |
| Scrapyard | Fray income, $2,250 | Sell Scrap toggle | Chop Shop: the same toggle, same numbers (10 scrap/s above 300, 0.3 money each) | cut on main (`frayCuts.test.ts`, `fray6c12.scenario.test.ts`) |

Call: no new upgrade for a Sweeper successor, because it had no working job to hand over. The Tank Trap and the Chop Shop already got their upgrades in the Fray pass. This track adds nothing to them.

Sweeper removal, every place it is named:

- **Remove from authored data:**
  - `docs/skins/2050/argent.json` (the entry at about line 85);
  - `tools/content/assignments.json` (its hidden reason at line 23, its archetype at line 214);
  - `tools/content/help-known-faults.json` (the `leftOut` row);
  - `tools/unit-guide/notes.json` (line 14);
  - `tools/content/tests/fixtures/roster-baseline.json` (line 115);
  - `tools/content/footprints.json` (its entry; it cannot be refreshed without EA data, so edit by hand, as for the Barricade);
  - the comment in `tools/content/lib/guard.ts`.
- **Tests that use it:**
  - Pick another hidden or out-of-roster example in `nullDirectiveBasics.test.ts` (HIDDEN list, the "Sweeper is not buildable" case), `generals.test.ts:213`, `buildAi.test.ts:304` and `guardButtons.test.ts:91`.
  - `helpChecks.test.ts:59-63` becomes `['fray/snare-post-free']`.
  - `helpFactions.test.ts:88` heading count: 37 becomes 36.
- **Unit tests and scenarios that use it as a target dummy:** these take another infantry and are re-recorded.
  - `packages/sim/tests/combat/vesper.test.ts`;
  - `packages/sim/scenarios/u2050/units/kiln/{vesper-yank,vesper-grapple}.json`, `units/fray/skitter-hop.json`, `generals/fray-wreck-cover.json`.
  - The target must not be stealthed while still (not the Cipher, Splicer, Wire or Mite), or the Vesper cannot target it. An Argent Warden, or a Fray Tinker of an enemy player, fits.
- **Kept on disk, as the Barricade precedent did:**
  - art and icons under `docs/skins/2050/argent/`;
  - `tools/content/art-index.json` (the release's art index);
  - `content/packs/u2050-audio` events;
  - `docs/skins/2050/{sfx,sfx-slots}.json`, `voice/argent.json`;
  - `release/provenance.json`;
  - `unit-bindings.json`, which reports the art as unused.
- **Not involved:** no AI build order, challenge (`apps/game/src/ui/theme2050/challenges/`), test-save spec or hand-written help page names any of the three. Checked by grep.

### Done when (C6)

1. No rules, strings, roster, Field Manual or AI file names `u2050.Sweeper` or `Cmd_TrainSweeper`. A test in the `frayCuts.test.ts` style pins this, with the art-binding exception.
2. The Vesper, Skitter and wreck-cover checks pass on their new targets with the same behaviour asserted.
3. `npm run content -- check` is clean, and `content -- roster-map` stays at or under the ratchet.

Risk tier: **trivial to ordinary** (data removal plus target swaps in tests). One coder, a short QA pass.

## 4. How the work splits

Two coder tracks in parallel, each in its own worktree off `75a58491c`. Then one regeneration by the merge owner.

| Step | Owns | Touches |
|---|---|---|
| 1. `hb8` (B8) | tap and hack: sim, packs schema, AI flush, tap UI, HQ bar swap in `build-rules`, hacking upgrades in the four documents, `hacking.md`, the B8 tests and scenarios | see section 2 |
| 2. `hc6` (C6) | the Sweeper: Argent document entry, hidden lists, fixtures, the C6 tests and dummy-target scenarios | see section 3 |
| 3. Merge owner, once both are in | the regeneration table of section 1, in order, from the merged tree | generated files only, plus pins |

Files both tracks touch. The hunks are different, so a text merge is expected to be clean:
- `tools/content/assignments.json`: B8 at the four factions' tap `with`, upgrade and price rows; C6 at lines 23 and 214.
- `docs/skins/2050/argent.json`: B8 at the upgrades (about 651-670) and the Cipher; C6 at the Sweeper entry (about 85).
- `tools/content/tests/buildAi.test.ts`: B8 at the firewall/flush expectations; C6 at line 304.

Every generated file is touched by both. Each track may rebuild in its branch to run its own tests. At merge, take main's copy of each generated file and rebuild it (step 3), never hand-merge (go-forward section 4). Same for scenario `hashes` blocks and test saves.

Each track's hand-over: `npm run content -- check`, the tests of the packages it touched, then `npm run test:full` once on the commit it hands over. The balance gate runs once, at step 3, because only B8 moves AI behaviour (no flush purchase) and C6 moves none.

Estimate: B8 is 1 to 1.5 agent-days, C6 a couple of hours, step 3 about half a day including the gate.

## 5. Decisions

Calls made here, noted for solar.io rather than asked:
- The firewall keeps two ids and its prices ($700 + $1,200), behind one button.
- The faction names stay.
- Removed upgrade ids get no save migration. Any rules change already makes old saves and replays refuse to load ("This build plays the saved game differently"), so the 13 test saves are regenerated and players' own older saves stop loading, as after every rules merge. A saved mod (`gen.modstate/0`) naming a removed id should be reported by the mod app, not crash it; the coder checks one such case.
- No successor upgrade for the Sweeper (section 3).

One question for solar.io, not blocking: free Tap clearing makes every Tap easier to remove, against the AI and against you. Taps were "the part that plays well" (card B8). If the gate shows Tap-heavy play (the Null Directive's Mite Taps) losing too much, is a small offset wanted, such as a longer flush scan or a shorter `flushRange`? Default: ship as is, judge on the gate.
