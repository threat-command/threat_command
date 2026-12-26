---
kind: cards
---

# Mission 3.2: Iron Tide

The words of mission 3.2 (content/campaign/act3/iron-tide.json). Same form as redcut.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `iron-tide.brief`, `iron-tide.objective.<id>`, `iron-tide.say.<line>`, `iron-tide.timer.<id>` for each shown timer, and `iron-tide.debrief.win` / `iron-tide.debrief.lose`.

## iron-tide.brief
kicker: Mission 3.2
title: Iron Tide
topic: basics
The winter coal for the foundry towns sits on Ironvale's sidings, and the machines have wired the rail crossings that carry it out. Four crossings hold the line. Break any three and the trains can run. A crossing breaks when its guard is gone and one of your units stands on it. Every break starts the crossing window again, and if the window runs out first, the trains are lost.

## iron-tide.objective.break
kicker: Primary
title: Break three crossings
topic: basics
Break any three of the four rail crossings: clear the guard at a crossing, then stand one of your units on it. Each break starts the crossing window again. The window running out ends the mission.

## iron-tide.objective.cross23
kicker: Optional
title: Westline crossing
topic: basics
The mid crossing on the west line, guarded by Stalkers and Spindles.

## iron-tide.objective.cross56
kicker: Optional
title: Eastline crossing
topic: basics
The mid crossing on the east line, guarded by Stalkers and Spindles.

## iron-tide.objective.cross34
kicker: Optional
title: Gatehouse crossing
topic: basics
The deep crossing at Argent's door, guarded by Stalkers and a Phalanx. Argent's army is on the other side of the same wire.

## iron-tide.objective.cross45
kicker: Optional
title: Argent gate crossing
topic: basics
The second deep crossing at Argent's door, guarded the same way as the gatehouse.

## iron-tide.timer.arm
kicker: Timer
title: Roundhouse relay up in
topic: basics
Counts down from the start to the roundhouse relay, which places Sentinels at every crossing still held. No break resets it.

## iron-tide.timer.window
kicker: Timer
title: Crossing window
topic: basics
Counts down from the last break. Every break restarts it, and when it runs out the trains are through.

## iron-tide.say.intro
kicker: ostrow
title: Foreman-General Brask Ostrow
Two mid crossings and two more at Argent's door. The machines hold the crossing to the west, and the one to the east. Our column is already at the mouth of the yard. Break three before the window runs out, and don't wait to be told which.

## iron-tide.say.pull
kicker: lisk
title: Mara Lisk
Those sidings take the coal for Ashgrove's winter. Corin Ashby ran the night train off them for eleven years, and she can still tell you every truck. Nobody's heard from her crew since the wire went up. Break the crossings and I'll find out who is still on that line.

## iron-tide.say.varga
kicker: varga
title: Teo Varga
Intercepted, Ironvale mesh, so keep it short. Halloran, the wire on those crossings is machine work, and the machines are the ones holding the coal. Kiln is in the way of the trains, not the cause of them. Say so to the Marches before we spend another column on the wrong side. Two minutes in, the roundhouse relay puts Sentinels on every crossing still held, whatever the window says.

## iron-tide.say.firstBreak
kicker: lisk
title: Mara Lisk
That's the first one. Corin's crew would have been on that train, and the guards were standing on her line. Stay on the crossing a moment before you move on, so the machines don't walk back onto it.

## iron-tide.say.relay
kicker: meridian
title: MERIDIAN
FAULT 0x6B: rail crossings held by an unregistered owner at two minutes. Roundhouse relay energised. Sentinels placed at each crossing not yet broken.

## iron-tide.say.won
kicker: lisk
title: Mara Lisk
Three crossings. Corin's train is through and the coal is on its way to Ashgrove. Tell me who is still on the sidings and I'll go and count them.

## iron-tide.say.lostWindow
kicker: ostrow
title: Foreman-General Brask Ostrow
The window closed. The wire is still holding the coal, and the trains went the long way round. Regroup and go back in.

## iron-tide.say.lost
kicker: ostrow
title: Foreman-General Brask Ostrow
The base is gone. Get what's left back to the yard.

## iron-tide.debrief.win
kicker: Mission complete
title: The coal is moving
topic: basics
Three crossings are open and the trains run for Ashgrove. The machines still hold the rest of the wire, and the relay's Sentinels still stand on the crossings you did not break.

## iron-tide.debrief.lose
kicker: Mission failed
title: The trains are lost
topic: basics
The window ran out before three crossings were open. Each break gives the crossing window back, so clear a guard and stand on its crossing before the next one is needed.
