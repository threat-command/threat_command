---
kind: cards
---

# Mission 3.1: Redcut

The words of mission 3.1 (content/campaign/act3/redcut.json). Same form as turbine-hall.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `redcut.brief`, `redcut.objective.<id>`, `redcut.say.<line>`, `redcut.timer.<id>` for each shown timer, and `redcut.debrief.win` / `redcut.debrief.lose`.

## redcut.brief
kicker: Mission 3.1
title: Redcut
topic: basics
The foundry towns are going dark one by one, and the machines that took them still keep the works at Redcut running. Four crusher heads in the middle of the quarry feed the whole grid in this valley. Own all four at once and keep them for two minutes, and the machines lose their hold on it. A Levy claims a head by standing at it, and the claim stops while a machine soldier is near.

## redcut.objective.hold
kicker: Primary
title: Hold all four crusher heads
topic: basics
Claim all four heads with your Levies and hold them together for two minutes, with at least eight soldiers in the ring. Lose a head or drop below eight and the count starts again. Claim Crews claim twice as fast.

## redcut.objective.look
kicker: Optional
title: Look at the works
topic: basics
Take any unit to the ring on the quarry road. From there you can see what the machines have standing at the crushers before you commit to anything.

## redcut.timer.hold
kicker: Timer
title: Works held
topic: basics
Runs only while you own all four crusher heads and keep at least eight soldiers inside the ring at the works. Lose a head, or let your soldiers in the ring fall below eight, and it clears and starts again from the full two minutes. When it runs out the works are yours.

## redcut.timer.wake
kicker: Timer
title: The pit wakes in
topic: basics
When this runs out the machines in the south-west pit send frames toward the works and on to your base, so the hold faces two ways. It starts at your first claim, or at the late time on the clock if nothing has been claimed by then.

## redcut.say.intro
kicker: ostrow
title: Foreman-General Brask Ostrow
The works are ours by right and the machines have been sitting in them since the brown-out. Four heads. Take them, hold them, and make them watch.

## redcut.say.pull
kicker: lisk
title: Mara Lisk
Conveyor four's still running. Nobody's on it. Dessa Orn drove that crusher for nine years, and the belt keeps turning for her like she's still at the lever. Go and look.

## redcut.say.edge
kicker: lisk
title: Mara Lisk
You're seeing what I saw from the ridge, then. Machines at every head and not a person in the yard. I counted forty families who drew their wage from that works. I'll count them again when it's ours.

## redcut.say.trade
kicker: ostrow
title: Foreman-General Brask Ostrow
One big crowd takes the heads one at a time and wins every fight for them, but it runs hot if it stays in one. Four small crowds claim at once and break easier. Pick, and don't dither.

## redcut.say.firstHead
kicker: lisk
title: Mara Lisk
That's crusher two. Pell Garrow kept it greased through four strikes, and he'd have had something to say about a machine doing it for him. Keep your people on it until it's ours.

## redcut.say.warn
kicker: meridian
title: MERIDIAN
FAULT 0x71: quarry works held by an unregistered owner. Dormant units at the south-west pit released for recovery. Departure in 30 seconds.

## redcut.say.wake
kicker: meridian
title: MERIDIAN
Frames departed the south-west pit by the haul gate. Recovery order: works, then the unregistered base.

## redcut.say.raidWarn
kicker: meridian
title: MERIDIAN
FAULT 0x72: all four heads held by an unregistered owner. Recovery crews assembling. Dispatch in 25 seconds.

## redcut.say.raid
kicker: lisk
title: Mara Lisk
Here they come from the south, off the pit road. Keep your people inside the ring. Every one of them is somebody's neighbour, and I'd like to bring them home.

## redcut.say.raidTwo
kicker: lisk
title: Mara Lisk
Second crew off the pit road, from the south again. Turn some of yours to meet them.

## redcut.say.baseAttack
kicker: ostrow
title: Foreman-General Brask Ostrow
Machines coming from the south-east, out of their own yard. That's not the pit's lot. Meet them.

## redcut.say.fray
kicker: lisk
title: Mara Lisk
All four. The Fray told every town on this road the machines would keep the grid running after we'd gone, and we called them thieves for saying it. They were right, and I'd say so to their faces. Now hold.

## redcut.say.won
kicker: lisk
title: Mara Lisk
Two minutes. The belts are ours, and the quarry hasn't felt this quiet since the last shift went home. Tell me who is left in Redcut and I'll go and fetch them.

## redcut.say.holdBrokenHead
kicker: ostrow
title: Foreman-General Brask Ostrow
The count's broken. A crusher head is no longer yours. Claim it back and it starts again from two minutes.

## redcut.say.holdBrokenRing
kicker: ostrow
title: Foreman-General Brask Ostrow
The count's broken. There are fewer than eight soldiers inside the ring. Fill it again and it starts again from two minutes.

## redcut.say.lost
kicker: ostrow
title: Foreman-General Brask Ostrow
The base is gone. Pull back what is left and call it a lesson.

## redcut.debrief.win
kicker: Mission complete
title: The works are ours
topic: basics
All four crusher heads, held for two minutes. The machines' frames are scattered across the quarry and the belts run for Kiln again.

## redcut.debrief.lose
kicker: Mission failed
title: The base is lost
topic: basics
The machines broke the base before the heads could be held. Keep the army between the quarry road and your pit, and claim the heads with a crowd large enough to clear the guards first.
