---
kind: cards
---

# Mission 1.3: Pine Recon

The words of mission 1.3 (content/campaign/act1/pine-recon.json). Same form as landfall.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `pine-recon.brief`, `pine-recon.objective.<id>`, `pine-recon.say.<line>`, `pine-recon.timer.<id>` for each shown timer, and `pine-recon.debrief.win` / `pine-recon.debrief.lose`.

## pine-recon.brief
kicker: Mission 1.3
title: Pine Recon
topic: basics
Someone is shelling the coalition's supply roads from inside the Hollow Pines, and we cannot send an army in after them. You have one strike group and no base: the Lantern, a Forward Relay that carries your Mesh; two Conductors, six Wardens, two Kites and a single Shade. Three Kiln artillery batteries sit in the pines. A battery is marked only when the Lantern stands inside its clearing for twenty seconds without a break, or when every gun of it is destroyed. Aircraft can scout, but they never mark anything. The Lantern's point-defence laser shoots shells out of the air, so keep the squad inside its light. If the Lantern dies, the mission is lost, and so it is when dawn comes first. Once one battery is marked, Kiln will pull another out of its clearing. Past Easy the batteries have more guns and Threshers guard them.

## pine-recon.objective.markA
kicker: Primary
title: Mark the west junction battery
topic: basics
Hold the Lantern in the clearing at the west junction for twenty seconds, or destroy every gun of the battery. Shells die over the Lantern, so keep the squad inside its Mesh.

## pine-recon.objective.markB
kicker: Primary
title: Mark the east junction battery
topic: basics
Take the Lantern into the clearing at the east junction and hold it there for twenty seconds. If this battery has left, mark it where it ends up: in the clearing in the north-east.

## pine-recon.objective.markC
kicker: Primary
title: Mark the north road battery
topic: basics
Take the Lantern into the clearing on the north road and hold it there for twenty seconds. If this battery has left, mark it where it ends up: in the clearing in the north-east.

## pine-recon.objective.silence
kicker: Optional
title: Silence the batteries
topic: basics
Destroy every gun of all three batteries. The Shade's single strike is best used on a column that is moving, since a Pyre cannot fire until it has set up again. The mission ends the moment the third battery is marked, so do this on the way.

## pine-recon.timer.dawn
kicker: Timer
title: Dawn in
topic: basics
When this runs out, the search is over and the mission is lost.

## pine-recon.timer.uplinkA
kicker: Timer
title: West junction uplink
topic: basics
The Lantern must stay inside the clearing until this runs out. If it leaves, the count starts again.

## pine-recon.timer.uplinkB
kicker: Timer
title: East junction uplink
topic: basics
The Lantern must stay inside the clearing until this runs out. If it leaves, the count starts again.

## pine-recon.timer.uplinkC
kicker: Timer
title: North road uplink
topic: basics
The Lantern must stay inside the clearing until this runs out. If it leaves, the count starts again.

## pine-recon.timer.uplinkFB
kicker: Timer
title: North-east uplink
topic: basics
The Lantern must stay inside the north-east clearing, beside the battery that moved there, until this runs out. If it leaves, the count starts again.

## pine-recon.timer.uplinkFC
kicker: Timer
title: North-east uplink
topic: basics
The Lantern must stay inside the north-east clearing, beside the battery that moved there, until this runs out. If it leaves, the count starts again.

## pine-recon.say.intro
kicker: halloran
title: Commander Halloran
The Lantern is your uplink and your umbrella. Shells die in its light, so keep the squad inside it. The south road runs under a drone tower and two quarry cannons. I would take the west road.

## pine-recon.say.markedA
kicker: varga
title: Teo Varga
West junction marked. Their gunners are Kiln, but the relay mast beside them isn't any pattern I know.

## pine-recon.say.markedB
kicker: varga
title: Teo Varga
East junction marked. The Lantern holds the Mesh out there, so stay inside it.

## pine-recon.say.markedC
kicker: varga
title: Teo Varga
North road marked.

## pine-recon.say.moving
kicker: varga
title: Teo Varga
Kiln has seen what we are doing. One battery is packing up and driving for the north-east clearing. A Pyre cannot fire while it is stowed, so a column on the road is the best target you will get.

## pine-recon.say.silenced
kicker: halloran
title: Commander Halloran
All three batteries are silent. The supply roads will be quiet tonight.

## pine-recon.say.won
kicker: halloran
title: Commander Halloran
Three positions, three uplinks. The artillery takes it from here.

## pine-recon.say.dawn
kicker: halloran
title: Commander Halloran
It's dawn. We have lost the cover of the dark, and the search with it.

## pine-recon.say.lost
kicker: halloran
title: Commander Halloran
The Lantern is gone. Without it there is no uplink and nobody left to call it in.

## pine-recon.debrief.win
kicker: Mission complete
title: The guns are marked
topic: basics
All three Kiln batteries are marked and the coalition's artillery has them. Varga flagged the unfamiliar mast at the first position for a later look.

## pine-recon.debrief.lose
kicker: Mission failed
title: The search is lost
topic: basics
Dawn came or the Lantern fell before the batteries were marked. Only the Lantern marks a battery, and it needs twenty seconds without a break, so bring the squad in with it and fight inside its Mesh. Keep it out of range of a battery you have not reached, and do not send it ahead of the squad.
