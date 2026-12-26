---
title: Map structures and garrisons
order: 9
---

# Map structures and garrisons

Most maps have four structures that belong to nobody at the start: the {{rules:objects/u2050.obj.MisfireCannon/label}}, the {{rules:objects/u2050.obj.DroneTower/label}}, the {{rules:objects/u2050.obj.WarFactory/label}} and the {{rules:objects/u2050.obj.SolarTower/label}}. Infantry take them, and while you hold one it works for you. A structure cannot be destroyed, and it never counts as a building that keeps you in the game. It only changes hands, and it goes back to neutral if its holder is eliminated.

Under Domination, the side that holds all of them for long enough wins. See [Ways to win](help:victory).

## Where they are

- The cannon, the drone tower and the war factory stand between the bases. Solar towers stand in the outskirts, out towards the edges of the map, and nowhere nearer the middle.
- Two-player maps have two of each. A generated two-player map has at least one cannon where one can stand fairly and leave a route to every base free of its fire; where a single cannon cannot stand fairly, or would cover every way between the bases, it has a mirrored pair, one on each side. A generated map whose two halves mirror each other has a single drone tower and a single war factory.
- Four-player maps have two of each, six-player maps three of each and eight-player maps four of each. A generated map has fewer of a structure than that where it cannot place that number fairly for every player, after trying up to three more times for a fuller set. The cannon and the drone tower fire on everyone but their holder, so a generated map never has more of them than that number, except a two-player map's mirrored cannon pair, and it leaves one out altogether where no fair number stands or where every fair cannon would cover every way between neighbouring bases. The war factory and the solar tower can have one for each player where no smaller number stands fairly. A map with no fair place in the outskirts has no solar tower, and a structure that would make a generated map fail its checks is left out; the map's report says which and why.
- Every player has the same number of enterable buildings nearest to them. A building exactly between two players counts for both.
- First Light, the map of the first game, has none.

## What each one does

### {{rules:objects/u2050.obj.MisfireCannon/label}}

- **Neutral:** every {{rules:weapons/u2050.Weapon_ObjMisfireShell/delayBetweenShotsMs/min|seconds}} it fires a shell at the ground units and buildings of every player within {{rules:weapons/u2050.Weapon_ObjMisfireShell/range}}. The shell does {{rules:weapons/u2050.Weapon_ObjMisfireShell/damage/primary}} damage in a radius of {{rules:weapons/u2050.Weapon_ObjMisfireShell/damage/primaryRadius}}, but it misfires: it can land up to {{rules:weapons/u2050.Weapon_ObjMisfireShell/scatter/radius}} from its target, and it hurts anyone under it.
- **Held:** it fires every {{rules:weapons/u2050.Weapon_ObjAccurateShell/delayBetweenShotsMs/min|seconds}} at the enemies of its holder only, and the shell lands where it is aimed.
- It cannot aim at anything closer than {{rules:weapons/u2050.Weapon_ObjMisfireShell/minRange}}, so a soldier standing right beside the cannon is not a target.

### {{rules:objects/u2050.obj.DroneTower/label}}

- **Neutral:** its drones attack the ground units of every player within {{rules:weapons/u2050.Weapon_ObjDroneSwarm/range}}, {{rules:weapons/u2050.Weapon_ObjDroneSwarm/damage/primary}} damage a shot (more to a soldier, less to heavy armour) and a shot every {{rules:weapons/u2050.Weapon_ObjDroneSwarm/delayBetweenShotsMs/min|seconds}}.
- **Held:** it keeps attacking everyone who is not you or your ally, and it heals you. Infantry and vehicles of yours and your allies within {{rules:objects/u2050.obj.DroneTower/components/autoHeal/config/radius}} recover {{rules:objects/u2050.obj.DroneTower/components/autoHeal/config/healingAmount}} health every {{rules:objects/u2050.obj.DroneTower/components/autoHeal/config/healingDelayMs|seconds}}.

### {{rules:objects/u2050.obj.WarFactory/label}}

- **Neutral:** does nothing.
- **Held:** every {{rules:objects/u2050.obj.WarFactory/components/objective/config/periodSeconds}} seconds it sends you a free group of your faction's units, the first one that long after you take it.
- **{{rules:factions/u2050.FactionArgent/label}}:** {{rules:objects/u2050.Warden/label}} ×{{rules:objects/u2050.obj.WarFactory/components/objective/config/spawns/0/default/0/count}}, {{rules:objects/u2050.Dart/label}} ×{{rules:objects/u2050.obj.WarFactory/components/objective/config/spawns/0/default/1/count}}
- **{{rules:factions/u2050.FactionKiln/label}}:** {{rules:objects/u2050.Levy/label}} ×{{rules:objects/u2050.obj.WarFactory/components/objective/config/spawns/1/default/0/count}}, {{rules:objects/u2050.Breaker/label}} ×{{rules:objects/u2050.obj.WarFactory/components/objective/config/spawns/1/default/1/count}}
- **{{rules:factions/u2050.FactionFray/label}}:** {{rules:objects/u2050.Partisan/label}} ×{{rules:objects/u2050.obj.WarFactory/components/objective/config/spawns/2/default/0/count}}, {{rules:objects/u2050.Razor/label}} ×{{rules:objects/u2050.obj.WarFactory/components/objective/config/spawns/2/default/1/count}}
- **{{rules:factions/u2050.FactionNullDirective/label}}:** {{rules:objects/u2050.Stalker/label}} ×{{rules:objects/u2050.obj.WarFactory/components/objective/config/spawns/3/default/0/count}}, {{rules:objects/u2050.Ripper/label}} ×{{rules:objects/u2050.obj.WarFactory/components/objective/config/spawns/3/default/1/count}}
- Give the factory a rally point to send each group where you want it. Without one, the units stand beside it.
- Recapture it and the new holder gets the group of its own faction, with the clock starting again.
- Free does not mean free of upkeep: a faction's own upkeep still applies to the units. A {{rules:factions/u2050.FactionNullDirective/label}} group draws power like any other {{rules:factions/u2050.FactionNullDirective/label}} units.

### {{rules:objects/u2050.obj.SolarTower/label}}

- **Neutral:** pays nobody.
- **Held:** pays you {{rules:objects/u2050.obj.SolarTower/components/deposit/config/depositAmount|money}} every {{rules:objects/u2050.obj.SolarTower/components/deposit/config/depositTimingMs|seconds}}, the first payment that long after you take it.

## Taking and retaking them

- **{{rules:objects/u2050.Warden/label}}, {{rules:objects/u2050.Partisan/label}} and {{rules:objects/u2050.Stalker/label}}:** walk up and give the capture order. The soldier stands beside the structure, and the capture begins after {{rules:objects/u2050.Warden/components/ab.WardenCapture.1/config/unpackTimeMs|seconds}} and finishes {{rules:objects/u2050.Warden/components/ab.WardenCapture.1/config/preparationTimeMs|seconds}} after that. Giving the soldier another order cancels it.
- **{{rules:objects/u2050.Levy/label}}:** stands beside the structure and holds a claim for {{rules:objects/u2050.obj.MisfireCannon/components/objective/config/claimSeconds}} seconds on the cannon and the drone tower, and {{rules:objects/u2050.Levy/components/ab.LevyCapture.1/config/seconds}} seconds on the war factory and the solar tower. Enemy infantry within {{rules:objects/u2050.Levy/components/ab.LevyCapture.1/config/contestRange}} pause the claim, and walking away drains it. Claim Crews halves the time.
- The same orders retake a structure an enemy holds. Whoever holds it last owns it.

## Taking them well

- Do not send one soldier at a neutral drone tower. A {{rules:objects/u2050.Warden/label}} has {{rules:objects/u2050.Warden/components/body/config/maxHealth}} health, a {{rules:objects/u2050.Levy/label}} {{rules:objects/u2050.Levy/components/body/config/maxHealth}} and a {{rules:objects/u2050.Partisan/label}} {{rules:objects/u2050.Partisan/components/body/config/maxHealth}}, and the tower brings each of them down in a few seconds, before a capture is over. In testing, four Wardens walking up together took it and lost one. Send four or more.
- Bring at least four Levies to a drone tower. In testing, four standing beside it at the start left one to finish the claim, and three did not.
- A single Levy can claim the cannon, because the cannon cannot fire at anything right beside it.
- A held drone tower is a field hospital. Take it when your army is about to fight near it.
- Your enemy can retake whatever you hold, and the structure fires on you the moment it changes hands. Keep a few infantry beside what you take: while they stand there, an enemy Levy cannot finish a claim on it.

## Garrisons

Some maps have neutral town buildings that infantry can go inside.

- **Who goes in:** {{rules:objects/u2050.Warden/label}}, {{rules:objects/u2050.Partisan/label}}, {{rules:objects/u2050.Levy/label}} and {{rules:objects/u2050.Stalker/label}}. No other unit.
- **How many fit:** {{rules:objects/u2050.garrison.CivHouse/components/contain/config/containMax}} in a house, town house, farmhouse or cottage, {{rules:objects/u2050.garrison.PoliceStation/components/contain/config/containMax}} in anything larger (police station, fire station, hospital, church, shops, supermarket, apartment block, warehouse, barn, ski lodge, motel).
- **Taking it:** order infantry in. While anyone is inside, the building is yours and your riders fire out of it. It cannot be captured any other way.
- **Under attack:** your enemies see an occupied building as yours and shoot at it.
- **Leaving:** evacuate, and the riders come out unhurt. An empty building is neutral again.
- **Clearing it:** an {{rules:factions/u2050.FactionArgent/label}} {{rules:objects/u2050.Needle/label}}'s garrison shot kills one rider a shot and leaves the building standing. When the last rider dies, the building is neutral again.
- **When it falls:** the riders come out at half health. {{rules:factions/u2050.FactionFray/label}} {{rules:objects/u2050.Partisan/label}} riders come out unhurt.
- **If you are eliminated:** your infantry still inside a town building die, and the building stands empty and neutral.
