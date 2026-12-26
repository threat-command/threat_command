---
kind: cards
---

# Mission F: Restore

The words of the finale (content/campaign/act5/restore.json). One file for all three picks: the cards with a side suffix (`restore.brief.argent`, `restore.debrief.win.kiln` and so on) are read for that side, and the plain ones for every side. Compass words here are pinned in apps/game/tests/campaign/compassWords.test.ts. Keys: `restore.brief.<side>`, `restore.debrief.win.<side>`, `restore.debrief.lose`, `restore.objective.<id>`, `restore.timer.<id>`, `restore.say.<line>`.

## restore.brief.argent
kicker: Finale
title: Restore
topic: basics
Argent holds the home valley. Kiln and the Fray are on this channel for the first time, and they will fight beside you, not for you. The grid runs through two feeds. One feed is in the north-west, the other in the north-east. Both run to a core at the north dam, behind the Null Directive base, and the core's guard draws its power from them. Break the core and the load goes back to the houses it was taken from.

## restore.brief.kiln
kicker: Finale
title: Restore
topic: basics
Kiln holds the home valley. Argent and the Fray are on this channel with you, and they will move as they choose. The grid runs through two feeds. One feed is in the north-west, the other in the north-east. Both run to a core at the north dam, behind the Null Directive base, and the core's guard draws its power from them. Break the core and the load goes back to the houses it was taken from.

## restore.brief.fray
kicker: Finale
title: Restore
topic: basics
The Fray hold the home valley. Argent and Kiln are on this channel too, and each will fight its own way. The grid runs through two feeds. One feed is in the north-west, the other in the north-east. Both run to a core at the north dam, behind the Null Directive base, and the core's guard draws its power from them. Break the core and the load goes back to the houses it was taken from.

## restore.debrief.win.argent
kicker: Argent
title: The lamps came back
Argent held the valley, and the grid came back on at the north dam. Halloran's line stayed up through the shed. The load went back to the houses it was taken from, and nobody in them had to ask.

## restore.debrief.win.kiln
kicker: Kiln
title: The guns stayed hot
Kiln's turrets kept firing through the shed, grid or no grid. Ostrow held the valley, and the core came down under the guns. The load went back to the houses it was taken from.

## restore.debrief.win.fray
kicker: Fray
title: Nothing to cut
The Fray never ran on the grid, so the shed cost them nothing. Haskett's wires reached the core's maintenance channel first, and the core came down through it. The load went back to the houses it was taken from.

## restore.debrief.lose
kicker: Lost
title: The core sealed
MERIDIAN sealed the core before it fell. The load stays where it is, and the valley's lamps go out one street at a time. Try another side: the grid looks different from each one.

## restore.objective.restore
kicker: Primary
title: Break the core
topic: basics
Destroy the core at the north dam: the Core and the two Reactors that stand with it. The guard's Vetoes and the feeds are how it stays lit.

## restore.objective.feeds
kicker: Optional
title: Break both feeds
topic: basics
Destroy the Reactor at each feed. The first one down starts MERIDIAN's shed-load countdown. With both down, the core's guard has less power to draw on.

## restore.objective.relay
kicker: Optional
title: Reach the relay hall
topic: basics
Get a unit to the relay hall on the dam. The first one there opens the shore road. The hall does not need to be taken, only reached.

## restore.timer.lock
kicker: Timer
title: Core seal
topic: basics
Counts down to MERIDIAN sealing the core. If it runs out before the core falls, the mission is lost.

## restore.timer.shed
kicker: Timer
title: Load shed
topic: basics
Counts down to the shed. Power is cut to every human side for a while, and a wave leaves the core.

## restore.say.intro
kicker: varga
title: Teo Varga
Everyone on this channel. Three sides, one grid, and one core at the north dam. I know the maintenance hatch in, and I'll say where it is when it's time.

## restore.say.argentOpen
kicker: halloran
title: Commander Ines Halloran
Argent, this is Halloran. The Fray and Kiln are on the channel with us. Hold the valley, and don't wait on anyone to do it for you.

## restore.say.kilnOpen
kicker: ostrow
title: Foreman-General Brask Ostrow
Kiln, Ostrow. Argent and the Fray are on the line. They'll move when they move. We don't wait on them.

## restore.say.frayOpen
kicker: haskett
title: Old Haskett
Argent's got the lights, Kiln's got the guns, and we've got the wires. Keep the wires alive. That's all we've ever had.

## restore.say.pull
kicker: varga
title: Teo Varga
The feeds are the two ends of the reservoir. The first one you break makes it shed the load, so think about the second before you touch the first.

## restore.say.relay
kicker: varga
title: Teo Varga
There's a relay crew in the dam hall. First one there opens the shore road. Nobody has to take it. Just get there.

## restore.say.relayDone
kicker: varga
title: Teo Varga
The road's open. That's the first crew I've seen run from a door.

## restore.say.answer
kicker: meridian
title: MERIDIAN
OPERATOR VARGA: REGISTERED. The dam hall relay keeps 212 households lit. Count on file. Shore road: open.

## restore.say.shedWarn
kicker: varga
title: Teo Varga
It's shedding the load. Thirty seconds, and every human side on this channel goes dark. I told it you were here. It didn't ask.

## restore.say.shedNow
kicker: varga
title: Teo Varga
The lights are going. Keep your heads on, and keep moving.

## restore.say.shedArgent
kicker: halloran
title: Commander Ines Halloran
Our Sentinels just went dark. We're on the batteries. Keep the line, and don't let them see the gap.

## restore.say.shedKiln
kicker: ostrow
title: Foreman-General Brask Ostrow
The turrets are still firing, grid or no grid. Keep the guns hot and keep moving.

## restore.say.shedFray
kicker: haskett
title: Old Haskett
No grid to cut. We never had the lights, so there's nothing here for it to take.

## restore.say.won
kicker: varga
title: Teo Varga
The core's dark, and the load goes back to the houses it was taken from. Nobody asked a machine whether they could keep their lights on. That was the whole job.

## restore.say.lock
kicker: meridian
title: MERIDIAN
FAULT 0x9C: core sealed for review. Load held at the core. Mission logged as lost.

## restore.say.lost
kicker: meridian
title: MERIDIAN
FAULT 0x9D: operator base lost. Load held at the core. Mission logged as lost.
