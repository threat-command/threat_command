---
kind: cards
---

# Mission 2.2: Rail Ghosts

The words of mission 2.2 (content/campaign/act2/rail-ghosts.json). Same form as lift.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `rail-ghosts.brief`, `rail-ghosts.objective.<id>`, `rail-ghosts.say.<line>`, `rail-ghosts.timer.<id>` for each shown timer, and `rail-ghosts.debrief.win` / `rail-ghosts.debrief.lose`.

## rail-ghosts.brief
kicker: Mission 2.2
title: Rail Ghosts
topic: hacking
Ironvale Yards. Kiln moves its relay parts out of the roundhouse on a timetable, and the timetable is posted on the departure board for anyone who can read. Kiln's trains are road convoys: columns of haulers and escorts driving the road beside the rails, while the rolling stock on the tracks stays parked. Eight leave on a fixed clock, one a minute, alternating between the east line and the west line, and the departure board counts down to each one. You have no base: a strike group of Jacks, Partisans, Barbs and Ticks, a Snoop, and a Cache at the drop that packs up into a Caravan and unpacks again wherever you park it. Each line has a signal tower, a Kiln Hark that spots anything in its ring, and the rings are drawn on the ground. The road from your drop runs north to the roundhouse, and each line's cutting is on it, just outside the yard. Stay outside them and nothing sees you. Pick the trains you will take and the stretch of line where you will take them. After the last of them an armoured train runs the line with a detector at its head, and the Cache must pack up and hide or lose its cover. There is no Kiln army out here to find you before then.

## rail-ghosts.objective.trains
kicker: Primary
title: Trains wrecked
topic: hacking
Wreck three convoys on Easy, four on Normal or five on Hard before the timetable ends: all but one vehicle of each, or all of them on Hard. Strike in the cuttings, outside the tower rings, where no Hark sees you.

## rail-ghosts.objective.armoured
kicker: Optional
title: Stop the armoured train
topic: hacking
The armoured train follows the last convoy, with a Hark at its head and guns behind it. Wreck it and Kiln has nothing left on the line to find you with.

## rail-ghosts.timer.next
kicker: Timer
title: The next train leaves in
topic: hacking
The departure board. When it runs out the next road convoy rolls from the roundhouse, and the armoured train follows the last one.

## rail-ghosts.timer.last
kicker: Timer
title: The timetable ends in
topic: hacking
The last departure has cleared the yard when this runs out. If you have not wrecked enough trains by then, the raid has failed.

## rail-ghosts.say.intro
kicker: ardel
title: Juno "Splice" Ardel
They call them trains, but they are road convoys. First one takes the east line when the board runs out, and it is haulers only. Take it in the cutting before the tower. See the rings on the ground? That is how far the Harks see. The cutting sits outside every one of them.

## rail-ghosts.say.board
kicker: haskett
title: Old Haskett
Those crates are relay parts, Ardel, and not one has a maker's mark. I know every shop from Marrowdyke to the Tallow Row switch house. Edda Pryce stamped her parts forty years running, and she would never ship a box like that.

## rail-ghosts.say.depart1
kicker: ardel
title: Juno "Splice" Ardel
There she goes, haulers only. The cutting is yours until the tower. Do not follow her into the ring.

## rail-ghosts.say.depart
kicker: ardel
title: Juno "Splice" Ardel
Another train rolling. Pick your line, pick your cutting. You cannot reach every one, so do not try.

## rail-ghosts.say.alarme
kicker: lisk
title: Mara Lisk
Signal house on the east line. Something is in the ring. Guard, forward. I want to know what you saw before you tell me what you think.

## rail-ghosts.say.alarmw
kicker: lisk
title: Mara Lisk
Signal house on the west line has a contact in the ring. Guard to the tower. Count heads when you get there, and count twice.

## rail-ghosts.say.firstHit
kicker: haskett
title: Old Haskett
Look at the wreckage. Rolled aluminium, no stamp, no solder mark. Somebody is building relays for a line none of us laid, and they are doing it with Kiln's trains.

## rail-ghosts.say.armouredSoon
kicker: ardel
title: Juno "Splice" Ardel
Thirty seconds. Kiln is rolling an armoured set out of the roundhouse and up the road to your drop, with a detector at its head. Whatever you have left out in the open, move it.

## rail-ghosts.say.armoured
kicker: lisk
title: Mara Lisk
Armoured set is rolling. Hark first, guns behind it. Find whatever is eating my trains and put it on the ballast.

## rail-ghosts.say.armouredDown
kicker: ardel
title: Juno "Splice" Ardel
The armoured set is wreckage. The line is ours for as long as the haulers keep coming.

## rail-ghosts.say.won
kicker: ardel
title: Juno "Splice" Ardel
That is enough boxes on the ballast. Everything we pulled goes back to Haskett. He will want to look at every one of them.

## rail-ghosts.say.strikeLost
kicker: lisk
title: Mara Lisk
The raiders are down. Clear the line and put the timetable back on the board.

## rail-ghosts.say.timetableEnds
kicker: lisk
title: Mara Lisk
The last train has cleared the yard. Whoever was out there, they were too slow.

## rail-ghosts.debrief.win
kicker: Mission complete
title: The line runs short
topic: hacking
Enough trains were wrecked before the timetable ended. Haskett has the crates on his bench, and not one carries a maker's mark.

## rail-ghosts.debrief.lose
kicker: Mission failed
title: The timetable won
topic: hacking
The strike group was lost, or the last train cleared the yard before enough were wrecked. You cannot reach every line: choose a train, wait for it in the cutting outside the tower's ring, and leave it once it is wrecked. Keep out of the rings until you mean to be seen, and pack the Cache into a Caravan and move it away before the armoured train comes.
