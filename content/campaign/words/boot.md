---
kind: cards
---

# Mission 4.1: Boot

The words of mission 4.1 (content/campaign/act4/boot.json). Same form as deep-bore.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `boot.brief`, `boot.objective.<id>`, `boot.say.<line>`, `boot.timer.<id>` for each shown timer, and `boot.debrief.win` / `boot.debrief.lose`.

## boot.brief
kicker: Mission 4.1
title: Boot
topic: basics
MERIDIAN keeps the lights on in Hollowmere's six hamlets, and for the first time you are MERIDIAN's hands. You have one Assembler, one Reactor at the south-west hamlet's substation and five thousand in credits. Build a Core, a Fabricator and four Reactors, and keep the grid up: if the hamlets draw more than your Reactors make for more than a short while, the grid is declared faulted and the boot is lost. The hollow to the east has two supply docks and three mouths to hold. The hamlet has a dock beside the Reactor and no walls. Either is a place to start.

## boot.objective.boot
kicker: Primary
title: Boot a base
topic: basics
Start with the Core, then get a Fabricator and four Reactors standing, and keep the grid up until the load is carried. Units and most buildings draw power, so add a Reactor before you add either.

## boot.objective.hollow
kicker: Optional
title: Reach the hollow
topic: basics
Take any unit to the shown ring in the hollow, east of the hamlet. The hollow has two supply docks and three mouths, and it is the safer place to build.

## boot.timer.fault
kicker: Timer
title: Grid fault in
topic: basics
Counts down while your power is short, and starts over the moment supply returns. When it reaches zero the grid is declared faulted and the boot is lost. Build a Reactor, or stop drawing: a Reactor makes six, a Writ draws six.

## boot.timer.carry
kicker: Timer
title: Load carried in
topic: basics
Counts down to the end of the first carried load. Once it is up, and the base stands, the boot is complete.

## boot.say.intro
kicker: meridian
title: MERIDIAN
BOOT LOG 0x01: 1 Assembler, 1 Reactor. Load: Hollowmere south-west, 212 households, supply 0. Required: Core, Fabricator, 4 Reactors. Grid fault limit: set by the operator's level.

## boot.say.pull
kicker: meridian
title: MERIDIAN
Site survey: the hollow east of the hamlet has two supply docks and three mouths. The hamlet has one dock. Choice logged to the operator.

## boot.say.varga
kicker: varga
title: Teo Varga
I can see Hollowmere's load figures from outside, and your channel is the only one that answers. I know the south-west hamlet. Aldous Reen keeps the lodge there, and he leaves a lamp in the window all night. I'd like it to still be lit when this is done.

## boot.say.hollow
kicker: meridian
title: MERIDIAN
Operator unit in the hollow. Two docks, three mouths. Logged.

## boot.say.dim
kicker: meridian
title: MERIDIAN
POWER DEFICIT: load exceeds supply. The fault countdown is running. Any Reactor ends it.

## boot.say.load
kicker: meridian
title: MERIDIAN
Hamlet load transferred to operator: Writ frames, now drawing from your grid. Each is guarding the hamlet it was taken from.

## boot.say.answer
kicker: varga
title: Teo Varga
It's guarding the hamlet. Nobody asked it to. And now every frame is yours to feed.

## boot.say.fault
kicker: meridian
title: MERIDIAN
FAULT 0x41: grid deficit exceeded the limit. Hollowmere declared dark. Boot cancelled.

## boot.say.won
kicker: varga
title: Teo Varga
The lamp in Aldous Reen's window is still lit. I could see it from here. Whatever it is, it kept to its word.

## boot.say.lost
kicker: meridian
title: MERIDIAN
Operator has no structures and no units. Boot cancelled.

## boot.debrief.win
kicker: Mission complete
title: The grid holds
topic: basics
The Core, the Fabricator and four Reactors stand, and the hamlet's load was carried without a grid fault. Every unit draws power, a Reactor makes it, and the base has to grow in that order.

## boot.debrief.lose
kicker: Mission failed
title: Grid fault
topic: basics
The grid ran short for longer than the limit. Build Reactors before units, and watch the fault timer: it starts over the moment supply returns.

## boot.debrief.lose.lost
kicker: Mission failed
title: Base lost
topic: basics
The Core and every other building that keeps you in the fight were destroyed. Build away from trouble, and keep a unit near the base.

## boot.debrief.lose.noBuilder
kicker: Mission failed
title: Nothing left to build with
topic: basics
The Assembler was lost before a Core was standing, and only a Core can make another. Keep it out of the line of fire until the Core is up.

## boot.say.noBuilder
kicker: meridian
title: MERIDIAN
No Assembler and no Core. Nothing can be built. Boot cancelled.
