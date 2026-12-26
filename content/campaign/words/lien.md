---
kind: cards
---

# Mission 4.3: Lien

The words of mission 4.3 (content/campaign/act4/lien.json). Same form as deep-bore.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `lien.brief`, `lien.objective.<id>`, `lien.say.<line>`, `lien.timer.<id>` for each shown timer, and `lien.debrief.win` / `lien.debrief.lose`.

## lien.brief
kicker: Mission 4.3
title: Lien
topic: basics
Ironvale Yards is the last crossing between the grid and the two yards that feed it. Argent and Kiln are allied, and each has a lien point at its door: the north-west crossing at Argent's door and the south-east crossing at Kiln's. Hold a lien point with a unit inside it for thirty seconds and that side's power goes down. Holding the first one brings the other side's relief column to your base. You have to choose which side to cut first, and when to push one of them off the map.

## lien.objective.defeat
kicker: Primary
title: Defeat one of them
topic: basics
Destroy all of Argent or all of Kiln. You do not have to take both: the mission is won the moment either side is gone.

## lien.objective.lienA
kicker: Optional
title: Call the north-west lien
topic: basics
Hold the north-west crossing for thirty seconds. Argent's power goes down while it lasts.

## lien.objective.lienK
kicker: Optional
title: Call the south-east lien
topic: basics
Hold the south-east crossing for thirty seconds. Kiln's power goes down while it lasts.

## lien.timer.holdA
kicker: Timer
title: Holding north-west
topic: basics
Counts the thirty seconds a unit must stay inside the north-west crossing. It clears if the unit leaves.

## lien.timer.holdK
kicker: Timer
title: Holding south-east
topic: basics
Counts the thirty seconds a unit must stay inside the south-east crossing. It clears if the unit leaves.

## lien.timer.relief
kicker: Timer
title: Relief column
topic: basics
Counts down to the relief column leaving the other side's yard for your base.

## lien.say.intro
kicker: meridian
title: MERIDIAN
Lien filed. Supply to Ironvale Yards runs over two crossings: the north-west crossing at Argent's door and the south-east crossing at Kiln's. Both are 2,910 from your base, and both routes are the same length. Choose one.

## lien.say.varga
kicker: varga
title: Teo Varga
Halloran is in Argent's camp, next to Kiln's. She says the alliance is right, that the two sides together can break the machines, and she believes it. I believe her too. The lamps at the south-east crossing are kept lit by Mara Lisk's convoy crews, and nobody has asked them what they think of the alliance.

## lien.say.vargaLien
kicker: varga
title: Teo Varga
Somebody has called a lien. Whichever door it was, the side behind it is now off its own grid, and the other side will come to see what did it. Halloran said the alliance would hold. It is holding.

## lien.say.calledA
kicker: meridian
title: MERIDIAN
FAULT 0x2F: north-west lien held. Argent supply cut for the duration. Argent defences on low charge.

## lien.say.calledK
kicker: meridian
title: MERIDIAN
FAULT 0x3A: south-east lien held. Kiln supply cut for the duration. Kiln production slowed; its turrets run on their own cells.

## lien.say.answerKiln
kicker: meridian
title: MERIDIAN
OPERATOR VARGA: the north-west lien is logged, and it is answered from the Kiln yard. Relief column leaves in thirty seconds.

## lien.say.answerArgent
kicker: meridian
title: MERIDIAN
OPERATOR VARGA: the south-east lien is logged, and it is answered from the Argent yard. Relief column leaves in thirty seconds.

## lien.say.sendKiln
kicker: meridian
title: MERIDIAN
Relief column departed the Kiln yard for the Null Directive hollow. It is coming to keep the hamlets lit.

## lien.say.sendArgent
kicker: meridian
title: MERIDIAN
Relief column departed the Argent yard for the Null Directive hollow. It is coming to keep the hamlets lit.

## lien.say.offense
kicker: meridian
title: MERIDIAN
Joint offensive logged from the two empty yards. Both sides have stopped waiting to be answered. The next offensive is logged in three minutes.

## lien.say.won
kicker: meridian
title: MERIDIAN
Grid reconciled. One side is off the lines, and its households are back on the hamlets' load. The other side has been noted.

## lien.say.lost
kicker: meridian
title: MERIDIAN
Null Directive hollow lost. Load redistributed to the hamlets. Fault logged against slot 1.

## lien.debrief.win
kicker: Mission complete
title: One side is off the line
topic: basics
One side is defeated, and that is enough: the alliance over Ironvale Yards is broken, and the two yards no longer feed one grid between them.

## lien.debrief.lose
kicker: Mission failed
title: The hollow is lost
topic: basics
The offensives reached the Null Directive base and took it apart. Hold a lien point and cut a side's power before the next offensive reaches your hollow, or push to one side's base while its power is down.
