---
kind: cards
---

# Mission 2.5: Contagion

The words of mission 2.5 (content/campaign/act2/contagion.json). Same form as turbine-hall.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `contagion.brief`, `contagion.objective.<id>`, `contagion.say.<line>`, `contagion.timer.<id>` for each shown timer, and `contagion.debrief.win` / `contagion.debrief.lose`.

## contagion.brief
kicker: Mission 2.5
title: Contagion
topic: basics
The Null Directive's core sits under a base shield on Coldwater Basin. The shield hides the base from you until one of your units gets close: a unit that comes near sees through it, and the machines guarding the core are what keep you out. Build a Hailstorm and start a Contagion on that guard. It scraps the small machines and only wounds the big ones, which are up again in three seconds. Bring a large army, forty or so on Easy, and have it close when the strike lands, or wait and fire a second one.

## contagion.objective.core
kicker: Primary
title: Destroy the Null Directive core
topic: basics
Arm the Contagion and click the ring at the north end of the map on the radar. It kills the small guards and stops the big ones for a few seconds. It cannot hurt the core, so have a large army close to destroy it.

## contagion.objective.relay
kicker: Optional
title: Cut the relay in the inner hall
topic: basics
A machine crew is laying a relay at the inner hall. Destroy the crew before the relay reaches the valley's guns.

## contagion.objective.cell
kicker: Optional
title: Keep Haskett's cell standing for three minutes
topic: basics
The strike that MERIDIAN sends at the cell arrives 45 seconds after the fault is logged. Keep the cell's Hideout alive for three minutes after the strike spawns.

## contagion.timer.cellHold
kicker: Timer
title: Cell holds
topic: basics
Counts down from the strike's spawn. The cell's Hideout must still stand when it reaches zero.

## contagion.say.intro
kicker: ardel
title: Juno "Splice" Ardel
The base is a shield with a core under it, and our Hailstorm can only open a hole in that shield. Get the machines off the core first, then the army goes in.

## contagion.say.pull
kicker: haskett
title: Old Haskett
That's the inner hall, where Dov Ransome hung our first relay. Somebody is laying a new one over her work, and it will feed the valley's guns.

## contagion.say.relayCut
kicker: ardel
title: Juno "Splice" Ardel
Relay's dead. Nobody is powering those guns off that crew.

## contagion.say.waves
kicker: ardel
title: Juno "Splice" Ardel
Machines up the west valley, on a timetable. They're not stopping to fight the valley, they're coming for the home area.

## contagion.say.haskettFire
kicker: haskett
title: Old Haskett
Ardel's crew just put a Hailstorm on the grid. Now the grid has a name for my cell, and it isn't a friendly one.

## contagion.say.meridian
kicker: meridian
title: MERIDIAN
FAULT 0x5C: discharge from a Fray Hailstorm traced to the east valley. Source logged as fault. Strike group re-tasked to the cell. Arrival in 45 seconds.

## contagion.say.coreMarked
kicker: ardel
title: Juno "Splice" Ardel
The core is the ring at the north end of the map, and the guard around it just lit up on the radar. When the Hailstorm is ready, pick the Contagion and click the ring on the radar: it fires there without moving your view. It drops the little ones and only hurts the big ones, not for long, so have your people close before you fire.

## contagion.say.cellStrike
kicker: haskett
title: Old Haskett
Fourteen of my people are in that cell, and the grid wants them logged as a fault. Hold the Hideout up, and do something about the core while the shield has a hole in it.

## contagion.say.cellHeld
kicker: haskett
title: Old Haskett
The Hideout is still standing. Three minutes under that strike, and it held. Thank you.

## contagion.say.cellLost
kicker: haskett
title: Old Haskett
We're gone. The Hideout went down under the strike. It's on us that we didn't hold longer.

## contagion.say.won
kicker: ardel
title: Juno "Splice" Ardel
Core's down and the shield is dark. The grid ran its last fault through the machines and it got nothing back.

## contagion.say.wonCellLost
kicker: haskett
title: Old Haskett
The core is down, and it cost us the cell. MERIDIAN will log the cell as a fault for good. I'll remember whose fault it was.

## contagion.say.lost
kicker: ardel
title: Juno "Splice" Ardel
The base is gone. Get what is left out through the home valley and go to ground.

## contagion.debrief.win
kicker: Mission complete
title: The core is down
topic: basics
The Contagion held the machines off the core long enough for the army to reach it. The shield came down with it.

## contagion.debrief.lose
kicker: Mission failed
title: The base is lost
topic: basics
The strike waves broke the base before the core could be reached. Build the Hailstorm early, and keep the army at home between the waves and the base.
