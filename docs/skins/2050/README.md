# Skin 2050

The second skin: a near-future war around 2050, with drones, robotics, directed-energy weapons and powered exoframes. Its units have their own weapons and abilities (see `docs/decisions.md`, "New skins bring new units"), and each faction has its own role layout, build tree and balance.

| Faction | Identity | Signature rule | Status |
|---|---|---|---|
| **Argent** | Wealthy high-tech coalition. Few, expensive, precise units; drones everywhere; strong air power and directed-energy defences. Loses badly when it trades units evenly. | **Mesh.** Command Hub, Relay Pylons, Kites, Dart stakes and the Forward Relay project a field within reach of the base: +25% weapon range inside it, and the Conductor's drones attack only there. Kill the nodes to switch it off. | [Draft roster](argent.md) |
| **Kiln** | Industrial bloc. Mass-produced heavy machines, area-denial weapons, Heat, weapons that hit harder the longer they fire until they burn their own crowd, fusion and plasma artillery. | **Heat.** Every shot adds heat; hotter weapons hit up to 30% harder, and at the cap a unit burns itself and the Kiln units beside it. Coolant halves it. | [Draft roster](kiln.md) |
| **Fray** | Decentralised insurgency. Scavenged and printed weapons, hacked enemy drones, stealth, tunnels, cheap suicide machines, Scrap: every wreck is a resource its Tinkers strip to buy kits that refit units where they stand. | **Scrap.** Every destroyed vehicle or structure leaves a wreck; Tinkers strip wrecks (any faction's) into a second resource, Scrap, that buys kits refitting a unit where it stands, and wrecks also sell for money. | [Draft roster](fray.md) |
| **Null Directive** | Machine civilisation. Walking and crawling machines built faster than any other faction can build; every unit draws power, so a cut grid stops the army. Wins by numbers and tempo. | **Power upkeep.** Every unit draws power while it exists, so a cut grid stops the army. | [Draft roster](null-directive.md) |

Names follow one rule: units get short, evocative single words (Sabre, Kite, Comet); structures get plain names that say what they do (Foundry, Depot). The shipped numbers are in `content/packs/u2050-rules/rules/*.json`, which is authoritative over the roster pages.

## Concept art

Each of the Argent, Kiln and Fray roster files covers the faction and the supporting objects that are spawned rather than built. Each unit and structure has draft images that set direction for silhouette, materials and readability. The real game art is made later to the unit asset contract (Milestone 8). There are two styles, and each belongs to different content:

| Style | Used for | Files |
|---|---|---|
| **Realistic render** (game-asset presentation render, PBR materials, studio light) | Skin 2050 and later new skins | `<faction>/art/<slug>.webp` |
| **Painterly** (close to the original Zero Hour look) | Reference for a future upgrade of the stock Zero Hour units | `<faction>/art-painterly/<slug>.webp` |
| **Silhouette sketch** (hand-drawn SVG, rules below) | Shape and role only; Argent only | `<faction>/img/<slug>.svg` |
| **Turnaround sheet** (front, side, back and top views, flat light) | Reference for modelling | `<faction>/turnaround/<slug>.webp` |
| **Icon** (256 px centre crop of the concept render) | Build buttons and portraits | `<faction>/icon/<slug>.webp` |
| **Upgrade icon** (rendered in Blender from our own models, with the upgrade mark) | Object-upgrade buttons | `<faction>/icon/upgrade-<name>.webp`, 512 px in `icon512/` |
| **Drawn stand-in** (our own symbol lit on the studio backdrop; [below](#command-icons)) | The Audit and the Veto, until their concept renders are picked | `null-directive/icon/stand-in-<name>.webp`, 512 px in `icon512/` |
| **Ability render** (a unit doing the action, in the concept renders' finish; [below](#ability-renders)) | Every button with no model of its own: general powers and promotions, hacks, uplinks and firewalls, player upgrades, unit abilities | `<faction>/icon/ability-<name>.webp`, 512 px in `icon512/`, the 1024 px master in `ability-art/` |

Both raster styles come from Nano Banana 2.1 Advanced (`google/nano-banana-2-1-advanced`) on Wiro, through the relay tool `/misc/wiro/run_model`. Realistic renders are made at 2K (about $0.06 each) and stored at 1024 px; painterly ones at 1K (about $0.04). solar.io's Wiro balance allows two or three tasks at once (two below about $30).

**How the realistic renders are made.** The prompt is the entry's name, role, concept and look from `<faction>.json`, plus "show the full body in a pose that shows its job" (infantry), "show it hovering or in flight" (aircraft) or "a detailed scale-accurate model on a square concrete foundation pad" (structures). Every request after the first passes the Conductor render (`argent/art/conductor.webp`, as hosted on Wiro) as `inputImage`, so all renders share its finish, plus these system instructions:

> You create photorealistic game-asset presentation renders for units and buildings in a near-future (year 2050) real-time strategy game. Look: a high-end 3D render as from Unreal Engine 5 or Marmoset Toolbag, physically based materials, realistic scale and proportions, military-grade engineering detail, subtle wear: scuffs, chipped paint, dust and grime on lower surfaces, panel seams, bolts, small stencil markings without readable words. Not a painting, not a cartoon, not stylised. Every image: one subject only, centred, the whole subject visible with margin around it, three-quarter view from slightly above (about 25 degrees elevation); vehicles and aircraft face lower-left. Studio lighting: soft key light from the upper left, cool rim light, dark charcoal studio backdrop with a faint reflective grid floor and a soft contact shadow (aircraft hover above the floor with a shadow below). Faction materials: matte white and light-grey ceramic composite armour (a subtle grey digital-camo pattern is allowed on infantry armour), dark gunmetal and graphite mechanical parts, black rubber and fabric, orange team-colour paint on stripes, shoulder plates and panels only, glowing cyan lights, optics and energy parts. No text, no logos, no UI, no watermark, no frame, no people other than the subject. The reference image shows the render style, lighting, materials and finish to match exactly; never copy its subject.

For each other faction, change the "Faction materials" sentence, generate the first unit without a reference, and use it as that faction's style reference.

- **Kiln** uses the Anvil render (`kiln/art/anvil.webp`) as reference, with: *Faction materials: heavy dark olive-drab and gunmetal cast steel, thick riveted slab armour and reinforced concrete, worn industrial finish, yellow-and-black hazard stripes, quilted padded fabric on infantry, orange team-colour paint on stripes, armbands and panels only, white-hot yellow glow from vents, lenses and energy parts, small red indicator lights.*
- **Fray** uses the Magpie render (`fray/art/magpie.webp`) as reference, with: *Faction materials: mismatched scavenged parts — sun-bleached sand-coloured and rust-brown painted steel, bare welded metal, bolted-on salvaged armour panels of other colours, grey 3D-printed polymer parts, fabric wraps, tarps, sandbags and camouflage netting, worn and dusty finish, orange team-colour cloth, tape and spray paint on a few areas only, acid-green glowing screens, chemicals and lenses, small red indicator lights.* The reference biases shape as well as style, so units that resemble the reference (the Rattler beside the Magpie) use a different Fray render as reference instead.
- **Null Directive** (the fourth faction) changes the materials sentence and adds a forms sentence: blued-gunmetal plate over a bright steel endoskeleton, crimson red as the only glow, one orange team panel, legs and tracks only. Full text, rules and round-1 options: [null-directive.md](null-directive.md), "Visual language and concept instructions".

**The painterly set** used the same prompts with a "polished painterly game concept art" style sentence, a slate-blue backdrop, a 40° camera, and the painterly Warden as reference.

## Sketch style

**Canvas.** `viewBox="0 0 512 512"`, self-contained (no external images, fonts or text). Dark radial background `#243042` → `#0d1219`, with faint cyan perspective grid lines at 6% opacity across the lower half.

**Camera.** RTS three-quarter view from above (about 35–45° elevation), subject roughly centred and filling 60–75% of the width. Vehicles face lower-left. A blurred black ground-shadow ellipse sits under every subject. Light comes from the upper left.

**Outlines.** 2 px `#0d1117` on silhouette edges so the shape reads at small sizes; 1 px `#5d6873` for panel lines.

**Argent palette.**

| Material | Light | Mid | Shadow |
|---|---|---|---|
| Ceramic armour (main) | `#f1f4f7` | `#c3ccd4` | `#7d8a96` |
| Graphite (joints, undersides, tracks) | `#46505b` | `#2a3139` | `#1b2128` |
| Team colour (placeholder; recoloured per player) | `#ffb066` | `#ff8a1f` | `#c75f05` |
| Optics, energy, lights (with a blur glow) | `#d6f8ff` core | `#5fe1ff` | — |
| Targeting and warning accents (use sparingly) | `#ff4d4d` | — | — |

Team colour sits on stripes, shoulder plates, wingtips and banner panels, never on the whole body, so a recolour does not change the read of the unit.

**Silhouette first.** Each unit's role should read from its outline alone: long barrel = tank, box launcher = artillery, dish = Hush, rotors = aircraft. Aim for no more than about 15 KB per file.

The reference image is [`argent/img/conductor.svg`](argent/img/conductor.svg).

## From image to 3D

The [Sabre pilot](sabre-pilot.md) is the recommended route. Tripo draws four consistent views of the concept render (checked against the concept), Tripo H3.1 builds one model from them with detailed geometry and extreme textures, and Tripo's mesh segmentation marks the turret and barrel. A Blender script splits the model on those parts and writes two levels of detail, a damaged state and a wreck. That's about $1.20 and 15 minutes per turreted vehicle. solar.io picked it over single-image Tripo, Rodin Gen-2 and Gen-2.5 and Pixal3D after comparing them in the viewer. The earlier [image-to-3D test](3d-test.md) is kept as a record; its Pixal3D verdict was wrong.

## Upgrade icons

Object upgrades (Repair Drone, Rotary Gun, EMP Mines …) get icons rendered from our own unit models. On 2026-10-25 solar.io ruled out outside or generated pictures for upgrades; on 2026-11-15 he lifted that for the icons with no model of their own, player upgrades included, after the Kiln ability-render pilot ("I like this style. All of them look good, ... You can do the rest of the icons in this style"; [Ability renders](#ability-renders)). The object upgrades below keep their renders from our models. `tools/skin-art/upgrade-icons.json` says, for each of the 16 upgrade ids, which model or part of a model shows it, how it is shown and from where; `tools/skin-art/render_upgrade_icons.py` renders them in Blender (`bl_upgrade_icon.py`, headless, at most two at once), sets each on the build icons' graphite studio backdrop and adds the upgrade mark (the theme's upgrade glyph on a signal-orange tag, top right).

- Light and angle copy the concept renders the build icons were cut from: camera at the unit's left front (it faces lower left), about 24 degrees up, 85 mm; key light high on the left, a low fill, a cool rim.
- A part of a unit (the Flak Nest's camouflage net) is picked by a box in the model's bounds narrowed by the base colour under each face; the rest of the unit is drawn darker and greyer under it.
- A Fray decoy (Decoy Mode, Real Mode, Make Real) is the Camp drawn as a see-through acid-green hologram with scan lines, whole, beside its solid self, or above a solid lower half.
- `glow` lets a texture's own bright parts emit (the EMP coil, the Ember's shells, the injector rings); it adds no light the texture does not already show.
- An upgrade whose object had no model got one through the unit pipeline, never primitives (solar.io, 2026-10-25): the Kiln Mine and Kiln EMP Mine have concept renders (`kiln/art/kiln-mine.webp`, `kiln-emp-mine.webp`, made as every concept render here) and Tripo models built by `build_units.py` from a batch of their own (`.scratch/batches/kiln-mines.json`, kind structure, 1.8 m: the mine's 4-unit radius at 4.5 world units a metre). They are not in the packs, so the game still draws nothing for a mine.
- Models are the unit build's pack staging, `.scratch/candidates/u2050-<faction>/models/<slug>.glb`, else a build's own `.scratch/work/<faction>/<slug>/out/models/` (both gitignored); the shipped packs carry KTX2 textures, which Blender cannot read.

```
python3 tools/skin-art/render_upgrade_icons.py plan                       # the 16 upgrades and how each is shown
python3 tools/skin-art/render_upgrade_icons.py render [ids] --models <dir>   # 15 to 25 s an icon (1024 px, 128 samples, Metal GPU)
python3 tools/skin-art/render_upgrade_icons.py sheet [--inbar <crops>]       # docs/skins/2050/ui/upgrade-icons.webp
npx tsx scripts/make-2050-icon-index.ts                                       # the bar uses an icon once the index lists it
```

All 16 are on `ui/upgrade-icons.webp`, with the bar's Guard and Guard Area glyphs.

## Command icons

Every button with no model of its own (the general powers and their promotions, the hack powers, uplinks and firewalls, the player upgrades and the unit abilities) shows a render of one of the faction's own units doing the action, since 2026-11-15 ([below](#ability-renders)). The Audit and the Veto are the exceptions: they keep lit-symbol stand-ins (`null-directive/stand-in-audit`, `stand-in-veto`, drawn by `tools/skin-art/draw_glyph_icons.py` from `tools/skin-art/glyph-icons.json`) until their concept renders are picked, like every other unit and building button. Every one of these is on `ui/command-icons.webp`, at 176 px with the bar's two tile sizes under each (`draw_glyph_icons.py sheet`).

- **General powers** (the shortcut column left of the bar, the headquarters grid): the shortcut button and the power button show the same picture. A power named for a unit with a render (Recon Drone, Overwatch Gunship) wears that unit's icon instead.
- **Promotions** (the promotion panel): one bought once wears its power's picture. One bought in levels wears the power's render with its level as tally strokes on a graphite tag, top left (the mirror of the orange upgrade tag), so Drop Pods 1, 2 and 3 are three files and read apart at the bar's tile size. A promotion that unlocks a unit (Vigil, Shade, Needle, Pyre, Sling, Jack, Magpie) wears the unit's icon (`make-2050-icon-index.ts`).
- **Player upgrades and firewalls** carry the orange upgrade tag top right; a firewall's I or II is the level tag under it.
- **Unit abilities and weapon modes** are keyed by command id where two buttons fire one power (the Wraith's remote charge and its detonator, the three doctrines), so each button still has its own picture (`book.ts` looks up the command id after the object's render).
- **The five commands** every faction's bar shows (Guard, Guard area, Evacuate, Rally point, Sell; one command id each) are one render each in no faction's look, since 2026-11-23 (solar.io: "these buttons need pictures instead of icons"). Unmarked mid-grey machines and bare concrete stand on the same studio floor, and the order itself glows signal orange, the colour of the order marks in the drawn pictures they replace: Guard's solid ring round a vehicle and the crates it keeps, Guard area's dashed ring with vehicles spread round it, Evacuate's lit hatch with soldiers running out, Rally point's dotted trail from a factory gate to a beacon, Sell's stream of coins out of a building coming apart. They live in `shared/` (`ability-renders.json` `shared/order-*`, with the `shared` look and the `house` reference: Perch's render, for the studio and finish only) and have their own section, Every faction, in the picker.

Before the renders these were drawn: lit symbols on the studio backdrop from 2026-10-27 (the hacks and firewalls) and 2026-11-08 (the rest), then whole SVG pictures in the orange and blue of solar.io's picked command icons (2026-11-14, `docs/design/icon-picker.html`). solar.io could not tell what many of them showed ("They are just to hard to figure out what they are supposed to be", 2026-11-15), so they were replaced; the SVG files and `svg-icons/` went with them. The five commands kept solar.io's picks from that page (`commandArt.ts`, drawn in the game from the picker's own SVG) until 2026-11-23, when they became renders too. The eight units that had a picked concept render but no icon (Cipher, Forward Relay, Forge Crawler, Wire, War Rig, Auger, Mandate, Phalanx) got their icons with `make_icons.icon()` (512 px) and a 256 px copy.

## Ability renders

Since 2026-11-15 every command icon with no model of its own is one Nano Banana 2.1 Advanced render on Wiro (2K, about $0.06) of a unit of the faction doing the action, made with that unit's own concept render as `inputImage`, so it is the unit on its build button. Kiln's Grapple, Yank, Flashover, Harpoon and Charge were the pilot; solar.io: "I like this style. All of them look good, ... You can do the rest of the icons in this style." `tools/skin-art/ability-renders.json` holds, per icon, the prompt's scene, the unit and its reference, the picked render's Wiro URL and the ids the picture serves; `also` lists the other buttons one render serves (a promotion's levels, a firewall's II, Hammerfall's upgrade), each its own icon file with its own tag.

The prompt is the shared system text (in the JSON: the build icons' look and studio, plus the rules below) with the faction's `materials`, `foe` and `glow`, the `corners` the button keeps clear and what the reference image is for, then `<Ability|Power|Promotion|Upgrade> icon: <label>. <scene>`. What makes them read at the bar's 54 to 64 px:

- **One act, two objects.** The unit and the one thing it acts on (a wall, a soldier, a tank, a helicopter, a building), large, on the build icons' charcoal studio floor. No scenery.
- **The act is the brightest thing in the picture**, in the faction's own energy colour (`glow`): Argent cyan-white, Kiln white-hot yellow, Fray acid green, the Null Directive crimson. The cable, beam, target ring or dust survives when the unit's detail does not.
- **Friend and foe by brightness**: an enemy is pale grey-white with cyan lights and no orange, against Kiln's, Fray's and the Null Directive's darker units. Argent's own units are pale, so its `foe` is dark olive-drab and blackened gunmetal with red lights.
- **Corners**: the top-left stays plain backdrop for the key letter; an upgrade also keeps its top right clear for the orange tag, and a firewall the upper right down to the middle for the tag and its level. Nothing that carries the meaning sits in the bottom quarter, where the bar can print the name.
- **A picture with no single unit acting** (a promotion, a player upgrade, a hack) shows the clearest scene of what it does, with the reference set to `style`: the render matches that unit's finish and draws it only where the scene names it. The hacks are each faction's headquarters reaching into a pale enemy power plant in its own way (Argent's mesh beam, Kiln's armoured cable and jack plug, Fray's static from a scavenged dish, the Null Directive's red data beam); an uplink is that headquarters raising the mast that does it; a firewall is the headquarters cutting or shrugging the hack off.
- **Fray** is drawn as FI-6c has it (`docs/plans/fi-6c-fray.md`): the Trojan's Detonate is the disabling pulse, Tow and Set down are the Bandit's. The FI-6c buttons got their own renders on 2026-11-17 (they wore Kiln, Argent or other Fray pictures until then): the Jack's Override, the Razor's Launch, the Tick's Latch and its Detonate (a blast on the tank, not the Trojan's pulse), the Nomad's Resurrect, Pack up on the Hideout, Cache and Camp, Unpack on the Ark and the Caravan, and the Workshop's Hard Cover, Tow Winch and Quick Hitch. A Pack up shows the armoured bus whole with the building folding down into it, an Unpack the building rising out of the bus, so the reference image is the thing the button makes (the Ark for a Pack up, the Camp or Cache for an Unpack). Three were redone the same day for reading at 64 px: Tow Winch keeps the whole scene in the lower two thirds so the upgrade tag sits on backdrop, not on the towed wreck (`test_ability_renders.py` checks the tag's square); Quick Hitch shows the Camp yanked into the bus in a streak of speed by glowing claws, for packing in half the time; Resurrect shows the tank half rebuilt and half still burnt, split by a glowing weld line. Base Stealth is shared by every faction and keeps its shared picture; Evacuate is one of the five commands (above).
- **FI-7 powers** (`docs/plans/2050-fi7-powers.md` section 4, slice I): one render per new power, 18 in all, each the picked one of two or more candidates read at 64 px. A promotion card is bought once, so its picture is its power's: one file serves the power and the card science (`power-<name>`). Argent: Relay Drop is a relay pylon landing on cyan thrusters between two drones, Blind an enemy tank dimmed to a silhouette under a dome of cyan-white glare, Hardline a wall of cyan light an enemy tank sparks against, Recall a tank re-forming in a column of light before the Command Hub, Drone Cloud a cyan funnel of drones tearing into an enemy tank. Kiln: Coolant Burst is the Ram in a burst of icy coolant, Smoke Line a row of smoke pots laying a dark wall, Stoke the Ram running hot with its barrel and exhausts flaring, Conscription riflemen running out of the lit Drill Yard gate, Deep Bore a burning fissure splitting a pale enemy building. Fray: Scrap Rain is scrap falling in acid-green streaks, Ghost Army a column of three hologram tanks, Bolt-on the Rattler with scrap plates bolted on by glowing bolts, Pack Up three armoured buses packing in one green ring, Contagion green arcs jumping between pale enemy soldiers. Null Directive: Lean Draw is a kneeling Stalker with its power cylinder half full, Reroute a red cable from a smoking junction feeding a Sentinel's beams, Overclock a reactor caged in red lightning (the old Overclock's picture, orphaned when F0 removed that power, is replaced). The renders name their power ids before the slices that build those powers add them to the rules; `art.test.ts` and `test_ability_renders.py` accept those ids until slice G. The old superweapons (Orbital Lance, Sunfall, Hailstorm) keep their renders while their powers exist; S1 to S3 retire them.

```
python3 tools/skin-art/render_ability_icons.py prompt argent/ability-brace       # the exact text sent to Wiro
python3 tools/skin-art/render_ability_icons.py gen [<faction>/<slug> ...] --n 1  # candidates in .scratch/ability-renders/, two at a time (--jobs)
python3 tools/skin-art/render_ability_icons.py cut <faction>/<slug>              # the entry's `render` to ability-art/ (1024), icon512/ and icon/, tagged
python3 tools/skin-art/render_ability_icons.py sheet --faction <f> --old <rev> --big 384 --out <png>   # each icon big, at 64 and 54 px, beside the one it replaced
python3 tools/skin-art/render_ability_icons.py picker                            # docs/design/icon-picker.html shows the renders, each with what it does (its tooltip) and what it shows
npx tsx scripts/make-2050-icon-index.ts
python3 -m unittest tools/skin-art/test_ability_renders.py tools/skin-art/test_glyph_icons.py
```

A run is paid for once: `gen` (and `nb_one.py`, for one-off art) polls a task still running with `get_task` and never calls `run_model` again for it; only a call Wiro refused before making a task (its two- or three-at-once limit, set by the balance) is sent again. On 2026-11-15 re-calling `run_model` after its 45 s wait left nine paid renders unread.

To add one: write its entry (label, ids, the unit's Wiro reference from `<faction>/concept-urls.txt`, a scene, `mark` for an upgrade, `level` and `also` for steps), add the faction's `materials`, `foe` and `glow` if it is new, make a candidate or two, look at them at 64 px, put the picked URL in `render`, cut it, rebuild the index and the picker.

## Sound

The [sound shot list](audio.md) lists every audio event the four factions need, where each sound comes from (library, synth, AI or voice) and how many takes to make, plus the voice direction for each faction.
