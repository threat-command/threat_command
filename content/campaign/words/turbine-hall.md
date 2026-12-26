---
kind: cards
---

# Mission 2.4: Turbine Hall

The words of mission 2.4 (content/campaign/act2/turbine-hall.json). Same form as ford.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `turbine-hall.brief`, `turbine-hall.objective.<id>`, `turbine-hall.say.<line>`, `turbine-hall.timer.<id>` for each shown timer, and `turbine-hall.debrief.win` / `turbine-hall.debrief.lose`.

## turbine-hall.brief
kicker: Mission 2.4
title: Turbine Hall
topic: basics
Coldwater Basin feeds its valleys through six dam halls, and every node in them still answers to whoever is standing on it. Take three and hold them for three minutes. Argent and Kiln both want these valleys, and the machines are watching which halls you keep.

## turbine-hall.objective.hold
kicker: Primary
title: Hold three halls for three minutes
topic: basics
Own any three of the six dam halls at once. The timer runs while you have three, and starts again from zero when one falls. The halls cannot be destroyed, only taken.

## turbine-hall.timer.hold
kicker: Timer
title: Hold
topic: basics
Counts up to the mission's win while three halls are yours. It resets when one of them falls.

## turbine-hall.say.intro
kicker: ardel
title: Juno "Splice" Ardel
Six halls on six dams, and every one of them belongs to somebody else. Take three and sit on them.

## turbine-hall.say.pull
kicker: haskett
title: Old Haskett
Hall two's node is still warm. Nell Ruddock and I kept these halls running for six winters, and somebody has left the door open.

## turbine-hall.say.firstHall
kicker: haskett
title: Old Haskett
That's the one. Keep a Partisan on the node until the door is yours, and don't let anybody walk it off.

## turbine-hall.say.intercept
kicker: varga
title: Teo Varga
Argent channel, intercepted. Varga, to someone who isn't answering: "Their nodes read clean and ours read fault. Somebody tell me which of those is the lie."

## turbine-hall.say.meridian
kicker: meridian
title: MERIDIAN
FAULT 0x4B: dam hall nodes held by an unregistered owner, three of six. Repair crews dispatched from the empty valleys. Arrival in 30 seconds.

## turbine-hall.say.crews
kicker: haskett
title: Old Haskett
They're not repairing it. They're replacing us.

## turbine-hall.say.won
kicker: ardel
title: Juno "Splice" Ardel
Three halls for three minutes. The valley is ours to keep.

## turbine-hall.say.lost
kicker: ardel
title: Juno "Splice" Ardel
The base is gone. Get what is left out through the valley and go to ground.

## turbine-hall.debrief.win
kicker: Mission complete
title: The halls are ours
topic: basics
Three dam halls held for three minutes, and the repair crews came out to take them back too late. MERIDIAN logged every fault and fixed none of them.

## turbine-hall.debrief.lose
kicker: Mission failed
title: The base is lost
topic: basics
Argent and Kiln broke the base before the halls could be held. Take a Partisan to the nearest free node first, and keep the army between the valleys and your base.
