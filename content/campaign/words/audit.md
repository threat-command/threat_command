---
kind: cards
---

# Mission 4.2: Audit

The words of mission 4.2 (content/campaign/act4/audit.json). Same form as turbine-hall.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `audit.brief`, `audit.objective.<id>`, `audit.say.<line>`, `audit.timer.<id>` for each shown timer, and `audit.debrief.win` / `audit.debrief.lose`.

## audit.brief
kicker: Mission 4.2
title: Audit
topic: basics
FAULT LOG, Saltreach. Four leased Reactors feed your base from the old town round the harbour, and someone is leaning on the line. Four Fray cells are hiding in the town blocks, each inside a ring on your radar, and a Fray base on the far headland sends hackers to tap your Reactors. A tapped Reactor goes dark in spells and you brown out. An old Misfire Cannon that belongs to nobody stands on each side of the town. It shells anyone within 480, during the no-rush time too, so keep your distance or take it with a Stalker. Lead the search group into a ring and stay ten seconds: the cell inside is marked on the radar. Your Audit is the only unit that can see a hidden machine-hacker, so keep it with the army, and a free Mite beside a Tap flushes it. Every unit you build draws power, so choose what the grid can carry. The window shuts when the clock runs out.

## audit.objective.hunt
kicker: Primary
title: Find and destroy four cells
topic: basics
Keep a unit in each of the four rings for ten seconds to mark its cell on the radar. Only your Audit can see a cell that stands still, so bring it in with the army, then destroy every Jack and Wire.

## audit.objective.catch
kicker: Primary
title: Catch the runner
topic: basics
When three cells are down, the fourth runs for the Fray base along the shore, and it cannot hide while it moves. Catch it on the way. If it gets home, you have six minutes to hunt it in the Fray yard.

## audit.timer.window
kicker: Timer
title: Audit window
topic: basics
Counts down from the start of the mission. When it reaches zero the grid fault is final and the mission is lost. Easy gives twenty-four minutes, Normal twenty-two and Hard eighteen. If the runner gets home the clock restarts at six minutes.

## audit.timer.scanA
kicker: Timer
title: Scanning the first ring
topic: basics
Counts the ten seconds one of your units has stood in the ring beside the chandlery, in the town between your base and the harbour. If the unit leaves the ring, it starts again.

## audit.timer.scanB
kicker: Timer
title: Scanning the second ring
topic: basics
Counts the ten seconds one of your units has stood in the ring beside the net loft, on the road round the harbour. If the unit leaves the ring, it starts again.

## audit.timer.scanC
kicker: Timer
title: Scanning the third ring
topic: basics
Counts the ten seconds one of your units has stood in the ring beside the customs block, on the quay by the Fray road. If the unit leaves the ring, it starts again.

## audit.timer.scanD
kicker: Timer
title: Scanning the fourth ring
topic: basics
Counts the ten seconds one of your units has stood in the ring beside the ferry offices, on the quay by the Fray road. If the unit leaves the ring, it starts again.

## audit.say.intro
kicker: meridian
title: MERIDIAN
LEASED SUPPLY: 4 Reactors, line loss 11%. UNREGISTERED LOAD on line 2: cause not found. Window set. Four fault areas logged.

## audit.say.faults
kicker: meridian
title: MERIDIAN
FAULT AREAS 1 to 4 marked. Nearest: the ring beside the chandlery, 1,681 from your base. Search group dispatched. ETA to fault 1: 55 seconds.

## audit.say.pull
kicker: varga
title: Teo Varga
UNREGISTERED OPERATOR, if it must log me as something. I helped empty Pell Street in the first week of the war, and Old Mrs Ibsen would not leave her cat. She is in Cork Lane now, with the cat. I watched your trucks go past her door tonight. Whoever is in those four blocks is nineteen and has a laptop.

## audit.say.cannon
kicker: meridian
title: MERIDIAN
HAZARD: an unclaimed Misfire Cannon is ahead. It fires on anyone within 480, no-rush or not, and one shell can kill a Stalker. Go round it, or send a Stalker to take it.

## audit.say.foundA
kicker: meridian
title: MERIDIAN
CELL 1 located in the first ring. 3 or more hacker signatures, stationary, low emission. Audit required to engage.

## audit.say.foundB
kicker: meridian
title: MERIDIAN
CELL 2 located in the second ring. Hacker signatures, stationary. Audit required to engage.

## audit.say.foundC
kicker: meridian
title: MERIDIAN
CELL 3 located in the third ring. Hacker signatures, stationary. Audit required to engage.

## audit.say.foundD
kicker: meridian
title: MERIDIAN
CELL 4 located in the fourth ring. Hacker signatures, stationary. Audit required to engage.

## audit.say.runs
kicker: meridian
title: MERIDIAN
FAULT: last cell has broken cover and is moving for the Fray base. Motion defeats concealment. Pursuit authorised.

## audit.say.plea
kicker: varga
title: Teo Varga
Let it go home. One cell. They are children, and it is running for its mother's kitchen, not for a war. I know how that sounds, and I know what the log says. I am asking anyway.

## audit.say.home
kicker: meridian
title: MERIDIAN
The runner is inside the Fray yard and has gone to ground. Window restarted at six minutes. Hunt it where it stands.

## audit.say.leaseLost
kicker: meridian
title: MERIDIAN
LEASED REACTOR LOST. Supply reduced. Lease terms remain payable in full.

## audit.say.won
kicker: varga
title: Teo Varga
Four cells down. I will tell Mrs Ibsen the line is quiet. I will not tell her how. Log it however you like.

## audit.say.windowShut
kicker: meridian
title: MERIDIAN
The audit window has closed. Line loss now 40%. Leases forfeit.

## audit.say.lost
kicker: meridian
title: MERIDIAN
Base lost. Audit incomplete.

## audit.debrief.win
kicker: Mission complete
title: The line is quiet
topic: basics
All four Fray cells are gone and the leased Reactors are yours to run. The window closes clean, and the town's share of the line goes on the bill.

## audit.debrief.lose
kicker: Mission failed
title: The window shut
topic: basics
Either the clock ran out with a cell still hidden, or your base fell first. Send the Audit with the army into each ring and wait the ten seconds, then kill the cell before it moves. Keep a Mite near each leased Reactor, and watch what you build: every unit draws power.
