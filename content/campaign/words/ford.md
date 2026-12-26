---
kind: cards
---

# Mission 1.2: The Ford

The words of mission 1.2 (content/campaign/act1/ford.json). Same form as landfall.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `ford.brief`, `ford.objective.<id>`, `ford.say.<line>`, `ford.timer.<id>` for each shown timer, and `ford.debrief.win` / `ford.debrief.lose`.

## ford.brief
kicker: Mission 1.2
title: The Ford
topic: basics
Kiln did not stop at the ridge. A Vanguard is massing on the east bank of the Calder, and the only ways over are the fords and one old bridge. Our relief column is nine minutes out, and until it lands the garrison at the west ford is all you have. Build up, hold the crossings, and when the column arrives take the fight to the Kiln camp across the river. Your orders will change when it does.

## ford.objective.hold
kicker: Primary
title: Hold until relief arrives
topic: basics
Survive until the timer runs out. The Vanguard comes round by the two dry fords, south-east and north-west, in waves, so keep your army between the crossings and your base, and let the batteries at the west ford do their share.

## ford.objective.outpost
kicker: Optional
title: Keep the ford outpost standing
topic: basics
The Fusion Plant and the two Rail Batteries at the west ford stay up until the relief arrives. Rail Batteries need power, so protect the plant first. The mission never waits on this one.

## ford.objective.cross
kicker: Primary
title: Destroy the Kiln camp
topic: basics
The relief has landed. Cross the river and take apart every Kiln building that counts for victory. Send the fresh column with your army rather than ahead of it.

## ford.timer.relief
kicker: Timer
title: Relief arrives in
topic: basics
The relief column lands on the west road when this runs out.

## ford.say.intro
kicker: halloran
title: Commander Halloran
The Calder is ours to hold until the relief lands. The ford outpost is already up. Build behind it.

## ford.say.wave
kicker: varga
title: Teo Varga
First Vanguard wave is at the south-east ford, coming round to your outpost. There'll be more, from both fords.

## ford.say.waveNorth
kicker: varga
title: Teo Varga
Vanguard crossing at the north-west ford. They're coming down on the base from above.

## ford.say.waveSouth
kicker: varga
title: Teo Varga
Another Vanguard wave at the south-east ford. Outpost side.

## ford.say.cannon
kicker: varga
title: Teo Varga
Careful. That Misfire Cannon belongs to nobody and shells everyone inside its ring, yours too. Pull back out, or get a soldier right up against it, where it can't aim.

## ford.say.cannonAgain
kicker: varga
title: Teo Varga
You've got people back inside that Misfire Cannon's ring. Pull them out, or get them right up against it.

## ford.say.outpostLost
kicker: halloran
title: Commander Halloran
The ford outpost is gone. Pull back to the base and hold there.

## ford.say.relief
kicker: halloran
title: Commander Halloran
Relief column on the west road. Hold is over. Now we cross.

## ford.say.bank
kicker: varga
title: Teo Varga
There's a relay on this bank, running hot, and nobody here ordered it. Kiln says it isn't theirs.

## ford.say.won
kicker: ostrow
title: Foreman-General Ostrow
You'll be sorry you ever saw this river. Something else is coming, and it is not mine.

## ford.say.lost
kicker: halloran
title: Commander Halloran
The line has broken. Fall back to the ships.

## ford.debrief.win
kicker: Mission complete
title: The Calder is ours
topic: basics
The Vanguard is broken and the Kiln camp is gone. On the far bank Varga found another relay, drawing power with nobody to run it.

## ford.debrief.lose
kicker: Mission failed
title: The ford is lost
topic: basics
The Vanguard overran the base before the relief arrived. Keep your army near the fords, put your defences where power can reach them, and try again.
