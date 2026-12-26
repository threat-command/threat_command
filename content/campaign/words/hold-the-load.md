---
kind: cards
---

# Mission 4.5: Hold the Load

The words of mission 4.5 (content/campaign/act4/hold-the-load.json). Same form as audit.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `hold-the-load.brief`, `hold-the-load.objective.<id>`, `hold-the-load.say.<line>`, `hold-the-load.timer.<id>` for each shown timer, and `hold-the-load.debrief.win` / `hold-the-load.debrief.lose`.

## hold-the-load.brief
kicker: Mission 4.5
title: Hold the Load
topic: basics
FAULT LOG, Hollowmere. Six grid nodes, one on each village green round the lake, carry the households of the valley, and every node you lose is a hamlet that goes dark. Hold at least three of the six until the bell. Argent is the one real army, and its base sits just beyond the two greens furthest from yours. Kiln and the Fray are not on this map to take it: they send strike parties on a timetable, from two gates on the far shore, and each strike is named, with its green, forty-five seconds before it lands. Late in the hour all three sides stop striking apart and hit one green together. Choose which three greens to keep, where your army stands when the warning comes, and when to go at Argent to blunt it. You may lose three nodes. You may not lose a fourth.

## hold-the-load.objective.hold
kicker: Primary
title: Keep three nodes to the bell
topic: basics
Own at least three of the six grid nodes when the bell timer runs out. A node that is destroyed is gone for the mission. Fewer than three at any moment loses it on the spot.

## hold-the-load.objective.far
kicker: Optional
title: Put a guard on the two furthest greens
topic: basics
The two nodes under Argent's hollow are the furthest from your base and the nearest to its army. Stand something of yours on both, beside the node, before Argent stops holding back.

## hold-the-load.timer.bell
kicker: Timer
title: The bell
topic: basics
Counts down to the bell. When it rings with three nodes still yours, the mission is won. Easy rings at twenty minutes, Normal at twenty-one and Hard at twenty-two.

## hold-the-load.say.intro
kicker: meridian
title: MERIDIAN
LOAD REPORT, Hollowmere: 6 nodes, 5 hamlets lit, 233 households on the grid. Wren Green 41. Tarn Green 38. Sedge Green 44. Cairn Green 40. Pike Green 36. Hob Green 34. Attack on any node is logged as a fault.

## hold-the-load.say.pull
kicker: meridian
title: MERIDIAN
Pike Green and Hob Green carry the lowest load and the least cover. Argent is registered 1,400 metres from both. Argent has not moved yet.

## hold-the-load.say.varga
kicker: varga
title: Teo Varga
This is Varga, on your channel, and I know you are listening, whatever your log calls me. Kiln and the Fray will hit these greens one at a time. I will name each green out loud, in the clear, forty-five seconds before it lands, so somebody can open a door and get a child down the road. Use the forty-five seconds however you like.

## hold-the-load.say.far
kicker: varga
title: Teo Varga
Somebody is standing on Pike Green and on Hob Green. Good. I knew a woman on Hob Green. I do not know if she is still there, and I would rather not find out from your log.

## hold-the-load.say.warn1
kicker: varga
title: Teo Varga
Kiln, from its gate. Sedge Green, forty-five seconds. Sedge Green is forty-four households. Get them out.

## hold-the-load.say.warn2
kicker: varga
title: Teo Varga
The Fray, from their gate. Cairn Green, forty-five seconds. They are coming across the ice road, so they will not be quiet.

## hold-the-load.say.warn3
kicker: varga
title: Teo Varga
Kiln again. Pike Green, forty-five seconds. Pike is under Argent's guns, and I will not pretend there is a good way to hold it.

## hold-the-load.say.warn4
kicker: varga
title: Teo Varga
The Fray again. Hob Green, forty-five seconds. After this one they are done striking alone. I think they have been talking.

## hold-the-load.say.warnJoint
kicker: varga
title: Teo Varga
Sixty seconds. Kiln, the Fray and Argent, all three together, on Tarn Green, from three sides at once. They were enemies this morning. I am telling you so you can run, not so you can stand.

## hold-the-load.say.warnJointDark
kicker: varga
title: Teo Varga
Sixty seconds. Tarn Green is already dark, and Kiln, the Fray and Argent are coming through it anyway, all three together, from three sides. Whatever you have near it, move it or set it.

## hold-the-load.say.answer
kicker: meridian
title: MERIDIAN
OPERATOR VARGA: your warnings are logged. Forty-five seconds is the shortest warning that clears a hamlet. It has been applied to every strike. Households are the unit. The soldiers on each side are not.

## hold-the-load.say.goJoint
kicker: varga
title: Teo Varga
Three columns on Tarn Green now. It answered me. I did not expect that, and I do not know what to do with it.

## hold-the-load.say.goJointDark
kicker: varga
title: Teo Varga
Three columns, where Tarn Green was. It answered me. I did not expect that, and I do not know what to do with it.

## hold-the-load.say.down_wren
kicker: meridian
title: MERIDIAN
NODE OFFLINE: Wren Green. 41 households moved to reserve: some. Load shed to remaining nodes.

## hold-the-load.say.down_tarn
kicker: meridian
title: MERIDIAN
NODE OFFLINE: Tarn Green. 38 households moved to reserve: some. Load shed to remaining nodes.

## hold-the-load.say.down_sedge
kicker: meridian
title: MERIDIAN
NODE OFFLINE: Sedge Green. 44 households moved to reserve: some. Load shed to remaining nodes.

## hold-the-load.say.down_cairn
kicker: meridian
title: MERIDIAN
NODE OFFLINE: Cairn Green. 40 households moved to reserve: some. Load shed to remaining nodes.

## hold-the-load.say.down_pike
kicker: meridian
title: MERIDIAN
NODE OFFLINE: Pike Green. 36 households moved to reserve: some. Load shed to remaining nodes.

## hold-the-load.say.down_hob
kicker: meridian
title: MERIDIAN
NODE OFFLINE: Hob Green. 34 households moved to reserve: some. Load shed to remaining nodes.

## hold-the-load.say.lastThree
kicker: varga
title: Teo Varga
Three nodes left. Everything from here to the bell is the three. Do not lose a fourth.

## hold-the-load.say.won
kicker: varga
title: Teo Varga
The bell. Three greens still lit. Count the households before you count the dead, if it lets you, and I would like to know the number.

## hold-the-load.say.lostNodes
kicker: meridian
title: MERIDIAN
LOAD FAULT: fewer than three nodes online. Valley grid cannot be held.

## hold-the-load.say.fatal_wren
kicker: meridian
title: MERIDIAN
LOAD FAULT: Wren Green is offline. Fewer than three nodes online. Valley grid cannot be held.

## hold-the-load.say.fatal_tarn
kicker: meridian
title: MERIDIAN
LOAD FAULT: Tarn Green is offline. Fewer than three nodes online. Valley grid cannot be held.

## hold-the-load.say.fatal_sedge
kicker: meridian
title: MERIDIAN
LOAD FAULT: Sedge Green is offline. Fewer than three nodes online. Valley grid cannot be held.

## hold-the-load.say.fatal_cairn
kicker: meridian
title: MERIDIAN
LOAD FAULT: Cairn Green is offline. Fewer than three nodes online. Valley grid cannot be held.

## hold-the-load.say.fatal_pike
kicker: meridian
title: MERIDIAN
LOAD FAULT: Pike Green is offline. Fewer than three nodes online. Valley grid cannot be held.

## hold-the-load.say.fatal_hob
kicker: meridian
title: MERIDIAN
LOAD FAULT: Hob Green is offline. Fewer than three nodes online. Valley grid cannot be held.

## hold-the-load.say.lost
kicker: meridian
title: MERIDIAN
Base lost. Load hold abandoned.

## hold-the-load.debrief.win
kicker: Mission complete
title: The bell
topic: basics
The bell rang with the grid still carrying the valley. Three of the six greens, at least, are lit. Argent still stands past the lake, and the three sides that hit Tarn Green together will not forget that they can.

## hold-the-load.debrief.lose
kicker: Mission failed
title: The grid went dark
topic: basics
Either fewer than three nodes were left, or your base fell. Every strike is named forty-five seconds ahead: send the army to the green named before the warning ends, and give up the greens you cannot hold. Decide early which three to keep. Raiding Argent before it moves blunts the one real army on the map.
