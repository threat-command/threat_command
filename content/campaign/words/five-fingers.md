---
kind: cards
---

# Mission 2.1: Five Fingers

The words of mission 2.1 (content/campaign/act2/five-fingers.json). Same form as burned-out.md: a `## <key>` line, then `kicker:`, `title:` and `topic:` lines, then the text. Keys: `five-fingers.brief`, `five-fingers.objective.<id>`, `five-fingers.say.<line>`, `five-fingers.timer.<id>` for each shown timer, and `five-fingers.debrief.win` / `five-fingers.debrief.lose`.

## five-fingers.brief
kicker: Mission 2.1
title: Five Fingers
topic: hacking
The cell has made a camp on the wrecked relay site at Marrowdyke, with Jacks already out toward the yards (four on Easy and Hard, six on Normal, where twelve Barbs guard the camp too) and no factory at all: the ChopShop is closed to you here. Your Tinkers can raise a Camp for more Jacks and Partisans. Kiln keeps five motor pools around the quarter, a few trucks and a light guard at each. A Jack's Override turns a Kiln vehicle on the spot, and for this fight the vehicle stays yours until it dies. Walk Jacks into three of the pools and take a truck from each. The moment Kiln sees what you have done it will send a column, with a detector, to take them back. Then break the Kiln base at the old harbour.

## five-fingers.objective.fingers
kicker: Primary
title: Take trucks from three pools
topic: hacking
Own a vehicle from three of the five pools at once. Walk a Jack up close, press Override and click a Kiln hauler, Ram or Thresher. Override recharges for 45 seconds. Kiln refills an emptied pool later.

## five-fingers.objective.break
kicker: Primary
title: Break the Kiln base
topic: basics
Once three pools are yours, Kiln sends a recovery column. Beat it, then destroy everything Kiln holds at the old harbour.

## five-fingers.timer.resupply
kicker: Timer
title: Kiln resupply
topic: basics
When this runs out, Kiln refills every pool that has been emptied. Trucks you already hold stay yours.

## five-fingers.timer.recovery
kicker: Timer
title: Recovery column
topic: basics
Kiln's recovery column leaves its gate when this runs out, with a detector, so your Jacks cannot hide near it. Get your armour in its way.

## five-fingers.say.intro
kicker: ardel
title: Juno "Splice" Ardel
No factory, no problem. Kiln has five yards full of trucks and a Jack can turn one in a breath. Take them quietly, and take enough of them that Kiln misses them.

## five-fingers.say.yard
kicker: haskett
title: Old Haskett
There's a Kiln hauler at the north yard with its engine running and one bored guard. Those trucks carry the food for the families from Saltreach, in tents on the salt pans with no power since the grid went quiet. Go and get it, Juno.

## five-fingers.say.stolen
kicker: haskett
title: Old Haskett
That's one of theirs turning your colour, and I saw it. Dessa Quill keeps the tally at the Saltreach tents, and she counts better than Kiln does. Bring her the tins and she'll feed every one of them.

## five-fingers.say.notice
kicker: lisk
title: Mara Lisk
Three of my pools are empty and I have not signed for a thing. Recovery column to the gate, and a Hark with it, so the thieves have nowhere left to stand. I want every truck counted back, twice.

## five-fingers.say.column
kicker: ardel
title: Juno "Splice" Ardel
The Kiln column is out of the gate with a detector. Your Jacks cannot hide near it, so keep them behind the guns, and keep the trucks you took between that column and our base.

## five-fingers.say.resupply
kicker: lisk
title: Mara Lisk
Refill every pool that was emptied. They have more Jacks than I have patience, and I have more trucks than they have Jacks.

## five-fingers.say.won
kicker: haskett
title: Old Haskett
The old harbour is quiet, and the tents have food tonight. Whatever they say about us in the Marches after this, I will remember the haulers coming up the road with their lights on.

## five-fingers.say.lost
kicker: ardel
title: Juno "Splice" Ardel
The camp is gone. There is nothing left to turn a truck with.

## five-fingers.debrief.win
kicker: Mission complete
title: Trucks for the tents
topic: hacking
Three pools were turned, the recovery column was beaten and the Kiln base is out. The food reached Saltreach, and Lisk now knows what a Jack is for.

## five-fingers.debrief.lose
kicker: Mission failed
title: The camp fell
topic: hacking
The camp on the relay site was lost. Take the first truck early, while the pools are lightly guarded and Kiln's AI is still holding back (six minutes on Easy and Hard, ten on Normal). Keep the Jacks behind the guns, and hold the camp against the column.
