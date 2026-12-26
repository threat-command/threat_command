# Skin 2050 — sound shot list

Every sound the 2050 skin needs, with where each one comes from and how many versions to make. It covers the four factions: Argent, Kiln and Fray in [argent.md](argent.md), [kiln.md](kiln.md) and [fray.md](fray.md), and Null Directive in [null-directive.md](null-directive.md) (its sections are near the end). It is also the voice and sound direction those roster pages used to list as not yet designed.

## How to read this

**Now** means the game plays it today. The client turns sim events into 14 cue types (`packages/client/src/audio/cues.ts`): `fire`, `death.unit`, `death.structure`, `ack.select`/`move`/`attack`, and eight EVA cues. `realCatalog.ts` looks each one up by event name. **Later** means a full game needs it but there is no cue for it yet: movement loops, impacts, UI, powers, ambience and music.

**Event names** follow the convention `realCatalog.ts` already uses: `<Unit>VoiceSelect`, `<Unit>VoiceMove`, `<Unit>VoiceAttack`, `<Unit>VoiceCreate`, `<Unit>Weapon`, `<Unit>Die`, `BuildingDie`. `unitStems` strips a template prefix that matches `^[a-z]+\.`, so the 2050 template ids need a letters-only prefix (`skin.Sabre`, not `s2050.Sabre`). Otherwise the lookup never reaches `SabreWeapon`.

**Sources**

| Code | Meaning |
|---|---|
| **Lib** | Recorded library sound, used as is or trimmed. Sonniss GDC bundles first (free, royalty-free, no credit); paid packs only for gaps. |
| **Mix** | A library recording layered with a synth layer, e.g. a real tank cannon plus a capacitor whine for a coilgun. |
| **Synth** | Designed from scratch (Vital or similar). Lasers, beams, hacking, drone chirps. |
| **AI** | Generated with ElevenLabs Sound Effects (paid plan), then trimmed and layered. Odd one-offs that no library has. |
| **Voice** | Spoken lines: actors or AI voice design, processed per faction (see Voice direction). |

**Files** is the number of separate takes. The engine picks one at random and adds `pitchShift`/`volumeShift`, so a few takes go a long way. Defaults:

| Event | Files | Why |
|---|---|---|
| Unit voice | 4 select, 4 move, 4 attack, 1 create (13) | The ZH pattern; fewer and the repetition shows in a long game |
| Hero voice | 6 / 6 / 6 / 2 (20) | Heroes are clicked constantly |
| Fast weapon (guns, small missiles) | 4 | Fires often; needs variety |
| Slow weapon (big guns, artillery) | 3 | Fires rarely; each take carries a long tail |
| Superweapon / one-off | 1–2 | Heard a few times per match |
| Sustained beam or spray | 1 set | Start + loop + stop, in the event's `attack` / `files` / `decay` slots |
| EVA line | 1–3 | Throttled to one per 3–20 seconds already (`MIN_GAP_MS`) |

## Voice direction

**Every line is original.** No line may copy Zero Hour's dialog or closely paraphrase it. Lines with the same job and feel are fine: an acknowledgement, a move order, a base-under-attack warning. `tools/audio/lines.py` checks each line against a transcript of the install's 3,224 English voice and speech files before it is generated. A line is rejected if its words are 60 percent or more similar to a Zero Hour line, or if it shares four consecutive words with one; `pilot.py` refuses to speak a rejected line. The transcript is EA-derived, so it stays out of git, at `$GEN_ASSETS_ROOT/threat-command-audio/zh-reference-lines.tsv`.

| Faction | Sound identity | Voices |
|---|---|---|
| **Argent** | Clean, electric, precise. Capacitor whine before shots, sharp coilgun cracks, almost no mechanical clatter. Engines hum rather than roar. | Calm, clipped professional radio. Light digital band-pass and a short data chirp at the end of each line. **Unmanned units (Dart, Kite, Shrike, Shade, the drones) speak in a synthetic voice or chirps, not a human one.** EVA: a cool, neutral AI announcer. |
| **Kiln** | Heavy, industrial, loud. Diesel-electric engines, clanking tracks, plasma roar, thermite hiss, deep artillery booms. | Disciplined and collective. The Levy often answers as two voices at once, plus squad-radio crackle. Officers bark. EVA: a stern state announcer through a loudspeaker horn, with slight reverb. |
| **Fray** | Scrappy and mismatched. Two-stroke engines, rattling welded panels, cracking printed guns, salvaged parts that squeak. | Informal, varied accents and ages, street radio. Lines overlap and get cut off. Hacked units glitch mid-word. EVA: a rotating cast of resistance radio operators over a noisy, hacked channel. |

## Shared pools (all factions)

These are referenced from many units' `<Unit>Die` events, so each unit does not need its own death sound. The same files may be listed in several events.

| Pool | Sound | Source | Files | Tier |
|---|---|---|---|---|
| `BuildingDie` | Structure collapse: blast, groaning steel, debris rain | Lib | 4 | Now |
| `DiePoolVehicleLight` | Light vehicle blows up: pop, glass, a tyre or panel clatters off | Lib | 3 | Now |
| `DiePoolVehicleHeavy` | Tank cooks off: deep blast, ammo crackle, ringing metal | Lib | 3 | Now |
| `DiePoolAircraft` | Aircraft hit: explosion, then a falling whine and ground impact | Lib | 3 | Now |
| `DiePoolDrone` | Small drone shot down: electrical sputter, rotor clatter, light pop | Mix | 3 | Now |
| `ImpactSmall` / `Medium` / `Large` / `XL` | Explosion by size: shell, rocket, bomb, superweapon | Lib | 4 / 4 / 3 / 2 | Later |
| `BulletHits` | Rounds on metal, concrete, dirt | Lib | 6 | Later |
| `Flyby` | Missile and shell passing overhead | Lib | 4 | Later |
| UI | Click, invalid, build start, build cancel, money tick, rally point, select-all | Synth | 12 | Later |
| Ambience | Wind, distant battle bed, rain, city hum, one loop each | Lib | 4 | Later |
| Music | In-game tracks and a menu theme. Commission a composer or license tracks; AI music is a fallback. | — | 8–12 tracks | Later |

**Movement loops (Later).** Each chassis gets one start + loop + stop set, voiced per faction (Argent electric, Kiln diesel, Fray two-stroke): infantry exoframe servo steps, tracked heavy, tracked light, wheeled, hover/ducted fan, tiltrotor, twin-rotor helicopter, jet pass, legged crawler and electric bike. That is about 10 sets × 3 factions ≈ 30 sets (90 files), mostly **Lib** engines with **Synth** layers for Argent.

## Argent

| Unit | Event | Sound | Source | Files |
|---|---|---|---|---|
| Warden | Voice | Exo-soldier, professional radio | Voice | 13 |
| | Weapon | Smart carbine: tight 3-round burst with an electronic tick | Mix | 4 |
| | Stun grenade | Pop and high electric crackle | Mix | 3 |
| Lancer | Voice | | Voice | 13 |
| | Weapon | Smart missile: launch thump, seeker beep, motor | Mix | 4 |
| | Laser paint | Thin rising tone while painting | Synth | 1 set |
| Wraith (hero) | Voice | Low, quiet, confident | Voice | 20 |
| | Weapon | Suppressed sidearm | Lib | 4 |
| | Breaching charge | Magnetic clamp, arming beeps, blast | Mix | 2 |
| | Death | Unique last line | Voice | 2 |
| Needle | Voice | Whispered | Voice | 13 |
| | Weapon | Rail rifle: short charge, then a supersonic snap | Mix | 3 |
| Sweeper | Voice | Through a sealed-suit filter | Voice | 13 |
| | Nanite spray | Fine hiss with a glittering shimmer | AI | 1 set |
| Conductor | Voice | Operator | Voice | 13 |
| | Weapon | Drone swarm launch: rising buzz of many small rotors | AI | 3 |
| Mason | Voice | Synthetic, unmanned | Synth | 13 |
| Sabre | Voice | Tank crew | Voice | 13 |
| | Weapon | Coilgun: capacitor whine, then a hard crack with a cannon body | Mix | 4 |
| Longbow | Voice | | Voice | 13 |
| | Weapon | Loitering munition: rocket boost, then a propeller whirr fading away | Mix | 3 |
| Dart | Voice | Synthetic, unmanned | Synth | 13 |
| | Weapon | Light machine gun burst | Lib | 4 |
| Mender | Voice | Medic | Voice | 13 |
| Vigil | Voice | Tank crew, heavier | Voice | 13 |
| | Weapon | Heavy coilgun (Sabre layers, lower pitch, longer tail) | Mix | 3 |
| | Point-defence laser | Short zaps that shoot down shells | Synth | 4 |
| Kite | Voice | Sensor chirps | Synth | 13 |
| Lumen | Voice | | Voice | 13 |
| | Weapon | Twin anti-air lasers: two crisp beams, a buzz with no recoil | Synth | 4 |
| | Designator | Steady targeting tone | Synth | 1 set |
| Hush | Voice | | Voice | 13 |
| | Microwave emitter | Low hum swelling to a dense fizz | Synth | 1 set |
| Ferry | Voice | Pilot | Voice | 13 |
| Shrike | Voice | Synthetic, unmanned | Synth | 13 |
| | Weapon | Missile salvo, quick ripple of launches | Lib | 4 |
| Mantis | Voice | Pilot | Voice | 13 |
| | Chin cannon | Autocannon burst | Lib | 4 |
| | Rocket pods | Rapid rocket ripple | Lib | 4 |
| Comet | Voice | Pilot | Voice | 13 |
| | Weapon | Bomb release clunk and falling whistle | Lib | 2 |
| Shade | Voice | Synthetic, unmanned | Synth | 13 |
| | Weapon | Precision missile: soft drop, then ignition | Mix | 3 |
| Glare (Lightline) | Voice | | Voice | 13 |
| | Weapon | Heavy laser: instant beam crack with a hum after | Synth | 4 |
| Nova (Overwatch) | Voice | Pilot | Voice | 13 |
| | Weapon | Fuel-air bomb: release, then a rolling whump | Lib | 2 |
| Warferry (Skyward) | Voice | | Voice | 13 |
| | Door guns | Machine gun bursts | Lib | 4 |
| Kestrel (Skyward) | Voice | Synthetic, unmanned | Synth | 13 |
| | Weapon | Bigger missile salvo (Shrike, denser) | Lib | 4 |
| Repair drone | Weapon | Small machine gun | Lib | 3 |
| Strike drone | Weapon | Single anti-vehicle missile | Lib | 3 |
| Swarm drone | Weapon | Tiny electric zap | Synth | 4 |
| Overwatch gunship | Weapon | Heavy cannon from orbit height, delayed boom | Lib | 4 |
| Interceptor | Weapon | Twin missile launch | Lib | 4 |
| Rail Battery | Weapon | Artillery coilgun: long charge and a huge crack | Mix | 3 |
| Pulse Battery (Overwatch) | Weapon | EMP bolt: electric snap and a dull thud | Synth | 3 |
| Lightwall (Lightline) | Weapon | Laser turret (Glare beam, brighter) | Synth | 4 |
| Orbital Lance | Weapon | Charge-up, beam from the sky, ground-melting roar | Mix | 3 |
| EVA | 7 lines | Building complete 2, upgrade complete 2, base under attack 3, unit under attack 3, low power 2, victory 1, defeat 1 | Voice | 14 |

**Later:** Mason printing, Mender healing, Ferry rotors, Comet sonic boom, Kite hover, the Orbital Lance "detected" warning, and the 11 powers. Recon Drone, Drop Pods, Swarm Strike, Nanite Repair, Thermobaric Strike, Satellite Scan, Signals Intercept, Feed Hijack and Doctrines each need about 1–2 sounds (**AI** or **Synth**).

## Kiln

| Unit | Event | Sound | Source | Files |
|---|---|---|---|---|
| Levy | Voice | Two voices answering together, squad radio | Voice | 13 |
| | Weapon | Heavy battle rifle, single shots | Lib | 4 |
| Breaker | Voice | | Voice | 13 |
| | Weapon | Shaped-charge rocket: whoosh and a sharp bang | Lib | 4 |
| | Thermite charge | Plant, sizzle, white-hot burn | Mix | 2 |
| Splicer | Voice | | Voice | 13 |
| | Hacking rig | Modem chatter and data whine | Synth | 1 set |
| | Building shutdown | Power-down sweep | Synth | 1 |
| Vesper (hero) | Voice | Cold, precise | Voice | 20 |
| | Weapon | Suppressed pistol | Lib | 3 |
| | Disable vehicle | Electric spike, then an engine dying | Synth | 2 |
| | Death | Unique last line | Voice | 2 |
| Rigger | Voice | Construction crew | Voice | 13 |
| Hauler | Voice | Driverless: horn blips and mechanical beeps | Synth | 13 |
| Ram | Voice | Tank crew, gruff | Voice | 13 |
| | Weapon | Medium tank cannon | Lib | 4 |
| Anvil | Voice | Commander, booming | Voice | 13 |
| | Weapon | Twin heavy cannons, a doubled boom | Lib | 3 |
| Hive | Voice | Driver | Voice | 13 |
| Hark | Voice | | Voice | 13 |
| Thresher | Voice | | Voice | 13 |
| | Weapon | Rotary railgun: spin-up whine, rising-pitch loop, spin-down | Mix | 1 set + 2 alt loops |
| Brand | Voice | | Voice | 13 |
| | Weapon | Plasma jet: ignition, roaring loop, sputter out | Mix | 1 set |
| Ember | Voice | | Voice | 13 |
| | Weapon | Thermite howitzer: deep boom, then a hissing shell | Lib | 3 |
| Pyre | Voice | | Voice | 13 |
| | Weapon | Fusion artillery: huge boom with a sub-bass drop | Mix | 2 |
| Static | Voice | Through radio static | Voice | 13 |
| | Jamming beam | Pulsing white-noise warble | Synth | 1 set |
| Flint | Voice | Pilot | Voice | 13 |
| | Weapon | Thermite rocket pods | Lib | 4 |
| Bison | Voice | Pilot | Voice | 13 |
| | Weapon | Thermite bomb drop | Lib | 2 |
| Bastion (Hammer) | Voice | Commander | Voice | 13 |
| | Weapon | Anvil cannons, reused at lower pitch, plus a point-defence gun | Lib | 3 |
| Rotor (Legion) | Voice | | Voice | 13 |
| | Weapon | Rotary gun: start, loop, stop | Lib | 1 set |
| Bulwark (Legion) | Voice | | Voice | 13 |
| Lookout (Legion) | Voice | | Voice | 13 |
| | Weapon | Mounted machine gun | Lib | 4 |
| Assault Bison (Legion) | Voice | Pilot | Voice | 13 |
| | Door guns | Machine gun bursts | Lib | 4 |
| Anvil rotary (roof add-on) | Weapon | Rotary gun burst | Lib | 3 |
| Carpet bomber | Weapon | Bomb string walking across the ground | Lib | 2 |
| Rotary Turret | Weapon | Base rotary gun (heavier than the roof add-on) | Lib | 3 |
| Fusion Silo | Weapon | Silo doors, launch roar | Lib | 2 |
| EVA | 7 lines | Same seven lines as Argent | Voice | 14 |

**Later:** Rigger building, Hauler engine, Bison twin rotors, the Pyre deploy, the Brand fire wall, Broadcast Mast and Broadcast Center morale chants, the Fusion Silo countdown, and the 9 powers. Mine Scatter, Barrage, Cash Tap, Field Repair, EMP Strike, Sunfall, Carpet Strike, Overdrive and Thermite Strike each need about 1–2 sounds.

## Fray

| Unit | Event | Sound | Source | Files |
|---|---|---|---|---|
| Tinker | Voice | Tired, practical | Voice | 13 |
| Partisan | Voice | | Voice | 13 |
| | Weapon | Worn assault rifle: loose, rattling auto fire | Lib | 4 |
| Barb | Voice | | Voice | 13 |
| | Weapon | Printed rocket: plastic clack, rough whoosh | Mix | 4 |
| Tick | Voice | Robot chitter | Synth | 13 |
| | Detonation | Blast with metal shrapnel | Lib | 3 |
| Rabble | Voice | Crowd shouts, several voices per line | Voice | 13 |
| | Weapon | Rock throws and a firebomb smash | Lib | 4 |
| Jack | Voice | Hacker, sly | Voice | 13 |
| | Hijack | Port click, data burst, engine taken over | Synth | 2 |
| Nomad (hero) | Voice | Legend, dry humour | Voice | 20 |
| | Weapon | Scavenged rail rifle: louder and rougher than Argent's Needle | Mix | 3 |
| | Crew snipe | Shot, then glass and a vehicle going quiet | Mix | 1 |
| | Death | Unique last line | Voice | 2 |
| Glitch | Voice | | Voice | 13 |
| | Sabotage | Sparks and a power-down groan | Synth | 2 |
| Rattler | Voice | Scrap-tank crew | Voice | 13 |
| | Weapon | Light cannon | Lib | 4 |
| | Rocket add-on | Single rocket | Lib | 3 |
| Bandit | Voice | | Voice | 13 |
| | Weapon | Heavy machine gun in the pickup bed | Lib | 4 |
| Snoop | Voice | | Voice | 13 |
| | Scan | Sonar ping through a broken speaker | Synth | 1 |
| Hail | Voice | | Voice | 13 |
| | Weapon | Quad autocannon thump-thump | Lib | 4 |
| Mire | Voice | Through a gas mask | Voice | 13 |
| | Corrosive fog | Wet hiss and a bubbling sizzle | AI | 1 set |
| Skitter | Voice | | Voice | 13 |
| | Weapon | Long rocket salvo | Lib | 4 |
| Magpie | Voice | | Voice | 13 |
| | Weapon | Tank cannon with a rattle; the second bolted-on gun reuses it at a higher pitch | Lib | 3 |
| Trojan | Voice | Calm, too calm | Voice | 13 |
| | Detonation | Huge truck-bomb blast | Lib | 2 |
| Sling | Voice | | Voice | 13 |
| | Weapon | Big missile: hydraulic raise, roaring launch | Lib | 2 |
| | Corrosive warhead | Burst and an acid hiss | AI | 1 |
| Razor | Voice | | Voice | 13 |
| Ark | Voice | Bus driver | Voice | 13 |
| Venom Partisan (Venom) | Voice | | Voice | 13 |
| | Weapon | Partisan rifle plus an acid sizzle layer | Mix | 3 |
| Venom Tick (Venom) | Detonation | Corrosive gas burst | AI | 2 |
| Tripwire | Detonation | Hidden blast | Lib | 2 |
| Big Tripwire (Rubble) | Detonation | Bigger blast | Lib | 2 |
| Flak Nest | Weapon | Anti-air rocket bursts | Lib | 4 |
| Warren | Weapon | Tunnel gun | Lib | 3 |
| Venom Warren (Venom) | Weapon | Tunnel gun with an acid layer | Mix | 3 |
| Hailstorm | Weapon | Volley of missiles screaming upward | Lib | 2 |
| EVA | 7 lines | Same seven lines as Argent, over a hacked radio | Voice | 14 |

**Later:** Tinker building, Tick legs skittering, Razor electric bike, Ark wreck turning into a bunker, Tunnel enter and exit, Fray Hole regrowth, holographic decoy, salvage pickup, and the 8 powers. Ambush, Patch Job, Blight Bomb, Hailstorm, Scan, Sneak Attack, Signal Scramble and Bounty each need about 1–2 sounds.

## Totals (the Now tier)

| | Voice lines | Weapon and effect files | Sustained sets |
|---|---|---|---|
| Argent | 335 | 107 | 4 |
| Kiln | 309 | 55 | 7 |
| Fray | 283 | 72 | 1 |
| Shared pools | — | 16 | — |
| **All** | **927** | **250** | **12** |

Shared pools are only the Now pools (`BuildingDie` and the four death pools). Synthetic drone voices are counted with voice lines. Kiln's sustained sets include the Thresher's two alternate loops.

**Suggested order:** EVA and the core roster's voices first, since every cue already resolves for them. Then weapons, starting with the most repeated (rifles, tank guns), so a skirmish stops using the synthesised stand-ins. Then deaths and pools. The Later tier comes after the engine grows those cues.

## Pilot (2026-10-20)

33 takes covered all five routes, as a test before the bulk run. The tools are in `tools/audio/`:

| File | Does |
|---|---|
| `synth.py` | Nine synth recipes: `laser_zap`, `twin_laser`, `heavy_laser`, `swarm_zap`, `coil_charge`, `coil_crack`, and the unmanned unit voices `drone_chirp`, `horn_blip` (Hauler) and `robot_chitter` (Tick), which also take a cue `kind` and a `pitch`. Each takes a seed and gives the same sound for the same seed. |
| `unmanned.py` | Renders the unmanned units' 4 / 4 / 4 / 1 synth takes from [`voice/synth.json`](voice/synth.json) into the takes directory and its manifest (route Synth) |
| `post.py` | The six faction voice treatments, trimming, layering, peak normalising and an AAC preview copy |
| `eleven.py` | ElevenLabs sound effects and text to speech (`eleven_v3`, which reads audio tags like `[shouting]`) |
| `pilot.py` | The pilot batch. A rerun only makes what is missing and never pays twice for a line; a rewritten line is spoken again. |
| `lines.py` | Checks each new line against Zero Hour's dialog (see Voice direction) |
| `test_audio.py` | 14 offline tests (`python3 -m unittest tools/audio/test_audio.py`), each shown to fail when its feature is broken |

Run with `infisical run --env=dev --projectId $INFISICAL_PROJECT_ID -- /opt/homebrew/bin/python3 tools/audio/pilot.py <out> --library <packs> --reference <zh-reference-lines.tsv>`.

**Where the files are.** Takes are in `$GEN_ASSETS_ROOT/threat-command-audio/pilot/<Event>/` on crichton, with `manifest.json` recording each take's route, prompt, voice or source. The Sonniss GDC 2019 bundle (25 GB) is in `$GEN_ASSETS_ROOT/sound-library/sonniss-gdc-2019/` (`index.txt` lists its files; `packs/` links each vendor's folder). Neither is in git: the Sonniss licence forbids passing its sounds around on their own, and a sound we made from one counts. They may ship inside the game.

**What we learned**
- **Voices work.** The five premade voices (Adam, Alice, Harry with Callum, Daniel, Chris, Charlie) plus the faction filters give three clearly different factions. Local whisper transcribed each line to the right words with no audio tags spoken aloud. TTS pads about a second of silence at the end; `post.trim` removes it with sox, because ffmpeg 9's reverse-trim leaves it in.
- **AI sound effects come back at 0 dBFS** and are peak-normalised to -1 dB.
- **Cost.** The whole pilot used 174 ElevenLabs credits. All 927 voice lines at about 25 characters each come to roughly 25,000 credits.
- **Licence blocker.** The account is pay-as-you-go with 10,000 credits. ElevenLabs' pricing page lists the commercial licence only from Starter ($6 a month) up, so AI and voice output needs that plan before it ships.
- **Library gap.** GDC 2019 has howitzers, explosions, debris, metal impacts, a Bell 222 helicopter, cars, trains and military radio voices, but **no firearms**. The 2024 and 2026 bundles sit behind a Cloudflare check that blocks scripted downloads; they need a browser download. The 2015–2018 bundles are on the ftpmirror.your.org mirror.
- **Shipping format** is still open. This ffmpeg build has no libvorbis; Opus is available.

## Voice scripts (2026-10-20)

All 823 spoken lines are written, in the pilot style solar.io approved: `voice/argent.json` (257), `voice/kiln.json` (296) and `voice/fray.json` (270). Each unit has 4 select, 4 move, 4 attack and 1 create line; a hero has 6 / 6 / 6 / 2 plus 2 death lines; each faction's announcer has 14 lines across the seven events. The unmanned units (Mason, Dart, Kite, Shrike, Shade, Kestrel, Hauler, Tick) use synth takes instead: [`voice/synth.json`](voice/synth.json) gives each a recipe and register (the Argent drones chirp, from the low Mason to the high Kite; Hauler toots and beeps; Tick chitters), `tools/audio/unmanned.py` renders 4 select, 4 move, 4 attack and 1 create take each, and `pack.py` counts them against that table. Each unit names its voice by a cast key, and `tools/audio/cast.py` maps that key to an ElevenLabs voice. Some voices play a part in two factions, and the faction filters keep them apart.

`tools/audio/script.py --reference <tsv>` checks the scripts: counts, cast keys, repeated lines anywhere in the skin, and closeness to Zero Hour. The first draft had 53 lines flagged, including real copies such as "Get them!", "Full throttle", "All aboard" and "Keep the power flowing". All 53 were rewritten, and the check now reports 0 problems.

`tools/audio/voices.py <out> --reference <tsv>` is the bulk run. Without `--spend` it is a dry run that only reports what is missing and what it would cost: **about 18,600 credits** for all 823 lines, at one credit per character for each voice. It refuses to speak anything while the scripts have a problem.

## Fish Audio (2026-10-20)

solar.io asked about Fish Audio, which Buzz uses for all its voices. It is wired in as a second voice engine: `pilot.py --engine fish` speaks with `tools/audio/fish.py`, model `s2.1-pro`, which reads the same `[shouting]`-style cues as eleven_v3.

**Every voice is designed, not borrowed.** Fish's public library is other users' uploads, and many are clones of real people or of other games (the most-used English voices include a Super Smash Bros. announcer and a Mortal Kombat voice). Only 8 English voices come from Fish itself. So `tools/audio/fish_cast.py` uses Fish Voice Design: it writes each part's voice from a text description, then saves it as a private voice on the account. The 7 pilot parts are done, and their ids are in `tools/audio/fish_voices.json`. Both candidate clips per part are kept in `$GEN_ASSETS_ROOT/threat-command-audio/fish-cast/`, so a part can be re-picked later.

**Cost.** Designing 7 voices and speaking 12 lines cost $0.11 of the account's $106 API credit. The text rate is $15 per million characters, so all 823 lines come to about $0.30, plus about $0.60 to design the other 28 voices. ElevenLabs needs a $6–22 monthly plan for the same run.

**Licence.** For the full picture, including open-source release, see [`docs/licensing.md`](../../licensing.md). Fish's terms say "if you are a user of Paid Services, you are licensed to use the Services for commercial uses". Free use is personal and non-commercial only. The account has $110 of paid API credit but a "free" plan package, and the terms don't say which of those counts as Paid Services for API use. Confirm with Fish support before the voices ship.

**Multi-voice lines are aligned.** For lines spoken by two or three voices at once (the Levy, the Rabble), `post.align` trims each take and time-stretches it to the first take's length (0.75–1.33x, pitch kept). Before this, the slower Fish voice repeated the last word ("March. March.").

`page.py --compare <out> <dir>=<label> ...` builds a side-by-side page of the same lines from two engines.

## Local voices (2026-10-20)

This is the open-source route (see [`docs/licensing.md`](../../licensing.md)). `pilot.py --engine local` speaks with Chatterbox Turbo. The model is MIT-licensed, and it runs on crichton as Buzz's `com.dev.chatterbox-tts` on 127.0.0.1:6302, through `tools/audio/local.py`. It costs nothing, and its output carries no vendor terms.

**Voices.** Each part's voice comes from a reference clip in [kyutai/tts-voices](https://huggingface.co/kyutai/tts-voices). Only CC0 and CC-BY-4.0 clips are cast; `local.cast()` refuses anything else. That rules out the CC-BY-NC Expresso and EARS sets and Buzz's personal clips. `tools/audio/local_voices.json` records each voice's source and, for CC-BY voices, the credit line the game's credits must carry:

| Part | Voice | Licence |
|---|---|---|
| Argent soldier, Argent announcer | Peter, Caro (Voice-Zero) | CC0 |
| Kiln soldiers | George, Michael (VCTK) | CC-BY-4.0 |
| Kiln announcer | Stuart (Voice-Zero) | CC0 |
| Fray soldier | Paul (VCTK) | CC-BY-4.0 |
| Fray announcer | Alba MacKenna | CC-BY-4.0 |

All seven loaded clean voices have UK accents. For the full cast, the 228 CC0 voices in `voice-donations/` add range, but they carry no labels, so they need an audition pass.

**Word check.** Chatterbox slurs the odd short line: "Alert." came out as "A late" and "Rerouting" as "Reroding", while retakes of the same text were fine. So `tools/audio/verify.py` transcribes every local take with whisper. It retakes the line until the words match the script (at least 0.85, ignoring case, punctuation, apostrophes and `[cues]`), up to `--tries` times (default 4), and keeps the best take. In the pilot all 12 lines matched; 2 needed a retake.

**Delivery cues.** Chatterbox reads plain text, so `[shouting]` and the other cues are stripped. The Levy and Rabble lines get their force from the two-voice mix and the radio filter.

### Kokoro and Qwen3-TTS (2026-10-20)

Two more local engines, both downloaded on crichton and both Apache-2.0. `pilot.py --engine kokoro` and `--engine qwen` run them through mlx-audio 0.5.6, in a project venv outside the repo (`$GEN_ASSETS_ROOT/threat-command-audio/.venv-mlx`, with `misaki[en]` and spaCy's `en_core_web_sm` for Kokoro). Buzz's Chatterbox venv is not touched. `tools/audio/mlx_worker.py` keeps each model loaded for the whole run.

- **Kokoro-82M** speaks with its own preset voices, cast in `tools/audio/kokoro_voices.json`. They are American (`a…`) and British (`b…`), so Argent and Fray can sound American. The [model card](https://huggingface.co/hexgrad/Kokoro-82M) says it was trained on "permissive/non-copyrighted audio", which includes "synthetic audio generated by closed TTS models from large providers". That is the trainer's provenance question, not a term on our output, but it is recorded in `docs/licensing.md`.
- **Qwen3-TTS-12Hz-0.6B-Base** has no presets. It copies the same CC0 and CC-BY-4.0 reference clips as Chatterbox, which needs each clip's transcript (`ref_text` in `local_voices.json`). The VCTK clips use the corpus's known sentence 23 rather than whisper's slightly wrong transcript.

**Results:** all 12 pilot lines matched the script for both engines. Kokoro got all 12 on the first take; Qwen3 needed one retake on one line. One Qwen take began with a stray "Ant." and still scored 0.92, so the match threshold is now **0.95**, which one wrong word in a short line falls below. A test built on that case fails at 0.85.

The comparison page (`page.py --compare`) now plays all five engines side by side.

### Expressive local voices (2026-10-20)

solar.io heard Kokoro and Qwen3 Base as clear but flat; Fish acts, and game lines need excitement. Three more local engines were tried on the 12 pilot lines, all open-licence:

| Engine | How | Result |
|---|---|---|
| `chatterbox-x` | Original Chatterbox (MIT), copying the open-licence voice clips, with its `exaggeration` emotion setting at 0.9 on cued lines and 0.6 otherwise | Little livelier than Turbo |
| `qwen-design` | Qwen3-TTS-12Hz-1.7B-VoiceDesign (Apache-2.0). Each line's instruction is the part's description (the same ones `fish_cast.py` uses) plus its delivery: a cue such as `[shouting]` becomes "shouting at full volume with high energy…", and an untagged line gets the faction's energy (`local.FACTION_ENERGY`) | The most animated, but **it re-invents the voice on every line**: one unit's lines drifted up to 10 semitones apart |
| `qwen-clone` | Design-then-clone: each part's voice is designed **once**, reading its sample text with high energy, and Qwen3 Base copies that clip for every line. The designed clips are our own output, in `$GEN_ASSETS_ROOT/threat-command-audio/ref-voices/designed/` | Lively and **one consistent voice per unit**. All 12 lines matched the script on the first take |

`tools/audio/expressive.py` puts rough numbers on it, using the median over the pilot's unprocessed takes:

| Engine | Pitch range (semitones) | Loudness range (dB) | Voice spread across a unit's lines (semitones) |
|---|---|---|---|
| ElevenLabs | 4.6 | 7.8 | 3.3 |
| Fish Audio | 4.3 | 10.6 | 3.0 |
| Kokoro | 3.5 | 4.1 | 0.2 |
| Qwen3 voice design | 5.3 | 11.0 | 8.2 |
| **Qwen3 design + clone** | **5.9** | **7.2** | **1.9** |

The measure is coarse. Its first version ranked Fish as the flattest engine, the opposite of what solar.io heard; it now gates out quiet frames and folds octave errors, and it sometimes fails to read a take at all. Listening decides. Design + clone moves its pitch the most and keeps a consistent voice, but its loudness swings less than Fish, so shouted lines may still sound tamer. The focused page `page.py --compare` with Fish, design + clone, voice design and expressive Chatterbox is `.scratch/voice-expressive.html`.

**Announcers, second pass (2026-10-20).** solar.io: the design + clone units sounded good, but the three announcers were flat, and the Fray one sounded like a child. The measurements bore that out. The Fray announcer's designed voice sat at a typical 414 Hz (a child's range is 300–450 Hz), and the Argent and Kiln descriptions asked for "calm" and "slow and severe". Fixes in `tools/audio/local.py`:
- **Rewritten descriptions:** `LOCAL_DESIGNS` gives the announcers adult, low, full voices with urgent delivery. The Fray announcer is explicitly "an adult … not a child or a teenager".
- **Pitch limits:** every designed voice, and every cloned line (`verify.speak_checked(accept=…)`), must land in its part's typical-pitch band. The bands are 75–260 Hz for shouting men and 150–290 Hz for women; announcers are held lower, at 80–200 Hz for men and 150–240 Hz for women. Asking Qwen3 for urgency lifts the voice: one redesign put the Kiln announcer, a man, at 237–379 Hz.
- **Candidates:** six candidates are designed per part, and the most expressive one inside its band is kept. The others stay beside it as `<key>.cand<n>.wav`, so a part can be re-picked without designing again.

The pitch reader agrees with librosa's pYIN to within about 10% on these voices (checked 2026-10-20). New takes: Argent 235 Hz, Kiln 190 Hz, Fray 218 Hz, with pitch ranges of 6–7 semitones and loudness ranges of 8–10 dB, close to Fish's. The replaced voices and takes are kept under `pilot-local-unchecked/retired-announcers*`.

## Bulk voice run (2026-10-20)

All **823 lines are recorded** with design + clone. The 35 part voices are described in `docs/skins/2050/voice/designs.json`, and `tools/audio/voices.py` did the run (`--design-only --run`, then `--run`, then `--recheck --run`). Takes are in `$GEN_ASSETS_ROOT/threat-command-audio/voices-2050/<Event>/<Event>_<take>.wav`, outside git, with `manifest.json` recording what the check heard for every voice of every line. Listening pages: `page.py --voices` writes `.scratch/voices-2050/{argent,kiln,fray}.html`.

- **Designs:** 32 of 35 voices landed in their pitch band on the first design pass. The bomber pilot (`argent_pilot2`, 320–384 Hz), the Fray bandit (267–353 Hz) and the Kiln tank commander (265–327 Hz) did not. Words like "thrilled" and "theatrical" make Qwen3 pitch voices up. Their descriptions were rewritten to put the energy in pace and weight, not pitch, and they were redesigned during recording.
- **Recording:** 862 voice takes (crowd lines have two or three voices). 551 passed first time; the rest needed retakes.
- **Recheck:** the first run flagged 110 takes, and most were the checks' fault, not the audio's:
  - whisper writing American spellings ("armor" for "armour")
  - mishearing our names ("block" for "Bloc", "Warfairy" for "Warferry", "Meyer" for "Mire")
  - a fixed pitch band rejecting shouts

  `verify.transcribe` now prompts whisper with the skin's vocabulary, `verify.score` maps British spellings, and each line's pitch is judged against its own part's designed voice (5 semitones below to 8 above, never past 400 Hz) with `local.line_in_band`. The recheck kept 744 lines and retook 79.
- **Still flagged (9), to listen to:** Conductor "Baton up" (heard "Batten"), Mantis "Strafing", Rigger create, Hark "Antennas spread", Bison "Bomb bay open" (heard "Bombay"), Bastion "Strike as one!" (heard "is won"), Snoop create, Mire select, Venom Partisan "Back roads". All but the last are sound-alike words; Venom Partisan's words are right, but its pitch stayed outside the band in 6 takes.

Licence: Qwen3-TTS (Apache-2.0) running locally, with voices designed from our own descriptions, so the takes carry no vendor terms (`docs/licensing.md`).

## In the game (2026-10-21)

`python3 tools/audio/pack.py $GEN_ASSETS_ROOT/threat-command-audio/voices-2050 packs/u2050-audio` turns the takes into a skin audio pack: `audio/events.json` (`gen.audio/0` with a `skin` block, [docs/formats/audio.md](../../formats/audio.md)) and 823 Ogg Opus files (8.3 MB) in `audio/voice/`. It is not in git, like every generated pack; it rebuilds in about 3 seconds. Unit voice events copy Zero Hour's unit voice settings (Volume 90, random, no pitch or volume shift); a unit has 4 select, 4 move, 4 attack and 1 create file, a hero 6 / 6 / 6 / 2 plus its 2 death lines; each faction's seven announcer events become EVA events of side Argent, Kiln or Fray.

The 2050 game finds its sounds by its own ruleset names (`u2050.Sabre` is `SabreVoiceSelect`, `SabreWeapon`, `SabreDie`; the viewer's faction `u2050.FactionArgent` is the announcer `Argent`). The pack's `skin` block is an empty marker that turns on the lookups only the 2050 game has (income, fly-bys, a weapon or ability by its own id). Nothing maps a 2050 voice onto a Zero Hour object; the Zero Hour game plays Zero Hour's own sounds. `pack.py` refuses to build if an event's take count differs from its script or a pool has the wrong number of takes.

Still Zero Hour's sound under `?skin=2050`: weapons, deaths and structures. The eight unmanned units speak with their own synth takes.


## Weapon, hit and death sounds (2026-10-22)

The 2050 skin now has its own combat sounds under `?skin=2050`, all procedural or CC0, so they can ship in the open-source repo.

- **Recipes:** `tools/audio/sfx.py` builds every sound from our own code in layers: a sharp crack, a filtered-noise body, a low thump and an echoing tail. The kinds are gunshots and bursts, coilguns, rail rifles, cannons, autocannons, rotary guns, rockets and salvos, flame, spray, microwave, jamming, bombs and explosions. The lasers reuse `synth.py`. Explosions and metal hits add CC0 layers from Kenney's *Sci-Fi Sounds* and *Impact Sounds* (`$GEN_ASSETS_ROOT/sound-library/kenney/`).
- **Assignments:** `docs/skins/2050/sfx.json` gives each unit its weapon recipe (45 armed units, 3 variations each) and its death pool. The 2050 game's death and hit effects play sounds by shared event ID (`genericEvents`: the generic look's `gen.sound.*` and `BuildingDie`), mapped to the same pools. (Until 2026-10-26 the file also re-pointed Zero Hour's own combat events; see the note at the end.)
- **Pack:** `tools/audio/pack.py <voice takes> packs/u2050-audio --sfx <sfx takes>` adds them, with Zero Hour's weapon spread (pitch ±6 %, volume -10, a few voices at once). The weapon cue now asks the skin by its unit name (`realCatalog.ts`: `AmericaTankCrusader` fires as `SabreWeapon`). Before this, only voices were re-mapped.
- **Checked in the game** (dev server on 7130, `__game.audio()` log): the Sabre, Lumen, Thresher and Dart fire their 2050 sounds. Hits, light and heavy vehicle deaths and building collapses play the 2050 pools.

**Still Zero Hour's:** infantry death cries (`RangerVoiceDie` …), weapons of units with no 2050 recipe yet, structures' own weapons (Interceptor, Rail Battery …), superweapons, and ambience and music. The procedural sounds are a first pass; recorded CC0 layers can replace or enrich any recipe later without changing the pack layout.

## In the 2050 game (2026-10-22)

solar.io played the 2050 game (the front door's 2050 card, `?game=2050`) and heard every shot as the same "tick..tick..tick". That game had no sound catalogue at all. The pack was only loaded by the Zero Hour game's `?skin=2050`, so every shot played the player's synthesised stand-in, and deaths and hits were silent.

- **The pack is now a committed content pack:** `content/packs/u2050-audio` (11 MB, 1,096 files, all licence-clean). Vite bundles it like the other 2050 packs (`apps/game/src/audio/skinAudioPack.ts`), so it needs no data endpoint. `pack.py`'s output is that directory.
- **The 2050 game plays it as its whole catalogue:** `App.useSkinAudioOnly()`, called by `start2050`. That covers the voices, shots (`<Unit>Weapon` by unit, e.g. `u2050.Sabre` → `SabreWeapon`), deaths and hits. The Zero Hour route's `?skin=2050` reads the same bundled files and falls back to `GEN_PACKS_DIR`.
- **Deaths and hits:** with the effects system live, deaths are sounded by their effect lists, not by the death cue. The generic look (`tools/world/make-generic-look.ts`, `content/packs/engine-generic/fx`) now carries engine-neutral sound entries: `gen.sound.Die.{Vehicle,Aircraft,Unit,Structure,Infantry}` and `gen.sound.Hit.<Kind>`. `sfx.json`'s `genericEvents` maps them to the 2050 pools.
- **Checked in the 2050 game** (dev server, `?game=2050&mapseed=12`): the Warden, Levy, Ram, Lumen and Thresher fire their own sounds; rifle, cannon and rocket hits play the impact pools; vehicle and aircraft deaths play their explosions.

**Not yet:** infantry deaths (`gen.sound.Die.Infantry` has no sound in the pack), flame hits, the announcer's "unit under attack" (still a stand-in in the 2050 game), and weapon sounds for 2050 units with no Zero Hour counterpart (Conductor, Sling, Razor, Ark, Venom Partisan, structures), which play their kind's stand-in.

## Zero Hour keeps its own sounds (2026-10-22)

solar.io: "zero hour should always remain with zero hour sounds." The Zero Hour game now plays the install's catalogue and nothing else:

- `?skin=2050` is gone, so no 2050 pack is layered over the install. The sections above that describe it are history.
- A cue the install has no event for is silent, as in the original game, instead of playing the synthesised stand-in (`AudioPlayer.standIns`, off in the Zero Hour game).
- The 2050 pack plays only in `?game=2050`, which keeps the stand-ins for its units that have no sound yet. `audioCatalogFor` (`apps/game/src/audio/skinAudioPack.ts`) picks one catalogue or the other and never layers them. Tests are in `apps/game/tests/zhSounds.test.ts`.

## Sound budget, announcer pacing and hooks (2026-10-23)

**How the engine decides what plays.** It follows EA's `SoundManager::canPlayNow` (GameSounds.cpp:206) and `MilesAudioManager`. Each sound is judged in this order: beyond its `MaxRange` from the camera is culled; an event with the `shrouded` type is culled over ground the viewer cannot see; an event already at its `Limit` is culled (`interrupt` control replaces the oldest instance instead); then a free channel plays it, or the lowest-priority sound that is lower than it gives up its channel. Channels are `AudioSettings.ini`'s 25 world, 4 UI and voice, and 3 speech. The limit counts instances of one event (`SabreWeapon`), so one weapon cannot starve another. **What this means for the content:** `Limit`, `Priority`, `Type` (`shrouded`, `global`) and `MinRange`/`MaxRange` on an event are now obeyed. A weapon with `Limit = 2` plays two at once however many fire; set it to what sounds right. `Type = world` events that should be heard anywhere need `global`.

**The announcer** (`Eva.cpp`): one line at a time, highest `Priority` first. A line cannot be asked for again until `TimeBetweenChecksMS` after it was said, and a request that waits more than `ExpirationTimeMS` for the announcer is dropped. The engine carries the stock `Eva.ini` values (base under attack 7 / 30 s / 5 s, low power 2 / 120 s / 5 s, insufficient funds 3 / 0 / 5 s, upgrade complete 3 / 0.5 s / 0.5 s, unit under attack on the unit-lost row 1 / 15 s / 5 s). The 2050 pack's own `eva` timings (all 0 and -1) are not read.

**Hooks the engine now raises**, and the event the catalogue looks for (any `AudioEvent` with that id; `files` are takes):

| Moment | Cue | Event looked up |
|---|---|---|
| Any button clicked | `ui.click` | `UiClick` |
| Unit or structure queued | `ui.queueAdd` | `UiQueueAdd` |
| Queue entry cancelled | `ui.queueCancel` | `UiQueueCancel` |
| Structure placed | `ui.placeOk` | `UiPlaceOk` |
| Placement refused | `ui.placeInvalid` | `UiPlaceInvalid` |
| Not enough money | `eva.insufficientFunds` | the `InsufficientFunds` EVA line, else `UiInsufficientFunds` |
| Game won or lost | `eva.victory`, `eva.defeat` | the `Victory` and `Defeat` EVA lines (these exist) |
| A structure selected | `ack.select` | `<Structure>Select`, else `BuildingSelect` |
| Music: menu, setup (also the load screen), game, score | | `MusicMenu`, `MusicSetup`, `MusicGame`, `MusicScore` (looped), `MusicVictory` / `MusicDefeat` (one-shot stings raised when the match ends, then `MusicScore`) |

Construction complete (`eva.buildingComplete`), unit ready (`eva.unitReady`) and low power (`eva.lowPower`) already existed and are unchanged.

**Content gaps for the 2050 audio agent** (the engine plays a short generated stand-in for each until the event exists, so the path can be heard):
1. UI set: `UiClick`, `UiQueueAdd`, `UiQueueCancel`, `UiPlaceOk`, `UiPlaceInvalid`. Also `UiInsufficientFunds` or an `InsufficientFunds` EVA line per side (`EvaArgent_InsufficientFunds` and the Kiln and Fray ones). Argent's stand-in for funds is a low double beep.
2. Music: `MusicMenu`, `MusicSetup`, `MusicGame`, `MusicScore`. The stand-in is an 8-second generated pad per screen (`apps/game/src/audio/standInMusic.ts`).
3. Structure selects: `BuildingSelect` (generic) and ideally one `<Stem>Select` per structure type (43 structures use the synth burst today). The lookup is correct; there are no events.
4. Infantry deaths: no `<Unit>Die` events exist for the infantry, so they die silent; give each faction a `DiePoolInfantry`-style event and name it `<Unit>Die` (or `VoiceDie`), as `Sabre`, `Longbow` and `Lumen` now are. Vehicles without an event (Venom Tick is all stand-in, Anvil's select and Rattler's attack have no file) are as listed in the audit.
5. Shots that borrow another sound: 14 weapons play an impact or another unit's gun. That is the pack's event, not a lookup; give each its own `<Unit>Weapon`.
6. A `Limit`, `Priority`, `MinRange` and `MaxRange` on every new event, as above.

**Engine bugs found while doing this, now fixed:**
- *Silent deaths:* with the FX subsystem live the death cue was blanket-silenced, on the assumption that the FX list plays the death sound. Units whose FX list names none (Sabre, Longbow, Lumen) died silent although `SabreDie` and the others exist. The cue is now a fallback: it plays unless an FX sound sounded near the death within a moment. 2050 game only; Zero Hour keeps the FX-list sounds alone.
- *The announcer spoke as a stand-in:* the 2050 game's factions are already the skin's own names (`Argent`), and the side lookup only understood the Zero Hour names (`America`), so no EVA line was found. It now accepts the skin's own side.


## Real recordings under the weapon sounds (2026-10-23)

Every 2050 weapon was synthesised, and units sharing a recipe sounded almost the same: CLAP rated 38 pairs of units near-identical. `tools/audio/sfx.py` now lays a real recording from the open-licence sound library under each recipe (`POOLS`):

- the Free Firearm Sound Library's rifles, automatics, shotguns and pistols (CC0);
- Lentikula, Kenney and JC Sounds lasers and plasma;
- Kenney blasts and thrusters;
- OpenGameArt rocket and missile launches.

Units drawing on the same pool get different recordings. Warden fires an AR-15, Dart an AK-47, Partisan a PPSh. A unit past the end of its pool reuses a recording a few semitones down. Recipes with no recording pool vary by unit instead: a jet pass under each bomber's drop, a different muffled pistol under each suppressed shot, a pitch per sprayer. Takes end where they die away, capped at 1.6 s for small arms and up to 3.2 s for the big howitzer.

Result: 7 near-identical unit pairs instead of 38, and the mean similarity between units fell from 0.55 to 0.43. The remaining pairs are different real guns of one type, which CLAP hears as alike.

The manifest lists every recording a weapon used. `pack.py` writes `content/packs/u2050-audio/CREDITS.md` from it, and refuses to build if a recording's pack has no licence entry (`LIBRARY_CREDITS`). The synth-only set is kept at `$GEN_ASSETS_ROOT/threat-command-audio/sfx-2050-synth-only-20261022`.

## The audit's sound gaps, filled (2026-10-23)

These items came from the content list in `docs/qa/2050-audit-2026-10-22.md` ("Status after the engine fixes"). Every new event sets `limit`, `priority`, `type` and its ranges (`tools/audio/pack.py`: `SELECT_SOUND`, `UI_SOUND`, `VOICE_DIE_SOUND`, `WEAPON_SOUND`). `apps/game/tests/skinAudioPack.test.ts` resolves each one through the engine's own lookups and fails on the old pack.

- **Infantry deaths:** each of the 16 non-hero infantry has two short death lines in its own cloned voice (`die` in the faction scripts, `<Unit>VoiceDie`, spoken where the soldier falls: `world`, 700 range). The three heroes already had theirs. The 32 lines are original and passed the Zero Hour checker after two rewrites (Needle "Missed... one.", Levy "Hold... the line."). All were transcribed and pitch-checked.
- **Insufficient funds:** two announcer lines per faction (`EvaArgent_InsufficientFunds` and the Kiln and Fray ones), plus `UiInsufficientFunds` (Kenney error tones) as the fallback.
- **Structure selects:** each of the 44 structures gets `<Stem>Select`, two takes, from `tools/audio/sfx.py` `structures()`, which reads the ruleset. A select is the faction's signature plus a short layer for the structure's role:
  - Signatures: Argent a clean interface chime, Kiln a heavy metal clank, Fray a glitch or scratch.
  - Roles: power hum, factory machinery, defence switch, wall plate, comms computer noise, air engine.
  - Each structure picks different files.
  - `BuildingSelect` is the generic fallback, built from the command structures' takes.
- **UI set:** `UiClick`, `UiQueueAdd`, `UiQueueCancel`, `UiPlaceOk` and `UiPlaceInvalid`, three takes each, from Kenney's Interface Sounds (CC0).
- **Armed objects with no shot of their own (21):** `docs/skins/2050/sfx.json` gives each a recipe. Every unit name is checked against the 2050 ruleset.
  - New recipes: `suicide` (arming beeps and a big blast) for Trojan, Tick and Venom Tick; `drone_gun` (a stutter of thin zaps) for Conductor, Swarm Drone and Repair Drone; `pulse` (a rising whine, a deep thump, an electric crackle) for Pulse Battery and Hush.
  - Turrets, batteries, blockhouses, Flak Nest, Interceptor, Lightwall, the gunship, the bomber, the strike drone, Razor, Sling and Venom Partisan use existing recipes, each with its own recording.
- **Weapons changed on main (b7d129b7):** Hush is now `pulse` (it was microwave). Static has no weapon. Skitter and Longbow stay `salvo`, Pyre `howitzer_big`, Lumen `twin_laser`.
- **Not done:**
  - Music: the source is undecided (see `docs/licensing.md`).
  - The planned specials that have no weapon in the ruleset yet: Warden stun grenade, Lancer laser paint, Wraith breach charge, Sweeper nanite spray as its own weapon, Lumen designator, Vigil point defence, Splicer hacking rig and shutdown. Each needs a weapon or ability id to hang a sound on.

## Abilities and special weapons (2026-10-23)

The ids from `docs/plans/2050-abilities.md` 2.6 (on main at db32d349) each have their own event. The event is named by the id without its `u2050.` prefix, and is listed under `specials` in `docs/skins/2050/sfx.json`. `tools/audio/sfx.py` (`SPECIALS`) renders three takes of each:

| Id | Sound |
|---|---|
| `Weapon_WardenStunGrenade` | a launcher thump, a flash-bang pop and a fading ring |
| `Ability_LancerPaintTarget` | three rising lock-on beeps over a thin designator beam |
| `Weapon_LancerPaintTarget` | a guided missile, its own recording |
| `Ability_WraithTimedCharge` | a magnetic clank and four timer ticks |
| `Ability_WraithRemoteCharge` | a magnetic clank and an armed-detonator chirp |
| `Weapon_WraithTimedCharge`, `Weapon_WraithRemoteCharge` | a sharp breaching blast with metal debris |
| `Weapon_LumenDesignator` | a ping and a steady humming marker beam |
| `Ability_SplicerDisableBuilding` | a falling power-down whine, data glitches and a dying crackle |

**Lookup change** (`packages/client/src/audio/realCatalog.ts`):
- A skin catalogue now plays a weapon id's own event before the shooter's `<Unit>Weapon`. The stun grenade is no longer Warden's rifle; Warden's everyday rifle still plays `WardenWeapon`.
- `power.initiate` finds an ability's event by its id.
- The install's catalogue (no `skin` block) keeps its old order, so the Zero Hour game is unchanged.
- Fixed along the way: the weapon-name fallback stripped only lower-case-letter prefixes, so a `u2050.` weapon id never matched an event of that name.

**Still open:** `Weapon_VigilPointDefense` waits on engine gap G1. The Splicer's hacking rig waits on gap G8, which adds the `hackStateChanged` event.

## Hits by what was struck (2026-10-25)

solar.io: every unit and building sounded the same when hit, "like water hitting a very thin piece of tin". The cause was the projectile's impact list (`gen.sound.Hit.<Kind>`), which picks its sound by weapon kind alone. Rifle, machine-gun, sniper, flak and laser hits all played the `impactLight` pool, which was Kenney's light metal clank: 45% of its power above 3 kHz.

- **The struck object now sounds itself.** `packages/client/src/audio/cues.ts` turns every `damaged` event into a `hit` cue at the victim, carrying its template and class.
  - The catalogue plays `<Unit>Hit`, else `Hit<Class>` (`HitInfantry`, `HitVehicle`, `HitAircraft`, `HitStructure`).
  - These damage types make no hit: damage over time (flame, poison, radiation), healing, and bookkeeping (crush, hack, penalty, unresistable, subdual).
  - A hit with no event is silent, not a stand-in.
  - The install has no such events, so the Zero Hour game is unchanged.
- **Every strikeable object has its own `<Stem>Hit`** (`tools/audio/sfx.py` `hit_targets()`, three takes each). The class comes from the ruleset, and the pitch from the footprint radius (bigger is deeper), with a floor for mis-scaled models.

  | Class | Which objects | Sound |
  |---|---|---|
  | Soldiers | infantry | body punch and soft thud, no metal |
  | Light vehicles | wheels or hover | metal-plate thunk and a low thud |
  | Tanks | `Loco_Treads`, heavy armour, or radius 24 and up | heavy plates and a sub thump (the first version had a metal clang and a low bell ring; both removed 2026-10-25, see below) |
  | Aircraft | aircraft | plate strike and a panel rattle |
  | Buildings | structures | rock or concrete crack, a low thud and falling grit |

  Materials are Kenney Impact Sounds (CC0). Each is low-passed at 4.5–7 kHz, so nothing rings thin.
- **The projectile's own impact:**
  - Small arms (`impactLight`) became a dull dirt thud: centroid about 150 Hz, against 5 kHz for the old clank.
  - Lasers have their own `impactEnergy`, a falling sizzle with a crackle.
- **Measured** (spectral centroid):

  | Hit | Centroid |
  |---|---|
  | Dart (wheeled) | 233 Hz |
  | Sabre (tank) | 75 Hz |
  | Anvil and Pyre (the biggest tanks) | about 65 Hz |
  | Aircraft | about 350 Hz |
  | Soldiers | about 135 Hz |
  | Command Hub | 77 Hz |

## Weak weapon sounds reworked (2026-10-25)

CLAP (`laion/larger_clap_general`, the Audio Library's classifier) had heard the Sweeper's spray as a UI click, the rockets and missiles as lasers or interface sounds, and the Wraith and Vesper as UI clicks too. Dart and Lookout, and Wraith and Vesper, were near-identical (CLAP cosine of the mean take embedding 0.978 and 0.988). Changed in `tools/audio/sfx.py`, `docs/skins/2050/sfx.json`:

- **Spray** (`spray`, Sweeper; `spray_wet`, Mire). The old hiss sat at 2.5 to 9 kHz, so 90% of its energy was above 3 kHz, and the classifier hears a lone top octave as a click. It is now a 0.9 to 9.5 kHz hiss, a low body under it and a scatter of droplets ticking through it (`droplets()`); the Mire's is longer and four times as wet.
- **Rockets and missiles** (`rocket`, `missile`, `salvo`, `rocket_pods`: 14 units; the burn and surge layers and the per-unit pairs below were replaced the same day, see "Rockets rebuilt on the Interceptor"). Each unit burns a different pair of recorded layers (`LAUNCH_LAYERS`, `LAUNCH_PAIRS`): windows cut from Helton Yan's Retro Mecha SFX (CC BY 4.0, already credited) and Kenney's thruster (CC0), pitched per unit, under a synthesised ignition and a band of air. The synthesised motor was dropped: every variant tried with it scored lower. A salvo or a pod volley gives each rocket its own pair. The old OpenGameArt missile clip is no longer used by these.
- **Pairs.** Wraith keeps `suppressed` (deep .45, dull, longer room), Vesper is `suppressed_bright` (the .22, snappier, a gas hiss on the end); both now have a short room round them, because a quarter second dry reads as a click. Dart is `lmg_light` (eight quick small rounds, a servo whine rising through them, higher pitch), Lookout `lmg_heavy` (five slow loud rounds, a ring of metal, a long dull tail, pitched down). The new recipes share their old pool in `LAYER_POOL`, so no other unit's recording moved.

Measured on the three takes of each event (mean of the takes; ranks are CLAP's position of that prompt among all the library prompts (about 95), 1 best):

| Unit | Centroid before → after | Above 3 kHz | Prompt rank before → after | Text similarity "rocket launch" / "spray hiss" / "UI click" |
|---|---|---|---|---|
| Sweeper | 6077 → 5614 Hz | 0.90 → 0.77 | spray 12 → 1; click 1 → 5 | 0.07 / 0.14 / 0.14 → 0.14 / 0.26 / 0.02 |
| Mire | 4884 → 4685 Hz | 0.80 → 0.71 | spray 5 → 1; click 1 → 6 | 0.07 / 0.21 / 0.08 → 0.15 / 0.24 / 0.03 |
| Lancer (missile) | 2370 → 385 Hz | 0.34 → 0.02 | missile 27 → 26; rocket 28 → 21; click 2 → 10 | 0.09 / 0.08 / 0.09 → 0.21 / 0.11 / 0.10 |
| Barb (rocket) | 1525 → 427 Hz | 0.15 → 0.02 | rocket 25 → 13; click 7 → 28 | 0.22 / 0.09 / 0.13 → 0.29 / 0.07 / 0.08 |
| Flint (pods) | 2152 → 491 Hz | 0.32 → 0.03 | salvo 44 → 31; rocket 54 → 21; click 4 → 16 | 0.04 / 0.04 / 0.08 → 0.27 / 0.11 / 0.17 |
| Wraith | 1558 → 1597 Hz | 0.09 → 0.09 | suppressed 72 → 37; click 1 → 3 | top label UI click 0.23 → single pistol gunshot 0.18 |
| Vesper | 1542 → 2894 Hz | 0.10 → 0.29 | suppressed 70 → 29; click 1 → 5 | top label UI click 0.20 → single pistol gunshot 0.28 |
| Dart | 910 → 1312 Hz | 0.05 → 0.08 | machine gun 1 → 1 | |
| Lookout | 1287 → 781 Hz | 0.07 → 0.04 | machine gun 1 → 1 | |

Pair similarity (CLAP cosine of the two units' mean embeddings): Wraith and Vesper 0.988 → 0.886, Dart and Lookout 0.978 → 0.852. Across all 65 armed units the mean did not fall (0.476 → 0.486) and the pairs at 0.97 or above went from 16 to 11; the Sweeper and Mire pair rose (0.950 → 0.966) because they now share a recipe family.

What did not change: CLAP still files the rockets under "plasma cannon blast" (0.32 to 0.46), which it also likes for any big roar; the rocket prompt is now in its top 13 to 26 where it was 25 to 54. The rockets are bass-heavy (centroid 385 to 535 Hz, 2 to 4% above 3 kHz) because the recordings that scored as launches are; the 1.2 to 6.5 kHz air layer is quiet. They want an ear.

## Music in the pack (2026-10-25)

solar.io picked from the Audio Library (T&T Free Cyberpunk Pack 2, Alexander Ehlers, CC0; credited in the pack's `CREDITS.md`). Rated 5: `jumping_cyborg_110bpm`, `through_the_sewers_1766bpm`, `strange_experiments_80bpm`, `welcome_mix_110bpm`. Rated 4: `system_overload_154bpm`, `new_factory_129bpm_0`, `the_casino_120bpm`. The menu theme is `electric_stream_180bpm`. Everything else he heard rated 1 to 3 and is not used.

- **Mapping (the orchestrator's call):** `MusicMenu` = `electric_stream`; `MusicSetup` = `strange_experiments` (the calm 80 bpm piece for the lobby and the load screen); `MusicGame` = the other six as a playlist. `MusicScore`, `MusicVictory`, `MusicDefeat` (2026-11-08): solar.io's picks, bar-aligned cuts made by `tools/audio/music_cut.py` from Test Subject 0 (16-bar loop), Jumping Cyborg (4-bar victory sting) and System Overload (4-bar defeat sting); `music.json` `cut` entries, rendered by `pack.py`.
- **Data and build:** `docs/skins/2050/music.json` names the tracks by catalogue id; `tools/audio/pack.py` reads them from the sound library (`--library`, default `$GEN_ASSETS_ROOT`), encodes Ogg Opus stereo 64 kb/s and applies one gain per track to -16 LUFS integrated. Sources measured -9.2 to -3.2 LUFS with true peaks up to +4.4 dBTP; after, every track is -16.0 LUFS and peaks between -2.8 and -6.4 dBTP. Voices in the pack sit near -20 LUFS, and the music channel plays at the options slider (default 55%) times 0.7, so music sits well under speech. Eight files, 15.8 MB; the pack goes from 15 MB to about 31 MB.
- **Playback:** the music channel used to play `files[0]` of the event on a loop. Now a skin event with several files is a playlist: shuffled rounds, no track twice running (also across rounds), the next track 1.5 s after one ends, a track that cannot be read is skipped. The channel has no crossfade (its `fadeInMs`/`fadeOutMs` options are accepted and unused), so the join is a short gap. One-file events still loop. Only the 2050 game turns screen music on, so Zero Hour's catalogue and music are untouched.
- **Large files:** `import.meta.glob(..., { query: '?url' })` emits each Ogg as its own file in `dist/assets/` with a three-line JS wrapper holding the URL; none is inlined.

## Rockets rebuilt on the Interceptor, no anvil on tanks (2026-10-25)

solar.io's review in the Audio Library: `InterceptorWeapon_1` was "the only rocket sound that I thought was good" (rated 4; "the sound changes slightly and it sounds like wind at the end"). Lancer, Shade, Barb, Breaker, Strike Drone, Flint, Overwatch Gunship, Longbow, Kestrel and Sling (take 1 each) were "just ok" (2). Skitter and Flak Nest were not in his list. All Sweeper and Mire sounds were "good". On the tanks: "remove anything that has the anvil sound".

**Sweeper and Mire are untouched** (their takes are bit-identical to the build before this change). So are the Interceptor's three takes (`InterceptorReference` pins a digest of them).

### What the Interceptor had (measured; Claude cannot hear, so this is the reading of solar.io's words that the numbers support)

- **Which layers.** Of the 14 rocket-family units only the Interceptor and the Breaker had the `jet` + `pass` pair (Kenney's `thrusterFire_001` and Helton Yan's `Mecha FLYBY 13`). Only the Interceptor had it with the full 1.7 s window; the Breaker's rocket cut it at 1.5 s. The rest burned `burn` (`SOUND SOURCE 41`) or `surge` (`DAMAGED 8`), steady recordings, or a 1.0 s salvo window.
- **The pass-by is the change and the wind.** The 1.7 s window of Flyby 13 swells and recedes: −23, −14, −5, −5, −12, −16 dB over six equal parts, centroid 566 → 761 Hz, spectral flux 4.5 (the smoothest layer). The `burn` window sits at −3 dB the whole way (flux 6.4); `surge` holds −4 dB while its centroid falls 598 → 110 Hz; `jet` is steady at −8 to −6 dB (centroid 926 Hz, 5.6% above 3 kHz). The Breaker's shorter window ended on the swell's top with no recede; a burn under a pass-by (Shade) buries it.
- **The take itself** (take 1; mean of the ten units rated 2 in brackets, before this change): centroid 566 Hz (467), centroid spread 301 Hz (210), spectral flux 5.3 (5.9), 20 dB decay at 1.66 s (1.34), 1.83 s above −40 dB (1.46), 4.1% above 3 kHz (2.7%); the centroid climbs from 189 Hz in the first tenth to 648 Hz at 40% and 696 Hz at 70% (the rated-2 units started at 506 Hz, already high, with no low run-up); it holds about −8.5 dB until 1.5 s, then fades over the last 0.4 s (−18 dB at 1.65 s, −35 dB at 1.8 s), and the tail has 3.1% above 3 kHz and a 645 Hz centroid: a thinning, low-passed wind, not a hiss.

### What changed (`tools/audio/sfx.py`)

- **Every rocket-family weapon is the Interceptor's recipe with its own voice.** `LAUNCH_LAYERS` is now just the thruster and the pass-by (`burn` and `surge` are gone, unused). Each unit has a `rocket_voice(...)` in `ROCKET_VOICES`: pitch 0.83 to 1.27, the pass-by window's length (1.41 to 1.89 s) and where in the recording it starts (0.71 to 1.49 s, always reaching the recede: start + length at least 2.5 s), the thruster/pass-by balance, the ignition's pitch, the level of the wind, the seeker's tone (missiles), and for volleys the rocket count (3 to 5 in a salvo, 9 in the pods) and the spacing (0.10 to 0.29 s in a salvo, 0.07 and 0.08 s in the pods).
- **Volleys** (`volley_body`): the rockets leave one after another as short thruster bursts, under one long pass-by that swells and recedes over the whole volley.
- **Interceptor is the reference.** Its voice is the defaults of `rocket_voice` (pitch 0.94, 1.7 s from 1.0 s, thruster 1.0, pass-by 0.7, wind 0.2, 2.4 kHz seeker). `ROCKET_UNITS` lists the units in slot order and a test fails if `sfx.json` drifts from it, because a shifted slot gives every unit after it the wrong voice.
- **The voices were searched, not hand-picked:** random voices within those ranges, kept when the unit's mean CLAP embedding stayed at or above about 0.88 cosine to the Interceptor's while the closest pair among rocket units went down, and the take kept a 20 dB decay of at least 1.3 s and no more than 6% above 3 kHz in its tail. Repeated until the closest pair stopped moving.
- `Weapon_LancerPaintTarget` (the Lancer's guided missile special) draws on the same voices (`guided_missile` uses slots 4 to 6), so its three takes changed too: cosine to Interceptor take 1 0.851, 0.951, 0.790 → 0.947, 0.960, 0.928.

### Measured (take 1, CLAP `laion/larger_clap_general`; "solar.io" is his rating)

| Unit | Recipe | solar.io | Pitch | Length before → after | Centroid before → after | CLAP cosine to Interceptor take 1 before → after |
|---|---|---|---|---|---|---|
| Lancer | missile | 2 | 1.21 | 1.87 → 2.03 s | 384 → 600 Hz | 0.778 → 0.891 |
| Longbow | salvo | 2 | 0.99 | 1.39 → 1.88 s | 474 → 586 Hz | 0.803 → 0.871 |
| Shrike | salvo | - | 0.98 | 1.37 → 1.66 s | 492 → 511 Hz | 0.753 → 0.886 |
| Shade | missile | 2 | 0.83 | 1.95 → 1.72 s | 405 → 475 Hz | 0.845 → 0.872 |
| Kestrel | salvo | 2 | 0.87 | 1.40 → 1.57 s | 513 → 487 Hz | 0.768 → 0.875 |
| Breaker | rocket | 2 | 0.88 | 1.57 → 1.88 s | 576 → 469 Hz | 0.874 → 0.881 |
| Flint | rocket_pods | 2 | 0.87 | 1.46 → 1.63 s | 490 → 483 Hz | 0.804 → 0.880 |
| Barb | rocket | 2 | 0.91 | 1.55 → 1.95 s | 427 → 429 Hz | 0.717 → 0.878 |
| Skitter | salvo | - | 1.04 | 1.45 → 1.94 s | 466 → 540 Hz | 0.791 → 0.883 |
| Sling | salvo | 2 | 1.03 | 1.38 → 1.90 s | 535 → 532 Hz | 0.794 → 0.867 |
| Flak Nest | missile | - | 0.84 | 1.87 → 1.75 s | 402 → 500 Hz | 0.833 → 0.899 |
| Interceptor | missile | 4 | 0.94 | 1.95 → 1.95 s | 566 → 566 Hz | 1.000 → 1.000 |
| Overwatch Gunship | rocket_pods | 2 | 0.88 | 1.42 → 2.01 s | 507 → 504 Hz | 0.797 → 0.864 |
| Strike Drone | rocket | 2 | 1.27 | 1.65 → 1.93 s | 360 → 568 Hz | 0.779 → 0.873 |

Mean cosine to the Interceptor's take 1 over the other 13 units: 0.795 → 0.878 (lowest 0.717 → 0.864). The Interceptor's own takes 2 and 3 sit at 0.985 and 0.986 of take 1.

Units distinguishable from each other: the closest pairs among the 14 rocket units were 0.971 (Overwatch Gunship and Longbow), 0.970 (Longbow and Sling), 0.969 (Flint and Skitter), 0.967, 0.967, 0.966; they are now 0.946 (Breaker and Shrike), 0.945 (Breaker and Flint), 0.944 (Barb and Skitter), 0.943, 0.943, 0.941. Tail and body, mean of the ten rated-2 units, before → after: centroid spread 210 → 280 Hz, spectral flux 5.9 → 5.2, 20 dB decay 1.34 → 1.50 s, active length 1.46 → 1.68 s, tail above 3 kHz 4.8% → 2.8%.

What it cannot say: whether the new voices have solar.io's "slight change" and "wind". The numbers (a swell and recede in every voice, a long low-passed tail) are why they should; the ear decides. Likeliest complaints: the volleys (a slow salvo like the Shrike's, 0.29 s between five rockets, puts the pass-by under well-separated bursts), and the highest-pitched voices (Strike Drone 1.27, Lancer 1.21), whose wind is thinner.

### Tank hits

The anvil: `HIT_RING` (`impactBell_heavy`, pitched to 0.42 of the hull's pitch) was layered under every armour hit, and the armour materials included all five `impactMetal_heavy` clangs. Measured as the strongest narrow partial between 0.6 and 4 kHz (prominence over a 41-bin median floor of the Welch spectrum, 0.03 to 0.5 s after the onset) and how long that partial takes to fall 20 dB:

| Source (as heard in a tank hit) | Spike over the floor | Partial falls 20 dB in |
|---|---|---|
| `impactMetal_heavy_000` | 45.7 dB | 0.084 s |
| `impactMetal_heavy_001` | 57.2 dB | 0.161 s |
| `impactMetal_heavy_002` | 45.5 dB | 0.069 s |
| `impactMetal_heavy_003` | 55.0 dB | 0.106 s |
| `impactMetal_heavy_004` | 41.8 dB | 0.071 s |
| `impactPlate_heavy_000` to `004` | 8.4, 6.2, 10.3, 10.3, 8.6 dB | 0.124, 0.098, 0.128, 0.072, 0.122 s |

The bell files themselves ring for 0.07 to 0.93 s at 375 to 1934 Hz in the raw recording; pitched down and enveloped to 0.18 s they added a low tone: the 60 to 600 Hz tonal prominence of an armour hit rose from 13.2 to 16.2 dB and that partial's level from −31.9 to −25.3 dB of the segment, its fall time from 0.110 to 0.156 s (with `impactMetal_heavy_000` under it, 11.7 to 21.4 dB).

- **Dropped:** the bell ring layer (`HIT_RING`) and all five `impactMetal_heavy` files from `HIT_MATERIAL['armour']`, which is now the five `impactPlate_heavy` files. The two that ring on (001, 003) were clear cases; the other three spike 42 to 46 dB for under 0.09 s, a short ping that is still metallic, and solar.io asked for "anything", so they went too. If tanks come out dull, 000, 002 and 004 are the ones to put back.
- **Per tank hit** (17 objects x 3 takes = 51 files; mean over the 17 objects, before → after): centroid 72 → 76 Hz, above 3 kHz 0.10% → 0.21%, spike over the floor 29.4 → 8.7 dB (largest 60.2 → 11.5), partial fall time 0.105 → 0.110 s, 20 dB decay of the whole hit 0.248 → 0.262 s. Takes with a spike over 40 dB: 21 → 0; with a spike over 40 dB and a partial longer than 0.1 s: 11 → 0. The 60 to 600 Hz tonal prominence fell 16.2 → 12.2 dB. Per object: Anvil 52.4 → 9.3 dB, Sabre 46.8 → 8.3, Ram 53.9 → 9.2, Vigil 37.7 → 7.9, Ember 47.7 → 8.5 (the rest in between; Brand, Hush, Mason, Rigger and Thresher were already plate-only at 8 to 10 dB).
- **The bell is used nowhere else.** The metal clangs are still in `DiePoolLight` and `DiePoolHeavy` (debris under the blast, 4.8 and 4.4 dB), `DiePoolImpactHeavy` (a shell on a tank: the raw clang under a small blast, 6.9 dB), the breach charge, and the Kiln structure selects; none of those rings as a spike. The other hit classes draw on plates (vehicle 8.7 dB, aircraft 11.2), punches and soft thuds (infantry 5.2), and rock and wood (structure 5.5); the only vehicles with the ring were the 17 tanks. A scan of all 274 events for a spike over 40 dB found four: `Ability_WraithTimedCharge` (54.6 dB, falls in 0.139 s, a metal clank), `UiPlaceOk` (47.7), `AssemblyPlantSelect` (41.7) and `AdvancedFusionFurnaceSelect` (40.3, 0.101 s); none is a hit. Left alone.

### Tests

`python3 -m unittest tools/audio/test_audio.py`: `WeakWeapons` (slots follow the table and the Interceptor is the reference, every unit draws on the same two layers with its own take, every unit's window reaches the pass-by's recede, a volley has `count` rockets a `gap` apart), `InterceptorReference` (digest of its three takes), `ArmourHits` (no bell and no metal clang drawn for any tank; no ringing partial in the real library, and the check does spike on the old clang). Each was broken and seen to fail: ring layer restored, all clangs restored, one clang (001) restored, Interceptor's pitch moved to 0.95, Lancer's window cut short, one rocket missing from a volley, two units swapped in `ROCKET_UNITS`, the pass-by replaced by the thruster.

## Income, the cargo drone, low power and the Conductor swarm (2026-10-25)

The core lane added `cashReceived` (a Drop Pad pays $300 every 24 s, a Fray Bazaar $100 every 12 s), the Drop Pad's cargo drone, a brown-out announcement, and 4 swarm drones per Conductor. What was done for each, with measurements (`.wav` takes before the Opus encode; `rms` is dBFS of the whole take, centroid and share above 3 kHz are of the whole take).

### EVA never resolved in the 2050 game (found by the low-power check)

`sideOfFaction('u2050.FactionArgent')` returned `u2050.FactionArgent` instead of `Argent`: it stripped the pack prefix with `/^[a-z]+\./`, which does not match `u2050.` (digits; the `PACK_PREFIX` gotcha again). The announcer's side was unknown, so **every** `eva.*` line of the 2050 game (low power, base under attack, funds, upgrade, victory) played the generated stand-in tone instead of the pack's `Eva<Side>_*` take. Live, before: `eva.lowPower stand-in`; after: `eva.lowPower pack:u2050-audio/audio/voice/EvaArgent_LowPower_2.ogg`. `realCatalog.ts` `sideOfFaction` now uses `PACK_PREFIX`. Zero Hour (`zh.`) is unchanged.

### Low power: once per brown-out

The sim emits `powerChanged` on every plant or consumer that changes, browned out or not, so a base short of power produced one `eva.lowPower` request per new consumer. The announcer's 120 s gap (`EVA_RULES`) hid most of them, but a request after that gap repeated the line inside the same brown-out. `cuesFor` now takes an optional `brownOuts: Set<number>` (the caller's memory between ticks) and raises the cue on the edge only; the 2050 game passes it (`app.ts`), Zero Hour does not (it keeps asking on every report, as before). Live (one Fusion Plant, a Drop Pad, then Foundry, Ops Center, Rail Battery, Foundry, Ops Center): the brown-out began at the third consumer; the later two consumers, still short of power, raised no cue (1 new cue, not 3). The first brown-out played the pack take once; the second (a few seconds later) was refused by the 120 s gap (`reasons.cooldown 1`).

### Income: `CashReceived`

- Sim `cashReceived {player, source, amount}` → cue `cash` (viewer's own only, no position: heard wherever the camera is; the floating +$N shows the source) → event `CashReceived` (skin catalogues only; `find('cash')` is null for the install's catalogue). The player never falls back to the generated tone for `cash` or `flyby` (a missing event is silent).
- Sound: two soft bell notes a fifth apart (E6+B6, F#6+C#7, D6+A6 per take), the second 60 ms behind, an airy tick on the front, low-passed at 5.2 kHz. Procedural only. Takes: 0.36 s long, centroid 1836 / 1465 / 1641 Hz, 0.9 to 1.1% of energy above 3 kHz (the old drone zaps were 41 to 55%). CLAP (candidate sentences, `larger_clap_general`): best match "a coin pickup sound" 0.25 to 0.26, then "pleasant notification bell".
- Event: volume 55, Limit 2, Priority low, type `ui player` (the player alone, 2-D), so a Bazaar and a Drop Pad paying together do not stack. Rate: one chime per 12 or 24 s per building.

### Cargo drone

The drone is `u2050.DropPadDrone` (it wears the Cargo Drone model). The engine emits `objectCreated` for it at the map edge and `payloadDelivered {aircraft}` as it lets go of the crate over the pad (`deliverPayload.ts` `headOff`); the client has no per-unit movement loop, so there is nothing to follow it in from the edge. The fly-by hangs on `payloadDelivered`: cue `flyby` at the drone's position, variant its template → event `<Stem>Flyby` (`DropPadDroneFlyby`; skin catalogues only; other delivery aircraft such as the Carpet Bomber have none, so they stay silent).

Sound: a recorded small engine (Kenney `spaceEngineSmall`, CC0, credited) under a nine-partial rotor hum with a 17 Hz flutter that falls 17% in pitch as it goes, a soft latch from Kenney `impactSoft_medium` at the release, the whole pass fading (0.65 s time constant). 1.8 s, centroid 157 to 353 Hz, nothing above 3 kHz. CLAP best match "a helicopter rotor hum" 0.15 to 0.19 (a recorded helicopter scores 0.25, the Kenney engine 0.33); the synthesised hum alone scored 0.00, so the recording is what makes it read. Event: volume 70, Limit 2, Priority low, range 900.

What would let the drone be heard coming in (not built): a per-object sound loop that follows a moving unit, or an `objectCreated` the client could turn into a moving positional voice. Neither exists, and the handoff's item 6 (no movement loops) still stands.

### Conductor swarm

Both the Conductor and its drones fire `Weapon_DroneGun` every 400 ms (`delayBetweenShotsMs 400`), so five shooters per Conductor resolve to `ConductorWeapon` and `SwarmDroneWeapon`. Before: each shot was the `drone_gun` stutter, four zaps in 0.42 s, so the 0.4 s refire left no gap.

| | before | after |
|---|---|---|
| Swarm drone shot | 0.42 s, centroid 4372 / 6338 / 4622 Hz, 41 to 55% above 3 kHz, rms −17 to −18 | one zap, 0.14 s, centroid 1439 to 1473 Hz, 1.8 to 2.1% above 3 kHz, rms −14.7 (peak-normalised; level is the event volume) |
| Conductor shot | 0.37 to 0.42 s, centroid 3744 to 3949 Hz, 30 to 35% above 3 kHz | two soft zaps, 0.27 to 0.29 s, centroid 1251 to 1307 Hz, 2.4 to 2.6% above 3 kHz |
| Swarm event | volume 80, Limit 3, Priority normal, range 600 | volume 45, Limit 2, Priority low, range 450 |
| Conductor event | volume 80, Limit 3, Priority normal, range 600 | volume 60, Limit 2, Priority low, range 500 |
| Duty (sound present / refire gap) | about 92% | about 25% (swarm), 60% (Conductor) |
| Mixed level, one Conductor group firing 30 s (model: random phase, per-event Limit, full gain) | rms −14.0 dBFS, peak +3.1 | rms −18.7, peak −3.5 |
| Three groups | rms −12.0, peak +4.1 (clips) | rms −16.0, peak −2.8 |

So a group is 4.7 dB quieter, three groups 4.0 dB quieter, with no clipping, and the voices are short and dark. The shot rate is the sim's; the Limit caps the voices (a Conductor group asks for 5 voices every 0.4 s). Live (three Conductors, 12 drones, four enemy Foundries, 9 s): at most 2 `SwarmDroneWeapon` and 2 `ConductorWeapon` voices at any sample (50 ms), 98 swarm and 46 Conductor shots started. CLAP still files the swarm zap as a sci-fi blaster (0.25 to 0.27, was 0.40 to 0.41) and a small laser shot, so it keeps its character.

`Repair Drone` shares the old `drone_gun` recipe and is untouched (its slot among the small-laser takes is unchanged).

### Ruleset objects the rebuild would have changed (not mine)

Main's ruleset now has 18 `prop.*` scenery objects (trees, rocks, civilian blocks) and the `DropPadDrone`. A plain rebuild gave them `Select` and `Hit` events and shifted the recording slot of every later hit of the same class, rewriting dozens of unrelated files. `sfx.py` now skips objects of kind `prop` for selects and hits (scenery is not a faction's building), and `NO_OWN_HIT = {'DropPadDrone'}` leaves the drone on `HitAircraft`. The pack diff is therefore only the events above. If props should have sounds, that is a separate decision (they would need their own slots so the others do not move).

The committed `CacheHit`, `DecoyCacheHit` and `FlakNestHit` takes decode differently from the `.wav` takes of the same name in `sfx-2050`: the committed pack was encoded from an earlier render. They are left as committed.

### Tests

`python3 -m unittest tools/audio/test_audio.py` (`EconomySounds`), `cues.test.ts` (low power on the edge, income, fly-by), `realCatalog.test.ts` (`sideOfFaction` with `u2050.`, the announcer from the faction id, skin-only lookups), `skinAudioPack.test.ts` (the economy events in the real pack), `audioBudget.test.ts` (no stand-in for `cash` and `flyby`; a Conductor group holds to 2 + 2 voices). Each was shown to fail with its mechanism broken (edge check removed, cash for every player, fly-by cue broken, `sideOfFaction` back to letters-only, cash without the skin guard, stand-ins allowed for the two cues, swarm limit raised in `pack.py`, in `events.json`, Swarm Drone back on `drone_gun`, the zap bright again).

## In-match music player: engine and track set (2026-10-26)

solar.io wants a music player in the match (see the panel in the core lane); this is the engine and the data. Scope, from solar.io: in-match background music only, so only the `game` context is controllable and the menus play as before.

- **Tracks.** Ten in the pack, all T&T Free Cyberpunk Pack 2 (CC0): the six game defaults (unchanged), plus `night_club_chill_100bpm` (contexts game, setup; 2.3 MB) and `ai_fight_120bpm` (game; 2.0 MB), both solar.io-rated 3 and off by default, plus `electric_stream` and `strange_experiments` offered in `game`, off by default. Nothing rated 1 or 2. 4.3 MB added to the pack. Encode as before (Opus 64 kb/s stereo, -16 LUFS).
- **Data.** `docs/skins/2050/music.json` is the single source (`tracks`: id, catalogue id, title, contexts, defaultOn; `defaults` per context; `credits`). `pack.py` writes `audio/music.json` (`gen.music/1`) and still writes the `MusicMenu`, `MusicSetup`, `MusicGame` events from the defaults, so the events file is unchanged. A track's `defaultOn` must equal membership of `defaults.game` (a build error otherwise).
- **Engine.** `packages/client/src/audio/musicPlayer.ts` (reader, effective list, controller) and `apps/game/src/audio/player.ts` (the channel's crossfade, `AudioPlayer.musicPlayer`, `loadMusicDoc`; `app.ts` calls it once after the pack's file reader is set). API and rules: `docs/formats/music.md`.
- **Decisions.** Shuffle by default; setting `prefs.order` plays in that order. If prefs leave the game list empty the defaults play. Crossfade 2 s between game tracks, on skip and play, and at a track's end; the first game track fades in; leaving the game screen cuts at once (as before). A skin without `gen.music/1` (Zero Hour) has `musicPlayer === null` and keeps the catalogue events and the 1.5 s gap.
- **Tests.** `packages/client/tests/audio/musicPlayer.test.ts`, the "in-match music player" group in `apps/game/tests/audioBudget.test.ts`, `skinAudioPack.test.ts` (the pack's `music.json`), `zhSounds.test.ts` (null for Zero Hour), `tools/audio/test_audio.py` (build, metadata, credits).

- **2026-10-26: `voice/zh-templates.json` retired.** It mapped 70 Zero Hour templates onto 2050 unit names and three Zero Hour sides onto the three 2050 announcers, for the `?skin=2050` mode that was removed. The 2050 game never read it (its units are `u2050.*` and resolve by name), so the file, `pack.py`'s roster check, the `skin.units`/`skin.sides` fields of `gen.audio/0` and `skinUnitOf`/`skinSideOf` in `realCatalog.ts` are gone. `sfx.json` lost `replaceEvents` (15 Zero Hour combat events such as `TankDie` and `VehicleImpactLight`, re-pointed at the 2050 pools for that mode) and `only2050`; `BuildingDie`, which the 2050 game does use, moved into `genericEvents`. The pack is 15 events smaller; no sound file changed.

## Null Directive pilot (2026-10-26)

Audition takes for the fourth faction, to settle the machine voice with solar.io before anything is bulk-built. Nothing is in the pack or the ruleset. The takes are outside git in `$GEN_ASSETS_ROOT/threat-command-audio/null-pilot/` (`voices/<A|B|C>/<Event>_<n>.wav`, `sfx/<Name>_<n>.wav`, a `manifest.json` in each, the spoken originals in `raw/`) and are in the Audio Library as the sources `tc-null-voices` and `tc-null-sfx` (100 items) with two review groups, `null-voice-abc` (78) and `null-sounds` (22). Tool: `tools/audio/null_pilot.py` (`voices`, `sfx`, `measure`, `clap`, `merge`, `requests`); treatments: `tools/audio/machine.py`.

**Script.** [`voice/null.json`](voice/null.json), marked `"pilot": true` (`script.py` then accepts any line counts, any announcer events and casts named in `designs.json`; a normal faction script still wants 4 / 4 / 4 / 1). 26 lines under the ruleset names (Stalker, Ripper, Mite, Tote): Stalker and Ripper 2 select, 2 move, 2 attack, 2 create; Mite 2 select, 2 move and `hack` ("Joining the hack."); Tote 1 select; the announcer `EvaNull_` UnitReady, BaseUnderAttack, LowPower, HackLaunched. Protocol words, no enemy but "organic", "hostile" and "target". All pass `lines.py` against Zero Hour's dialog and repeat nothing in the other three scripts. (First drafts "Relocating." and "Route accepted." were a Zero Hour match and a "root accepted" misreading; both were rewritten.)

**Voice.** `designs.json` has two new designs, `null_unit` and `null_eva`, with `flat: true` and a full `instruction`: a flat Qwen3-TTS voice design that is not asked to be animated (`local.design_instruction` uses an `instruction` as given, and `pick_candidate` keeps the LEAST expressive candidate in the pitch band). The designed clips sit at about 115 Hz and 106 Hz. Each line is cloned from them once, then treated three ways from the same spoken take, so the three differ only in treatment:

| | Recipe | Whisper word accuracy (26 lines) | Pitch median | Centroid median |
|---|---|---|---|---|
| **A plain** | the take with light ffmpeg filters (`machine.A_FILTER`: high-pass 110 Hz, presence lift +3 dB at 2.4 kHz, a 9 ms comb so it rings metallic, compression) | 100% on every line | 111 Hz | 527 Hz |
| **B machine** | formants down to 0.84 at the same length (sox speed then tempo), a 58 Hz ring modulator at 45%, sample-and-hold to 16 kHz and 7 bits, `tanh` drive | 100% on every line | about 109 Hz, spread 95 to 153 Hz (see below) | 501 Hz |
| **C vocoder** | `machine.vocode`: the take's spectral envelope (34 log bands, 100 Hz to 11 kHz, 256-sample hops) laid on our own oscillator, an 82 Hz band-limited sawtooth plus noise. The speaker's pitch is discarded | 100% on every line | 82 Hz on every line | 1316 Hz |

The accept rule was at least 90% in all three treatments, otherwise the line is spoken again (up to 4 takes, best kept). In the speaking run three lines needed a retake (Stalker attack 1 and Ripper attack 2 once, the HackLaunched announcer three times, the last because treatment B read "Hack" as "Pack"); a first pass had also left five lines under 90% in all three treatments (the TTS read "Route" as "root", slurred "initialised", said "Mite" as "might" and dropped "Tote"), so "Route accepted.", "Stalker initialised." and the Tote line were reworded. The manifest's `takes` is 1 everywhere because the final treatments were re-run on the kept spoken takes (`voices --reuse`) after the vocoder was retuned. Whisper writes "Mite" as "Might" and "Tote" as "Tot", so `hear_as_script` puts those two homophones back, the same device `verify.SPELLING` uses for "Bloc". C is "fully synthesised" in the sound, not in the words: no speech signal reaches the output, only its envelope, but a Qwen take still supplies the words. A text-to-formant synth was not attempted (it would not reach intelligibility at this effort). B's pitch is not a clean number: ring modulation weakens the periodicity the autocorrelation looks for, so `pitch_hz` uses a 0.3 gate (`expressive.typical_pitch`'s 0.6 finds no voiced frame in B at all); the formant shift lowers the voice about 16%, so read B as ~93 Hz in character and the table's median as the measurement. Vocoder tuning: pre-emphasis 0.92 was a 4.4 kHz-centroid hiss that whisper still read at 100%; 0.6 reads the same on six test lines at a 0.9 kHz centroid.

**Sounds.** Eleven recipes, two takes each (22 files), all from `null_pilot.py` on the pack's own recipe families; no new library pack was added, and every recording used is already credited in `pack.py` `LIBRARY_CREDITS`: Kenney (CC0), the Free Firearm Sound Library (CC0), Lentikula (CC0), Helton Yan Retro Mecha (CC BY 4.0, via the Interceptor's pass-by). "Rank" is where CLAP (`laion/larger_clap_general`) puts the sound's own target sentence among 106 (11 target sentences plus the library's 95 taxonomy prompts); a clean match is rank 1 to 5.

| Sound | Take | Seconds | Centroid Hz | % above 3 kHz | CLAP rank of its sentence |
|---|---|---|---|---|---|
| StalkerRifle (AK-47 recording under the `rifle_auto` burst; take 2 `carbine`) | 1 / 2 | 1.6 / 1.6 | 1037 / 1110 | 6.4 / 6.1 | 2 / 1 |
| PacketRocket (the Interceptor's thruster plus pass-by, one small rocket at pitch 1.06; take 2 adds a reload, a servo whine and two clacks) | 1 / 2 | 1.55 / 2.54 | 584 / 605 | 4.6 / 4.6 | 31 / 39 |
| RipperSaw (a saw whine chopped at 46 Hz, a metal bite, a grinding scrape, sparks) | 1 / 2 | 0.99 / 0.95 | 2508 / 2539 | 36.8 / 37.9 | 63 / 53 |
| AssemblerBuildLoop (drill buzz, two saw passes, welding sparks, two taps; the tail crossfaded into the start) | 1 / 2 | 2.4 / 2.4 | 1222 / 1196 | 9.0 / 8.8 | 51 / 42 |
| MiteStep (eight-ish thin legs, two ticks each, over a faint servo) | 1 / 2 | 0.6 / 0.6 | 6253 / 6483 | 89.8 / 91.2 | 30 / 32 |
| SentinelShot (a servo clunk then `cannon_light`; take 2 `rail_rifle_loud`) | 1 / 2 | 0.93 / 1.7 | 181 / 587 | 0.6 / 4.7 | 15 / 26 |
| ReactorSelect (mains hum, detuned harmonics, a rising coolant whine, an arc crack, a generator rumble, Kenney `spaceEngineLow`) | 1 / 2 | 1.2 / 1.2 | 179 / 188 | 0.1 / 0.1 | 66 / 66 |
| HackLaunch (18 rising square-wave blips, glitch clicks, an upward packet sweep, a thud) | 1 / 2 | 1.05 / 1.05 | 1400 / 980 | 10.9 / 5.3 | 4 / 6 |
| HackIncoming (a 740 / 555 Hz two-tone klaxon through a clipper, the second half stuttered at 22 Hz) | 1 / 2 | 1.19 / 1.19 | 991 / 1074 | 4.1 / 4.9 | 10 / 11 |
| Firewall (take 1 upgrade: thunk, three bell partials, a rising shield; take 2 blocked: plate clang and a 120 Hz buzzer) | 1 / 2 | 1.05 / 0.65 | 694 / 338 | 1.1 / 0.8 | 70 / 37 |
| ModePick (take 1 Defensive: 200 then 130 Hz; take 2 Aggressive: 220 then 330 Hz; a switch click first) | 1 / 2 | 0.38 / 0.38 | 324 / 371 | 1.2 / 0.4 | 22 / 13 |

Reading it: the rifle, the two hack sounds and the Sentinel read as what they are. The Packet rocket ranks 31 of 106, the same as the Interceptor recipe itself does for the same sentence (31 of 96 in a calibration render), so it is as close to solar.io's reference as the reference is to itself. **The weak ones, by CLAP: the Ripper saw (53 to 63), the Reactor hum (66), the Firewall upgrade (70) and the Assembler loop (42 to 51).** One rework round on the saw (more grit, louder scrape: rank 86 to 63; a train of recorded metal ticks at the tooth rate made it worse, 71, and was dropped) and one on the Reactor (66, from 70) did not close the gap. None of the shippable packs holds a saw, drill or grinder recording, so those need a real recording (a sourcing task), not more synthesis. The Mite step is 90% above 3 kHz by design (a spider's feet); on small speakers it is the tick of a thin tap, and solar.io should say whether it is too thin. All ratings and the final call are solar.io's.

**Tests.** `NullDirective` in `tools/audio/test_audio.py` (20 tests). Each was shown to fail with its mechanism broken (run, restore, rerun): the vocoder ignoring the envelope (`fc * gain` to `fc`), the carrier note changed from 82 Hz, the ring modulator replaced by a pass-through, the bit crush's sample-and-hold removed, the formant shift's speed change removed, `script.py` accepting an unknown pilot cast, the `pilot` flag ignored, `pick_candidate` keeping the lively design for a flat part, the `instruction` ignored, the loop's crossfade removed, the Packet's reload removed, the klaxon's second tone removed, treatment C swapped for B, the library's hack-line category, the catalogue merge keeping or taking the wrong items, the review group's A B C order, and the homophone map. Not covered by a failing test: the voices' whisper accuracy (needs whisper and the TTS, so it is the manifest's numbers) and the saw's look.


## Null Directive combat and structure sounds (2026-10-26)

The fourth faction is playable (`?game=2050&side=null-directive`) and had no sound. This adds what the engine can play today: shots, hits, structure selects and deaths. **Voices and the announcer are not here** (solar.io has not picked the pilot's A, B or C treatment): no Null Directive voice line is recorded or packed, and the announcer's events (`EvaNullDirective_*`) are left unused.

**What is in the ruleset.** Twelve objects of `u2050.FactionNullDirective`. Units: Mite (infantry, unarmed), Assembler (dozer, unarmed), Tote (harvester, unarmed), Herald (vehicle, no weapon yet), Stalker (`Weapon_Rifle`), Ripper (`Weapon_Rifle`, the draft's stand-in for its saw) and Packet (`Weapon_AaMissile`). Structures: Core, Reactor, Fabricator and Intake (unarmed) and Sentinel (`Weapon_TurretGun`). No ability, special power or weapon id of its own exists yet, so there is no `Weapon_*` or `Ability_*` event to make; when Hack and the Firewalls arrive (`hackStateChanged`, the Firewall upgrades) they go under `specials` in `sfx.json`.

**Weapons** (`sfx.json` `units`, recipes in `tools/audio/sfx.py`, moved there from the pilot and tested). Each armed object has its own recipe, so the four sound unlike one another and unlike every other 2050 weapon.

| Event | Recipe | Length | Centroid | Above 3 kHz | RMS | Closest other weapons, CLAP cosine (best take pair) |
|---|---|---|---|---|---|---|
| `StalkerWeapon` | `null_rifle`: a coil charging (a rising whine), four rounds of a recorded auto rifle (the CC0 Carl Gustav, a tone higher) with a steel-tube ring on the report, spent cells ticking after | 1.23 s | 1458 to 1557 Hz | 5.4 to 6.2 % | -25.4 dB | Bandit 0.857, Thresher 0.836 |
| `RipperWeapon` | `null_saw`: a saw whine chopped at 46 Hz, a metal bite, a scrape chopped at 52 Hz, sparks | 0.91 to 0.99 s | 2500 to 2542 Hz | 37 % | -21.5 dB | Needle 0.630, Anvil 0.623 |
| `PacketWeapon` | `null_rocket`: the Interceptor's recipe (the thruster and the pass-by that swells and recedes; solar.io rated it best), one small rocket at pitch 1.06, then the launcher resetting (a servo whine and two latch clacks under the thinning wind) | 1.99 to 2.0 s | 610 to 613 Hz | 4.6 to 4.7 % | -17.2 dB | Interceptor 0.841, Lancer 0.819 |
| `SentinelWeapon` | `null_turret`: a servo clunk, a rail crack and a light cannon's thump on it, a capacitor ticking away | 1.69 to 1.70 s | 389 to 498 Hz | 2.7 to 4.1 % | -22.1 dB | Nomad 0.865, Needle 0.831 |

Every pair is under the 0.97 limit (the most alike is the Sentinel and Nomad at 0.865). The eight other weapons measured for comparison average -21.5 dB RMS (Warden -27.0, Interceptor -15.7), so the four sit inside the existing range. CLAP is `laion/larger_clap_general`, per-take embeddings of every `*Weapon` event in the rebuilt `sfx-2050`. The saw is still the weakest sound by CLAP (the pilot ranked it 53 to 63 of 106): no shippable pack holds a saw or grinder recording, so it is synthesis only, and it is the one to put in front of solar.io first. Herald, Assembler, Mite and Tote have no weapon in the ruleset, so they have no weapon event.

**Hits.** `hit_targets()` gives an infantry-kind object of the machine faction the class `robot` instead of `infantry`, and its structures `machinery` instead of `structure`; its vehicles (Assembler, Tote, Herald) already hit as metal plates (`vehicle` or `armour`) and keep that. `robot` is Kenney's light and medium plates (no punch, no soft impact, no wood, and no clang or bell: solar.io's no-anvil rule), a thump, sparks and a soft limiter that brings its body up to a soldier's hit (without it a plate's ping was 7 dB under `HitInfantry` by RMS; with it Mite and Stalker are -17.8 dB, a Warden -17.1). `machinery` is heavy plates and the mining pick, a thump and sparks. By CLAP the robot hits are nearer `HitVehicle` (0.72 to 0.81) than `HitInfantry` (0.60 to 0.70): metal bodies, not flesh. CLAP's own label for them is still "a laser gun shot" (the sparks); a joint's servo yelp was tried and made it worse (0.40 against 0.31), so it was dropped.

**Structure selects.** `SIGNATURE['NullDirective']` is Kenney's force fields (a low discharge hum, 160 to 270 Hz); `select_sound` lays one of the retro lasers over it as the electrical top, because the force fields alone were duller than every other faction's select (centroid 180 to 280 Hz against a median of 1395). They now sit at 480 to 2180 Hz with 1 to 10 % above 3 kHz (the median is 8.9 %). Roles come from `MACHINE_ROLES` by name (Core comms, Reactor power, Fabricator and Intake factory, Sentinel defence), so the other factions' name patterns are untouched. The Reactor also gets a transformer hum under it (50 Hz and its harmonics): 45 to 58 % of its energy lies at 40 to 160 Hz, against under 1 % for the other roles.

**Deaths.** Units resolve `<Unit>Die`, else `<Unit>VoiceDie`; the machines have no voice, so each of the seven units gets a `<Unit>Die` event on a machine pool: `DiePoolMachine` (Mite, Stalker, Ripper, Packet: 1.5 s, centroid 430 to 500 Hz) and `DiePoolMachineHeavy` (Assembler, Tote, Herald: 1.9 s, 270 to 310 Hz). Both are a short electrical pop, sparks (14 or 22), a servo whine that falls and stutters as the drive fails, and the casing collapsing (plates, then loose metal). CLAP has no "machine breaking" prompt and files them under "interface acknowledgement" and "machine gun burst"; the numbers above are the evidence. Structures keep the shared `BuildingDie`.

**No existing event moved.** The machine faction sits between older objects in the ruleset, and a hit's recording slot is its place in its class, so adding it in file order would have moved every later hit. `ordered_hits()` puts its hits after every older hit and after the class fallbacks; its weapons are appended to `sfx.json` after the 81 older units; `DIE_KINDS` gained its two kinds at the end (a pool's seed is its index); `structures()` counts slots per faction, and its structures now fall under their own faction instead of Argent. Checked three ways. (1) The rebuilt `sfx-2050` files of every older event are byte-identical to the previous build (`diff -r`: only the new directories and `manifest.json` differ). (2) After `pack.py` and restoring the unchanged `.ogg` files (decoded PCM equal to `HEAD`, music included), the pack diff is `events.json`, `CREDITS.md` and 66 new files; `events.json` holds all 642 older events unchanged and in order, plus 28: `AssemblerDie`, `AssemblerHit`, `CoreHit`, `CoreSelect`, `FabricatorHit`, `FabricatorSelect`, `HeraldDie`, `HeraldHit`, `IntakeHit`, `IntakeSelect`, `MiteDie`, `MiteHit`, `PacketDie`, `PacketHit`, `PacketWeapon`, `ReactorHit`, `ReactorSelect`, `RipperDie`, `RipperHit`, `RipperWeapon`, `SentinelHit`, `SentinelSelect`, `SentinelWeapon`, `StalkerDie`, `StalkerHit`, `StalkerWeapon`, `ToteDie`, `ToteHit`. (3) The one decoded difference from `HEAD` is the known one: `CacheHit`, `DecoyCacheHit` and `FlakNestHit` (nine files) decode differently from the `sfx-2050` takes of the same name (see "Ruleset objects the rebuild would have changed", above: the committed ones came from an earlier render); they were restored from `HEAD`. Credits: `PacketWeapon` joins the Helton Yan (CC BY 4.0) entry, because its rocket is the Interceptor's pass-by recording, and the Kenney and Free Firearm entries list the new events.

**Ambience (made here, wired in by "Structure hums", 2026-10-27).** At the time the engine had no hook for a looping sound on a structure: `cues.ts` makes cues only from one tick's events, the only loops are the music player's `<audio>` elements, and `AudioPlayer.begin` plays every world sample once with a gain and pan fixed at its start. Three audition loops are rendered, outside git, to `$GEN_ASSETS_ROOT/threat-command-audio/null-pilot/ambience/`: `NullCoreLoop.wav` (8 s: a low mains bed with data ticking over it), `NullReactorLoop.wav` (6 s: the transformer's hum and a coolant whine that breathes) and `NullFabricatorLoop.wav` (8 s: motors turning and a press stamping once a second). `python3 tools/audio/sfx.py <dir> --ambient` makes them. Each wraps with a 0.25 s crossfade (seam step 0.002 to 0.009 against a 99th-percentile step of 0.010 to 0.015) and still wraps after the pack's Opus encode (the decoded length is the source's exactly; the seam is about 0.02). What the hook needs is in `docs/audio-handoff.md`, "Structure ambience".

**Tests.** `NullDirectiveCombat` in `tools/audio/test_audio.py` (13 tests) and one in `apps/game/tests/skinAudioPack.test.ts`. Each was shown to fail with its mechanism broken (run, restore, rerun): the machine hits left in file order (two tests), the robot class off, the ring's feedback removed, the loop's crossfade removed, the machine death's sparks removed, the Reactor hum removed, the death kinds reordered, the machine roles dropped, the saw's whine not chopped, the saw's scrape not chopped, the Mite dying as a soldier, the Stalker unarmed in the table, and (TS) `StalkerWeapon` renamed in `events.json`. Two first versions passed with the mechanism broken and were rewritten: the sparks test (sparks hold almost none of a death's spectrum, so it counts transients: 14 to 21 with them, 4 to 9 without) and the saw test (it measures the 40 to 60 Hz modulation of the high band: 5.6 to 8.8 with the teeth, 4.2 without the whine's). The select test first compared a low band across roles at slot 0 and failed there (the force fields carry 40 to 160 Hz energy in some takes), so it checks slots 1 and 2.

**Live check.** The 2050 game on a QA dev server (`127.0.0.1:7131`, from the worktree) in the VM browser, `?game=2050&side=null-directive&mapseed=7&mapsize=S`: the match starts as Null Directive (a Core and an Assembler; the Core's panel offers the Assembler and Firewall I and II). Through `window.__game.app.audio` the catalogue resolves `fire` for Stalker, Ripper, Packet and Sentinel to `<Unit>Weapon_1..3.ogg`; `hit` on Stalker, Mite, Assembler and Core to their own `<Unit>Hit_*.ogg`; `ack.select` of Core, Reactor and Fabricator to `<Name>Select_*.ogg`; `death.unit` of Stalker and Mite to `DiePoolMachine_*` and of Assembler to `DiePoolMachineHeavy_*`. Playing seven cues: `played 7, silent 0, dropped 0`, and the log names `pack:u2050-audio/audio/sfx/StalkerWeapon_1.ogg`, `RipperWeapon_3`, `PacketWeapon_2`, `SentinelWeapon_1`, `StalkerHit_2`, `CoreSelect_1` and `DiePoolMachine_4`: no stand-in. A Null Directive unit's voice (`ack.select` of Stalker) resolves to nothing, as intended; a Warden's shot and hit still resolve to `WardenWeapon_*` and `WardenHit_*`. The AudioContext stays suspended in the VM, so this shows resolution and decoding, not what was heard.

## Structure hums (2026-10-27)

The three Null Directive structures now hum. `CoreAmbient`, `ReactorAmbient` and `FabricatorAmbient` are in the pack, made from the audition loops (`NullCore`, `NullReactor`, `NullFabricator` in `sfx.py`) by the ordinary build: `sfx.json` has an `ambience` list, `sfx.py build()` writes each loop as `<Event>/<Event>_1.wav` (-6 dB peak, no fade, so the seam keeps its step) and `pack.py` makes the event.

| Event | Template | Loop | Length (Opus) | Fields |
|---|---|---|---|---|
| `CoreAmbient` | `u2050.Core` | a low mains bed with data ticking over it | 8.0 s | |
| `ReactorAmbient` | `u2050.Reactor` | the transformer's hum and a coolant whine that breathes | 6.0 s | |
| `FabricatorAmbient` | `u2050.Fabricator` | motors turning and a press stamping once a second | 8.0 s | |

All three: `type [world, shrouded, everyone]`, `priority lowest`, `limit 1`, `minRange 40`, `maxRange 350`, `volume 35`, `control [loop]`. The Fabricator's loop draws on two Kenney recordings (CC0), now credited for it in `CREDITS.md`. The pack went from 670 to 673 events; no other event changed (checked field by field against HEAD), and the three new `.ogg` files are the only new audio. Every older `.ogg` is byte-identical after the rebuild.

**Engine.** `loop.start` / `loop.stop` cues (`packages/client/src/audio/loops.ts`), the lookup (`realCatalog.ts`), `LoopBank` (`loopBank.ts`) and `AudioPlayer.updateLoops`. How they work, and how to add a hum for another structure: `docs/audio-handoff.md` "Structure hums"; the cue contract: `docs/formats/audio.md` "Loops".

**Decisions.**
- A hum belongs to the structure, not its owner: an enemy Reactor in sight hums too (the event is `everyone`-typed), and a capture does not stop it.
- A structure seen only as a ghost in the fog does not hum.
- The nearest structure of a template gives the voice; a rival has to be 10 percent nearer to take over, so two Reactors at equal distance do not trade places as the camera shifts.
- The power gate reads the snapshot's per-object `underpowered` flag. The 2050 rules give none of these structures the `powered` kind, so no hum is silenced by a brown-out yet; the gate is `loopUnpowered()` in `loops.ts` for the core lane's brown-out tier to switch.

**Cost.** `LoopBank.update` for 50 structures is about 0.02 ms and `AudioPlayer.updateLoops` with the Web Audio nodes faked 0.047 ms (crichton, 2026-10-27), four times a second; a frame between updates returns at once and allocates nothing.

**Tests.** `loops.test.ts` and `loopBank.test.ts` (packages/client), `structureHums.test.ts` (apps/game) and `StructureAmbience` in `test_audio.py`, plus the updated `skinAudioPack.test.ts`. Each mechanism was broken, a named test failed, and it was restored: the loop flag, the keyed stop, the pause out of range, the per-frame gain and pan, the update throttle, the screen exit, the first-gesture start, the sound volume, the nearest election, its hysteresis, the six-channel pool, the shroud, the range cull, the install catalogue and the structure-only and no-fallback rules, the power gate, the sweep's stop, ghosts, unfinished structures, the destroy stop, the completion start, the repeated start, the event hand-off, and the pack's loop, range, priority, name and level.

**Live check** (VM browser, `?game=2050&side=null-directive&mapseed=7&mapsize=S`, QA dev server on 7132, `app.audio.loopReport()` with the context suspended): the Core's hum is live at match start (gain 1, distance 0); a Reactor (80 away, gain 0.871, pan +0.114) and a Fabricator (100 away, gain 0.806, pan -0.114) built with `debug.spawn` start theirs; with three Reactors in range only the nearest plays and the other two are silent; killing it stops its hum and the nearest of the rest takes the voice; the camera 1,100 units away pauses every hum (gain 0) and bringing it back resumes them.

## Hacking, Firewall and mode sounds (2026-10-27)

The 2050 game now sounds a hack from both ends, a Firewall going up and the local player's mode choice. All of it is for the 2050 skin catalogue only; Zero Hour's catalogue is unchanged (`zhSounds.test.ts`, `realCatalog.test.ts`, and a test that a catalogue without the `skin` marker resolves none of it).

**Cues** (exact table and pacing: `docs/audio-handoff.md` "How a sound reaches the 2050 game"). `hackIncoming` gives the target `HackIncoming` and `Eva<Side>_Hacked<Category>` (else `Eva<Side>_HackIncoming`), and the hacker `HackLaunch` and `Eva<Side>_HackLaunched`; `hackEnded` (the core lane's next event, read by shape) gives the target `HackRestored` and `Eva<Side>_SystemsRestored`; a Firewall `upgradeCompleted` adds `Firewall` and says `Eva<Side>_FirewallOnline` instead of the generic upgrade line; the local player's own mode plays `ModePickDefensive` or `ModePickAggressive` once at the start of a new match. A bystander hears nothing, no cue names the other player or any mode but the local one, and the tick-0 mode grant can never earn an "upgrade complete".

**Announcer priority.** A hack warning is priority 8 in the EVA queue, above "base under attack" (7), and waits up to 8 s for a line in progress. EVA gaps are per line name, so an unrelated recent line never suppresses it. Launch confirmation is the lowest (2).

**Sounds.** The Null Directive pilot recipes `hack_launch`, `hack_incoming`, `firewall` and `mode_pick` moved into `tools/audio/sfx.py` as `SPECIALS` (faction-neutral; `null_pilot.py` keeps its audition entry points as thin calls, still the same sounds at take 1). solar.io had not rated the pilot auditions when they were promoted, so they are as auditioned; the pilot's second Firewall take (the "blocked" clang) stays pilot-only. `hack_restored` is new (three soft bell pings up a major triad over a settling thunk). Each has three takes. All six events are heard by the player alone (`type [ui, player]`, limit 1, no range), priority high except the mode picks. Measured (centroid, share of energy above 3 kHz, length):

| Event | Takes | Centroid | Above 3 kHz | Length |
|---|---|---|---|---|
| `HackLaunch` | 3 | 1,012 to 1,374 Hz | 5.7 to 8.4 % | 1.03 s |
| `HackIncoming` | 3 | 994 to 1,075 Hz | 3.8 to 4.8 % | 1.19 s |
| `HackRestored` | 3 | 700 to 781 Hz | 0.1 % | 0.76 s |
| `Firewall` | 3 | 664 to 741 Hz | 1.1 % | 1.02 s |
| `ModePickDefensive` | 3 | 261 to 383 Hz | 0.3 to 2.9 % | 0.38 s |
| `ModePickAggressive` | 3 | 370 to 426 Hz | 0.3 to 0.4 % | 0.38 s |

**Lines.** Thirty new announcer lines, one per event per side, in each faction's tone, through `lines.py` (no close match to a Zero Hour line), recorded with the existing Qwen3-TTS design and clone pipeline and checked by whisper. All 30 matched their script at 1.000 (the mean and the minimum). Two lines were rewritten and retaken during the run: Kiln `HackedPower` ("power house" is heard as "powerhouse", so the script says it that way) and Fray `HackedDefences` (every take sat 5 Hz under the pitch band; reworded "Our guns just went dead."). Takes needed: Argent 13 (the HackLaunched line took 4), Kiln 10, Fray 11.

| Event | Argent | Kiln | Fray |
|---|---|---|---|
| `HackedPower` | Intrusion on the power grid. Output is degraded. | Saboteurs in the powerhouse. The furnaces go dark. | Someone yanked our plug. Power's gone! |
| `HackedSupply` | Supply uplink compromised. Collection is offline. | Our supply lines are seized. The haulers stand idle. | They hijacked the supply run. Our scrap's going nowhere. |
| `HackedProduction` | Fabrication lines hijacked. Output halted. | The assembly lines are locked. Production has stopped. | The workshop's locked up. Nothing's getting built. |
| `HackedDefences` | Defence mesh breached. Emplacements are unresponsive. | The guns have been silenced by treachery. | Our guns just went dead. Somebody hacked them. |
| `HackedRadar` | Sensor frame spoofed. Radar is dark. | Our watch is blinded. The scanners are dead. | Somebody threw a blanket over the radar. |
| `HackedCash` | Treasury intrusion. Credits are draining. | The treasury is being robbed. Stop the leak! | They're picking our pockets. The cash is leaking! |
| `HackIncoming` | Hostile uplink detected. Systems under attack. | Enemy sabotage in our systems. Hold the works! | We're being hacked! Somebody do something clever. |
| `HackLaunched` | Intrusion launched. Stand by for effect. | Our saboteurs strike the enemy works. | Sent them a nasty surprise. Let's see how they like it. |
| `SystemsRestored` | Countermeasures complete. Systems restored. | The works are ours again. Resume the shift. | Back online. Told you the duct tape would hold. |
| `FirewallOnline` | Firewall online. Intrusion resistance raised. | The safeguards are raised. The works are sealed. | New lock on the door. Good luck getting in now. |

**Null Directive** gets the three stings and no line: `EvaNullDirective_*` waits for solar.io's voice pick (and its brown-out tier lines for the core lane's `brownoutTierChanged`). The new cues have no generated stand-in, so its side is silent where the line would be.

**Pack.** 36 new events (6 sounds, 30 dialog lines) and 10 new `eva` tables (`Hacked*`, `HackIncoming`, `HackLaunched`, `SystemsRestored`, `FirewallOnline`); 18 `eva` tables in all. A full rebuild also re-slotted 69 existing `<Unit>Hit` files and made `CipherHit` and `WireHit`, because main's ruleset has grown since the pack's hits were built (`docs/audio-handoff.md` open item 11); all 69 files were restored to what is committed and the two new hit events held back, so no existing event's sound changed (every `events.json` entry that existed is byte-identical), and `CREDITS.md` gained only `Firewall` and the two `ModePick` events on the Kenney line.

**Tests.** `HackSounds` in `test_audio.py`; `packages/client/tests/audio/hacking.test.ts`; `apps/game/tests/hackSounds.test.ts` (the player, with a fake context, in the real pack); a hack block in `skinAudioPack.test.ts`. Each mechanism was broken, a named test failed, and it was restored (22 mutations, all killed; one first survived and its test was tightened): cue branch swapped, Firewall sting removed, `hackEnded` ignored or also sent to the hacker, no generic fallback, lookup not skin-only, Firewall line ignored, mode always defensive, hack warning priority lowered, its wait cut to 5 s, stand-ins allowed, Mesh Firewall id dropped, mode grant announcing "upgrade complete", mode cue taking any string, klaxon tones swapped, launch falling instead of rising, restored chime flat, aggressive mode falling, warning heard in the world, a line missing from the pack list, a line count changed, a recipe dropped from `sfx.json`.

**Live check** (VM browser, QA dev server on 7133, `?game=2050&mapseed=7&mapsize=S&side=<side>&opponent=<side>`, context suspended, so what is checked is that each cue resolves to a pack file, read from `window.__game.app.audio.log`):
- A real hack: five Ciphers entered the Command Hub, `Science_MeshHack` bought, the sim fast-forwarded to tick 5,500 (`freezeAt`) and `specialPower` `Power_MeshHack` issued with `targetPlayer 2`. The hacker's log: `hack.launch pack:u2050-audio/audio/sfx/HackLaunch_2.ogg`, `eva.hackLaunched pack:u2050-audio/audio/voice/EvaArgent_HackLaunched_1.ogg` (and the existing generic `power.initiate stand-in`, which every power without an event gets).
- The target side needs the opponent's copy of `hackIncoming`, which an AI game does not give the human, so the real `App.playCues` path was fed `hackIncoming`, `hackEnded` and `upgradeCompleted` events. Argent, all six categories: `hack.incoming .../HackIncoming_<n>.ogg` then `eva.hackIncoming .../EvaArgent_Hacked<Category>_1.ogg` for Power, Supply, Production, Defences, Radar and Cash; the hacker pair; the bystander (`by` and `target` both another player) logged nothing; `hackEnded` gave `hack.restored .../HackRestored_3.ogg` and `EvaArgent_SystemsRestored_1.ogg`; `Upgrade_MeshFirewallI` gave `hack.firewall .../Firewall_2.ogg` and `eva.upgradeComplete .../EvaArgent_FirewallOnline_1.ogg`; the mode grant logged nothing; `ui.modePick .../ModePickAggressive_2.ogg`. Kiln, Fray: the same pairs with their own lines, and an ordinary upgrade still plays `EvaKiln_UpgradeComplete_1.ogg`. Null Directive: the stings only (`hack.incoming`, `hack.launch`, `hack.restored`, `hack.firewall`, `ui.modePick`), no `eva.hack*` line and no stand-in.
- One finding from the first Kiln run: the launch confirmation had waited 3 s for a busy announcer and was dropped, so its wait was raised to 5 s (the stock lines' value).

**Not done.** The mode pick is wired to the setup slot's hero mode, which the core lane's P5 adds to `SkirmishSlotSetup` (`App` reads `mode` off the local slot for a new match); until a slot carries one no cue plays, and it is untested end to end. `hackEnded` in the live game (the sim does not emit it yet). The `EvaNullDirective_*` lines.

## Stable hit and select slots, Cipher and Wire hits, no stand-in on a hack launch (2026-10-27)

**Why.** A hit's recording (and its variation) is chosen by its slot, which used to be the object's place in the ruleset. `Cipher` and `Wire` were added in the middle, and a full rebuild re-slotted 69 existing hits. The slots are now the committed table `docs/skins/2050/sfx-slots.json` (how it works: `docs/audio-handoff.md`, "Slots").

**Seeded from the pack, nothing moved.** The table was seeded with the slots the committed pack had been built with. Checked: a render from the table is byte-identical (`diff -r` of the `sfx` WAV directories) to a render of the same code with `Cipher` and `Wire` taken out of the ruleset, apart from the two new directories and `manifest.json`; and the pack built from it, compared with `HEAD` by decoded PCM (ffmpeg `s16le`, MD5 per file), has 1,886 common files of which 9 differ. Those 9 are the known `CacheHit`, `DecoyCacheHit` and `FlakNestHit` (three takes each): the committed pack had them from an earlier recipe, and a render at their own slot (structure 12, 21 and 28) never matched it (the best slot of the old takes was 22 and 78 at a waveform correlation of 0.99, so the earlier render was a different recipe, not a different slot). They now come from a fresh render, so the pack and `sfx.py` agree; those three events are the only existing events whose audio changed. Every other existing hit, select, weapon, death, voice, music and ambience file is the same decoded sound as before. A rebuild now needs no restore step.

**New sounds.** Every object of the ruleset that can be struck or selected already had a hit or select event in a fresh render; what was missing was in the pack: `CipherHit` and `WireHit` (both `infantry`, slots 22 and 23, three takes each). Nothing else on main lacks one except what is left out on purpose: the 18 `prop.*` scenery objects (open item 7), `DropPadDrone`, markers, projectiles, mines and fields. `Cipher` and `Wire` are unarmed hackers (no weapon set), so they need no weapon event, and no new Null Directive unit has appeared since the seven with deaths (`Mite`, `Assembler`, `Tote`, `Herald`, `Stalker`, `Ripper`, `Packet`).

| Take set (mean of 3) | Length | RMS | Peak | Centroid |
|---|---|---|---|---|
| `CipherHit` | 0.48 s | -16.1 dBFS | -1.0 | 148 Hz |
| `WireHit` | 0.38 s | -17.2 dBFS | -1.0 | 593 Hz |
| for comparison: `HitInfantry` | 0.47 s | -16.3 | -1.0 | 257 Hz |
| `WardenHit`, `RabbleHit`, `SplicerHit`, `WraithHit` | 0.37 to 0.42 s | -16.6 to -17.1 | -1.0 | 290 to 625 Hz |

Each is the infantry hit recipe at its own slot, so its level matches the other soldiers' (within 1.1 dB of `HitInfantry`). Closest existing take-1 by waveform correlation: `CipherHit` to `TinkerHit` 0.61, `WireHit` to `KestrelHit` 0.30 (they draw on the same ten recordings as every infantry hit, as designed, with their own pitch and thump).

**Hack launch: one sound, not two.** When a hack is launched the sim emits `specialPowerFired` (the generic `power.initiate` cue) and `hackIncoming` (the hacker's `hack.launch` cue). The pack has no event for the hack powers, so `power.initiate` fell to the generated stand-in tone beside `HackLaunch`. `AudioPlayer.resolve` now gives `power.initiate` of a hack power (`isHackPower`: `Power_Hack`, `Power_MeshHack`, `Power_StreetHack`, `Power_WireHack`) no stand-in. Chosen rule: any other power with no event keeps today's stand-in (the code has no better rule: the stand-in is the established behaviour for unvoiced powers and the Zero Hour game turns stand-ins off wholesale); a hack power that someone gives an event of its own would still play it.

**Tests.** `HitSlots` in `test_audio.py` (insertion at four places in the real ruleset moves no committed slot; the table matches the ruleset; slots are pinned; retire, return, class change, select slots; the build renders from the table, not from the order; the pack has an event for every listed object), `which powers are hacks` in `hacking.test.ts`, one test in `hackSounds.test.ts`.

**Mutation checks.** Break, watch a named test fail, restore from a copy: retired slots forgotten (`test_a_removed_object_retires_its_slot...`); positional slots again (six tests, among them `test_an_object_added_anywhere_in_the_ruleset_changes_no_existing_slot`); `build` ignoring the hit table or the select table (`test_the_build_renders_each_hit_and_select_from_its_table_slot_not_its_place_in_the_ruleset`); the table without `WireHit` (`test_the_committed_table_is_current_with_the_ruleset`); two slots swapped in the table (`test_the_slots_the_pack_was_built_with_are_pinned`); `player.ts` without the hack-power rule and `isHackPower` with its anchor removed (`launching a hack plays HackLaunch alone...`, `the four hack powers are...`).

**Live check** (VM browser, QA dev server on 7134, `?game=2050&rules=fixture`, `audio.log` after `play`; context suspended, so what is checked is the file each cue resolves to): a blow on `u2050.Cipher` logged `hit pack:u2050-audio/audio/sfx/CipherHit_3.ogg`, on `u2050.Wire` `hit pack:u2050-audio/audio/sfx/WireHit_1.ogg`; a Wire hack launch (`power.initiate` of `u2050.Power_WireHack` with `hack.launch`) logged only `hack.launch pack:u2050-audio/audio/sfx/HackLaunch_2.ogg`; `power.initiate` of `u2050.Power_SneakAttack` still logged `power.initiate stand-in`. No console errors.

## Null Directive round 2 and the Blackout (2026-11-03, WP8b of docs/plans/null-directive-completion.md)

**What was added.** 64 spoken lines in treatment C (`null_vocoder`): 13 each for the Spindle, Phalanx, Auger and Mandate (4 select, 4 move, 4 attack, 1 create, `null_unit` cast), and the Blackout's `Eva<Side>_BlackoutIncoming` / `_BlackoutLaunched` / `_BlackoutRestored` for all four announcers (Argent, Kiln and Fray in their own registers; Null Directive "External pulse inbound. Grid collapse imminent." / "Pulse released. Hostile grid collapsing." / "Grid energised. Systems resuming."). All pass `lines.py` (the dry run of `voices.py` checks them against the Zero Hour reference before it speaks). Whisper heard 60 of 64 takes verbatim; the other four differ in spelling only ("Range finder" heard as one word, "energised", "neighbours" and "Tunnelling" heard in American spelling).

**Weapons and deaths** (one recipe each, appended to the end of `sfx.json` `units`, so no older weapon slot or pool moved): `null_sniper` (Spindle), `null_hammer` (Phalanx), `null_drill` (Auger), `null_mandate` (Mandate; one event for its gun and its rockets, since the catalogue looks up `<Unit>Weapon` for either). Deaths: `machine` pool for the three infantry-sized, `machineHeavy` for the Mandate. Hits and the Blackout structure's select take the next free slots (`sfx-slots.json`: `MandateHit` 19 and so on, nothing existing moved).

**Stings** (`BlackoutLaunch`, `BlackoutIncoming`, `BlackoutRestored`, faction-neutral, specials in `sfx.json`): launch is a capacitor bank charging under the swelling mains hum and then an arc discharge with a sub thump; incoming is three falling low square pulses and then the hum sagging while relays drop out later and later; restored is relays closing faster and faster, the hum rising and two soft rising tones. They use the grid's own sounds so they cannot be taken for the hacks' klaxon, data blips or bell triad.

**Measured** (mean over 3 takes; centroid / share of energy above 3 kHz / length): SpindleWeapon 1,621 Hz / 0.10 / 1.30 s; PhalanxWeapon 185 Hz / 0.00 / 0.85 s; AugerWeapon 949 Hz / 0.12 / 1.08 s; MandateWeapon 512 Hz / 0.04 / 2.20 s; BlackoutLaunch 1,144 Hz / 0.10 / 1.85 s; BlackoutIncoming 388 Hz / 0.02 / 2.28 s (HackIncoming 1,033 Hz); BlackoutRestored 440 Hz / 0.04 / 1.64 s. Take-to-take correlation of the weapons 0.13 to 0.75 (the Spindle's, 0.75, is the same long ring each time). Not measured by CLAP: the library catalogue was not rebuilt.

**Not done / for solar.io's ear.** The Phalanx is very low (centroid 185 Hz): it may sit under battle noise. The Blackout stings are unrated by ear. Mandate's rocket follows its gun by 0.55 s inside one take; if the two should be heard apart, give the rockets their own event (`Weapon_MandateRockets` in `specials`).

## Lumen ground beam (2026-11-08)

The Lumen gained `u2050.Weapon_LumenBeam` (938e3c53: a ground laser, 5 damage per 0.4 s, range 150). The engine looks a shot up by the weapon id's own event first, so it was falling back to `LumenWeapon` (the anti-air twin-laser zaps). It now has its own special, `Weapon_LumenBeam` (`ground_beam` in `sfx.py`, `sfx.json` `specials`): a 0.4 s burning pulse, a falling 820 to 480 Hz buzz at 58 Hz amplitude wobble over a hot crackle and a low thump, with the front of one of the `beam` recordings (Lentikula CC0, Helton Yan CC BY) on top. Three takes. It fires every 0.4 s, so `pack.py` gives it volume 55, limit 2, low priority, max range 450 (as the Conductor). Not rated by ear. Every older event decodes to the same PCM as before except the nine Stalker, Ripper and Packet hits already listed in the handoff, which were restored from git.

## Damaged structure hums (2026-11-08)

Core, Reactor and Fabricator gained a second loop each, `CoreAmbientDamaged`, `ReactorAmbientDamaged`, `FabricatorAmbientDamaged` (handoff item "a different hum for a damaged structure"). Same length and settings as the plain hum (limit 1, lowest priority, range 40 to 350, volume 35), 3 new events in the pack (830 now), 3 new files.

- **Sound.** The plain hum, failing: its pitch sags 4 percent and wobbles twice a loop, it is driven into tanh saturation so it buzzes, a rough noise bed rides under it, it drops out for 60 to 160 ms about once every 1.1 s (sputter) and crackles (about 26 clicks a second, 1.5 to 9 kHz). Built from the plain recipe in `sfx.py` `strain()`, so each damaged hum is recognisably its own structure's. Measured, not heard: the sputter takes a 100 ms window under 35 percent of the median one, and the Core and Reactor carry more than 1.3 times the plain hum's share of 3 to 9 kHz energy. The Fabricator's plain hum already stamps bright clicks, so its crackle does not stand out in that measure; it relies on the dropouts and the sag. solar.io's ear is the real test; review takes in `~/.buzz/TRIPS/tc-review/audio-hums-20261108/`.
- **When.** The sim's `reallyDamaged` body state: health at or under 35 percent of maximum (`unitReallyDamagedThreshold` 0.35 in `gameData.json`). The `damaged` state (under 70 percent) is deliberately not enough, so a scratched base does not sound broken. Back above 35 percent (repair, or a healing effect) it returns to the plain hum, with no hysteresis: the sim's state flips once at the threshold.
- **Switch.** The 250 ms sweep notices; the player fades the old loop out over 150 ms and the new one in over 50 ms, so the change is a short crossfade and takes at most a quarter of a second to notice. A structure first seen hurt (load, enemy in sight) starts with the damaged hum.
- **Upgraded: none.** Reactor and Fabricator have no upgrade in the u2050 ruleset; the Core's are player-wide research and the snapshot does not carry them, so there is no upgraded hum. See the handoff.
- **Licences.** Nothing new: the damaged loops are processed copies of the existing recipes, so the Kenney CC0 recording under the Fabricator is the only outside material (CREDITS.md lists `FabricatorAmbientDamaged` next to it).
- **Older events unchanged.** The pack was rebuilt, every re-encoded file of an event that already existed was restored from HEAD, and the pack diff is the three events, three files, `events.json` and `CREDITS.md`. The slot table was rewritten byte for byte.

## Nomad jet pack (2026-11-08)

`Ability_NomadJetPackLaunch` and `Ability_NomadJetPackLand` (plan `docs/plans/NOMAD_JETPACK_2026-11-08.md`, power `u2050.Ability_NomadJetPack`). Three takes each, in the world like a shot (`WEAPON_SOUND`, volume 85).

- **What the engine raises today.** The launch is the existing `specialPowerFired`, which makes `power.initiate` with the power id `u2050.Ability_NomadJetPack`. Before this change that looked up `Ability_NomadJetPack`, which is not an event name the plan or the pack used, so the launch would have played the generic stand-in tone. `realCatalog.ts` now asks a skin catalogue for `<id>Launch` first and the plain `<id>` second, so every older power is unchanged and the jet pack finds `Ability_NomadJetPackLaunch`.
- **What it does not raise.** The sim emits no event at touchdown: the jet-pack component only clears `jetAfterburner` and `jetExhaust` on the object (`packages/sim/src/jetPack/index.ts`), and nothing in `cues.ts` reads that. So `Ability_NomadJetPackLand` is in the pack and the catalogue answers `find('power.land', 'u2050.Ability_NomadJetPack')` with it, but no cue named `power.land` is raised yet, and the landing is silent in play. Raising it needs a sim event at touchdown or a client rule on the `jetAfterburner` condition clearing at the end of the descent; that is not audio work and was not added. `power.land` has no stand-in (`NO_STAND_IN`).
- **Launch** (`jetpack_launch` in `sfx.py`): three coughs of an igniter, a low whump as it catches, then a ragged buzz-and-noise roar (eight partials, a 21 Hz flutter, gliding 70 to 185 Hz) that swells for 0.9 s as he gains speed and then thins away, over Kenney's large space engine pitched up. About 2.0 s.
- **Land** (`jetpack_land`): the roar falling 190 to 80 Hz as the thrust brakes, one hard kick of the retro burn at 0.7 s, the engine cut at 1.2 s, then a sine thump (95 to 30 Hz), Kenney's heavy punch and a plate slap for the boots, and a puff of dust. About 1.7 s.
- **Not the rocket or jet weapons.** Neither uses the `thrusterFire_*` recordings those use; the centroids are about 2.0 kHz (launch) and 2.2 kHz (land) against 3.9 to 5.2 kHz for the Lancer, Breaker and Flint weapons, and `NomadJetPackSounds` in `test_audio.py` pins them under 0.7 of the rocket recipe's.
- **Licences.** Kenney sci-fi and impact sounds (CC0), already credited; `CREDITS.md` gains the two event names on that line. No Sonniss, no generated voices.
- **Older events unchanged.** The pack was rebuilt and every re-encoded `.ogg` of an existing event was restored from HEAD (944 decoded identical; nine `PacketHit`, `RipperHit` and `StalkerHit` files differed from the on-disk takes and were restored too). The pack diff is the six new files, `events.json` and `CREDITS.md`.
- **Test.** `skinAudioPack.test.ts` resolves both through `catalogFromAudio`'s `power.initiate` and `power.land`, and fails on the pack at HEAD.

## Step 3: flight, impact, field, point-defence and jamming sounds (2026-11-11)

For `docs/plans/2050-projectiles.md` step 3 (tasks S, G, F and D). The sounds are in the pack and the engine lookups are proven by `packages/client/tests/audio/munitionSounds.test.ts` with synthetic events. Nothing in this set is audible in a live 2050 game yet: the 2050 toolchain still writes `projectile: null` for every weapon, so no 2050 weapon flies, and the fields, the Static and the munition stings wait on the sim events listed under "Waiting on" below.

- **Built (19 sounds, 3 takes each).** Flight loops `GuidedMissileAmbient`, `UnguidedRocketAmbient`, `BallisticMissileAmbient`, `ArtilleryShellAmbient`, `FlatShellAmbient`; impacts `DetonationMissile`, `DetonationShell`, `DetonationBallistic`; field loops `FireFieldAmbient`, `FireFieldSmallAmbient`, `HeatZoneAmbient`, `CorrosivePoolAmbient`, `CorrosivePoolSmallAmbient`, `FireWallSegmentAmbient`; the Static's field loop `StaticAmbient`; point defence `Weapon_VigilPointDefense` and `Weapon_LumenPointDefense`; stings `MunitionShotDown` and `MunitionJammed`. One-shots are rendered with the build's own seeds, so take 1 is the shipped file. Loops take seeds 1 to 3 on the audition page; the pack ships seed 1.
- **Recipes.** `tools/audio/sfx.py`: `STEP3_LOOPS` (each loop a whole number of periods, so `loopify` closes it) and the one-shots `detonation_*`, `point_defense_*`, `shot_down`, `jammed`. Event parameters are in `tools/audio/pack.py` (`LOOP_OVERRIDES`, `SPECIAL_OVERRIDES`) and the `AMBIENT` table in `sfx.py`.
- **Fire-event decision.** A flying weapon keeps its whole `<Unit>Weapon` take at fire time, and its flight loop sounds on top. Trim the fire take once S produces real flights and solar.io has heard them together.
- **Impacts.** `weaponDetonated` names the weapon, not the projectile. `packages/client/src/audio/munitions.ts` (`IMPACT`) maps the weapon id to its kind (missile, shell or ballistic) until the sim puts the kind on the event.
- **Moving loops.** A loop whose object moves more than `MOVE_EPSILON` (4) is moved in the `LoopBank` (`loop.move`), so a projectile's hum and the Static's field follow their object. Before this a loop sat at its start point.
- **Zero Hour.** The new cues are skin-only (the install catalogue returns null) and are in `NO_STAND_IN`, so no synthesised stand-in plays for them.
- **Pack.** 24 events removed: the Hit and Select events of 18 retired objects (`AdvancedFusionFurnace`, `AssaultBison`, `Bastion`, `Bulwark`, `CitadelBlockhouse`, `Glare`, `HeavyTripwire`, `Kestrel`, `Lightwall`, `Lookout`, `Nova`, `PulseBattery`, `Rotor`, `ScoutDrone`, `VenomPartisan`, `VenomTick`, `VenomWarren`, `Warferry`). None of the 18 is in `content/packs/u2050-rules/rules/objects.json`, and `sfx-slots.json` retires their slots. Four events are added beyond step 3, for objects that had no sound: `AuditHit`, `SensorDroneHit`, `VetoHit`, `VetoSelect`. Nine takes of `PacketHit`, `RipperHit` and `StalkerHit` keep their HEAD bytes (the handoff's footprint-pitch takes).
- **Loop seams.** Measured as the wrap step over the take's 99th-percentile sample step, the rule `test_audio.py` holds every loop to (under 6). The worst take is `StaticAmbient` take 3 at 3.32.
- **CLAP is a label, not a verdict.** `laion/larger_clap_general` scores each take against the library's own prompt list, which has no missile, flight or field prompts. Scores run 0.10 to 0.41 and several top labels are wrong (the flat shell reads as a click, the jam sting as a select). Add prompts for these sounds before using CLAP to judge them.
- **Audition.** `tools/audio/audition.py` writes the page (index.html, the ogg and wav of each take, measurements.json) to a scratch folder outside the repo.

Measurements (from `measurements.json`; ranges across the three takes):

| Sound | s | centroid Hz (takes) | energy >3 kHz % (takes) | seam (max of 3) | CLAP top label (per take) |
|---|---|---|---|---|---|
| `GuidedMissileAmbient` | 1.6 | 2154-2169 | 27.4-27.8 | 0.16 | comms/static / comms/static / comms/static |
| `UnguidedRocketAmbient` | 1.4 | 898-907 | 8.3-8.7 | 0.74 | comms/static / comms/static / comms/static |
| `BallisticMissileAmbient` | 2.0 | 151-157 | 0.1-0.1 | 1.07 | ambience/machinery / ambience/machinery / ambience/machinery |
| `ArtilleryShellAmbient` | 2.4 | 2451-2458 | 16.1-16.3 | 0.93 | weapon-flame/spray / weapon-flame/spray / comms/static |
| `FlatShellAmbient` | 1.0 | 3753-3777 | 64.6-66.0 | 1.11 | ui/click / weapon-flame/spray / ui/click |
| `DetonationMissile` | 1.137 | 123-140 | 0.3-0.4 | - | weapon-energy/railgun / weapon-energy/railgun / weapon-energy/railgun |
| `DetonationShell` | 0.641 | 327-541 | 4.3-7.9 | - | ui/click / weapon-energy/railgun / weapon-ballistic/machine-gun |
| `DetonationBallistic` | 2.337 | 106-111 | 0.6-0.7 | - | weapon-energy/railgun / weapon-energy/plasma / weapon-energy/plasma |
| `FireFieldAmbient` | 2.0 | 1592-1639 | 13.0-13.9 | 0.29 | comms/static / comms/static / comms/static |
| `FireFieldSmallAmbient` | 2.0 | 2539-2619 | 30.1-31.5 | 0.35 | comms/static / comms/static / comms/static |
| `HeatZoneAmbient` | 3.0 | 199-200 | 1.1-1.1 | 0.67 | comms/static / ambience/machinery / weapon-energy/beam |
| `CorrosivePoolAmbient` | 2.4 | 501-530 | 2.8-3.3 | 0.27 | ui/click / ui/click / ui/click |
| `CorrosivePoolSmallAmbient` | 1.6 | 773-971 | 4.9-8.7 | 0.48 | base/select / ui/click / base/select |
| `FireWallSegmentAmbient` | 2.0 | 1637-1677 | 12.0-12.6 | 0.25 | comms/static / comms/static / comms/static |
| `Weapon_VigilPointDefense` | 0.2 | 1020-1249 | 0.1-0.1 | - | base/select / base/select / base/select |
| `Weapon_LumenPointDefense` | 0.12 | 2085-2320 | 3.9-10.5 | - | ui/click / ui/click / ui/click |
| `MunitionShotDown` | 0.42 | 4656-4720 | 67.6-70.1 | - | ui/click / ui/click / ui/click |
| `MunitionJammed` | 0.6 | 884-986 | 3.3-4.0 | - | base/select / base/select / base/select |
| `StaticAmbient` | 1.0 | 149-150 | 0.0-0.1 | 3.32 | ui/confirm / ui/confirm / base/select |

Waiting on (the sim event each sound needs):

- **Flights (S).** Projectile objects in the frame with their template, so the loop starts and `loop.move` follows them. `projectileLaunched {projectile, source, weapon}` already exists (`packages/sim/src/contracts.ts`). The 2050 toolchain must set a projectile first (`tools/content/build-rules.ts` `weaponRow`).
- **Impacts (S).** `weaponDetonated {weapon, source, pos, veteran}` exists and fires only where a projectile detonates, so it needs the projectiles first. Add the projectile's kind (or template) to the event.
- **Fire fields (G) and the fire wall (F).** Field objects in the frame named `FireField`, `FireFieldSmall`, `HeatZone`, `CorrosivePool`, `CorrosivePoolSmall`, `FireWallSegment`.
- **Static field (D).** The `u2050.Static` object in the frame. Its loop starts on the object and stops when it dies.
- **Vigil and Lumen shots (D).** Ordinary `weaponFired` for `u2050.Weapon_VigilPointDefense` and `u2050.Weapon_LumenPointDefense`. Nothing to add once D runs them.
- **Shot down (D).** `projectileIntercepted {tick, projectile, by, pos}`, emitted on the point-defence kill (`packages/sim/src/combat/pointDefense.ts`) and added to the `SimEvent` union. The client reads it by shape until then (`munitions.ts`, `asMunitionEvent`).
- **Jammed (D).** `projectileJammed {tick, projectile, by, pos}`, emitted on the kill of a subdued projectile (`packages/sim/src/combat/body.ts`, around line 337) and added to the union.
