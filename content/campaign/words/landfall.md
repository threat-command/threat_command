---
kind: cards
---

# Mission 1.1: Landfall

The words of mission 1.1 (content/campaign/act1/landfall.json). One card per key, in the form of content/help/u2050/first-game.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `landfall.brief`, `landfall.objective.<id>`, `landfall.say.<line>`, `landfall.timer.<id>` for each shown timer, and `landfall.debrief.win` / `landfall.debrief.lose`. On a `say` card the kicker is the speaker's id (a `person.<id>` card in people.md) and the title is the speaker's name. On an objective card the title is the objective as the panel shows it and the text is its hint. Keep each to a few plain sentences: a player reads them while a game runs.

## landfall.brief
kicker: Mission 1.1
title: Landfall
topic: basics
The treaty lapsed at midnight. By dawn a Kiln foundry crew had seized the south-east pit of the Redcut quarry, beside a grid relay that belongs to nobody. We land in the south-west pit, we build, and we show them the coalition keeps the peace here. You have a small landing party and a builder. Put up power and a supply line first, then a Muster Point. Between the two pits lies the old haul yard, with a quarry cannon and a War Factory that nobody holds. Kiln will test you, and not for several minutes.

## landfall.objective.establish
kicker: Primary
title: Establish the landing
topic: basics
Build a Fusion Plant first for power, then a Depot beside a supply dock for money, then a Muster Point to train soldiers.

## landfall.objective.mesh
kicker: Optional
title: Extend the Mesh
topic: basics
Build a Relay Pylon. Units fight farther inside the Mesh, so put it near your Command Hub. This one is optional: the mission never waits on it.

## landfall.objective.cannon
kicker: Optional
title: Take the quarry cannon
topic: basics
It shells everyone in range, but it cannot aim at soldiers right beside it. Walk Wardens up and capture it, and it fires on Kiln instead.

## landfall.objective.factory
kicker: Optional
title: Take the War Factory
topic: basics
While you hold it, it sends you Wardens and a Dart every minute. Walk a Warden up and capture it, then leave a few soldiers beside it.

## landfall.objective.hold
kicker: Primary
title: Hold the landing
topic: basics
Destroy the Kiln probe walking west down the haul road. Train Wardens and Lancers, keep them together and let it come to you.

## landfall.objective.break
kicker: Primary
title: Destroy the Kiln pit
topic: basics
Destroy every Kiln building that counts for victory. The pit is due east, across the haul yard. Select your soldiers, press {{key:order.attackMove}} and click it.

## landfall.timer.surge
kicker: Timer
title: Power surge in
topic: basics
When this runs out the relay in the works yard pulls the power from every base for a short while, yours and Kiln's. Powered defences go dark and so does everything that needs power. An army already at Kiln's ramp gets a free window, and a base you have not defended is open for the same time.

## landfall.say.intro
kicker: halloran
title: Commander Halloran
Landfall confirmed. Power and a supply line first, before Kiln notices us. The haul road east of the pit is the only way they can reach us.

## landfall.say.yard
kicker: varga
title: Teo Varga
I've marked the haul yard between the pits. An old quarry cannon, a War Factory, a supply dock. Nobody holds any of it. Kiln is a few minutes from moving. Take whichever you want first, or split the party and go for both.

## landfall.say.mesh
kicker: varga
title: Teo Varga
Our units shoot farther inside the Mesh. Put a Relay Pylon near the Hub and I'll carry it forward.

## landfall.say.cannon
kicker: varga
title: Teo Varga
The cannon is ours. Anything Kiln sends down the haul road walks under its guns, and the shared dock is safe now.

## landfall.say.factory
kicker: varga
title: Teo Varga
The War Factory is ours. Wardens and a Dart will arrive every minute. Keep a few soldiers beside it.

## landfall.say.probe
kicker: varga
title: Teo Varga
Movement at the Kiln gate. Infantry, coming down the haul road toward the landing.

## landfall.say.break
kicker: halloran
title: Commander Halloran
That was a test, and they failed it. Their pit is due east, past the haul yard. Take it apart.

## landfall.say.surge
kicker: varga
title: Teo Varga
That relay in the works yard is pulling power from everything. We lose ours in thirty seconds, and so do they. Be where you want to be when it goes.

## landfall.say.dark
kicker: varga
title: Teo Varga
Power is out on both sides. Anything that runs on it is dark until it comes back.

## landfall.say.last
kicker: varga
title: Teo Varga
One Kiln building is still standing. I've marked it on your radar.

## landfall.say.won
kicker: varga
title: Teo Varga
Odd. The relay in the works yard just switched itself on, and nobody touched it.

## landfall.say.lost
kicker: halloran
title: Commander Halloran
We've lost the landing. Everyone back to the ships.

## landfall.debrief.win
kicker: Mission complete
title: The landing holds
topic: basics
The Kiln pit is gone and the coalition holds the Redcut quarry. The relay in the works yard switched itself on, and nobody can say why.

## landfall.debrief.lose
kicker: Mission failed
title: The landing is lost
topic: basics
Kiln broke the landing. Build power and a supply line early, keep your soldiers together, and try again.
