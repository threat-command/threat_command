---
kind: cards
---

# Mission 3.4: Firebreak

The words of mission 3.4 (content/campaign/act3/firebreak.json). Same form as turbine-hall.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `firebreak.brief`, `firebreak.objective.<id>`, `firebreak.say.<line>`, `firebreak.timer.<id>` for each shown timer, and `firebreak.debrief.win` / `firebreak.debrief.lose`.

## firebreak.brief
kicker: Mission 3.4
title: Firebreak
topic: basics
The machines are wiring Brightmesa's solar farm into their grid, and when it comes online it feeds every foundry they hold. Six array blocks stand round the substation in the middle of the farm. Burn four of them down at the same time and the farm cannot carry the load. Two blocks lie near your base and open; the other four have machine guards. From seven minutes in, a repair crew walks out of the substation yard to every block you have burned, and a block it finishes is back. Your Firestorm fire leaves burning ground that lasts twice as long as other fire. Your own guns heat your units, and one left firing too long overheats and burns itself and the Kiln units beside it. A Brand's Thermal Purge throws all its heat off at once.

## firebreak.objective.burn
kicker: Primary
title: Burn four of the six blocks
topic: basics
Have four of the six blocks down at once before the farm clock runs out. Hold Ctrl and right-click a block to fire on it. Kill the repair crews. A group that overheats can destroy itself, so use the Brands' Thermal Purge in time.

## firebreak.timer.online
kicker: Timer
title: Farm online
topic: basics
Counts down from the start of the mission. When it reaches zero the machines have the farm on their grid and the mission is lost. Easy gives sixteen minutes, Normal fifteen and Hard fourteen.

## firebreak.timer.rebuild1
kicker: Timer
title: Block rebuilt
topic: basics
Counts the thirty seconds a repair crew has stood in the ring on the ruin of the block south-west of the substation. If the crew leaves the ring or dies, it starts again.

## firebreak.timer.rebuild2
kicker: Timer
title: Block rebuilt
topic: basics
Counts the thirty seconds a repair crew has stood in the ring on the ruin of the block south-east of the substation. If the crew leaves the ring or dies, it starts again.

## firebreak.timer.rebuild3
kicker: Timer
title: Block rebuilt
topic: basics
Counts the thirty seconds a repair crew has stood in the ring on the ruin of the block east of the substation. If the crew leaves the ring or dies, it starts again.

## firebreak.timer.rebuild4
kicker: Timer
title: Block rebuilt
topic: basics
Counts the thirty seconds a repair crew has stood in the ring on the ruin of the block north-east of the substation. If the crew leaves the ring or dies, it starts again.

## firebreak.timer.rebuild5
kicker: Timer
title: Block rebuilt
topic: basics
Counts the thirty seconds a repair crew has stood in the ring on the ruin of the block north-west of the substation. If the crew leaves the ring or dies, it starts again.

## firebreak.timer.rebuild6
kicker: Timer
title: Block rebuilt
topic: basics
Counts the thirty seconds a repair crew has stood in the ring on the ruin of the block west of the substation. If the crew leaves the ring or dies, it starts again.

## firebreak.say.intro
kicker: ostrow
title: Foreman-General Brask Ostrow
The farm goes live on their grid when that clock runs out. Six blocks round the substation. Four down at once and it browns out. I don't care which four, and I don't care how pretty it is. They're civilian buildings, so hold Ctrl and right-click one to fire on it.

## firebreak.say.pull
kicker: lisk
title: Mara Lisk
That block, there, runs the cold room at Hollin Cross infirmary. Odile Ferrant keeps eleven beds on it. Your Brands are a minute out. I'll say it plain: if it burns, her ward goes to the generator, and I've counted the fuel.

## firebreak.say.fire
kicker: ostrow
title: Foreman-General Brask Ostrow
Your Embers and Brands leave fire on the ground where they land, sixteen seconds of it, a small patch each. A machine standing in it burns. Lay it where a crew will have to stand, or shoot the crew.

## firebreak.say.firstDown
kicker: lisk
title: Mara Lisk
It's down. Ferrant has the ward on the generator now, nine hours of fuel, and I have a convoy that can reach her in six. That's the arithmetic. Don't make it worse by stopping at one.

## firebreak.say.twoDown
kicker: ostrow
title: Foreman-General Brask Ostrow
Two. The guarded four are where the rest of them stand, so choose which two you can afford to take. Mind the clock.

## firebreak.say.repairs
kicker: meridian
title: MERIDIAN
FAULT 0x84: array capacity below plan. Repair protocol armed. Crews will be dispatched to each failed block.

## firebreak.say.crews
kicker: meridian
title: MERIDIAN
Repair crews have left the substation yard for the failed blocks. Estimated restoration: 30 seconds on site.

## firebreak.say.rebuilt
kicker: meridian
title: MERIDIAN
Block restored. Array capacity recovered.

## firebreak.say.won
kicker: lisk
title: Mara Lisk
Four down, and the grid is off this whole side of the mesa. Hollin Cross will be dark tonight, and I'll be there before the generator runs dry. Ostrow says that's the price. I'd like it written down that I paid it too.

## firebreak.say.online
kicker: meridian
title: MERIDIAN
The farm is online. Load transferred to the grid.

## firebreak.say.lost
kicker: ostrow
title: Foreman-General Brask Ostrow
The base is gone. Nothing left to burn with.

## firebreak.debrief.win
kicker: Mission complete
title: The farm is dark
topic: basics
Four of the six array blocks were down at once, and the farm could not carry the machines' load. Hollin Cross has its generator and a convoy on the road.

## firebreak.debrief.lose
kicker: Mission failed
title: The farm came online
topic: basics
Either the farm clock ran out with fewer than four blocks down, or the base fell first. Take the two open blocks early, then the guarded pair that is nearest, and keep the repair crews off the ruins: shoot them, or put fire where they will stand.
