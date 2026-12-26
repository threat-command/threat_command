# Friendly fire (2050)

`gameData.friendlyFire: false` (default true; only the 2050 pack sets it, from `tools/content/archetypes/defaults.json`). Code: `packages/sim/src/combat/friendlyFire.ts`.

With it off, damage that comes from a weapon (any `DamageInfo.weapon`), or from a field or fire a player laid (`DamageInfo.laidBy`), does nothing to an object whose owner is the source player or allied to it. It is asked first in `Body.attemptDamage` and again at the top of the shield and lattice wrappers, so a refused hit drains no shield, is not shared, and notifies nothing (no retaliation, poison, ignition or experience). The chosen target is covered as well as splash.

Not touched: healing (`damageType: healing`), damage with no weapon and no field (Kiln Heat, death sequences, riders dying with their transport, crush, debug damage, Lattice sharing), a unit's own self-destruction (`source` is the victim), neutral objects (player 0: wrecks and props are hit by anyone) and enemies.

Named exemption: `ABILITY_COST_WEAPONS` (Trojan Pulse, Deep Bore) keep hurting the owner's side; set `ABILITY_COSTS_HIT_FRIENDS = false` to put them under the rule.

Later ticks: poison and burn ticks carry no source player (kill credit is unchanged); `laidBy` names who laid them, so a poisoned or burning unit that changes sides stops taking them from the side that laid them.

Wrecks are neutral: any player may order an `attackObject` on one and destroy it (no scrap is paid for a wreck destroyed by damage). They are never auto-targeted. In the client Ctrl + click on a wreck is an `attackObject` on it.

Force-fire at a friendly object stays a legal order and does nothing.

## Call-site audit

Every `attemptDamage` / `world.damage` in `packages/sim/src` that names a source player but no weapon and no `laidBy`:

| Site | 2050 can reach it | A friend can be the victim | Result |
|---|---|---|---|
| `combat/contagion.ts` infection ticks | yes (Hailstorm) | yes, if an infected enemy machine changes hands (capture, Override, hack) | now carries `laidBy`; test `friendlyFireCallSites.test.ts` |
| `contain/open.ts`, `contain/garrison/index.ts`: riders die with their container | yes | the owner's own riders only | exempt by design |
| `crush/squish.ts`, `crush/blade.ts` | yes (Ram, crush blades) | no: both skip allies before the hit | none |
| `power/index.ts` power-plant penalty | yes | the plant itself | self damage |
| `combat/heat.ts` Kiln Heat; `hazard`, `fire` ticks | yes | heat has no player; hazard and fire carry `laidBy` | none |
| `combat/body.ts` `kill(source)` | yes (riders, the end of an Override, `projectileCollide.ts` garrison kill) | riders: own only; Override end: the unit belongs to the overrider; garrison kill: `garrisonHitKill.count` is 0 for every 2050 projectile | none |
| `infiltrate/sabotage.ts`, `payload/parachute.ts` falling, `payload/smartBomb.ts`, `bridge`, `train`, `mines`, `superweapon/*`, `ocl/deathSpawn.ts`, `power/effects/emp.ts` | no: no 2050 object has the component | n/a | pinned by `friendlyFireCallSites.test.ts` |
