# Component: `power.blackout`, the Null Directive's Blackout (`docs/components/blackout.md`)

**Owner:** Null Directive completion plan WP7 (`docs/plans/null-directive-completion.md`) · **Phase:** normal · **Zero Hour module:** none (2050 only) · **Precedent:** `power.hackPower` (`docs/components/hack-power.md`)
Code `packages/sim/src/hack/blackout.ts`; config `{ specialPower, startsPaused, scriptedSpecialPowerOnly, seconds, categories }` (`packages/packs/src/simComponents2050.ts`); the end event rides the hack ledger (`packages/sim/src/combat/hackLedger.ts`).

## What it does

solar.io's design (`docs/plans/2050-originality.md` §17): the enemy's power is off everywhere for about 10 s, the Null Directive's own power is untouched, and the superweapon is cheaper and recharges faster than the other factions'. No target: the Blackout structure has one button, `u2050.Cmd_PowerBlackout`, and the power is public (`publicTimer`), so every player sees its timer.

On launch, for every enemy of the owner (`world.relationship` is `enemies`; never the owner, an ally or a neutral):

- **The grid.** The economy's power sabotage (`economy.sabotagePower`): supply ratio 0, brown-out, radar dark, `powered` objects offline, build times at the no-power rate. A Null Directive victim goes to brown-out tier 3 (defences offline, radar dark), as for any total deficit.
- **Everything else that matters, whatever it runs on** (Q2 of the plan, taken at its recommendation while solar.io was away). Every finished, standing enemy object in `categories` is disabled `hacked` for the same time. The categories are the hack's: the shipped template lists `production` (`fsFactory`), `defences` (`fsBaseDefense`) and `radar` (the `radar` component), so Kiln's Rotary Turret (needs no power) and Fray's Flak Nest and Camp (Fray has no grid) go dark too. `hacked` is what the hack uses: a structure with it is drawn dark, and its special powers pause. Objects built during the Blackout are not switched off.
- **The launcher is untouched**, and so are its allies. Firewalls do not shorten it (it is not a hack).

## Timing

`seconds` x 30 ticks (10 s, 300 ticks). Launched on tick T, the enemy is off on ticks T to T+299 and back on tick T+300, the tick `blackoutEnded` is emitted. EA's brown-out flags clear the tick after a sabotage tick, so the sabotage is given the end `T+299`: the brown-out, the radar and the `underpowered` bit end on the same tick as the object disables, and the supply ratio reads normal on the last tick of the window (a one-tick, rate-only difference).

A second Blackout while one runs extends: the sabotage and the disables both keep the later end, and each victim's one ledger record moves to the later end (and to the later launcher). It does not stack.

## Events (`contracts.ts`; both go to every player: `ui/events.ts`)

| Event | Fields | When |
|---|---|---|
| `blackoutStarted` | `by`, `victims` (the players cut), `durationTicks` | at the launch |
| `blackoutEnded` | `target` (a victim), `by` (the latest launcher) | once per victim and run of launches that overlap, on the tick its power returns |

The record is held by the combat runtime's ledger, so the end is told even when the launching structure has fallen, and it is saved and hashed (only while pending) with the rest of the combat state. The client reads `victims` and `target`; it never works out a time.

## Registration and hashes

`parts/u2050.ts` registers the factory only for content that configures `power.blackout`, so no Zero Hour, synthetic or other-faction world gets a component. The sabotage and the ledger are hashed only while set.

## Where the numbers are (all easy to change)

- Length: `seconds` in the `power.blackout` template, `tools/content/archetypes/components.json` (10).
- What goes dark: the template's `categories` (remove an entry to spare that kind; add one for another).
- Recharge: `reloadMs` of `blackoutPower` in `tools/content/archetypes/abilities.json` (150000; the other superweapons use 240000).
- Cost, one per player, the Escalation Protocol gate: the `blackout` entry of `docs/skins/2050/null-directive.json` and `assignments.json` (`production.blackout`). Placeholders for WP10.

## The AI

`skirmishFireBlackout <power> [minimum engaged] [reach]` (`aiplayer/powers.ts`, `docs/components/skirmish-ai.md`): fires when the module is ready and at least `minimum` of the AI's units are in an engagement within `reach` of an enemy structure. The Null Directive plan (`tools/content/ai/build-orders/null-directive.json`) buys Escalation Protocol at escalation 18, builds the Blackout at 20 (its slot replaces the twelfth Reactor's) and fires it at 21 with four units engaged within 350.

## Client

`blackoutStarted` / `blackoutEnded` raise cues for the viewer: a victim `blackout.incoming` and `eva.blackoutIncoming`, then `blackout.restored` and `eva.blackoutRestored`; the launcher `blackout.launch` and `eva.blackoutLaunched`. Announcer lines resolve as `Eva<Side>_BlackoutIncoming`, `_BlackoutLaunched`, `_BlackoutRestored`, the stings as pack events `BlackoutIncoming`, `BlackoutLaunch`, `BlackoutRestored`; a side without the line is silent for it. The HUD notice (`hudModel.blackoutNote`) lasts as long as the cut. The dark look is the existing one: structures drawn offline, the power bar and the minimap's radar going out.

## Proof

- `packages/sim/tests/u2050/blackout.test.ts`: the registration gate, the ledger (one record per victim, later end wins, hash empty then pending), who is told.
- `packages/sim/tests/u2050/aiBlackout.test.ts`: the AI action.
- Scenarios `packages/sim/scenarios/u2050/power/blackout-all-factions` (Argent, Kiln and Fray cut for exactly 300 ticks, the launcher's power and recharge), `blackout-null-directive-victim` (tier 3 and back), `blackout-ally-and-extend` (an ally untouched; a second launch extends), run with their data mutations by `tools/content/tests/blackout.scenario.test.ts`.
- `packages/client/tests/audio/blackout.test.ts`: the cues, the announcer pacing, the notice and the catalogue lookup.
- `tools/content/tests/nullDirectiveAi.test.ts`: a headless match in which the AI buys the upgrade, builds the structure and fires it.
