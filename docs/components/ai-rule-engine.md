# AI rule engine (`docs/components/ai-rule-engine.md`)

**Owner:** WP-A · **Status:** implemented · **Code:** `aiplayer/ruleEngine.ts`, `aiplayer/conditions`, `aiplayer/actions`, `aiplayer/args.ts`
**Zero Hour modules:** `ScriptEngine.cpp` (6892-7040), `Scripts.cpp` · **Plan:** `docs/plans/milestone-6.md` sections 3.1, 7.1; mutations 5, 6, 7

## Behaviour

A script is `scripts[i]`: an OR of ANDs of conditions, `then` actions, `otherwise` actions, `delayTicks`, `oneShot`, `active`, difficulty set, `subroutine`.

- **First evaluation.** A script with a positive delay is first evaluated at `ctx.rng.int(0, 60)`, drawn once per delayed script in file order at init; then every `delayTicks`. A script with no delay runs every tick. (Mutation 5: with no offset `ruleEngine.test.ts` "a delayed script is first evaluated at the random frame the RNG gave" fails.)
- **Difficulty.** A script whose difficulty set lacks the player's difficulty is skipped before anything else (mutation 6).
- **One-shot.** A true evaluation deactivates it. EA quirk kept: with no team involved a one-shot is also retired after its `otherwise` actions run (ScriptEngine.cpp:7040). A repeating script keeps its schedule (mutation 7: all scripts one-shot makes waves launch once).
- **Team context.** A script whose conditions name a team is evaluated once per instance of it, with that instance as `<This Team>`; `<Default Team>` is the unassigned pool.
- **Subroutines.** `callSubroutine` runs another script (only one marked subroutine) through the same path; depth capped at 8.
- **Counters, flags, timers.** `setCounter` emits `aiCounter` only on a change; flags emit `aiFlag`; timers count down to -1 (`timerExpired` is value <= 0). `risen(name)` counts false-to-true edges, which is how the debug view counts waves.
- **Sequential scripts.** A team given a sequential script runs it step by step; a step that gives an order waits until the team is idle (the AI idle state, or stuck 150 ticks), then advances; looping scripts restart.

## State

Per script: `active`, `frameToEvaluate`. Counters (value, countdown flag), flags, sequential runs. All hashed in name order.

## Vectors (tests)

`tests/aiplayer/ruleEngine.test.ts` (offset and period, one-shot rules, difficulty, subroutines, team context, sequential scripts), `conditions.test.ts`, `actions.test.ts`.
