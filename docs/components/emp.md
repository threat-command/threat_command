# EMP pulse: `emp`

**Owner:** WP-A · **Status:** ported · **Phase:** normal
**Zero Hour source:** `EMPUpdate.cpp:204-275` · **Plan:** `docs/plans/milestone-6b.md` section 12.1
Code: `power/effects/emp.ts`.

## Rules
- E1 The pulse object lives `lifetimeTicks`, its effect grows to `effectRadius`, and it disables victims for `disabledDurationTicks` (`startFadeTicks` is presentation). The disable is `PowerService.setDisabledUntil`: it clears at the end of tick `until - 1`.
- E2 Victims: vehicles and `spawnsAreTheWeapons`, faction structures, aircraft. Not infantry, projectiles or other structures. `doesNotAffect` lists the relationships spared (allies); `doesNotAffectMyOwnBuildings` spares the caster's structures. An ally's faction structure IS hit (EA's ALLIES test sits in the else of the structure branch). Neutral is not an ally.
- E3 An aircraft in the sky is killed; an `empHardened` one is spared. On the ground it is an ordinary vehicle.
- E4 Reach is a point against the victim's bounding sphere, exclusive: radius + the victim's own (60 + 5 = 65).

## Vectors
`tests/power/effectTables.test.ts` (14 who-rows, 6 distance rows), `tests/power/effects.test.ts`, scenario `m6b-a-emp-pulse`.

Live content: every config field is `restart` (the M7 registry whitelists only `body.*` component fields as live); the descriptor is in `packages/packs/src/simComponentsV4.ts` (`startFadeMs` added by WP-A).
