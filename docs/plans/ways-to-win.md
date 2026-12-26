# Ways to win: Surrender, Decapitation, Domination (D5, build plan)

Status: design for the `victory` track, written against `track/win` at `904dc1ba2`. Product decision: `docs/plans/2050-go-forward.md` D5 and Phase 3 "done when". This note says how to build it. Profile and history (D10) are paused: nothing here touches profile or history code.

**Recommendation.** Ready to build, in three parallel tracks after one small contracts commit (A0). Every win rule goes through the one existing defeat path (`victory/index.ts` `killPlayer`), so the client, the AI and the save code keep seeing what they see today when a player falls. A setup that leaves the mode at Annihilation and never surrenders must hash exactly as today, so **no existing scenario hash, test save or replay moves**. Track A has to prove that before it adds new scenarios.

## 1. The rules as built

| Rule | Definition | Constant |
|---|---|---|
| **Surrender** | A `surrender` command (section 2) from player P marks P as surrendered. In the same tick's victory step (6b), P is treated as holding nothing, so P falls through the existing path: `playerDefeated`, the whole map revealed, containers emptied, everything P owns killed, money set to 0. The existing single-alliance check then settles the result. In 1v1 the opponent wins. In FFA the others play on. In teams, allies play on and the team loses when its last member falls. A surrender from player 0, from a player already defeated, or after game over does nothing. | none |
| **Decapitation** | Chosen in the lobby. A participant is out on the first step it holds no **headquarters**: a live object of P's (not `dying` or `destroyed`) whose template has kind `commandCenter`, or a Fray Caravan whose `packedAs()` (`combat/pack.ts`) template has it. A Caravan packed from a Hideout counts; one packed from a Cache does not. An HQ under construction counts, as `hasAnyBuildings` does. Every HQ is a `mpCountForVictory` structure, so Annihilation still applies: holding an HQ implies holding a counting object. | `VICTORY_RULES.decapitation = 'anyHq'` |
| **Domination** | Chosen in the lobby. Each step, take every live objective (`objectiveHolders`). If at least one exists, and every one is held by a standing player, and all of those holders are allies of the lowest-index holder (the **holder**), that side is holding. The hold keeps its start tick while every step finds a holding side allied to the previous holder, so objectives changing hands inside the alliance do not reset it. Anything else breaks the hold: an unheld objective, an enemy holder, or no objectives at all. When `tick - since >= holdTicks`, the holder's side wins. Every standing player outside the side is defeated (cause `domination`) through the same path, then `gameOver` is emitted. Annihilation still applies throughout. | `VICTORY_RULES.dominationHoldSeconds = 180` |
| No objectives | Domination with no objectives on the map never starts a hold, so the game plays as Annihilation. The lobby does not offer it either (section 4). | none |
| No rush | The domination clock does not run while the no-rush window is open (`tick < world.noRushTicks`): nobody can win by holding while nobody may fight. This also covers "Start in progress" with a quiet opening, whose no-rush window runs to the handover. | none |

**solar.io's pending card.** Both of the first two switches are a constant flip in `packages/sim/src/victory/rules.ts`:

- `decapitation: 'startingHq'`: only the HQ a player first held counts. A rebuilt or second HQ does not. Build and test both branches now. `startingHq` needs one id per player, which follows Fray pack and unpack through a `followReplaced(from, to)` call from `replaceObject` (only when it `announce`s). In 2050 every HQ has `maxSimultaneousOfType: 1`, so the two rules differ only when a second HQ exists.
- `dominationHoldSeconds: 300`.

The score race is a different rule and is not designed here. It would be a third `VictoryMode`.

Tests pass a `VictoryRules` to `createVictoryService(world, rules = VICTORY_RULES)`, so both branches and short holds are testable without editing the constant. The rules are sim constants, not config, so they are not hashed. A flip changes `simVersion`, which already refuses older replays and checkpoints.

**Game-over cause.** `gameOver.cause` is the cause of the defeats that ended the game in that step. If several causes end it in the same step, precedence is `domination > surrender > decapitation > annihilation`.

## 2. Pinned interface (commit A0, merged before B and C start)

A0 is types, constants and empty stubs only. It does not change behaviour or any hash, and it takes about an hour. B and C build against these exact names.

**Sim** (`packages/sim/src/contracts.ts`; constants in new `packages/sim/src/victory/rules.ts`; all exported from `packages/sim/src/index.ts`):

```ts
export type VictoryMode = 'annihilation' | 'decapitation' | 'domination';
export type VictoryCause = 'annihilation' | 'surrender' | 'decapitation' | 'domination';
export interface DominationView {
  /** Lowest-index holder of the holding side. */ readonly holder: PlayerIndex;
  /** Standing players allied to `holder`, holder included, ascending. */ readonly side: readonly PlayerIndex[];
  readonly since: number;   // tick the hold began
  readonly endsAt: number;  // tick it wins on: since + holdTicks
}
export interface VictoryRules { readonly decapitation: 'anyHq' | 'startingHq'; readonly dominationHoldSeconds: number }
export const VICTORY_RULES: VictoryRules;            // { decapitation: 'anyHq', dominationHoldSeconds: 180 }
export const VICTORY_MODES: readonly VictoryMode[];   // ['annihilation', 'decapitation', 'domination']

// Command union:      | { type: 'surrender'; player: PlayerIndex }       (and added to ObjectCommand's Exclude list)
// SimConfig:          victoryMode?: VictoryMode      // absent = 'annihilation'; no hash byte unless set and not annihilation
// World, ReadonlyWorldView: readonly victoryMode: VictoryMode
// VictoryService (optional, so stand-in services still compile):
//   surrender?(player: PlayerIndex): void;
//   domination?(): DominationView | null;
//   followReplaced?(from: ObjectId, to: ObjectId): void;
// ReadonlyWorldView.victory: Pick<VictoryService, 'isDefeated' | 'winners' | 'domination'>
// SimEvent: playerDefeated gains cause?: VictoryCause; gameOver gains cause?: VictoryCause
//           (omitted means 'annihilation', so every existing event and test is unchanged)
```

**Scenario format** (`packages/packs/src/simScenario.ts`, under `gen.scenario/5` and `/6`, as `setRetaliation` was added): a top-level `victoryMode?: VictoryMode`; the command `{ tick, player, type: 'surrender' }` (no objects); and the `victory` check gains `cause?: VictoryCause`.

**Game app** (`apps/game/src/sim/protocol.ts`, `sim/rulesSkirmish.ts`, `app.ts`, `ui/theme2050/setupModel.ts`):

```ts
SkirmishSetup.victoryMode?: VictoryMode          // never written as 'annihilation'
RulesSkirmishChoices.victoryMode?: VictoryMode   // rulesSkirmishOf passes it through, omitted for annihilation
RulesSkirmishSetup.victoryMode?: VictoryMode     // App.beginRulesSkirmishOn option
Setup2050.victory?: VictoryMode                  // absent = annihilation; saved under the stored key `victory`
UiState.domination?: DominationView              // present only while a hold runs
FromSim gameOver: cause?: VictoryCause           // over:true → the game's cause; over:false → the local player's defeat cause
ReplayFinish.cause?: VictoryCause
// escapeModel.ts: EscapeScreen += 'confirmSurrender'; EscapeAction += 'surrender'; EscapeEffect += 'surrender'
// timersModel.ts: dominationLeft(tick: number, view: DominationView | null | undefined, local: PlayerIndex)
//                   : { text: string; remaining: number; ours: boolean } | null
// scoreModel.ts:  headline(outcome: Outcome, tick: number, cause?: VictoryCause)
```

**Help lookup** (Track C): the help's `rules(kind, id)` gains the synthetic kind `victory`, entry `rules`, with `{ dominationHoldMinutes, dominationHoldSeconds, decapitation }` read from `VICTORY_RULES`. A topic then writes `{{rules:victory/rules/dominationHoldMinutes}}`.

## 3. Track A: sim, command, AI (Ordinary; the hash and persist work is the risky surface)

| File | Change |
|---|---|
| `victory/rules.ts` (new) | `VICTORY_RULES`, `VICTORY_MODES`, `isHeadquarters(world, o)`, and the domination side as a pure function over holders, relationship and standing |
| `victory/index.ts` | Mode-aware `has[]`: annihilation is unchanged; decapitation is `isHeadquarters` per `rules.decapitation`; surrendered players get `has = false`. The domination hold runs after `has[]` and before the single-alliance check, and a win marks the non-side players to fall this step. Causes go onto the events. Add `surrender`, `domination` and `followReplaced`. |
| `victory/surrender.ts` (new) | `registerSurrender(world)`: the handler calls `services.victory.surrender?.(c.player)`. Registered in `core/world.ts` beside `registerRetaliation`. |
| `core/world.ts` | Validate `config.victoryMode`; `world.victoryMode`; config hash: `h.u8(0x65); h.u8(code)` only when the mode is set and not annihilation (0x65 is the next unused tag) |
| `core/readonlyView.ts` | Add `victoryMode` and `victory.domination` |
| `upgrades/replaceObject.ts` | With `announce`, call `world.services.victory.followReplaced?.(from, to)` |
| `scenario/run.ts`, `scenario/record.ts`, `scenario/expect.ts`; `packages/packs/src/simScenario.ts` | Pass `victoryMode` through; record it in `startSettingsOf`; convert `surrender` both ways; add the `cause` check |
| `aiplayer/doctrine/objectives.ts`, `aiplayer/enemy.ts` | AI, below |
| `docs/components/victory.md`, `docs/components/skirmish-ai.md`, `docs/decisions.md` | Rules W7 to W10 (surrender, decapitation, domination, no-rush gate); the AI rows; a decision entry for this design |

**State, persist and hash.** Every new field goes in the service's `st` record, which `withState` already saves, never in a closure `let`. Every field also goes in `writeHash`, appended after today's bytes behind a tag and written only when not at its default:

| Field | Hashed when |
|---|---|
| `surrendered: boolean[]` | any is set: tag, then u32 mask |
| `domHolder: PlayerIndex` (0 = none), `domSince: number` | `victoryMode === 'domination'` |
| `startHq: ObjectId[]` (0 = none) | decapitation with `startingHq` |

The mode lives in config: it is hashed through world config and rebuilt from the setup on load. A world with no mode and no surrender therefore writes exactly today's bytes.

**AI** (`packages/sim/src/aiplayer`). The AI never surrenders: no code path issues the command.

| Case | Minimal (this track) | Nice (later) |
|---|---|---|
| An ally or enemy surrenders | Prove it with tests first. A fallen player's objects are dead, so `EnemyTracker.fit` and `acquire` already drop that player within 5 s. Change code only if a test fails; the likely spot is the `current()` fallback, which can name a defeated human and should skip `w.victory.isDefeated`. | none |
| Domination | Gated on `w.victoryMode === 'domination'`, so no existing hash moves. (1) `ObjectivePass.takeable` takes **every** enemy-held objective, not only guns. Today the AI never retakes an enemy factory or solar tower, so it would lose by standing still. (2) While `w.victory.domination()` shows an enemy side holding, rank enemy-held objectives first and let missions draw capturers from busy teams too. | Send the next attack wave at the nearest enemy-held objective. Guard the objectives it holds. Raise `VALUE` for missions. |
| Decapitation | Nothing: the HQ stands in the base the AI already defends. | Waves pick the enemy HQ as their structure target. A higher Hideout escape threshold. |

## 4. Track B: game app UI (Ordinary; designer for the look)

| Surface | Files | What |
|---|---|---|
| Sim plumbing | `sim/protocol.ts`, `sim/rulesSkirmish.ts`, `sim/simHost.ts` | `createSim({ victoryMode })` from `SkirmishSetup`. Post `gameOver.cause` from the events. Put `UiState.domination` from `world.services.victory.domination?.()` into `uiState()`; it is posted only when it changes. Add `ReplayFinish.cause` in `captureFinish`. |
| Lobby | `ui/theme2050/setupModel.ts`, `screens/setup.ts`, `mapPreview.ts`, `shell.ts`, `app.ts` | Add a **Victory** row of three choices beside Superweapons, each option with a `title`. Add `objectiveCountOf(map, palette)` beside `suppliesOf`, counting placements whose template is in `palette.objectives`. Domination is disabled, with a tooltip saying the map has no objectives to hold, while the held map has none or is not loaded yet. `victoryModeOf(setup, objectives)` falls back to annihilation, so a remembered Domination on such a map starts as Annihilation. Store the choice in `Stored`, decode it (an absent or unknown value is annihilation), and add it to `describeSetup` when it is not annihilation. The shell passes `victoryMode` to `beginRulesSkirmishOn`. Saves, replays, "Start at" and "Play again" all go through `Setup2050`, so they carry the choice without further work. |
| Test saves | `scripts/testSaves/specs.ts`, `lib.ts` | Optional `victory` on `TestSaveSpec`. Add one new save, `domination-2v2-mid`, for QA of the HUD and Surrender, and generate only that one. The existing ten must pass `npm run test-saves -- --check` unchanged. |
| Surrender | `ui/theme2050/escapeModel.ts`, `screens/escape.ts`, `app.ts` | Put a **Surrender** item between Restart and Exit. Title: "Give up this match: your units and buildings are destroyed and you are out. Allies play on." Show it only in a live 2050 skirmish while the person is a participant who has not been defeated and the game is not over (never in replay playback). It asks first: "Surrender?" / "Your units and buildings will be destroyed and you will be out of this match. Your allies play on.", with **Surrender** and **Back**, each with a `title`. The `surrender` effect sends `{ type: 'surrender', player: LOCAL }` and resumes. Add the confirm state to `tests/theme2050/tooltips.test.ts`. The Zero Hour `.wnd` menu stays as it is (AGENTS.md). |
| Domination HUD | `packages/client/src/ui/timersModel.ts`, `ui/powerUi.ts`, `app.ts` | Next to the no-rush line: "Your side holds every objective: 2:41" or "Enemy holds every objective: 2:41", from `dominationLeft` (the "m:ss" of `noRushLeft`). It is friend- or foe-toned. One toast when a hold starts and one when it breaks ("The hold is broken"). The data comes from `UiState`, so it is right after a load. |
| Game over | `ui/theme2050/scoreModel.ts`, `screens/score.ts`, `app.ts` `onGameOver` | `headline(outcome, tick, cause)`; table below. With no cause (Zero Hour, older paths) the text is exactly today's. |

| Cause | Victory sub-line | Defeat sub-line |
|---|---|---|
| annihilation | Every enemy base is destroyed | Your last base building fell |
| surrender | The enemy surrendered | You surrendered |
| decapitation | Every enemy headquarters is destroyed | Your headquarters was destroyed |
| domination | You held every objective for m:ss | The enemy held every objective for m:ss |

Each line is followed by " · Game time m:ss". The hold time is read from `VICTORY_RULES`. The designer may reword these.

## 5. Track C: manual (trivial to ordinary)

- New `content/help/u2050/victory.md`, "Ways to win", `order` right after Basics (renumber the later pages if the order must be a whole number). It covers the three modes, that Annihilation always applies, what counts as a headquarters (a Fray Caravan packed from the Hideout does; one from a Cache does not), the domination hold and that it waits for No rush, and how to surrender (Esc menu). Numbers are tokens only (helpModel rule): `{{rules:victory/rules/dominationHoldMinutes}}`.
- `basics.md`: the first paragraph says Annihilation is the default and links `help:victory`. `structures.md`: one line on Domination.
- `apps/game/src/help/helpBook.ts`: wrap `rulesLookup` with the `victory` kind (section 2). The existing content test fails on an unresolved token, so it guards the page.
- **The website** (`../threat_command-site`) builds from this help text with its own rules lookup. It needs the same `victory` kind, or the token is unresolved there. That is a one-line change in that repo; tell the site owner.

Rejected alternative: putting the constants in the rules' `gameData`. That would make them moddable and give the website the token for free, but it means changes to the packs schema, the content build and the sim content compile for two numbers. Revisit if solar.io wants the hold time to be moddable.

## 6. Hashes, saves and replays

- **Must not move:** every `packages/sim/scenarios/**` hash, the ten `content/test-saves`, and the replay fixtures under `apps/game/tests/replay`. Before writing any new scenario, Track A runs the u2050 scenario files that already have a `victory` check (`units/fray/fray-*-victory`, `units/null-directive/nd-*`) and the victory, persist and replay tests, and shows them unchanged.
- **May move, only if the AI's surrender guard is needed:** multi-player AI matches after the first defeat tick: `scenarios/u2050/s-4p-22.json`, the "AI matches" group of `tests/slow-tests.txt`, and test saves with three or more players. If one moves, show the hashes match up to the first `playerDefeated`, then re-record with that reason in the commit.
- **Replays (D9 is built):** a replay is the command log (`ReplayTape.log`, `source` player or ai) plus the setup. `surrender` is an ordinary player command in that log, and `victoryMode` rides in `ReplayFinish.setup.skirmish`. So the same setup and command stream give the same hash. A replay is captured at `gameOver`. A 1v1 surrender is captured at once. In FFA or teams it is captured only if the person keeps watching to the end (open question 2).

## 7. Tests: each one red before, green after

Sim, vitest, under `packages/sim/tests/victory/`:

| Test | Shows |
|---|---|
| `surrender.test.ts` | The 1v1 winner on the same tick, with cause `surrender`. FFA continues. In teams, allies continue, and the team loses when its last member falls. Player 0, an already-defeated player and a surrender after game over are no-ops. A world without a surrender hashes to a hardcoded pre-change value. |
| `surrender.test.ts`: determinism | Play a world with a surrender, take `commandLog()`, play a fresh world from the player commands, and compare hashes at every 30 ticks and the final one. |
| `decapitation.test.ts` | The HQ dies while other buildings stand: out under decapitation, not under annihilation. A Hideout Caravan keeps the player in and a Cache Caravan does not. A site counts. Both `VictoryRules.decapitation` branches, including `startingHq` following a pack and unpack. |
| `domination.test.ts` | A hold wins at exactly `since + holdTicks` (a 5 s rules object). It breaks on an unheld or enemy objective, and continues when ownership moves to an ally. A defeated holder's objectives revert and break it. No objectives means no hold. No hold during No rush. Annihilation still wins first. |
| Persist | A checkpoint in the middle of a hold restores to the same hashes. The same for a `startingHq` id after a pack. Reuse the `tests/persist` round-trip helper. |
| AI, on the slow list | A human (no controller) surrenders against a Normal AI in a 1v1, a three-player FFA and a 2v2 on `gen.s-2p-12` and `gen.s-4p-22`: no throw. Every surviving AI issues train and attack commands after the surrender. In 2v2 the enemy AIs' enemy becomes the remaining ally, and the game ends when that ally falls. |

Scenarios, new `packages/sim/scenarios/u2050/victory/`:

| File | Shows |
|---|---|
| `surrender-1v1.json` | Surrender at tick 30; `victory` with `cause: surrender` |
| `surrender-team.json` | The surrendering player's ally plays on |
| `decapitation-hq.json` | Red under annihilation |
| `decapitation-hideout-caravan.json` | The Hideout Caravan counts |
| `decapitation-cache-caravan.json` | A Cache Caravan alone loses |
| `domination-hold.json` | Wins at 5,400 ticks; red with no mode |
| `domination-broken.json` | A hold that is broken does not win |
| `domination-no-objectives.json` | Plays as annihilation |
| `domination-ai-retakes.json` | The enemy holds only a factory and a solar tower; a Normal AI retakes one before the hold ends. Red on today's `takeable`. |

Game app, vitest:

| Area | Shows |
|---|---|
| `setupModel` | Store round trip; an old stored setup reads as annihilation; `victoryModeOf` falls back on 0 objectives |
| Setup screen | The Victory row; Domination disabled with its tooltip on a map with no objectives |
| `rulesSkirmish` | Omits `victoryMode` for annihilation, so the hash is unchanged |
| `escapeModel` | Surrender to confirm to effect |
| `tooltips.test.ts` | The new buttons have tooltips |
| `scoreModel.headline` | One line per cause, and today's text with none |
| `dominationLeft` | The countdown |
| `tests/replay/playback.test.ts` | A tape with a surrender plays back verified, and `ReplayFinish.cause` is `surrender` |

**Live check (Track B tester):** one walkthrough on a QA dev server. Set Domination in setup on a generated map and see the row disabled on a map without objectives. Start the game. Use `domination-2v2-mid` to see the countdown. Press Esc, Surrender, confirm. See the score screen's "You surrendered", then open that match in Replays and watch it play to the surrender.

## 8. Risk surfaces

| Surface | Risk | Why |
|---|---|---|
| Victory hash and persist (Track A) | Risky (data integrity) | A save or replay that diverges is refused. Use a verifier on Track A. |
| Domination timing | Ordinary | Exact-tick tests |
| AI domination change | Ordinary | Gated on the mode, so balance runs are unaffected |
| UI tracks | Ordinary | none |
| Manual | Trivial | none |

## 9. Merge order and tracks

1. **A0** (contracts, about an hour) merges first.
2. **A** (sim, command, AI), **B** (app UI) and **C** (manual) then run in parallel. Each owns only the files listed in its section. `app.ts` is B's only.
3. B can build and test fully against A0's stubs: `surrender?` and `domination?` absent means no hold and nothing happens. Its replay test and live check need A merged.
4. The merge owner merges A, then B, then C. After A, re-run the replay tests and `test-saves -- --check`.

## 10. Open questions for solar.io

1. **Domination losers.** This plan defeats them through the normal path: their bases blow up and the map is revealed, as in any defeat. The alternative is to end the game with their armies standing.
2. **Surrender then Exit in FFA or teams** leaves no replay, because replays are recorded when the match ends. Leave this for D9/D10, or record a partial replay at the person's defeat?
3. **No rush.** Confirm that the domination clock waits for the No rush window to end.
4. **Lobby.** Should Domination be shown disabled with a reason on maps without objectives (this plan), or hidden?
