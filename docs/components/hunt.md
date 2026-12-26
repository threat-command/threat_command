# Hunt and attack-area (`docs/components/hunt.md`)

**Owner:** WP-A · **Status:** implemented · **Code:** `ai/states/hunt.ts` (`huntBehaviour`, `attackAreaBehaviour`, `registerHunt`)
**Zero Hour modules:** `AIStates.cpp` 7107-7385 (`AIHuntState`, `AIAttackAreaState`) · **Plan:** `docs/plans/milestone-6.md` section 7.1

## Behaviour

- **hunt.** Every 30 ticks (`ENEMY_SCAN_RATE`) the unit looks for victims anywhere on the map, ignoring fog and line of sight (EA: "we want to find everything"). Candidates are enemies it can attack with some weapon; structures only if they can shoot (`canAttack`); not unattackable, projectiles or inert. The nearest wins unless the unit has an attack priority set (`setAttackPriority`), in which case `chooseVictim` (see `ai-teams.md`). It attacks until the victim dies, looks again, and goes idle (success) when nothing is left.
- **attackArea.** The same restricted to the polygon of a named map area; it ends as soon as a look finds nobody inside.
- Both run as the unit's behaviour state, so any new order interrupts them. Commands `hunt` and `attackArea` are handled by `registerHunt`; an unknown area is rejected `invalidTarget`.

## State (hashed)

Current target, next scan tick, the engagement (`attack.ts`).

## Vectors

`tests/ai/hunt.test.ts`: nearest, ignoring fog, structures only when armed, priority set choice and distance discount, area filter, ends with no victim, interruption by a new order, replay.
