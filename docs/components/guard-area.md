# Guard area (`docs/components/guard-area.md`)

**Owner:** WP-A · **Status:** implemented · **Code:** `ai/states/guardArea.ts` (`guardAreaBehaviour`, `registerGuardArea`)
**Zero Hour modules:** `AIGuard.cpp` 210-311 and 510-760 (`AIGuardMachine` with `m_areaToGuard`) · **Plan:** `docs/plans/milestone-6.md` section 7.1

## Behaviour

The M4 guard (`ai-states.md`) over the polygon of a map area instead of a circle. Phases: return, idle, inner, outer, return.

- **Start.** The machine begins in the return phase and walks to the centre of the polygon (EA passes through return before it first idles).
- **idle.** Every `GuardEnemyScanRate` (random jitter) looks for the nearest attackable enemy standing inside the polygon (search radius = the polygon's radius round its centre).
- **inner.** Engages it; leaves when it is outside the inner range of the centre, or gone.
- **outer.** Keeps engaging while it is within the larger range of the centre (at least the polygon radius); gives up `GuardChaseUnitsDuration` after it was last inside the inner range.
- **return.** Walks back to the centre, looking again every `GuardEnemyReturnScanRate`.
- Computers use the AI guard-range modifiers of the game data, humans the human ones. The polygon centre uses EA's radius bug `(hi.y + lo.y) / 2` for parity.
- Command `guardArea {objects, area}`; an unknown area is rejected `invalidTarget`.

## State (hashed)

Phase, nemesis, next scan, exit conditions, centre, the engagement.

## Vectors

`tests/ai/guardArea.test.ts`: walks to the post first, idle scan, engages only inside the polygon, leaves on range, chase give-up, return, AI vs human modifiers, unknown area.
