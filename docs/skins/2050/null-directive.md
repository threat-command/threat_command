# Null Directive — draft roster

The fourth faction of [Skin 2050](README.md), and the pilot of the 2050 originality plan ([docs/plans/2050-originality.md](../../plans/2050-originality.md) §15–17). It has no Zero Hour counterpart. Data: `null-directive.json` (the content toolchain reads it; this page is its readable form). Pilot entries come first; Spindle, Phalanx, Auger, Mandate and Blackout follow them (the Audit and the Veto, added 2026-11-11, are modelled since 2026-12-13, the Writ since 2026-12-17; the Phalanx, Auger and Mandate are modelled since 2026-11-08, the Spindle and Blackout since 2026-11-11; the Blackout's behaviour is in the engine too, see its entry below. Costs and numbers here follow `content/packs/u2050-rules/rules/*.json`, which is authoritative. Plan: [docs/plans/null-directive-completion.md](../../plans/null-directive-completion.md)).

**Identity.** A machine civilisation that carries out its directive without doubt or rest. No soldiers, no pilots, no aircraft and no hero: only walking and crawling machines, built faster than any other faction can build. Every unit draws power for as long as it exists, so the faster it builds, the harder it is to keep its grid ahead of its army. It wins by numbers and tempo and loses when its power is cut.

## Systems

- Build speed: the Fabricator builds faster than any other faction's factory.
- Power for every unit: each living unit draws power, and so do the Sentinel (1) and the Veto (2). Short of power, production slows first, then units fire slower, then defences go offline. Nothing dies of it; everything recovers when power returns.
- Power the Auger gives back: each shot it fires at a structure adds 2 power to the supply for 1 second after that shot. It draws 3, so a drilling Auger is net 1.
- Machines: the Fray's Contagion virus hits them; affected by everything that hits machines (the Jack's Override, disables).
- Hacking from the Core, like every 2050 faction: Mites walk into the Core, each adds 1 s to a hack (up to 15 s).

## Modes

The Null Directive has no mode of its own: its Defensive and Aggressive units now belong to the Grid general (`tools/content/generals.json`).

- **Grid:** Lattice Protocol: a struck Sentinel or Veto shares its damage with the Sentinels and Vetoes within 200 of it, and they get more armour. The Fabricator builds the Herald: a walking reactor that adds 4 power, and your units within 250 of it keep their full fire rate in a brown-out.

## Units

| Unit | Role | Built at | Cost |
|---|---|---|---|
| [Mite](#mite) | Hacker and scout | Fabricator | $150 |
| [Assembler](#assembler) | Builder | Core | $700 |
| [Tote](#tote) | Supply harvester | Intake | $500 |
| [Stalker](#stalker) | Line infantry | Fabricator | [Stalker](#stalker) | Line infantry | Fabricator | 50 |
| [Ripper](#ripper) | Melee anti-infantry | Fabricator | $125 |
| [Packet](#packet) | Anti-air | Fabricator | $175 |
| [Audit](#audit) | Detector | Fabricator | $350 |
| [Spindle](#spindle) | Sniper | Fabricator |  |55 |
| [Phalanx](#phalanx) | Shield and hammer | Fabricator | [Phalanx](#phalanx) | Shield and hammer | Fabricator | ,045 |
| [Auger](#auger) | Structure breaker | Fabricator | $750 |
| [Mandate](#mandate) | Heavy mech | Fabricator | [Mandate](#mandate) | Heavy mech | Fabricator | ,615 |
| [Writ](#writ) | Siege walker | Fabricator | $1,500 |

## Structures

| Structure | Role | Cost |
|---|---|---|
| [Core](#core) | Headquarters and hacking | $1,800 |
| [Reactor](#reactor) | Power | $250 |
| [Fabricator](#fabricator) | Production | $900 |
| [Intake](#intake) | Economy | $1,100 |
| [Sentinel](#sentinel) | Base defence | $600 |
| [Veto](#veto) | Anti-air defence | $800 |
| [Blackout](#blackout) | Superweapon | $3,500 |

## Unit entries

### Mite

**Hacker and scout.** Small spider bot with one red eye. Fast and quiet; walks into the Core to join a hack, or scouts ahead of the army. · **Built at:** Fabricator · **Cost:** $150

**Abilities**

- Enters the Core as a hacker: each Mite inside adds 1 s to a hack, up to 15 s
- Fast scout
- Unarmed
- Draws power

**Strong against:** None (unarmed) · **Weak against:** Everything · **Countered by:** Any combat unit; kill Mites in the open before they reach the Core

**Look:** Small spider chassis, about 0.7 m long, of dark gunmetal, eight thin jointed legs, one large red optic, a short antenna, team-colour stripe on the back plate.

### Assembler

**Builder.** Tracked work machine that cuts, drills and welds every Null Directive structure into place. · **Built at:** Core · **Cost:** $700

**Abilities**

- Builds and repairs structures
- Draws power

**Strong against:** None (unarmed) · **Weak against:** Everything · **Countered by:** Any combat unit

**Look:** Low tracked chassis, a hunched armoured torso with two saw-blade arms and a drill arm, red work lamp under a red optic visor, cables and pistons exposed, team-colour panel on the shoulder.

### Tote

**Supply harvester.** Six-legged carrier that hauls supplies from the fields to the Intake. · **Built at:** Intake · **Cost:** $500

**Abilities**

- Harvests supplies
- Draws power

**Strong against:** None (unarmed) · **Weak against:** Everything · **Countered by:** Raids on the supply route

**Look:** Flat cargo frame on six piston legs, an open hopper on the back, red optic strip at the front, team-colour panels on the sides.

### Stalker

**Line infantry.** Armoured humanoid machine with a rifle. The bulk of every Null Directive army: cheap, fast to build and built in great numbers. · **Built at:** Fabricator · **Cost:** $150

**Abilities**

- Rifle against infantry and light vehicles
- Built very fast
- Draws power

**Strong against:** Infantry · **Weak against:** Vehicles, area damage · **Countered by:** Tanks, area weapons, power hacks

**Look:** Humanoid endoskeleton under dark gunmetal armour plates, a narrow visor with a red optic bar, side camera lens on the helmet, short antennas, a round team-colour emblem on the chest plate.

### Ripper

**Melee anti-infantry.** Lean, rusted humanoid machine with saw-blade arms. The cheapest and fastest unit to build in the game. · **Built at:** Fabricator · **Cost:** $125

**Abilities**

- Saw blades against infantry at melee range
- Saws cut light vehicles: 3 damage every 0.35 seconds against vehicles (three-quarters against heavy ones), none against buildings
- Pounce: leaps to a point within 120, over walls and cliffs; anti-air can hit it in flight; reload 25 s
- Fastest build time of any unit
- Draws power

**Strong against:** Infantry, light vehicles · **Weak against:** Heavy vehicles, buildings, anything with range · **Countered by:** Ranged units, vehicles, garrisons

**Look:** Thin humanoid frame, rust-streaked gunmetal, a spinning saw blade on each forearm, small head with a red optic, team-colour band on the upper arm.

### Packet

**Anti-air.** Small humanoid machine the size of a Ripper, with one rocket on its back that reloads after each shot. Weak alone; fielded in numbers. · **Built at:** Fabricator · **Cost:** $175

**Abilities**

- One anti-air rocket, reloads after each shot
- Point defence: while no enemy aircraft is within 220 it shoots down shells, rockets and missiles aimed at itself or a friend within 220, which spends its rocket: it reloads for 4 seconds before it fires again; it engages drones either way
- Cheap and weak, fielded in numbers
- Draws power

**Strong against:** Aircraft · **Weak against:** Infantry, vehicles · **Countered by:** Ground units

**Look:** Small humanoid frame like the Ripper's, a single rocket in a cradle on its back, red optic, team-colour band on the cradle.

### Audit

**Detector.** Slim machine on four long legs with a rotating lens ring where a head would be. It walks with the army and reads every shape the army cannot see: nothing hides from an Audit for long. · **Built at:** Fabricator · **Cost:** $350

**Abilities**

- Detects stealthed units in a wide radius (300)
- Mark: a visible enemy object within 300 is marked for 12 seconds; the Null Directive's damage to it rises 25 percent; reload 30 s. The AI presses it on the enemy that three or more of its units are shooting
- Unarmed
- Draws power

**Strong against:** Stealthed units (reveals them) · **Weak against:** Everything · **Countered by:** Any combat unit; kill Audits first to blind the army

**Look:** Slim gunmetal frame on four long jointed legs, a rotating ring of small red lenses on top, a short antenna array, no weapon, team-colour band on the lens ring.

### Spindle

**Sniper.** Tall, thin skeletal machine with a long rifle, reverse-jointed legs and a narrow head. Picks off infantry from far away and goes down to anything that reaches it. Built once Escalation Protocol is bought. · **Built at:** Fabricator · **Cost:** $255

**Abilities**

- Long-range rifle against infantry
- Draws power

**Strong against:** Infantry · **Weak against:** Vehicles, anything that reaches it · **Countered by:** Fast units, vehicles, artillery

**Look:** Tall skeletal frame, longer and thinner than the Stalker, reverse-jointed legs, a long rifle, a narrow head with one red optic, team-colour band on the upper arm.

### Phalanx

**Shield and hammer.** Heavy humanoid machine with a riot shield and a hammer. Stands in front of the army and takes the shots meant for the units behind it; the hammer breaks vehicles. Built once Escalation Protocol is bought. · **Built at:** Fabricator · **Cost:** $1,045

**Abilities**

- Shield: takes direct fire aimed at friendly units behind it (not area damage)
- Hammer against vehicles
- Draws power

**Strong against:** Rifle fire, vehicles (hammer) · **Weak against:** Area damage, flanking · **Countered by:** Artillery, flame, attacks from the side

**Look:** Heavy humanoid in thick gunmetal plate, a tall riot shield on one arm and a hammer in the other (no sword, no blade), a low helmet with a red optic slit, team-colour panel on the shield rim.

### Auger

**Structure breaker.** Heavy machine with a drill arm that bores into buildings. Ignores units. Built once Escalation Protocol is bought. · **Built at:** Fabricator · **Cost:** $750

**Abilities**

- Drill against structures
- Front shield: while it walks at or drills a structure, direct fire from inside its front arc (120 degrees) is cut 40 percent
- Drill power: each shot at a structure adds 1 power to the owner's supply for 1 second after it
- Draws power

**Strong against:** Structures · **Weak against:** Everything that shoots it · **Countered by:** Any combat unit

**Look:** Heavy hunched frame with a large drill arm, black-and-red striping on the drill housing (not Kiln's yellow and black), a red optic, team-colour panel on the shoulder.

### Mandate

**Heavy mech.** Large walking mech with shoulder salvo racks and a rotary gun. The heavy core of an army: rockets against vehicles and aircraft, the gun against infantry. Built once Escalation Protocol is bought. · **Built at:** Fabricator · **Cost:** $1,615

**Abilities**

- Rotary gun against infantry
- Rockets against vehicles and aircraft
- Draws 6 power in standard mode
- Overdraw: costs 6 extra power and raises the rate of rocket fire by half. Switches off in a brown-out.

**Strong against:** Vehicles, aircraft, infantry · **Weak against:** Area damage, power cuts · **Countered by:** Tanks in numbers, artillery, hacks

**Look:** Large walker on two armoured legs, shoulder salvo racks, a rotary gun on one arm, red optics, one orange shoulder panel.

### Writ

**Siege walker.** Slow legged machine with a heavy mortar tube on its back. It walks up to a base, stops out of reach of its guns and shells the structures one round at a time. Close enough, its tube cannot depress to hit back. Built once Escalation Protocol is bought. · **Built at:** Fabricator · **Cost:** $1,350

**Abilities**

- Long-range shell against structures: range 460, minimum range 150, one shell every 7 seconds
- Draws power (6, the Mandate's draw: the heaviest in the faction)

**Strong against:** Structures and bases, from outside their reach · **Weak against:** Anything inside 150 of it, anything that reaches it · **Counter:** Fast units that close in, Mandates

**Look:** Slow walker on two heavy legs with reversed knees, a flat armoured hull, a single fat mortar tube raised high on the back with a sealed breech and a sight hood, red optics, team-colour panel on the hull side. Modelled (2026-12-17) as a six-legged walker, not the two-legged one above: see [The Writ](#the-writ-2026-12-17) under Visual language.

## Structure entries

### Core

**Headquarters and hacking.** The faction's command machine. Builds Assemblers, holds Mites and launches hacks. · **Cost:** $1,800

**Abilities**

- Builds Assembler
- Provides radar
- Holds up to 15 Mites
- Launches hacks: one enemy building type, or cash; bought, then a cooldown
- Firewall I and II upgrades

**Look:** Tall armoured industrial hall, crane gantry and hanging chains, a ring of red optic lights round a central mast, team-colour panels on the doors.

### Reactor

**Power.** Cheap, fragile power plant. Null Directive needs many of them, because every unit draws power. · **Cost:** $250

**Abilities**

- Provides power to buildings and units

**Look:** Compact armoured cylinder with exposed coolant pipes, a red glowing core window, cable runs to the ground, team-colour band.

### Fabricator

**Production.** Assembly hall that builds every Null Directive unit, faster than any other faction's factory. · **Cost:** $900

**Abilities**

- Builds all units
- Builds faster than any other faction's factory

**Look:** Long industrial hall with an overhead crane, sparks from welding arms, a wide roller door, red work lights, team-colour panels on the walls.

### Intake

**Economy.** Receives supplies from Totes. · **Cost:** $1,100

**Abilities**

- Builds Tote
- Supply drop-off

**Look:** Low armoured bunker with a wide hopper and a conveyor, red optic lights, team-colour band.

### Sentinel

**Base defence.** Armoured gun turret on a short pylon. · **Cost:** $600

**Abilities**

- Gun against infantry and vehicles
- Goes offline in a deep power shortage
- Lattice Protocol (Grid general): shares damage with nearby Sentinels and Vetoes, more armour
- Draws power (1)

**Look:** Squat gunmetal pylon with a twin-barrel turret, red optic sensor bar, team-colour panel.

### Veto

**Anti-air defence.** Armoured launcher pylon that answers any aircraft with a salvo of missiles. The Null Directive has no pilots and no aircraft; it refuses the sky to everyone else. · **Cost:** $800

**Abilities**

- Missile launcher against aircraft and ground units
- Goes offline in a deep power shortage
- Lattice Protocol (Grid general): shares damage with nearby Sentinels and Vetoes, more armour
- Draws power (2)

**Look:** Squat gunmetal pylon topped by an angled twin missile rack pointing up, a red optic sensor ring, team-colour panel on the base.

### Blackout

**Superweapon.** A grounded capacitor mast that cuts every enemy's power at once. Cheaper and faster to recharge than the other factions' superweapons; built once Escalation Protocol is bought. · **Cost:** $3,500

**Abilities**

- Limit one per player
- Launching takes no target. For 10 s every enemy of the owner (never an ally or neutral) loses its power: supply ratio 0, brown-out, radar dark, powered objects offline. Every finished enemy production structure, base defence and radar is also disabled for the same 10 s, powered or not, so it hits Kiln turrets and Fray too. Objects built during it are not switched off; a second launch while it runs extends, it does not stack; firewalls do not shorten it; the owner's own power is untouched
- Recharge 150 s; the timer is public (every player sees it), and every player is told when it starts and when a victim's power returns

**Look:** Grounded capacitor mast with a ring of red optics and cable trays, no dish, team-colour band on the base.

## Support

| Name | From | Role |
|---|---|---|
| Herald | Grid general | Walking reactor: adds power and shelters nearby units from a brown-out |

## Upgrades and powers

| Name | Where | Effect |
|---|---|---|
| Base Stealth | Core | Enemies see the ground round it as a blur and cannot target what is inside until one of their units comes near. Lost with the building |
| Escalation Protocol | Core | Unlocks the Spindle, Phalanx, Auger and Mandate at the Fabricator and the Blackout at the Assembler. Bought once |
| Firewall I | Core | Incoming hacks are shorter |
| Firewall II | Core | Incoming hacks are shorter still |
| Stalker Firmware (rank 1) | Promotion | Stalkers and Rippers start veteran |
| Overclock 1-3 (rank 3 power) | Core | Units in an area fire faster for 8, 12 and 16 s |
| Reclaim 1-3 (rank 3 power) | Core | Repairs vehicles in an area, 5, 8 and 12 a second |
| Surge (rank 8 power) | Core | Disables vehicles and structures in an area |
| Hack (power) | Core | Launched from the Core: one enemy building type (power, supply, production, defences, radar) or cash; 1 s per Mite inside, up to 15 s |
| Mark (power) | Audit | A visible enemy object within 300 is marked for 12 seconds: the Null Directive's damage to it rises 25 percent. Reload 30 s |
| Blackout (power) | Blackout | Launched from the Blackout, no target: every enemy's power is cut everywhere for 10 s, and their defences, production and radar go dark whatever they run on. Your own power is untouched. 150 s recharge |

No aircraft and no hero, by design (solar.io, 2026-10-26).

## Visual language and concept instructions

*This section belongs to the graphics lane. The sections above are the Design session's; nothing here changes a roster entry. Where a concept had to depart from a Look line above, it says so.*

Every concept render of the faction follows these rules, so later rounds (the Tote, Intake and Herald, and the after-pilot entries) stay consistent with the pilot.

### Reading at game size

At the game camera an infantry unit is roughly 40 to 130 pixels tall (zoomed out to close in, at 1920 px wide). What tells a player "Null Directive" before they can see any detail:

| | Argent | Kiln | Fray | **Null Directive** |
|---|---|---|---|---|
| Body tone | White and light-grey ceramic | Olive-drab and gunmetal cast steel | Sand and rust, mismatched panels | **Blue-black gunmetal plate with bright steel joints** |
| Glow | Cyan | White-hot yellow, small red indicators | Acid green, small red indicators | **Crimson red only, one large optic per unit** |
| Team colour | Orange stripes, shoulders, panels | Orange stripes, armbands, panels | Orange cloth, tape, spray | **One orange panel** |
| Form | Clean exoframes, hover and air | Slab tanks, riveted | Scrap buggies, cloth, sandbags | **Legs and tracks; you can see through the frame** |
| Finish | Clean | Heavy industrial | Dusty, improvised | **Satin, machined, sooty at the edges** |

The two closest neighbours are Kiln (also dark, also steel) and the Kiln Levy in particular (a dark armoured figure with glowing lenses). Null Directive stays apart from them through the blue cast of its plate (never olive), the bright steel showing at every joint, the see-through frames and the red optics.

### Palette

Based on colours sampled from the round-1 renders. Use these for sketches, icons and UI art; the renders themselves come from the materials sentence below.

| Material | Light | Mid | Shadow |
|---|---|---|---|
| Armour plate (blued gunmetal) | `#50616d` | `#2a343e` | `#11191d` |
| Endoskeleton steel, pistons, chrome | `#d1e6f1` | `#afb8c5` | `#6f7880` |
| Team colour (placeholder, recoloured per player) | `#ffb066` | `#ff8a1f` | `#c75f05` |
| Optics and every light (glow) | `#ffd6d6` core | `#ff1f2a` | `#9e0010` |

### Rules

1. **Materials.** Dark blued-gunmetal armour plates bolted over a visible endoskeleton of brushed and polished steel: chrome pistons, black hoses, braided cables, exposed actuators at every joint. Worn plate edges, scratches, soot low down. No fabric, no camouflage, no hazard stripes, no olive, white or tan.
2. **Red optics.** Every optic, sensor, lens and light glows crimson red (hue between 350° and 5°), and red is the only glowing colour on the faction: no cyan, yellow or green. Each unit has one main optic that is large and bright, at the front, so it shows as a red point that faces where the unit faces. The hue limit is technical as well as visual: the team-colour mask (`tools/skin-art/team_mask.py`) takes hues from 6° to 50° as team paint, so an orange-red optic would be repainted in the player's colour. Departure from the Look lines: the Assembler's blue-white work light became a red work lamp, to keep one glow colour.
3. **Team colour.** The concept orange (`#ff8a1f`, the placeholder every 2050 faction uses, because `team_mask.py` finds team paint by that hue) on **one** panel per unit, never the whole body: the chest plate or one shoulder plate on humanoids; the top of the back plate on spiders and walkers; a side panel on crawlers; door panels or one wall band on structures.
4. **Silhouette.** Limbs and frames are thinner than the plates they carry, with gaps where the background shows through: none of the other three factions has a see-through body. Units walk on legs or crawl on tracks; never wheels, wings or rotors (no aircraft, solar.io 2026-10-26). Repeated, machined shapes; short whip antennas and small sensor masts.
5. **Heads** are sensor housings: no face, no mouth, no teeth, no skull, and no helmet dome that reads as a human soldier. Humanoid machines get non-human proportions (narrow waist with the spine showing, long forearms or reverse knees), so at game size they never read as human infantry in dark armour.
6. **No animals, no swords.** No robot dogs or other recognisable animals (solar.io). Many legs are fine (Mite, Tote, Herald), but no beast heads or necks. Melee is circular saws, drills and clamps, never a blade held like a sword.
7. **Structures** are dark steel industrial halls and machines: crane gantries, hanging chains and hooks, cable trays, red work lights. A few welding sparks are allowed on production buildings only (they are an effect in the game, not part of the model). Every structure stands on a square concrete foundation pad, as the other factions' structures do.
8. **Look-alikes to steer clear of.** A human skull or face behind red eyes (a famous film endoskeleton); a single round red lens in a flat upright panel (a famous film computer); thin droid soldiers with a long snout head (a famous film droid army). solar.io's two inspiration images are mood only: they are never an input to the generator, never traced and never committed; concepts deliberately change the head, the proportions and the emblem they show.

### Render setup

Same as the other three factions (see the [README](README.md), "How the realistic renders are made"): Nano Banana 2.1 Advanced (`google/nano-banana-2-1-advanced`) on Wiro through `/misc/wiro/run_model`, `resolution` 2K, `aspectRatio` 1:1, `outputFormat` webp, `thinkingLevel` high, stored at 1024 px in `null-directive/art/`, each hosted URL in `null-directive/concept-urls.txt`. About $0.065 an image.

The system instructions are the shared studio text with the faction's materials and forms sentences:

> You create photorealistic game-asset presentation renders for units and buildings in a near-future (year 2050) real-time strategy game. Look: a high-end 3D render as from Unreal Engine 5 or Marmoset Toolbag, physically based materials, realistic scale and proportions, military-grade engineering detail, subtle wear: scuffs, chipped paint, dust and grime on lower surfaces, panel seams, bolts, small stencil markings without readable words. Not a painting, not a cartoon, not stylised. Every image: one subject only, centred, the whole subject visible with margin around it, three-quarter view from slightly above (about 25 degrees elevation); vehicles and aircraft face lower-left. Studio lighting: soft key light from the upper left, cool rim light, dark charcoal studio backdrop with a faint reflective grid floor and a soft contact shadow (aircraft hover above the floor with a shadow below). Faction materials: armour plates of dark blued gunmetal and blackened steel with a cool blue-black satin finish (never olive, never white, never tan), bolted over a visible machine endoskeleton of brushed and polished bright steel, with chrome hydraulic pistons, black rubber hoses, braided cables and exposed actuators at every joint; worn plate edges, scratches and soot on lower surfaces; no fabric, no camouflage, no hazard stripes; orange team-colour paint on one chest or shoulder panel only (on a structure: on door panels or one wall band), never on the whole body; every optic, sensor, lens and indicator light glows deep crimson red (pure red, not orange, not pink), and red is the only glowing colour (no cyan, no yellow, no green); the main optic is large and glows brightly, so it reads as a red point of light from far away. Faction forms: factory-built autonomous machines with no people inside; never a person in armour and never an animal: mechanical limbs thinner than the armour they carry, with gaps between the plates where the steel frame shows through; precise, repeated, machined shapes; short whip antennas and small sensor masts; units walk on legs or crawl on tracks, never wheels, wings or rotors; heads are sensor housings with no face, no mouth and no skull; structures are dark steel industrial halls and machines with crane gantries, hanging chains, cable trays and red work lights. No text, no logos, no UI, no watermark, no frame, no people other than the subject. The reference image shows the render style, lighting, materials and finish to match exactly; never copy its subject.

The clause about the main optic was added after the first Stalker renders came out with optics too small to read at game size. Even with it, a small optic described in the Look line stays small: the Look line has to ask for "one large, brightly glowing red optic" (the Stalker B prompt does).

**Prompt.** `<Name>, <role> of the Null Directive machine faction: <concept> Look: <look> <show>`, where `<show>` is "Show the full body in a pose that shows its job: …" for humanoids and the Mite, "Show the whole machine …, facing lower-left." for walkers and crawlers, and "Show it as a detailed scale-accurate model on a square concrete foundation pad." for structures. The exact prompt behind every committed render is in `null-directive/concept-prompts.json`.

**Reference image.** Round 1 used none: the instructions alone gave the same studio, finish and backdrop as the other factions, and options needed room to differ. Once solar.io picks, the chosen Stalker render (its Wiro URL) is the `inputImage` for every later unit render and the chosen Core render for every later structure, the way Kiln uses the Anvil and Fray the Magpie. If a new unit looks like its reference (a later humanoid beside the Stalker), use another Null Directive render instead, as Fray did for the Rattler.

### Round 1 concepts (2026-10-26)

Options for solar.io's pick, 23 renders in `null-directive/art/<slug>-<option>.webp`. Once solar.io picks, copy the option to `art/<slug>.webp` (the name the other factions use) and append `<slug> <url>` to `concept-urls.txt`: `tools/skin-art/build_units.py` takes a unit's concept from the last line for its slug, so the option names (`stalker-b`) are never picked up by mistake. Recommended options are in bold.

| Piece | Options | Recommended, and why |
|---|---|---|
| Stalker | <img src="null-directive/art/stalker-a.webp" width="150"> <img src="null-directive/art/stalker-b.webp" width="150"> <img src="null-directive/art/stalker-c.webp" width="150"> | **B.** Hunched on reverse knees with the spine showing, so even at 40 px it never reads as a human soldier (the Kiln Levy is the risk), and its one large optic is the faction's red signal at its clearest. A is the safe fallback for rigging; C is lean and reads close to well-known film droids. |
| Mite | <img src="null-directive/art/mite-a.webp" width="150"> <img src="null-directive/art/mite-b.webp" width="150"> <img src="null-directive/art/mite-c.webp" width="150"> | **A.** A flat disc on eight spread legs is the clearest spider from the game's high camera, and the orange stripe sits on top where the camera sees it. C's connector-plug tail says "hacker" and could be added to A. |
| Core | <img src="null-directive/art/core-a.webp" width="150"> <img src="null-directive/art/core-b.webp" width="150"> <img src="null-directive/art/core-c.webp" width="150"> | **A.** The tallest building in the base, with the gantry crane and a mast ringed with red lights as a landmark. B's single huge lens in an upright panel is too close to a famous film computer; C is a low hangar that would be confused with the Fabricator. |
| Assembler | <img src="null-directive/art/assembler-a.webp" width="150"> <img src="null-directive/art/assembler-b.webp" width="150"> | **A.** A working robot on tracks, saw and drill arms out. B's tracked chassis with a crane boom is the same silhouette as Argent's Mason. The steel beam and sparks in A are staging, not part of the model. |
| Ripper | <img src="null-directive/art/ripper-a.webp" width="150"> <img src="null-directive/art/ripper-b.webp" width="150"> | **A.** Both saws held out give the widest silhouette in the army, and the symmetrical pose makes the A-pose step simple. |
| Packet | <img src="null-directive/art/packet-a.webp" width="150"> <img src="null-directive/art/packet-b.webp" width="150"> | **B.** The rail raised to the sky reads as anti-air at a glance and the drum magazine shows the reload. A's upright rocket on the back reads as a jet pack (Fray's Nomad has one). |
| Reactor | <img src="null-directive/art/reactor-a.webp" width="150"> <img src="null-directive/art/reactor-b.webp" width="150"> | **B.** The red core shows through an open cage from above, and it looks as cheap and fragile as it is. Thin cage bars need checking in the 3D step. |
| Fabricator | <img src="null-directive/art/fabricator-a.webp" width="150"> <img src="null-directive/art/fabricator-b.webp" width="150"> | **B.** An open-sided hall with a half-built robot hanging on chains: machines building machines, visible from the game camera, and clearly not the Core. |
| Sentinel | <img src="null-directive/art/sentinel-a.webp" width="150"> <img src="null-directive/art/sentinel-b.webp" width="150"> | **B.** A turret on crab legs carries the walker language into the base. If legs make players think it can move, A is the fallback. |
| Tote (extra) | <img src="null-directive/art/tote-a.webp" width="150"> | One option: six-legged cargo walker. |
| Herald (extra) | <img src="null-directive/art/herald-a.webp" width="150"> | One option: four-legged walker under a reactor drum. |

### For 3D (phase 2, after sign-off)

- Humanoids follow the infantry rule in [unit-pilots.md](unit-pilots.md): an A-pose, empty-handed render made from the chosen concept, and the weapon generated on its own. The Ripper's saws and the Packet's rocket cradle are part of the body and stay on the A-pose; the Stalker's rifle and the Packet's rocket are separate parts.
- Reverse-jointed legs (Stalker option B, Ripper option B) may not fit Tripo's humanoid rig. Test one before committing a whole army to them.
- Make every optic an emissive part of the model. At the zoomed-out camera the optics are a few pixels, and a lit texture alone loses the red there.
- The Mite's Look line says "palm-sized". At the game camera that would be a few pixels; the batch should size it at least about 0.7 m long (Kiln's Tick is 1.2 m). The concept itself carries no scale.

### Picks and the Intake (2026-10-27)

solar.io took the recommended options: Assembler A, Ripper A, Packet B, Reactor B, Fabricator B, Sentinel B, Tote A, Herald A (each copied to `art/<slug>.webp` with its URL in `concept-urls.txt`). The Intake had no concept: two options were made from the Core render as the reference (`art/intake-a.webp`, `intake-b.webp`, prompts in `concept-prompts.json`); **A** (a low armoured bunker with an open hopper, a conveyor into it, a small hoist and one large red lamp over the door) is `art/intake.webp`. B put two Totes into the picture and stood too tall for a unit-sized economy building. All twelve pieces are modelled; see `docs/decisions.md`, "Null Directive faction batch".

### Round 2 concepts (2026-11-02)

Two options each for the five pieces added after the pilot, 10 renders in `null-directive/art/<slug>-<option>.webp` (not promoted: solar.io picks first; then copy the pick to `art/<slug>.webp` and append `<slug> <url>` to `concept-urls.txt`, as in round 1). Units used the chosen Stalker render as `inputImage`, the Blackout the chosen Core render; prompts and settings are in `concept-prompts.json`. The Auger's striping is black and crimson red, not Kiln's yellow and black (the plan's recommendation, still to be confirmed by solar.io). Recommended options are in bold.

| Piece | Options | Recommended, and why |
|---|---|---|
| Spindle | <img src="null-directive/art/spindle-a.webp" width="150"> <img src="null-directive/art/spindle-b.webp" width="150"> | **A.** Taller and thinner than the Stalker, with a scope-tube head and a rifle longer than the body, so the two do not merge at game size. B's tripod stance is distinct but gives a rig with folded legs to solve, and a kneeling pose that reads smaller. |
| Phalanx | <img src="null-directive/art/phalanx-a.webp" width="150"> <img src="null-directive/art/phalanx-b.webp" width="150"> | **A.** The shield with a red slit window is the unit's whole signal and shows from far away, the hammer is clear, and the build is the bulkiest in the army. B's shield hides most of the body, and its hammer is easy to lose against the shield at game size. |
| Auger | <img src="null-directive/art/auger-a.webp" width="150"> <img src="null-directive/art/auger-b.webp" width="150"> | **A.** A tracked chassis with a striped conical drill reads as a siege machine at once, and the black-and-red bands are clearly not Kiln. B's six-leg crawler is closer to the Mite and Tote, and its drill housing shows one red band, not stripes. |
| Mandate | <img src="null-directive/art/mandate-a.webp" width="150"> <img src="null-directive/art/mandate-b.webp" width="150"> | **A.** The biped mech with a rotary gun and shoulder pods says "heavy" and stays apart from the four-legged Herald. B is the better air-defence read (a pod bank pointing up) but its silhouette is close to the Herald's. |
| Blackout | <img src="null-directive/art/blackout-a.webp" width="150"> <img src="null-directive/art/blackout-b.webp" width="150"> | **B.** Four pylons joined by a ring of red optics over an open transformer hall: a silhouette no other building has. A's mast with a red ring and a gantry is too close to the Core, its landmark. Thin pylons and cables need checking in the 3D step. |

solar.io picked A for the Phalanx, Auger and Mandate (2026-11-08, "Let's go with your recommendations"); each is copied to `art/<slug>.webp` with its URL appended to `concept-urls.txt`, and all three are modelled (batch `null-directive`). The Phalanx and Mandate are rigged humanoids with `"weapon": null` (the shield, hammer, rotary gun and pods are body, so their A-poses were made with prompts that keep them: shield strapped to the left forearm, hammer hanging from the right hand; gun mounted on the right arm); the Auger is a `vehicle` on `tracks`. solar.io picked B for the Spindle and A for the Blackout (2026-11-11, "1 b 2 a", overriding the recommendations above): copied to `art/spindle.webp` and `art/blackout.webp`, URLs appended, both modelled (batch `null-directive`). The Spindle is a `vehicle` on `legs` rather than a rigged soldier: the crouched four-legged stance has no biped rig, so it is segmented into four `LEG_n` groups that trot like the Herald's, with the rifle and torso in the hull. The Blackout is a plain `structure` on its foundation pad.

### Later rounds

| Entry | Concept direction |
|---|---|
| Tote | Six-legged cargo walker: flat armoured frame on piston legs, open hopper on the back with supply crates, red optic strip at the front, orange side panels. Legs, never wheels. |
| Intake | Low armoured supply bunker with a wide hopper and a conveyor; a small hoist over the hopper so it shares the halls' crane language; red lights, orange wall band. |
| Herald | Heavy four-legged walker carrying an armoured reactor drum with a red core window, cooling fins and hanging power cables; the largest Null Directive unit. Its reactor glow is red like everything else; the sensor housing sits low at the front, with no beast head or neck. |
| Spindle | Thin skeletal frame with a long rifle. Keep its proportions clearly apart from the Stalker (longer, thinner, a different head), or the two merge at game size. |
| Phalanx | Heavy humanoid with a riot shield and a hammer. No sword, no blade. |
| Auger | The Look says "hazard-striped", but yellow-and-black hazard stripes are Kiln's mark. Suggest black-and-red striping on the drill housing instead (to be confirmed by solar.io). |
| Mandate | Large walker mech with shoulder salvo racks and a rotary gun; red optics, one orange shoulder panel. |
| Blackout | Superweapon on a foundation pad: a grounded capacitor mast or pylon ring with a ring of large red optics and cable trays, red work lights, an orange wall band; no dish. |

### The Writ (2026-12-17)

Card C5 asked for a siege walker that reads larger than the Mandate and apart from the Herald (solar.io: "The null directive units all look too small compared to there units... Making them a little larger could add a cool factor to that faction"). Four renders, the first three with the chosen Stalker render as `inputImage`, the fourth an edit of the third; prompts in `concept-prompts.json`, URLs in `concept-urls.txt`.

| Option | Picture | Verdict |
|---|---|---|
| A | <img src="null-directive/art/writ-a.webp" width="150"> | Six legs and a long gun on a hull, but the legs crouch low and the hull front reads like a robot dog's head. |
| B | <img src="null-directive/art/writ-b.webp" width="150"> | The Look line as written: two reverse-jointed legs and a fat mortar. A two-legged box on bird legs is the silhouette of famous film walkers, and at game size it sits beside the Mandate, the other biped. |
| C | <img src="null-directive/art/writ-c.webp" width="150"> | Six tall legs rising above a see-through truss gun deck, but the barrel points down at the camera: a tank destroyer, not artillery. |
| **D (picked)** | <img src="null-directive/art/writ.webp" width="150"> | C with the barrel raised. The tallest machine of the faction, the only one with six legs and a gun longer than its body, and the truss deck shows the frame through it, the faction's own mark. |

The concept departs from the Look line above (two legs and a mortar): it keeps its job (a slow walker carrying one heavy tube, red optic at the front, orange panel on the gun's mantlet) on six legs. The model (Tripo, batch unit `vehicle` on `legs`, 120 credits) splits into six `LEG_n` groups that trot at 14 degrees (the Herald and Tote swing 20; a slow walker strides shorter) and a `BARREL` group whose `MUZZLE01` is the shell's origin. The barrel does not aim on its own: the rules give the Writ no turret, so the whole walker turns to its target. In the game it is drawn at `grow` 1.4 (art-scale.json), like the Herald and the Assembler; its height is capped by the vehicle height ratio, so it draws about 45 tall, 55 long and 52 wide (scale 4.581) against the Mandate's 40 tall and 31 wide.

Its wreck was remade on 2026-12-21: the first one still stood on its six legs and looked alive. `bl_wreck.py` (kind `walker`) now lays the body on the ground with the gun's muzzle in the dirt, four legs broken and splayed, and two torn off beside it. `build_units.py` makes this wreck for every ground unit built on gear `legs`; the walkers shipped before that date keep theirs until someone rebuilds them or names them in `build_units.py wrecks <batch> --only <id>`.

### The Lien, the Decree and the Batch (2026-12-21)

*All three have their own models: see [Decree](#the-decree-3d-model-2026-12-21) and [Lien and Batch](#the-lien-and-the-batch-3d-models-2026-12-22).*

| Unit | Picture | What it shows | What the model needs |
|---|---|---|---|
| **Lien** | <img src="null-directive/art/lien.webp" width="150"> | Tall, thin walker on two reversed-knee legs. One long jointed arm reaches out of its back and hangs forward with a crimson clamp at its tip; a big cable reel sits behind the arm. | Two `LEG_n` groups and the arm as its own part, with the muzzle at the clamp's tip (the drain beam starts there). No turret. The arm should reach out toward the target instead of hanging. Leave out the two small probes under the sensor box: they read as guns, and the Lien has none. |
| **Decree** | <img src="null-directive/art/decree.webp" width="150"> | Super-heavy walker on two massive legs with one enormous barrel between two angular armour cowls, and catwalks and ladders that give its scale. | Two `LEG_n` groups and a `BARREL` group with `MUZZLE01`. No turret: the whole walker turns to aim. It must be drawn clearly larger than the Writ (`grow` in `art-scale.json`). The catwalk rails are thin; make them ours or drop them. |
| **Batch** | <img src="null-directive/art/batch.webp" width="150"> | Heavy four-legged walker carrying a long print bay, with a crimson window showing the printer arms at work, cable reels on the roof, and a lit hatch and ramp at the rear. | Four `LEG_n` groups. Unarmed, no muzzle. Printed machines leave at the foot of the rear ramp (`productionExit.queue`). The window and the hatch are the glow. In the picture the hatch opens on the side just ahead of the ramp; build the opening in the rear face, above the ramp. |

Made as every Null Directive render (README, "How the realistic renders are made"): Nano Banana 2.1 Advanced on Wiro at 2K, the faction's system instructions, a finished Null Directive render as reference, stored at 1024 px in `null-directive/art/<slug>.webp` with icons in `null-directive/icon512` and `null-directive/icon`. Prompts are in `null-directive/concept-prompts.json`, URLs in `null-directive/concept-urls.txt`; a letter after the slug is a candidate, and the picture that was edited into the picked one is listed with it.

### The Decree: 3D model (2026-12-21)

Hand-built in Blender from the concept picture, not generated (solar.io picked it from two hand-built candidates). 57,122 triangles, 12.4 m long with the barrel, 9.1 m across, 9.5 m tall; the same mesh serves the close-up (4096 maps) and the game zoom (2048). `tools/skin-art/glb_handbuilt.py` with `tools/skin-art/handbuilt/decree.json` makes the game files, the walk and the wreck. Pack `u2050-null-directive-ext`, with the Audit, the Veto and the Writ.

- **Size.** `grow` 2.1: about 94 high, 123 long and 90 across against the Writ's 68, 82 and 78.
- **Walk.** `decree.walk`, 1.7 s a cycle: hip, knee, hock and foot solved so each sole lies flat and goes straight back at one speed through its 62% of the cycle, then lifts, tips its toes and swings through. The feet are named `L_FOOT` and `R_FOOT` because the engine reads the clip's ground speed off them and plays it at the unit's own. Measured in the game, a planted foot drifts 1.3 units in a step of 27.
- **Gun.** The barrel (`BARREL` with `MUZZLE01`) slides up to 1 m back along its own bore when it fires. No turret: the walker turns to aim.
- **Damage and wreck.** Burns over the cowls, the barrel and the knees, with the smoke and fire at the right cowl's roof. The wreck lies on its belly with one leg folded under it and the other torn off beside it.
- **Finish.** Checked at eight headings in the game: no plate flashes in the sun, so the source's finish is kept.

### The Lien and the Batch: 3D models (2026-12-22)

Generated from the concept pictures with Tripo H3.5 (125 credits each: views, model, parts), then built by `build_units.py`. 150,000 triangles in the close-up and 80,000 at game zoom. Pack `u2050-null-directive-ext`, with the Audit, the Veto, the Writ and the Decree. Each has a burnt damaged state and a wreck that lies on the ground among its broken legs.

| Unit | Model (m) | Drawn (world units) | `grow` | Moving parts |
|---|---|---|---|---|
| **Lien** | 6.4 long with the arm, 2.0 wide, 4.2 tall | 92 long, 29 wide, 60 tall | 1.5 | Two jointed legs in `lien.walk`. The arm is static and points forward, with `MUZZLE01` at the clamp's tip |
| **Batch** | 14.0 long, 5.7 wide, 12.2 tall | 63 long, 26 wide, 55 tall | 1.5 | Four jointed legs in `batch.walk`. Unarmed; `EXIT01` at the foot of the rear ramp |

- **Size.** The vehicle height limit would draw both small, and the Batch's walk then looks hurried. At 1.5 both stand between the Mandate (40 tall) and the Writ (68).
- **Lien drain.** The green beam starts between the clamp's jaws.
- **Batch exit.** A printed machine appears 44 units behind the Batch's centre, behind the ramp's lip (31 units) and clear of the body.
- **Batch team colour.** The generated picture has a wide crimson window and one washed-out team panel, so a blue Batch read as red from the game's camera. The window, hatch and print room glow less than in the concept, the side panels are repainted in full team colour, and a team panel is painted over the roof shoulders.
- **Lien team colour.** The rims of the cable reel are painted in team colour; before, only a small plate on the hip carried it.
