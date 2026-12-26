# 2050 generals, promotions and capturable structures

Status: design, decided. solar.io answered the 26-decision page on 2026-12-12 17:32 CST; every card below carries his pick, and his comments are quoted. Nothing here is built. Unit names are placeholders and every number is a starting point for the balance harness. Parent plan: `docs/plans/2050-go-forward.md` (section 3). Page source: the generals review page of 2026-12-12 (kept outside the repo).

This supersedes "path picked at first promotion" (`docs/plans/2050-originality.md` §8) and today's hidden Defensive and Aggressive lobby modes, whose units move into generals.

## How generals work

Five rules that apply to all twelve. Decide these first; the generals below assume my defaults.

### G1 · What a general changes

Each general **adds two units, removes two, and tilts the faction** (cost, health or speed of one class of unit). It also brings its own promotion cards. Today's Defensive and Aggressive mode units move into generals, so nothing built is thrown away.

Your note: in Zero Hour the air general "got 2-3 specific units, lost 1-2, and the health and damage changed to favor air units." This is that shape. One or two of the added units per general are new models; the others are things the game already has or already promises.

**Decision (solar.io):** As proposed: Two added, two removed, a tilt, own promotion cards.

### G2 · Keep the plain faction as a choice

Each faction keeps a fourth pick, **Standard**: today's full roster with no tilt. New players and the guided first game start there.

A general is a trade. Someone playing their first match should not have to make it.

**Decision (solar.io):** Keep Standard: Four choices per faction: Standard plus three generals.

### G3 · Does your opponent see your general?

The general is **shown in the lobby and on the loading screen**, so both sides can plan against it. This replaces today's hidden Defensive or Aggressive pick.

**Decision (solar.io):** Shown: Like picking a faction: public before the match.

solar.io: "If the user selects the enemy general before the game they would see it there, but if they choose random they don't get to know."

### G4 · Build order: Argent first, or all twelve at once

Build **Argent's three first**, with the lobby pick, the new promotions and the AI playing them. You play them. Then the other nine run in parallel, one track per faction.

You play Argent most, so you will know quickly whether a general changes how a match feels. If the shape is wrong, it is wrong three times, not twelve.

**Decision (solar.io):** Argent first

### G5 · How the computer uses generals

A computer player **picks a general at random** unless you set one in the lobby, and builds and attacks the way that general plays. Difficulty stays a separate setting. This is what gives the AI a personality: the styles from D3 (Turtle, Swarm, Economist, Raider) are listed on each general below.

**Decision (solar.io):** Random unless set

## Promotions

Your note: "I don't even bother with them because they weren't meaningful." Two causes: they arrive too late, and a card is one more button on a long cooldown.

### P1 · The ladder

**Five ranks. At each rank-up you pick one of three cards.** A card is one of three kinds: a **unit** (unlocks one of your general's units), a **power**, or a **trait** that changes the whole army for the rest of the match. Rank 5 is a capstone unique to the general.

Today: 3 ranks, 2 picks, and Fray and Null Directive have no choice at the second. Examples of traits: Argent "Mesh reaches 25% further", Kiln "hot units repair while they fire", Fray "every wreck gives double scrap", Null Directive "small units draw no power for their first 30 seconds".

**Decision (solar.io):** Five ranks, three cards

### P2 · How fast ranks come

Tune the thresholds on the harness so a normal match reaches **rank 2 at about 3 minutes, rank 3 at 7, rank 4 at 12 and rank 5 at 18**.

In a 20 minute test save the side you take over is still at rank 1. Median AI matches last 14 minutes, so today most games end before the second pick.

**Decision (solar.io):** As proposed: Every match sees three or four picks.

### P3 · What earns rank

Today only kills earn points. Add **holding captured structures** (section below) and **destroying buildings counts more**, so a player who is defending or expanding still ranks up.

**Decision (solar.io):** Kills and objectives

### P4 · How the pick appears

On rank-up, **three large cards slide in at the side of the screen** with a sound. The game keeps running and they stay until you pick. Today it is a small button you have to notice.

**Decision (solar.io):** Cards slide in

## Argent · three generals

Argent's rule is the Mesh: units linked to a node share targets. Each general pushes the Mesh somewhere different.

### AR1 · Skyward: win from above

The air general. Aircraft are the army; the ground holds the airfields.

- **Adds:** the **Talon** (new), a cheap interceptor drone that hunts aircraft and strafes light units; the **Stratos** (new), a flying Mesh node, so aircraft and troops under it are linked anywhere on the map
- **Removes:** the Vigil heavy tank and the Longbow artillery
- **Tilt:** aircraft rearm a third faster and have 15% more health; ground vehicles cost 10% more
- **Capstone:** Strike Corridor: three Comets bomb along a line you draw
- **Computer plays it as:** Raider. It goes for harvesters and power from the air

**Decision (solar.io):** Build it

solar.io: "The airfields are huge. They take up a lot of space on the ground. The aircraft do not sit on top like they should. They go down to the ground like the airfield wasn't there. The game allows more than 4 aircraft to be built, but I don't think they actually get produced from what I have seen. I think we should allow the airfield to essentially be a creation and refill station. More than 4 units are possible, but only 4 can refill or heal at the same time."

### AR2 · Hardlight: nothing gets through

The defence general. Hard-light walls, armed pylons and a base that is expensive to crack.

- **Adds:** armed Relay Pylons (today's Defensive mode); the **Canopy** (new), a vehicle that projects a hard-light dome over nearby units and shoots down incoming missiles
- **Removes:** the Comet bomber and the Shade stealth carrier
- **Tilt:** defences cost 20% less and build faster; aircraft cost 15% more
- **Capstone:** Stand Fast: every hard-light wall and dome on the map doubles its health for 30 seconds
- **Computer plays it as:** Turtle. It walls in, then pushes forward pylon by pylon

**Decision (solar.io):** Build it

### AR3 · Netrunner: every unit a sensor

The Mesh and drone general. A wide network, swarms of drones, and hacking that bites.

- **Adds:** the Forward Relay (today's Aggressive mode); the **Rookery** (new), a carrier vehicle that launches and replaces a swarm of attack drones
- **Also:** the Conductor gets the three upgrades the manual already promises
- **Removes:** the Vigil heavy tank and the Needle sniper
- **Tilt:** the Mesh reaches 25% further and its bonus is larger; Hush, Kite and Cipher cost 25% less
- **Capstone:** Total Network: for 30 seconds every Argent unit on the map counts as linked
- **Computer plays it as:** Economist. It spreads nodes wide, then arrives with a linked army

**Decision (solar.io):** Build it

## Kiln · three generals

Kiln's rule is Heat: units hit harder as they heat up and burn themselves if they stay hot.

### KI1 · Ironclad: the slow wall of armour

The tank general. Fewer, heavier vehicles that do not stop.

- **Adds:** the **Crucible** (new), a siege tank that digs in and becomes a long-range gun; cooled defences (the Defensive mode you picked in B5)
- **Removes:** the Flint jet, the Bison gunship and the Airstrip
- **Tilt:** vehicles have 20% more health and are 10% slower; the Anvil costs 15% less
- **Capstone:** Unbroken: for 20 seconds your vehicles cannot drop below one health point
- **Computer plays it as:** Turtle. It builds one large armoured push and walks it across the map

**Decision (solar.io):** Build it

### KI2 · The Host: bodies and fire

The infantry general. Cheap soldiers in numbers, reinforced at the front.

- **Adds:** the **Stoker** (new), heavy infantry with a flame lance; the Forge Crawler (today's Aggressive mode), which trains infantry in the field
- **Removes:** the Anvil super-heavy tank and the Pyre artillery
- **Tilt:** infantry cost 20% less and Levies train three at a time; infantry standing together heat up faster
- **Capstone:** Total Mobilisation: every Drill Yard, Hive and Forge Crawler trains free Levies for 45 seconds
- **Computer plays it as:** Swarm. Constant waves from the second minute

**Decision (solar.io):** Build it

### KI3 · Firestorm: burn the ground they stand on

The fire general. Burning ground that lasts, and jets to spread it.

- **Adds:** the **Cinder** (new), a bomber that lays a strip of burning ground; burning ground from the Brand and Ember lasts twice as long
- **Removes:** the Hive troop carrier and the Blockhouse
- **Tilt:** the Heat cap is higher and hot units hit harder; the Flint costs 20% less; vehicles have 10% less health
- **Capstone:** Firebreak: a wall of fire along a line you draw, 600 long, for 30 seconds
- **Computer plays it as:** Raider. It burns harvesters and supply routes before it attacks the base

**Decision (solar.io):** Build it

## Fray · three generals

Fray's rule is Scrap: wrecks are money. Fray has no aircraft and no heavy tank today; two of these fix that.

### FR1 · Wreckers: every wreck is a factory

The scrap general. More scrap, cheaper kits, and a heavy tank welded from what is left on the field.

- **Adds:** the War Rig (today's Aggressive mode); the **Heap** (new), Fray's first heavy tank, bought with scrap and repaired by driving over wrecks
- **Removes:** the Ark troop bus and the Mire sprayer
- **Tilt:** wrecks give 50% more scrap and kits cost a third less; infantry cost 10% more
- **Capstone:** Scrap Detonation: every wreck in an area explodes
- **Computer plays it as:** Economist. It trades units freely early, then spends the scrap

**Decision (solar.io):** Build it

### FR2 · Ghost Cell: you never see it coming

The ambush general. Hidden infantry, stolen vehicles, decoys and traps.

- **Adds:** the **Mirage** (new), a truck that hides units near it and can project a decoy army; wreck walls (today's Defensive mode)
- **Removes:** the Sling artillery and the Magpie tank
- **Tilt:** Partisans and Barbs are hidden while they stand still; the Jack costs a third less; Snare Posts are free with a Camp
- **Capstone:** Uprising: a squad of Partisans appears at every Snare Post on the map
- **Computer plays it as:** Turtle of a different kind: it waits in ambush and steals what you send

**Decision (solar.io):** Build it

### FR3 · Sky Rats: Fray takes to the air

The air general for a faction that has no aircraft. Scrap gyrocopters built at the Chop Shop, no runway.

- **Adds:** the **Gnat** (new), a cheap gyrocopter gunship; the **Buzzard** (new), a slow bomber that drops Tick bomb drones
- **Removes:** the Rattler light tank and the Trojan pulse truck
- **Tilt:** aircraft wrecks return all their scrap; ground vehicles cost 10% more
- **Capstone:** Locust Run: ten Gnats fly one pass along a line and leave
- **Computer plays it as:** Raider. Small flights at many targets at once

**Decision (solar.io):** Build it

## Null Directive · three generals

The Null Directive's rule is power: every unit draws from the grid while it lives. These sit on top of the bigger units and the siege walker you already approved.

### ND1 · Swarm: more than you can count

The numbers general. Small machines, printed in pairs, replaced at the front.

- **Adds:** the **Batch** (new), a walking fabricator that prints Rippers and Stalkers in the field; Stalkers and Rippers come two at a time
- **Removes:** the Mandate heavy mech and the Auger structure breaker
- **Tilt:** small units draw half the power; large units cost 15% more
- **Capstone:** Rapid Print Surge: every Fabricator and Batch prints at four times the speed for 20 seconds
- **Computer plays it as:** Swarm

**Decision (solar.io):** Build it

### ND2 · Colossus: a few machines the size of buildings

The giants general. The showpiece for the larger Null Directive models.

- **Adds:** the **Decree** (new), a super-heavy walker, two at most; the siege walker costs 15% less
- **Removes:** the Ripper and the Spindle sniper
- **Tilt:** large units draw a third less power and have 15% more health; small units cost 20% more
- **Capstone:** Final Notice: one Decree becomes untargetable and walks through anything for 15 seconds
- **Computer plays it as:** Turtle. It sits on its Reactors until two giants are ready

**Decision (solar.io):** Build it

### ND3 · Grid: your power is my power

The power-war general. It wins by turning your lights off.

- **Adds:** the Herald walking reactor (today's Aggressive mode); the **Lien** (new), a machine that drains power from an enemy building at range and feeds your grid; linked Sentinels (today's Defensive mode)
- **Removes:** the Auger structure breaker and the Phalanx
- **Tilt:** a Mite's Tap takes more and the Blackout lasts 5 seconds longer; units have 10% less health
- **Capstone:** Foreclosure: for 30 seconds every enemy building with no power takes damage
- **Computer plays it as:** Economist. It out-builds you on power, then switches yours off

**Decision (solar.io):** Build it

## Four things to capture

Your four from B1. Any infantry that can capture today takes them; they change hands when recaptured and count toward a Domination win.

### S1 · The gun emplacement

An old coastal gun on a concrete base. It fires on the enemies of whoever holds it, with long range and a slow, heavy shell. Empty, it does nothing.

**Decision (solar.io):** Heavy cannon

solar.io: "Why don't we have it fire at everyone until it is captured. That way people have a reason to capture it if they want to avoid being fired on. We could have it be some type of item that is misfiring until someone captures it."

### S2 · The field station: heal yours, or drain theirs

You asked for something that "heals units who captured it or drains other factions".

**Decision (solar.io):** One drone tower (see solar.io's note)

solar.io: "Maybe something like a tower with drones. The drones attack everyone nearby causing damage until captured and then they provide healing. Similar to S1, but this one provides healing. So, it provides two reasons to go try to capture it."

### S3 · The neutral factory

You asked for a war factory "that releases units related to whoever controls it". Every 60 seconds it sends a small free group to its rally point.

**Decision (solar.io):** Your faction's units

### S4 · The income generator

A slow, steady payer: an old tidal pump or dynamo that still runs.

A leased Reactor already pays 40 every 10 seconds, so that is the yardstick.

**Decision (solar.io):** 40 every 10 seconds

solar.io: "What about a tower with a circular solar panel array on top? These should be in the outskirts of the maps."

### S5 · How many, and where

Each core map gets **two income generators and two of the other three**, placed between the bases so that holding them means leaving home. The generator places them by map size.

**Decision (solar.io):** solar.io's counts (see note)

solar.io: "I would say on a two person map there should be at least one of each and a 4 player map there should be 2 of each. Eight player could stay with 2 of each."

## What solar.io's comments change

- **G3:** a computer player's general is shown before the match only when the player set it in the lobby. A random general is not revealed.
- **S1:** the cannon is misfiring: it fires on everyone in range until someone captures it, then on its holder's enemies only.
- **S2:** one structure, not two: a tower with drones. Uncaptured, its drones attack everyone nearby. Captured, they heal and repair the holder's units instead. The separate draining mast is not built. (This is the merge owner's reading of solar.io's comment against his "Two structures" pick.)
- **S4:** the income generator is a tower with a circular solar array on top, placed on the outskirts of the map.
- **S5:** a two-player map has at least one of each of the four; four-player and eight-player maps have two of each.
- **Airfields (new item, from AR1):** applies to Argent's Flight Deck and Kiln's Airstrip. The building is too large on the ground; aircraft sink to ground level instead of resting on it; aircraft past the fourth appear not to be produced. Target: the airfield builds and rearms aircraft, any number may be owned, and four at a time can rearm or repair on it. Confirm the production fault before fixing.

## Build order

1. Argent's three generals as the proof (G4), with the lobby pick, the five-rank ladder (P1 to P4) and the computer playing them. solar.io plays them.
2. The other nine, one track per faction, after solar.io's verdict on the proof.
3. The four capturable structures run as their own track from now; they do not depend on generals. A Domination win (D5) is built on them later.
