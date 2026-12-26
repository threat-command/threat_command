---
kind: cards
---

# Mission 1.5: Dark Harbour

The words of mission 1.5 (content/campaign/act1/dark-harbour.json). Same form as landfall.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `dark-harbour.brief`, `dark-harbour.objective.<id>`, `dark-harbour.say.<line>`, `dark-harbour.timer.<id>` for each shown timer, and `dark-harbour.debrief.win` / `dark-harbour.debrief.lose`.

## dark-harbour.brief
kicker: Mission 1.5
title: Dark Harbour
topic: basics
Marrowdyke is the coalition's last harbour on the Marches, and something has been counting its power. The same frames Varga saw at Saltreach are building a relay in the far north-east, and the harbour's grid is about to fail. When it does, your Fusion Plants go dark for four minutes and so does everything that needs them, while the frames come in over the dykes. Pick a general, set the defences, and last the dark. Then find the relay site and break it.

## dark-harbour.objective.prepare
kicker: Primary
title: Prepare for the fault
topic: basics
Power is about to fail for four minutes. Rail Batteries and Interceptors need power and will not fire without it, so build soldiers and vehicles that do not, and put them between the dykes and your base. Spend your money before the timer runs out.

## dark-harbour.objective.hold
kicker: Primary
title: Hold through the dark
topic: basics
The grid is down. Machine frames are crossing the west and east dykes in waves. Your batteries are off and the radar is dark, so keep your army together at the harbour and fight where the machines have to come to you.

## dark-harbour.objective.break
kicker: Primary
title: Break the relay site
topic: basics
Power is back. The machines' relay site is in the far north-east, with its own power source and guns. Destroy every building there. With the source gone, the frames lose their power as well.

## dark-harbour.timer.fault
kicker: Timer
title: Grid fault in
topic: basics
Your power fails for four minutes when this runs out.

## dark-harbour.timer.power
kicker: Timer
title: Power returns in
topic: basics
Your Fusion Plants come back when this runs out.

## dark-harbour.say.intro
kicker: varga
title: Teo Varga
Load figures on the harbour grid are being read from outside. Someone is measuring us. Get the defences up while we still have power.

## dark-harbour.say.warn
kicker: meridian
title: MERIDIAN
Harbour load: critical. Fault in forty-five seconds. Status: not a request.

## dark-harbour.say.fault
kicker: meridian
title: MERIDIAN
Harbour supply withdrawn. Duration: four minutes. Reason: unrequired.

## dark-harbour.say.waves
kicker: halloran
title: Commander Halloran
They're coming from both dykes now. Keep the army in one piece.

## dark-harbour.say.power
kicker: varga
title: Teo Varga
Power is back, and so is the radar. The frames came from the north-east, where I have a relay site on the scope. Take it apart.

## dark-harbour.say.last
kicker: varga
title: Teo Varga
One relay structure is still standing. I've marked it on your radar.

## dark-harbour.say.won
kicker: halloran
title: Commander Halloran
The relay is down and the frames have stopped. Someone out there built it for a reason, and we are going to find out why.

## dark-harbour.say.lost
kicker: halloran
title: Commander Halloran
The harbour is lost. Everyone to the boats.

## dark-harbour.debrief.win
kicker: Mission complete
title: The harbour holds
topic: basics
The fleet's power came back at the harbour, and the relay site that cut it is wreckage. The coalition's carriers are grounded for want of fuel and spares, and Argent now knows what those relays were for. It does not know who sent them.

## dark-harbour.debrief.lose
kicker: Mission failed
title: The harbour is lost
topic: basics
The machines overran the harbour while the power was out. Batteries and Interceptors do not fire in the dark, so build an army that does, keep it together, and try again.
