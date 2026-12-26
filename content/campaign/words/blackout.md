---
kind: cards
---

# Mission 4.4: Blackout

The words of mission 4.4 (content/campaign/act4/blackout.json). Same form as lien.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `blackout.brief`, `blackout.objective.<id>`, `blackout.say.<line>`, `blackout.timer.<id>` for each shown timer, and `blackout.debrief.win` / `blackout.debrief.lose`.

## blackout.brief
kicker: Mission 4.4
title: Blackout
topic: basics
Brightmesa is a desert of mesas round a solar farm, with six bases in six canyon heads. Ours is in the north-west head. Argent's Command Hub is in the south-east head, behind a Mesh ring of guns that its own plants feed. The mast in our base fires a Blackout: for ten seconds every enemy is dark, defences, production and radar included. It charges for two and a half minutes. Push while the ring is dark.

## blackout.objective.hub
kicker: Primary
title: Take the Command Hub
topic: basics
Destroy Argent's Command Hub. When it goes, the two relays in its canyon head take over the ring, and those have to fall too.

## blackout.objective.relays
kicker: Primary
title: Take the relays
topic: basics
Destroy both relays. They sit in the Hub's canyon head, unarmed, and stay quiet until the failover. Above Easy the failover also stands up a guard at each. Each Blackout covers one push.

## blackout.objective.post
kicker: Optional
title: Clear the survey post
topic: basics
A survey post holds the road to the spoke mouth. Clearing it keeps the army on its way to the wall, the staging point for the gate.

## blackout.timer.island
kicker: Timer
title: Island clock
topic: basics
Counts down the time before Argent shuts the island. When it runs out, the mission is lost.

## blackout.say.intro
kicker: meridian
title: MERIDIAN
Blackout filed. Argent's Mesh ring is at the south-east head of Brightmesa, fed from three plants behind the Hub. Your mast is charged in two and a half minutes. The island clock is running.

## blackout.say.post
kicker: meridian
title: MERIDIAN
Survey post on the road to the spoke mouth. It is optional, and the wall is past it. Clear it and the army has an open road.

## blackout.say.varga
kicker: varga
title: Teo Varga
Most of the crew who kept this solar farm lit are in Argent's yard now. They ran it for twenty years. I know some of their names, and I know they were told the grid would be safe if they moved.

## blackout.say.ring
kicker: meridian
title: MERIDIAN
The Mesh ring at the south-east head: Rail Batteries and Interceptors, with a gate facing the spoke mouth. The wall is the staging point. A Blackout darkens every gun for ten seconds, so time it with your push. It is not the only way in, but going in while the guns are lit costs more.

## blackout.say.ready
kicker: meridian
title: MERIDIAN
Mast charged. Blackout ready. Ten seconds of dark for every enemy on the island. Recharge is two and a half minutes.

## blackout.say.postDone
kicker: meridian
title: MERIDIAN
Survey post cleared. The road to the wall is open.

## blackout.say.failoverVarga
kicker: varga
title: Teo Varga
I built the failover. The relays were meant to be a spare, in case the Hub was ever lost. I am sorry it works.

## blackout.say.failoverLog
kicker: meridian
title: MERIDIAN
OPERATOR VARGA: failover logged. The two relays in the Command Hub's canyon head are live and hold the ring. They are unarmed, and the guns around them still have power.

## blackout.say.relayGuard
kicker: meridian
title: MERIDIAN
The failover stood up a guard of Argent troops at each relay. Fight through them. A Blackout darkens the guns around them, not the troops.

## blackout.say.won
kicker: meridian
title: MERIDIAN
Command Hub and both relays down. Argent's ring is dark for good. Filed.

## blackout.say.islandShut
kicker: meridian
title: MERIDIAN
Island clock at zero. Shutdown of Brightmesa filed. Argent's grid is still running.

## blackout.say.lost
kicker: meridian
title: MERIDIAN
Operator unit lost. The grid is Argent's.

## blackout.debrief.win
kicker: Mission complete
title: Lights out
topic: basics
The Hub is down and both relays went with it. Argent's ring is dark for good, and nobody on the solar farm answers to it now.

## blackout.debrief.lose
kicker: Mission failed
title: Dark
topic: basics
The island clock ran out before the Hub fell, or the base went with it. The mast recharges on its own. The ring does not wait for it.
