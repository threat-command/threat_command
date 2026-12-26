---
kind: cards
---

# Mission 3.5: Deep Bore

The words of mission 3.5 (content/campaign/act3/deep-bore.json). Same form as redcut.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `deep-bore.brief`, `deep-bore.objective.<id>`, `deep-bore.say.<line>`, `deep-bore.timer.<id>` for each shown timer, and `deep-bore.debrief.win` / `deep-bore.debrief.lose`.

## deep-bore.brief
kicker: Mission 3.5
title: Deep Bore
topic: basics
Kiln's Fusion Silo stands at the home pit, five minutes from its first charge. Its Deep Bore draws a line under the ground, and everything the line passes under is collapsed. The machines' grid runs through three cores on the east rim, behind their base. Cut all three and the valley goes dark. It fires once every five minutes, so one charge can take two cores and the second must come before the machines reach the silo.

## deep-bore.objective.hub
kicker: Primary
title: Break the grid hub
topic: basics
Destroy all three grid cores on the east rim, with the Deep Bore or with your army. Guards stand over each. Keep the silo powered until the line reaches its end: a power cut or a hack loses the charge.

## deep-bore.objective.find
kicker: Optional
title: Find the cores
topic: basics
Take any unit to the ring south of the machine base. From there the cores and their guards show on the radar, and the silo has a line to aim at.

## deep-bore.timer.strike
kicker: Timer
title: Strike teams in
topic: basics
Counts down to the first strike team leaving its canyon for the silo. A second team follows a minute after the first.

## deep-bore.say.intro
kicker: ostrow
title: Foreman-General Brask Ostrow
The silo's charging. Five minutes, then one line under the ground takes out whatever it passes. The machines built their grid round three cores on the east rim, and we are going to cut it.

## deep-bore.say.pull
kicker: ostrow
title: Foreman-General Brask Ostrow
The silo needs a line to aim at. Get a unit to the ring south of their base and we'll have one.

## deep-bore.say.look
kicker: lisk
title: Mara Lisk
The night ward at Bell Hollow runs off that hub, and so does the pump that keeps its lights on. I counted the beds before we came up here. Whatever we draw, I want the ward to keep its lights.

## deep-bore.say.ask
kicker: lisk
title: Mara Lisk
Ostrow, when the grid goes dark, what happens to Bell Hollow?

## deep-bore.say.piece
kicker: lisk
title: Mara Lisk
That's one core down, and the ward's lights flickered and held. Good. Now the silo has to last for the second line.

## deep-bore.say.warn
kicker: meridian
title: MERIDIAN
FAULT 0x73: grid hub breached by an unregistered charge. The silo is logged as the source. Strike teams released from the north-west canyon. Arrival in 30 seconds.

## deep-bore.say.warnLate
kicker: meridian
title: MERIDIAN
FAULT 0x73: an unregistered charge is building against the grid hub. The silo is logged as the source. Strike teams released from the north-west canyon. Arrival in 30 seconds.

## deep-bore.say.go
kicker: meridian
title: MERIDIAN
Strike team departed its canyon for the silo. Recovery order: silo, then the charge that fired it.

## deep-bore.say.siloLost
kicker: ostrow
title: Foreman-General Brask Ostrow
The silo's gone and the hub is still standing. We have no line to cut it with. Fall back and rebuild the charge.

## deep-bore.say.lost
kicker: ostrow
title: Foreman-General Brask Ostrow
The base is gone. Pull back what is left and regroup.

## deep-bore.say.won
kicker: lisk
title: Mara Lisk
The grid's broken. Bell Hollow's still lit, on the generator they kept for the ward, and the rest of the towns will sit in the dark for a while. I'll count every one of them, and I'll bring the lights back myself.

## deep-bore.debrief.win
kicker: Mission complete
title: The grid hub is cut
topic: basics
All three grid cores are down. The machines' line across the valley is dark, and the silo's charge is the last one Kiln had to spend on it.

## deep-bore.debrief.lose
kicker: Mission failed
title: The charge is lost
topic: basics
The silo fell while the grid hub still stood, or the base was lost first. Keep the silo alive through the second charge, or send the army to the cores before the strike teams reach the silo.
