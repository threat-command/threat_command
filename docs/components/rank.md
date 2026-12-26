# Rank and skill points (`docs/components/rank.md`)

**Owner:** WP-A · **Status:** ported (science purchase is Milestone 6) · **Phase:** service (`player/economy.ts`, called from combat's `scoreTheKill`)
**Zero Hour source:** `Player.cpp:2469-2506` (`addSkillPoints`, `addSkillPointsForKill`), `Player.cpp:2686` (`setRankLevel`), `Object.cpp:2914-2966` (`scoreTheKill`), `ThingTemplate.cpp:1392` (`getSkillPointValue`), `Rank.ini` · **Plan:** `docs/plans/milestone-5.md` 3.8, 6.1

## What it does

Killing an enemy gives the killer's player skill points; thresholds make ranks; each rank grants its science and purchase points. `gameData.ranks[]` holds the table (stock: needed 0, 800, 1,500, 2,500, 5,000; purchase points 1, 1, 1, 1, 3; each grants `SCIENCE_RankN`).

## Behaviour

- **R1 (kill).** `scoreTheKill` (combat/body.ts) calls `Economy.addSkillPointsForKill(killer, victim)` for an enemy kill by a different player, before the killer's own experience. Nothing for a victim under construction or owned by the neutral player. The value is the template's `skillPointValue[level]`
  when it sets one, else its experience value at that level, where level is the victim's veterancy.
- **R2 (points).** `addSkillPoints(n)`: `delta = ceil(f32(modifier) * n)`; points = `min(points + delta, needed of the last rank)` (the cap is the lowest point of the last rank); a zero delta does nothing.
- **R3 (ranks).** While points reach the next rank's threshold: rank = that level, purchase points += its grant, each of its sciences granted (`scienceGranted`), `rankChanged {level}`. One gain can pass several ranks, in order.
- **R4 (start).** A player starts with the purchase points and sciences of ranks 1 up to its starting rank (`PlayerSetup.rank`).
- **R5.** Kill and loss counters (`kills`, `losses`) are the kernel's (`World.kill`); rank and points are in the player block of the snapshot and the hash.

## Vectors

`tests/player/rank.test.ts`: a regular Tank kill is 20 points, elite 40, a template with explicit values 7 and 10 (not its experience values); own, neutral and under-construction kills give 0; modifier 1.5 on 20 and 7 gives 30 and 11 (ceil of 10.5);
799 points is rank 1, 800 rank 2 with `rankChanged 2`, 5,000 passes 2-5 and grants 1+1+1+1+3 purchase points more than the start, 99,999 caps at 5,000. Fails when the combat hook is removed (mutation E4).

## Not covered

Science purchase and the general's promotions, the rank-level limit of a game (`getRankLevelLimit`).
