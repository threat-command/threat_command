---
kind: cards
---

# Mission 1.4: Lift

The words of mission 1.4 (content/campaign/act1/lift.json). Same form as landfall.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `lift.brief`, `lift.objective.<id>`, `lift.say.<line>`, `lift.timer.<id>` for each shown timer, and `lift.debrief.win` / `lift.debrief.lose`.

## lift.brief
kicker: Mission 1.4
title: Lift
topic: basics
Saltreach is being emptied. Fifteen evacuee trucks wait on the north-west quay, in three convoys of five, and the last ship leaves the south harbour at a fixed hour. You have an escort and no base: two Menders, six Wardens, three Lancers, two Sabres and two Talons, with two Comets to follow later. A convoy moves one waypoint at a time, and only into a waypoint you hold: one of your units inside it and no hostile unit. Two roads lead south. The bridge road is shorter and a Kiln camp sits on it. The headland road is longer and starts clear. A convoy waiting at a waypoint is waiting for you. Enough trucks must reach the harbour before the last ship leaves. Lost trucks cost you the count, not the mission.

## lift.objective.quota
kicker: Primary
title: Get the trucks to the harbour
topic: basics
Get 9 trucks to the harbour on Easy, 11 on Normal or 12 on Hard before the last ship leaves. Move the escort onto the next waypoint and clear it, and the convoy behind you moves up.

## lift.objective.all
kicker: Optional
title: Leave nobody behind
topic: basics
Bring all fifteen trucks to the harbour. Once enough are in, the ship holds for the rest while all fifteen are still alive, until its hour.

## lift.timer.last
kicker: Timer
title: The last ship leaves in
topic: basics
Trucks still on the road when this runs out are left behind, and the lift fails if the harbour does not hold enough of them.

## lift.say.intro
kicker: quill
title: Lt. Dara Quill
Convoy marshal. Fifteen trucks, two roads, one ship. The bridge road is shorter and there is a Kiln camp at the sheds. The headland road is quiet, for now. My trucks go where you have already been. The Talons can look at either road in half a minute.

## lift.say.departA
kicker: quill
title: Lt. Dara Quill
First column rolling. Keep the next waypoint clear.

## lift.say.departB
kicker: quill
title: Lt. Dara Quill
Second column rolling, one waypoint at a time.

## lift.say.departC
kicker: quill
title: Lt. Dara Quill
Last column rolling. After this one, the quay is empty.

## lift.say.arriveA
kicker: quill
title: Lt. Dara Quill
First column at the harbour. Boats are loading.

## lift.say.arriveB
kicker: quill
title: Lt. Dara Quill
Second column at the harbour.

## lift.say.arriveC
kicker: quill
title: Lt. Dara Quill
Last column at the harbour.

## lift.say.wake
kicker: varga
title: Teo Varga
Those frames at the headland have woken. They are not shooting at us and they are not chasing anyone. They are building, and they have moved onto the causeway. Whatever road you were saving for the trucks, they are standing on it.

## lift.say.relays
kicker: varga
title: Teo Varga
Relays in the headland's west corner, with frames beside them that I don't recognise. They are not Kiln, and they are not ours.

## lift.say.comets
kicker: halloran
title: Commander Halloran
Two Comets coming to the quay. A bombing run cannot be stopped once it has dropped, so use them on the sheds camp or keep them back.

## lift.say.landingSoon
kicker: varga
title: Teo Varga
Kiln boats are coming in on the west shore, thirty seconds out. They will head for the sheds.

## lift.say.landing
kicker: varga
title: Teo Varga
Kiln landing party ashore. They are moving on the sheds.

## lift.say.allIn
kicker: quill
title: Lt. Dara Quill
Every truck is in. Nobody left on the road.

## lift.say.won
kicker: halloran
title: Commander Halloran
Enough trucks are aboard and the ship is clear. Those frames at the relays, Varga, I want everything you have on them.

## lift.say.holdBoats
kicker: quill
title: Lt. Dara Quill
Enough are aboard to sail. All fifteen are still rolling, so the ship holds until its hour. Bring the rest in.

## lift.say.tooFew
kicker: quill
title: Lt. Dara Quill
There are not enough trucks left to fill the ship. The lift is over.

## lift.say.escortLost
kicker: quill
title: Lt. Dara Quill
The escort is gone. Nobody is left to clear the road.

## lift.say.lastShip
kicker: quill
title: Lt. Dara Quill
The last ship is sailing, and we are not aboard it.

## lift.debrief.win
kicker: Mission complete
title: The ship sails full enough
topic: basics
Enough trucks reached the harbour. Varga's report on the frames building relays beside the headland road was passed up the chain unchanged.

## lift.debrief.lose
kicker: Mission failed
title: The lift fell short
topic: basics
The last ship left before enough trucks were aboard, or too many trucks were lost. A convoy moves only into a waypoint you hold, so keep the escort one waypoint ahead and clear it of hostile units. Menders keep the soldiers up, and the Comets are best spent on the sheds camp.
