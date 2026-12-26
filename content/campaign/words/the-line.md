---
kind: cards
---

# Mission 3.3: The Line

The words of mission 3.3 (content/campaign/act3/the-line.json, written by tools/mission/act3/theLine.ts). Same form as redcut.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `the-line.brief`, `the-line.objective.<id>`, `the-line.say.<line>`, `the-line.timer.<id>` for each shown timer, and `the-line.debrief.win` / `the-line.debrief.lose`.

## the-line.brief
kicker: Mission 3.3
title: The Line
topic: basics
The machines are wiring Ashgrove Interchange to the grid, and a line crew is walking the motorway to do it: two Assemblers and the guns that go with them. At each of four stops the crew halts for one minute while an Assembler builds a relay, a Reactor and a Sentinel, and then it moves on. At the overpass it splits. One half goes west toward the Drone Tower and the motorway end beyond it, the other north toward the War Factory and the motorway end beyond it. You have no base, only the Forge Crawler, which builds Rams and Breakers while it moves and mends vehicles beside it. With no Drill Yard, the Stoker and Conscription cards at Rank 2 do nothing for you: Smoke Line works in the field. The motorway's own cannons fire at anyone on it, the crew included. Destroy both Assemblers. If either branch finishes its last relay, or the Crawler is lost, the line is closed.

## the-line.objective.cut
kicker: Primary
title: Destroy both Assemblers
topic: basics
Kill both Assemblers before either builds its last relay. Meet the whole crew early at the overpass, or take it later on its two branches, one half at a time. Do not lose the Forge Crawler, your only factory.

## the-line.objective.scout
kicker: Optional
title: See the overpass
topic: basics
Take any unit to the ring at the overpass. Every route the crew can take crosses it, and from there you can see which way you would rather meet them. The cannons that stand on the motorway fire at anyone close, so keep clear of them.

## the-line.timer.stop1
kicker: Timer
title: Relay 1 up in
topic: basics
The crew has stopped on the motorway below the overpass. When this runs out an Assembler builds the first relay, and the crew moves on to the overpass.

## the-line.timer.stop2
kicker: Timer
title: Relay 2 up in
topic: basics
The crew has stopped at the overpass. When this runs out the second relay goes up and the crew splits, one half for each branch.

## the-line.timer.stop3a
kicker: Timer
title: Relay 3 (Drone Tower branch) up in
topic: basics
The Assembler of the Drone Tower branch has stopped short of the tower. Kill it before this runs out and no relay goes up.

## the-line.timer.stop4a
kicker: Timer
title: Last relay (Drone Tower branch) up in
topic: basics
The Assembler of the Drone Tower branch has stopped at the motorway end. When this runs out its last relay stands and the line is closed.

## the-line.timer.stop3b
kicker: Timer
title: Relay 3 (War Factory branch) up in
topic: basics
The Assembler of the War Factory branch has stopped short of the factory. Kill it before this runs out and no relay goes up.

## the-line.timer.stop4b
kicker: Timer
title: Last relay (War Factory branch) up in
topic: basics
The Assembler of the War Factory branch has stopped at the motorway end. When this runs out its last relay stands and the line is closed.

## the-line.say.intro
kicker: ostrow
title: Foreman-General Brask Ostrow
They're wiring the interchange. Cut the line before it closes. You have a Crawler, an army and no yard, so decide where you meet them and go.

## the-line.say.pull
kicker: lisk
title: Mara Lisk
Those suburbs were my convoys' last stop before home. Wren Tolliver baked for the drivers on Tannery Row, and she left a loaf on the sill every night of the strikes. I am not letting a line crew walk past her door. Follow them.

## the-line.say.street
kicker: lisk
title: Mara Lisk
The northern half is the one heading for Tannery Row. Wren's bakery is two streets past that factory. I'll stay on that branch, whatever you choose to do about the other.

## the-line.say.relay1
kicker: meridian
title: MERIDIAN
Relay 1 energised on the motorway below the overpass. Line crew advancing to the overpass.

## the-line.say.relay2
kicker: meridian
title: MERIDIAN
Relay 2 energised at the overpass. Line crew dividing: one branch to the Drone Tower, one to the War Factory above the overpass.

## the-line.say.relay3a
kicker: meridian
title: MERIDIAN
Relay 3 energised short of the Drone Tower. Tower branch advancing to the motorway end.

## the-line.say.relay3b
kicker: meridian
title: MERIDIAN
Relay 3 energised short of the War Factory. Factory branch advancing to the motorway end.

## the-line.say.lasta
kicker: meridian
title: MERIDIAN
Relay 4 energised at the motorway end beyond the Drone Tower. Interchange connected to the grid.

## the-line.say.lastb
kicker: meridian
title: MERIDIAN
Relay 4 energised at the motorway end beyond the War Factory. Interchange connected to the grid.

## the-line.say.scouted
kicker: ostrow
title: Foreman-General Brask Ostrow
You see it now. Two roads off that overpass and one army. Whichever half you let walk, you are racing it.

## the-line.say.westDown
kicker: lisk
title: Mara Lisk
One Assembler down on the Drone Tower branch. Count the crew that's left, not the one you've beaten. I'd rather not guess at the other half.

## the-line.say.southDown
kicker: lisk
title: Mara Lisk
The Assembler on the War Factory branch is gone. Tannery Row keeps its lights, then. Thank you. Now the other one.

## the-line.say.won
kicker: lisk
title: Mara Lisk
Both Assemblers gone, and nobody wiring Ashgrove to anything. I'll walk Tannery Row tonight and tell Wren the line stopped at her factory. She'll want to know who to feed.

## the-line.say.lostCrawler
kicker: ostrow
title: Foreman-General Brask Ostrow
The Crawler is gone, and with it every Ram and Breaker you'd have built. No yard, no army. Pull back what you can.

## the-line.debrief.win
kicker: Mission complete
title: The line is cut
topic: basics
Both Assemblers destroyed, and the interchange is no closer to the grid than it was at dawn. The Forge Crawler kept building as it moved.

## the-line.debrief.lose
kicker: Mission failed
title: The line is closed
topic: basics
Either a branch finished its last relay or the Forge Crawler was lost. Meet the crew at the overpass under one relay, or catch a branch at its stop before the timer runs out, and keep the Crawler behind the army.
