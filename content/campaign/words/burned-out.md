---
kind: cards
---

# Mission 2.3: Burned Out

The words of mission 2.3 (content/campaign/act2/burned-out.json). Same form as pine-recon.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `burned-out.brief`, `burned-out.objective.<id>`, `burned-out.say.<line>`, `burned-out.timer.<id>` for each shown timer, and `burned-out.debrief.win` / `burned-out.debrief.lose`.

## burned-out.brief
kicker: Mission 2.3
title: Burned Out
topic: basics
The smoke from the Tolliver Yard has been seen. Argent is hunting the cell on a timetable: aircraft first to look, then Warden squads on the roads, and when the noose closes everything they have converges on the yard. You cannot hold it and you cannot rebuild it, because the cell has no cash for a new Hideout. You can only carry the one you have. Pack the Hideout into a Caravan, drive it to one of the two pockets ringed on the map (Marl Pit by the old saw dock, or Millrace Flat down the road by the mill), unpack it there and keep it standing for sixty seconds. Both pockets are a long drive on a slow Caravan. The first time the Hideout packs, Argent's air will sweep for the nearer pocket. You fly Sky Rats: the Gnats are fast, so scout with them. Past Easy the noose closes sooner and the squads are bigger. Kiln has an army at the far end of that road, and it will not stay quiet for long.

## burned-out.objective.leave
kicker: Primary
title: Pack the Hideout and leave
topic: basics
Select the Hideout and pack it. It becomes a Caravan in six seconds, and while it is packed it counts for the cell like a building. Keep the Caravan on the road and escort it.

## burned-out.objective.settle
kicker: Primary
title: Settle in a pocket
topic: basics
Unpack the Caravan inside either ringed pocket and keep the Hideout standing there for sixty seconds. If the Hideout dies or packs again, the count starts over. If the noose runs out while no Hideout stands in a pocket, the cell is found and the mission is lost.

## burned-out.timer.noose
kicker: Timer
title: Noose closes
topic: basics
When this runs out, Argent's aircraft and Warden squads all converge on the old yard. If no Hideout stands in a pocket by then, the mission is lost.

## burned-out.timer.sweepIn
kicker: Timer
title: Air sweep in
topic: basics
Argent's aircraft will sweep the nearer pocket when this runs out. Fight them there, or turn for the farther pocket.

## burned-out.timer.settleMarl
kicker: Timer
title: Settling at Marl Pit
topic: basics
The Hideout must stay standing in the pocket until this runs out. If it falls or packs, the count starts again.

## burned-out.timer.settleMill
kicker: Timer
title: Settling at Millrace Flat
topic: basics
The Hideout must stay standing in the pocket until this runs out. If it falls or packs, the count starts again.

## burned-out.say.intro
kicker: ardel
title: Juno "Splice" Ardel
They know we are here, so we are leaving. One Hideout, one road, two places left to put it down. Pick one and make them chase.

## burned-out.say.smoke
kicker: haskett
title: Old Haskett
They've seen the smoke. Forty years I mended the lines out of Tolliver Yard, and Wren's press is still under the tarp by the bench. It stays. I'll tie the last rope on the Caravan myself.

## burned-out.say.pockets
kicker: ardel
title: Juno "Splice" Ardel
Marl Pit is the nearer one, by the old saw dock. Millrace Flat is further down the same road, past the mill, and nearer to Kiln. Nobody has ever called either of them home.

## burned-out.say.packed
kicker: haskett
title: Old Haskett
That's the Hideout on the road, then. Don't look back at the yard, Juno. I did, and it was worth it, but I'd rather you kept your eyes on the road.

## burned-out.say.intercept
kicker: varga
title: Teo Varga (Argent channel, intercepted)
All flights: the Fray are moving house. Sweep the nearer pocket in thirty seconds. Anything with a rotor, anything that is not ours. I have flown that road. They are not hiding from us, they are leaving us a thing to follow, and I do not like how much of it I understand.

## burned-out.say.sweep
kicker: varga
title: Teo Varga (Argent channel, intercepted)
Mantis flight is over the nearer pocket. If they went the other way, they are further from help than I would be.

## burned-out.say.squad
kicker: varga
title: Teo Varga (Argent channel, intercepted)
Warden squad one is on the mill road, and a second is behind it. Take the yard first. Whatever they left in it is theirs to lose.

## burned-out.say.closing
kicker: ardel
title: Juno "Splice" Ardel
The noose has closed. Everything Argent owns is heading for the old yard, and the yard is empty. Get the Hideout down, now.

## burned-out.say.won
kicker: haskett
title: Old Haskett
She's standing. A new roof and a new road, and not a thing in it that is mine to patch. That will do, Juno. That will do.

## burned-out.say.burned
kicker: ardel
title: Juno "Splice" Ardel
The noose closed on an empty road. There is nowhere left to put it down.

## burned-out.say.lost
kicker: ardel
title: Juno "Splice" Ardel
The cell is gone. Nothing is left to carry anywhere.

## burned-out.debrief.win
kicker: Mission complete
title: A new roof
topic: basics
The Hideout stands in its new pocket and the cell is off the map Argent was drawing. Varga's voice on the intercepted channel stayed in the cell's heads: she was following the road and she knew it.

## burned-out.debrief.lose
kicker: Mission failed
title: The noose closed
topic: basics
The Hideout was caught on the road or the cell fell before it settled. Pack it early, scout both pockets with the Gnats and escort the Caravan, which is slow and unarmed. The air sweep goes for the nearer pocket the first time you pack. Fight through it, or turn for the farther one.

## burned-out.debrief.lose.noHideout
kicker: Mission failed
title: The Hideout is gone
topic: basics
The Caravan that carries your Hideout, or the Hideout itself, was destroyed, and nobody can build another. Keep it behind your fighters on the road.

## burned-out.say.noHideout
kicker: haskett
title: Old Haskett
That was the Hideout. There's no building another out here, Juno. Nowhere left to set up. It's over.
