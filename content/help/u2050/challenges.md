---
kind: cards
---

# Challenges

The words of the eight challenges (apps/game/src/ui/theme2050/challenges). One card per challenge; each is a `## challenge.<id>` line, then `kicker:`, `title:` and `topic:` lines, then its text. The text is read as parts that start with `Brief:`, `Setup:`, `Goal:`, `Bronze:`, `Silver:` and `Gold:` (the loader joins the lines, so keep a label word with a colon out of the sentences). The tier lines and the setup line must agree with `challenges/defs.ts`; a test checks the numbers and the times.

## challenge.argent-clean-sweep
kicker: Challenge
title: Clean Sweep
topic: factions/argent
Brief: Argent wins by trading well. Prove it.
Setup: Argent against an Easy Kiln on Calder Ford, $15,000, no rush for 5 minutes, no superweapons.
Goal: Win the match, and lose as few of the units you train as you can. Drones and free ferries do not count.
Bronze: Win the match.
Silver: Win and lose 15 or fewer trained units.
Gold: Win and lose 6 or fewer trained units.

## challenge.argent-overwatch
kicker: Challenge
title: Overwatch
topic: factions/argent
Brief: Two armies, one fortress, no way out. Hold until relief comes.
Setup: Argent with the Hardlight general against a Hard Kiln and a Hard Null Directive who fight together, on Redcut Quarry, $30,000, no rush for 3 minutes, one superweapon each.
Goal: Stay in the game. Each medal is yours when the clock passes its time, and the run ends at gold or when you are beaten.
Bronze: Survive to 10:00.
Silver: Survive to 14:00.
Gold: Survive to 18:00.

## challenge.kiln-iron-tide
kicker: Challenge
title: Iron Tide
topic: factions/kiln
Brief: Small purse, small map, one way through.
Setup: Kiln with The Host general against a Medium Argent on First Light, only $7,500, no no-rush time, no superweapons.
Goal: Win the match before the time runs out. The faster the better.
Bronze: Win by 20:00.
Silver: Win by 15:00.
Gold: Win by 11:00.

## challenge.kiln-three-fronts
kicker: Challenge
title: Three Fronts
topic: factions/kiln
Brief: Everyone wants your foundries. Keep them standing.
Setup: Kiln with the Ironclad general against a Medium Argent, a Medium Fray and a Medium Null Directive, every player for themselves, on Saltreach, $15,000, no rush for 5 minutes, one superweapon each.
Goal: Win the match, and lose as few of your own structures as you can.
Bronze: Win the match.
Silver: Win and lose 8 or fewer structures.
Gold: Win and lose 3 or fewer structures.

## challenge.fray-headhunter
kicker: Challenge
title: Headhunter
topic: factions/fray
Brief: Find their Core and cut it out. Nothing else matters.
Setup: Fray with the Wreckers general against a Medium Null Directive on Hollow Pines, $15,000, no no-rush time, no superweapons.
Goal: Destroy the enemy headquarters before the time runs out. The run ends at the kill.
Bronze: Destroy it by 18:00.
Silver: Destroy it by 13:00.
Gold: Destroy it by 9:00.

## challenge.fray-five-finger
kicker: Challenge
title: Five-Finger Discount
topic: factions/fray
Brief: Why build a tank when Kiln builds them for you?
Setup: Fray with the Ghost Cell general against a Medium Kiln on Marrowdyke, $15,000, no rush for 5 minutes, no superweapons.
Goal: Win the match, and take as many enemy machines for good as you can. A machine borrowed for a while does not count, and neither does a building.
Bronze: Win the match.
Silver: Win and take 3 or more enemy machines.
Gold: Win and take 8 or more enemy machines.

## challenge.null-grid-discipline
kicker: Challenge
title: Grid Discipline
topic: factions/null-directive
Brief: Build faster than anyone, and never let the lights flicker.
Setup: Null Directive against a Medium Kiln on Hollowmere, $15,000, no rush for 3 minutes, no superweapons.
Goal: Win the match, and spend as little time in brown-out as you can.
Bronze: Win the match.
Silver: Win with 60 seconds or less in brown-out.
Gold: Win with no time in brown-out at all.

## challenge.null-consensus
kicker: Challenge
title: Consensus
topic: factions/null-directive
Brief: Every tower, every cannon, every factory. All of them.
Setup: Null Directive against a Medium Fray and a Medium Argent, every player for themselves, on Ashgrove Interchange, $15,000, no rush for 3 minutes, no superweapons.
Goal: Hold every capturable structure on the map at once for 3 minutes without a break. The medal is the game time the hold is complete.
Bronze: Complete the hold by 30:00.
Silver: Complete the hold by 22:00.
Gold: Complete the hold by 16:00.
