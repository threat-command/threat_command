"""The audio library catalogue (`content/audio-library/catalog.json`, `gen.audio-library/1`) the viewer's Audio Library page reviews.

Run (needs the ML venv: numpy, librosa, torch, transformers):
    $GEN_ASSETS_ROOT/threat-command-audio/.venv-mlx/bin/python tools/audio/library.py [--out content/audio-library/catalog.json] [--no-clap]

It walks the open-licence sources under the asset library root ($GEN_ASSETS_ROOT, nothing of it in git), and for every file:
- measures it (length, peak, loudness, noise floor, clipping, silence at the ends, a cut-off tail, bandwidth) and draws a 64-bin waveform;
- sorts it into a category and subcategory: our own sounds by what made them (a weapon recipe, a voice line), the rest by CLAP
  (laion/larger_clap_general, an audio-text model: it scores the sound against a sentence per subcategory) weighted by the hints in
  its file name, folder and the pack's own description;
- rates it 1-5 from the measurements (Claude cannot listen: the reason says what was measured) and lists its nearest sounds by CLAP embedding.
solar.io's own ratings, favourites and category changes are kept apart, in the page's review file (docs/tools/audio-library.md).
"""
from __future__ import annotations

import argparse, csv, datetime, json, math, os, re, sys

import numpy as np

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '../..'))
LIBRARY = os.path.expanduser(os.environ.get('GEN_AUDIO_LIBRARY', os.environ.get('GEN_ASSETS_ROOT', '~/threat-command-assets')))
OUT = os.path.join(ROOT, 'content/audio-library/catalog.json')
SCRIPTS = os.path.join(ROOT, 'docs/skins/2050/voice')
AUDIO_EXT = ('.wav', '.ogg', '.mp3', '.flac', '.m4a', '.opus')
SR = 48000
CLAP_MODEL = 'laion/larger_clap_general'

# ── taxonomy ────────────────────────────────────────────────────────────────
# (category id, label, kind, [(subcategory id, label, CLAP sentence)])
TAXONOMY: list[tuple[str, str, str, list[tuple[str, str, str]]]] = [
    ('voice-unit', 'Voices · Units', 'voice', [
        ('select', 'Select', ''), ('move', 'Move', ''), ('attack', 'Attack', ''), ('create', 'Created', ''), ('die', 'Death', '')]),
    ('voice-announcer', 'Voices · Announcer', 'voice', [
        ('base-under-attack', 'Base under attack', ''), ('building-complete', 'Building complete', ''), ('unit-under-attack', 'Unit under attack', ''),
        ('low-power', 'Low power', ''), ('upgrade-complete', 'Upgrade complete', ''), ('victory', 'Victory', ''), ('defeat', 'Defeat', ''),
        ('insufficient-funds', 'Insufficient funds', '')]),
    ('voice-synth', 'Voices · Machine units', 'voice', [
        ('select', 'Select', ''), ('move', 'Move', ''), ('attack', 'Attack', ''), ('create', 'Created', ''), ('die', 'Death', '')]),
    ('voice-other', 'Voices · Other', 'voice', [
        ('radio', 'Radio voice', 'a soldier speaking over a military radio'),
        ('computer', 'Computer voice', 'a robotic computer voice announcing a message'),
        ('shout', 'Shouts and efforts', 'a man shouting or grunting')]),
    ('weapon-ballistic', 'Weapons · Guns', 'sfx', [
        ('pistol', 'Pistol', 'a single pistol gunshot'),
        ('rifle', 'Rifle', 'a single rifle gunshot'),
        ('machine-gun', 'Machine gun', 'a machine gun firing a burst of bullets'),
        ('minigun', 'Minigun / rotary', 'a rotary minigun spinning and firing very fast'),
        ('shotgun', 'Shotgun', 'a shotgun blast'),
        ('sniper', 'Sniper', 'a loud sniper rifle shot echoing'),
        ('suppressed', 'Suppressed', 'a quiet silenced gunshot'),
        ('cannon', 'Tank cannon', 'a tank cannon firing a heavy shell'),
        ('autocannon', 'Autocannon', 'an autocannon firing rapid heavy rounds'),
        ('artillery', 'Artillery', 'artillery howitzer firing in the distance'),
        ('flak', 'Flak / anti-air', 'anti-aircraft flak guns firing into the sky')]),
    ('weapon-explosive', 'Weapons · Rockets & explosives', 'sfx', [
        ('rocket', 'Rocket', 'a rocket launching with a whoosh'),
        ('missile', 'Missile', 'a guided missile launching and flying away'),
        ('salvo', 'Rocket salvo', 'a salvo of many rockets launching'),
        ('grenade', 'Grenade launcher', 'a grenade launcher thump'),
        ('mortar', 'Mortar', 'a mortar shell being fired'),
        ('bomb', 'Bomb drop', 'a bomb falling with a whistle')]),
    ('weapon-energy', 'Weapons · Energy', 'sfx', [
        ('laser', 'Laser', 'a sci-fi laser gun shot'),
        ('beam', 'Beam', 'a continuous sci-fi energy beam humming'),
        ('plasma', 'Plasma', 'a sci-fi plasma cannon blast'),
        ('railgun', 'Railgun / coilgun', 'an electromagnetic railgun firing with a sharp crack'),
        ('electric', 'Electric / EMP', 'an electric zap and crackle'),
        ('microwave', 'Microwave / jammer', 'an electronic jamming buzz')]),
    ('weapon-flame', 'Weapons · Flame & chemical', 'sfx', [
        ('flamethrower', 'Flamethrower', 'a flamethrower spraying fire'),
        ('spray', 'Chemical spray', 'a hissing spray of liquid')]),
    ('weapon-handling', 'Weapons · Handling', 'sfx', [
        ('reload', 'Reload', 'a gun being reloaded with a magazine'),
        ('cock', 'Bolt / cock', 'a gun being cocked'),
        ('casing', 'Shell casings', 'bullet shell casings falling on the ground'),
        ('charge', 'Charge-up', 'a sci-fi weapon charging up'),
        ('empty', 'Empty click', 'the dry click of an empty gun')]),
    ('impact', 'Impacts & hits', 'sfx', [
        ('bullet', 'Bullet hit', 'bullets hitting metal'),
        ('ricochet', 'Ricochet', 'a bullet ricochet whizzing'),
        ('armor', 'Heavy armour hit', 'a heavy shell hitting thick armour with a clang'),
        ('energy', 'Energy hit', 'a sci-fi energy blast hitting a shield'),
        ('debris', 'Debris', 'debris and rubble falling')]),
    ('explosion', 'Explosions', 'sfx', [
        ('small', 'Small', 'a small explosion'),
        ('medium', 'Medium', 'an explosion'),
        ('large', 'Large', 'a huge powerful explosion with a long rumble'),
        ('collapse', 'Building collapse', 'a building collapsing')]),
    ('death', 'Deaths & destruction', 'sfx', [
        ('vehicle', 'Vehicle destroyed', 'a vehicle being destroyed in an explosion'),
        ('infantry', 'Soldier death', 'a soldier screaming as he dies'),
        ('aircraft', 'Aircraft crash', 'an aircraft crashing'),
        ('drone', 'Drone destroyed', 'a small drone breaking apart with electric sparks'),
        ('structure', 'Structure destroyed', 'a building being blown up')]),
    ('vehicle', 'Vehicles · Ground', 'sfx', [
        ('engine-idle', 'Engine idle', 'a heavy diesel engine idling'),
        ('engine-move', 'Engine moving', 'a vehicle engine accelerating'),
        ('treads', 'Treads', 'tank tracks clanking'),
        ('wheels', 'Wheels', 'a truck driving on gravel'),
        ('hover', 'Hover', 'a futuristic hover vehicle humming'),
        ('turret', 'Turret / servo', 'a mechanical turret rotating with a servo whine')]),
    ('mech', 'Mechs & robots', 'sfx', [
        ('footstep', 'Footsteps', 'heavy metal robot footsteps'),
        ('servo', 'Servos', 'robot servo motors whirring'),
        ('power', 'Power up / down', 'a machine powering up'),
        ('malfunction', 'Malfunction', 'a damaged robot sparking and malfunctioning')]),
    ('aircraft', 'Aircraft', 'sfx', [
        ('jet-flyby', 'Jet flyby', 'a fighter jet flying past overhead'),
        ('jet-engine', 'Jet engine', 'a jet engine roaring'),
        ('helicopter', 'Helicopter', 'a helicopter rotor chopping'),
        ('vtol', 'VTOL / hover craft', 'a sci-fi spaceship hovering and flying by'),
        ('drone', 'Drone', 'a small drone buzzing'),
        ('propeller', 'Propeller', 'a propeller airplane flying')]),
    ('infantry', 'Infantry', 'sfx', [
        ('footsteps', 'Footsteps', 'soldiers walking footsteps'),
        ('gear', 'Gear', 'military gear and equipment rattling'),
        ('crowd', 'Crowd', 'a crowd of people')]),
    ('base', 'Base & structures', 'sfx', [
        ('select', 'Structure select', 'a short futuristic interface acknowledgement as a building is selected'),
        ('construction', 'Construction', 'construction machinery building something'),
        ('power', 'Power plant', 'an electrical generator humming'),
        ('door', 'Doors', 'a heavy mechanical door opening'),
        ('alarm', 'Alarm / siren', 'an alarm siren'),
        ('factory', 'Factory', 'an industrial factory machine')]),
    ('ability', 'Abilities & powers', 'sfx', [
        ('shield', 'Shield', 'a sci-fi force field shield activating'),
        ('teleport', 'Teleport / warp', 'a sci-fi teleport whoosh'),
        ('scan', 'Scan / radar', 'a radar sonar ping'),
        ('power-up', 'Power-up', 'a video game power-up sound'),
        ('superweapon', 'Superweapon', 'a massive sci-fi superweapon charging and firing')]),
    ('ui', 'Interface', 'sfx', [
        ('click', 'Click', 'a user interface click'),
        ('confirm', 'Confirm', 'a positive interface confirmation beep'),
        ('error', 'Error / deny', 'an error buzzer'),
        ('beep', 'Beep', 'a short electronic beep'),
        ('terminal', 'Computer', 'a computer terminal processing sounds')]),
    ('comms', 'Radio & comms', 'sfx', [
        ('radio', 'Radio chatter', 'military radio chatter with static'),
        ('static', 'Static', 'radio static noise'),
        ('transmission', 'Transmission beep', 'a radio transmission beep')]),
    ('ambience', 'Ambience & loops', 'sfx', [
        ('battlefield', 'Battlefield', 'a distant battle with gunfire and explosions'),
        ('interior', 'Ship / station', 'the humming interior of a spaceship'),
        ('machinery', 'Machinery loop', 'a steady machine hum loop'),
        ('alien', 'Alien / eerie', 'an eerie alien atmosphere'),
        ('nature', 'Weather & nature', 'wind blowing')]),
    ('music', 'Music', 'sfx', [
        ('battle', 'Battle (MusicGame)', 'driving electronic battle music with heavy drums'),
        ('calm', 'Menu, setup, score', 'calm atmospheric electronic background music'),
        ('loop', 'Short loops and stings', 'a short music loop')]),
    ('other', 'Other', 'sfx', [
        ('misc', 'Misc', 'a sound effect'),
        ('music', 'Music', 'a piece of music')]),
]
CATEGORY_KIND = {c: k for c, _, k, _ in TAXONOMY}
SUBS = {c: [s for s, _, _ in subs] for c, _, _, subs in TAXONOMY}
# what CLAP is asked about: every subcategory that has a sentence
PROMPTS = [(c, s, text) for c, _, _, subs in TAXONOMY for s, _, text in subs if text]

# ── sources ─────────────────────────────────────────────────────────────────
# root is relative to the library root. kind: 'voice' | 'sfx' | 'auto' (decided per file). hint: words added to every file's hint text.
# Only shippable sources (solar.io, 2026-10-23: "if something isn't shippable remove it"): a licence that keeps a file out of the open repo
# (share-alike, non-commercial, no redistribution) keeps it out of the library too.
SOURCES = [
    dict(id='tc-voices', name='Threat Command 2050 voices', root='threat-command-audio/voices-2050', licence='Own (Qwen3-TTS, Apache-2.0)', credit=None,
         url=None, kind='voice', shippable=True, note='Designed and cloned with Qwen3-TTS; every line original (docs/skins/2050/audio.md).'),
    dict(id='tc-sfx', name='Threat Command 2050 weapons and deaths', root='threat-command-audio/sfx-2050', licence='Own (procedural + Kenney CC0 layers)',
         credit=None, url=None, kind='sfx', shippable=True, note='tools/audio/sfx.py recipes.'),
    dict(id='tc-null-voices', name='Null Directive pilot voices (A, B, C)', root='threat-command-audio/null-pilot/voices',
         licence='Own (Qwen3-TTS, Apache-2.0, and tools/audio/machine.py)', credit=None, url=None, kind='voice', shippable=True,
         note='Audition takes of one script in three machine treatments (docs/skins/2050/audio.md, Null Directive pilot).'),
    dict(id='tc-null-sfx', name='Null Directive pilot sounds', root='threat-command-audio/null-pilot/sfx', licence='Own (procedural + CC0 and CC BY layers)',
         credit=None, url=None, kind='sfx', shippable=True, note='Audition takes from tools/audio/null_pilot.py; the recordings under them are credited in the pack CREDITS.'),
    dict(id='kenney-scifi', name='Kenney Sci-fi Sounds', root='sound-library/kenney/files/sci-fi', licence='CC0', credit=None,
         url='https://kenney.nl/assets/sci-fi-sounds', kind='sfx', shippable=True),
    dict(id='kenney-impact', name='Kenney Impact Sounds', root='sound-library/kenney/files/impact', licence='CC0', credit=None,
         url='https://kenney.nl/assets/impact-sounds', kind='sfx', shippable=True),
    dict(id='kenney-interface', name='Kenney Interface Sounds', root='sound-library/kenney/files/interface', licence='CC0', credit=None,
         url='https://kenney.nl/assets/interface-sounds', kind='sfx', shippable=True, hint='interface'),
    dict(id='kenney-ui', name='Kenney UI Audio', root='sound-library/kenney/files/ui-audio', licence='CC0', credit=None,
         url='https://kenney.nl/assets/ui-audio', kind='sfx', shippable=True, hint='interface'),
    # music candidates for MusicMenu / MusicSetup / MusicGame / MusicScore (docs/licensing.md "Music"); none is in the game yet
    dict(id='music-tt-cyberpunk2', name='T&T Free Cyberpunk Pack 2', root='sound-library/music-tt-cyberpunk2/files', licence='CC0',
         credit='Alexander Ehlers (tricksntraps)', url='https://opengameart.org/content/t-t-free-cyberpunk-pack-2', kind='sfx', shippable=True,
         music={'ai_fight': 'battle', 'new_factory': 'battle', 'system_overload': 'battle', 'electric_stream': 'battle', 'jumping_cyborg': 'battle'}),
    dict(id='music-space-battle', name='Space Battle (MintoDog)', root='sound-library/music-space-battle/files', licence='CC0', credit='MintoDog',
         url='https://opengameart.org/content/space-battle', kind='sfx', shippable=True, music={'': 'battle'}),
    dict(id='music-fast-fight', name='Fast fight battle music, looped', root='sound-library/music-fast-fight/files', licence='CC0',
         credit='Ville Nousiainen; loop by XCVG', url='https://opengameart.org/content/fast-fight-battle-music-looped', kind='sfx', shippable=True,
         music={'': 'battle'}),
    dict(id='music-little-robot', name='Victory War & Battle Music Loops (Little Robot Sound Factory)', root='sound-library/music-little-robot/files',
         licence='CC-BY 3.0', credit='Little Robot Sound Factory', url='https://opengameart.org/content/victory-war-battle-music-loops-library',
         kind='sfx', shippable=True, music={'': 'loop'}),
    # second music sourcing pass (2026-10-26, docs/licensing.md "Music"): full-length electronic tracks for the in-game radio
    dict(id='music-tt-cyberpunk1', name='T&T Free Cyberpunk Pack', root='sound-library/music-tt-cyberpunk1/files', licence='CC0',
         credit='Alexander Ehlers (tricksntraps)', url='https://opengameart.org/content/t-t-free-cyberpunk-pack', kind='sfx', shippable=True,
         music={'Caves': 'calm', 'Currents': 'calm', 'Simulation': 'calm', 'Test_Subject': 'calm', '': 'battle'}),
    dict(id='music-tt-rhythm1', name='Free Rhythm Game Music Pack 1', root='sound-library/music-tt-rhythm1/files', licence='CC0',
         credit='Alexander Ehlers (tricksntraps)', url='https://opengameart.org/content/free-rhythm-game-music-pack-1', kind='sfx', shippable=True,
         music={'': 'battle'}),
    dict(id='music-tt-rhythm2', name='Free Rhythm Game Music Pack 2', root='sound-library/music-tt-rhythm2/files', licence='CC0',
         credit='Alexander Ehlers (tricksntraps)', url='https://opengameart.org/content/free-rhythm-game-music-pack-2', kind='sfx', shippable=True,
         music={'': 'battle'}),
    dict(id='music-tt-free-music-pack', name='Free Music Pack (Alexander Ehlers)', root='sound-library/music-tt-free-music-pack/files', licence='CC0',
         credit='Alexander Ehlers (tricksntraps)', url='https://opengameart.org/content/free-music-pack', kind='sfx', shippable=True, music={'': 'battle'}),
    dict(id='music-tt-surrealdream', name='Free SurrealDream Music Pack', root='sound-library/music-tt-surrealdream/files', licence='CC0',
         credit='Alexander Ehlers (tricksntraps)', url='https://opengameart.org/content/free-surrealdream-music-pack', kind='sfx', shippable=True,
         music={'': 'calm'}),
    dict(id='music-tt-extras', name='Free Mixed Music 2 and Free Vapour 2013 Soundtrack (Alexander Ehlers)', root='sound-library/music-tt-extras/files',
         licence='CC0', credit='Alexander Ehlers (tricksntraps)', url='https://opengameart.org/content/free-mixed-music-2', kind='sfx', shippable=True,
         music={'Mirage': 'calm', 'Islands': 'calm', 'heaven': 'calm', '': 'battle'}),
    dict(id='music-macleod-electronic', name='Kevin MacLeod: electronic and dark tracks', root='sound-library/music-macleod-electronic/files',
         licence='CC-BY 4.0', credit='"<Title>" Kevin MacLeod (incompetech.com). Licensed under Creative Commons: By Attribution 4.0 License, '
         'http://creativecommons.org/licenses/by/4.0/', url='https://incompetech.com/music/royalty-free/music.html', kind='sfx', shippable=True,
         music={'Lightless': 'calm', 'Spacial': 'calm', 'Tyrant': 'calm', 'Ethernight': 'calm', '': 'battle'}),
    dict(id='music-oga-cc0-misc', name='OpenGameArt electronic music (CC0, various artists)', root='sound-library/music-oga-cc0-misc/files',
         licence='CC0', credit='Ruskerdax, Joth, congusbongus, MintoDog, section31, Emma_MA, Frenchyboy (per track in docs/licensing.md)',
         url='https://opengameart.org/', kind='sfx', shippable=True,
         music={'midnight': 'calm', 'ganymede': 'calm', 'hope': 'calm', 'space_city': 'calm', '': 'battle'}),
    dict(id='music-oga-ccby-misc', name='OpenGameArt electronic music (CC-BY, various artists)', root='sound-library/music-oga-ccby-misc/files',
         licence='CC-BY 3.0', credit='Alexandr Zhelanov (Act of War, Heart of Machine); FoxSynergy (Electric Exodus, Metallic Mistress); '
         'Matthew Pablo (Welcome to Com-Mecha, Thrust Sequence, Orbital Colossus, Wasteland Overdrive); Bogart VGM (Maximum Overdrive); '
         'Zander Noriega (Perpetual Tension, Fight Them Until We Can\'t); digitl (Netrun); Tausdei (Vice Police); remaxim (High Tech Lab, CC-BY 4.0 offered)',
         url='https://opengameart.org/', kind='sfx', shippable=True,
         music={'netrun': 'calm', 'high_tech': 'calm', 'Perpetual': 'calm', '': 'battle'}),
    dict(id='oga-firearms', name='The Free Firearm Sound Library', root='sound-library/oga-firearms/files', licence='CC0', credit='Ben Jaszczak, Brian Nelson, Kevin Heras, Matthew Nanney',
         url='https://opengameart.org/content/the-free-firearm-sound-library', kind='sfx', shippable=True, hint='gunshot'),
    dict(id='oga-jc-scifi', name='JC Sounds Sci-Fi Pack Vol 1', root='sound-library/oga-jc-scifi-vol1/files', licence='CC-BY 4.0', credit='JC Sounds',
         url='https://opengameart.org/content/jc-sounds-sci-fi-pack-vol-1', kind='sfx', shippable=True),
    dict(id='oga-qubodup-rts', name='Sci-Fi RTS War Unit Sounds (qubodup)', root='sound-library/oga-qubodup-rts/files', licence='CC0', credit='qubodup',
         url='https://opengameart.org/content/sci-fi-rts-war-unit-sounds', kind='auto', shippable=True,
         note='Some clips are edits of other Freesound uploads: check a file\'s source before shipping it.'),
    dict(id='oga-rubberduck', name='50 CC0 Sci-Fi SFX (rubberduck)', root='sound-library/oga-rubberduck-scifi/files', licence='CC0', credit=None,
         url='https://opengameart.org/content/50-cc0-sci-fi-sfx', kind='sfx', shippable=True),
    dict(id='oga-helicopter', name='OpenGameArt helicopters', root='sound-library/oga-helicopter/files', licence='CC0', credit=None,
         url='https://opengameart.org/content/helicopter-sounds', kind='sfx', shippable=True, hint='helicopter'),
    dict(id='oga-rocket', name='OpenGameArt rocket and missile', root='sound-library/oga-rocket/files', licence='CC0', credit=None,
         url='https://opengameart.org/content/rocket-launch', kind='sfx', shippable=True, hint='rocket'),
    dict(id='itch-heltonyan-mecha', name='Helton Yan: Retro Mecha SFX', root='sound-library/itch-heltonyan-mecha/files', licence='CC-BY 4.0', credit='Helton Yan',
         url='https://heltonyan.itch.io/retro-mecha-sfx', kind='sfx', shippable=True, hint='mecha'),
    dict(id='itch-lentikula-weapons', name='Lentikula: Sci-Fi Weapon Shots', root='sound-library/itch-lentikula-weapons/files', licence='CC0', credit=None,
         url='https://lentikula.itch.io/sci-fi-weapon-shots-sfx-freecc0', kind='sfx', shippable=True, hint='laser'),
    dict(id='itch-lentikula-voices', name='Lentikula: Sci-Fi Ship Voices', root='sound-library/itch-lentikula-voices/files', licence='CC0', credit=None,
         url='https://lentikula.itch.io/sci-fi-ship-voices', kind='voice', shippable=True),
    dict(id='itch-towball-retro', name='Towball: Retro Sci-Fi', root='sound-library/itch-towball-retro/files', licence='CC-BY 4.0', credit='Towball',
         url='https://towball.itch.io/retro-sci-fi', kind='sfx', shippable=True),
    dict(id='itch-polar34', name='Polar_34: Futuristic SFX', root='sound-library/itch-polar34-futuristic/files', licence='CC0', credit=None,
         url='https://polar-34.itch.io/futuristic-sfx', kind='sfx', shippable=True),
]

# our weapon recipes (tools/audio/sfx.py WEAPONS) and death pools: what made the sound decides its category
RECIPE = {
    'carbine': ('weapon-ballistic', 'rifle'), 'rifle': ('weapon-ballistic', 'rifle'), 'rifle_auto': ('weapon-ballistic', 'machine-gun'),
    'lmg': ('weapon-ballistic', 'machine-gun'), 'lmg_light': ('weapon-ballistic', 'machine-gun'), 'lmg_heavy': ('weapon-ballistic', 'machine-gun'),
    'hmg': ('weapon-ballistic', 'machine-gun'), 'suppressed': ('weapon-ballistic', 'suppressed'), 'suppressed_bright': ('weapon-ballistic', 'suppressed'),
    'rail_rifle': ('weapon-energy', 'railgun'), 'rail_rifle_loud': ('weapon-energy', 'railgun'), 'coilgun': ('weapon-energy', 'railgun'),
    'coilgun_heavy': ('weapon-energy', 'railgun'), 'cannon_light': ('weapon-ballistic', 'cannon'), 'cannon': ('weapon-ballistic', 'cannon'),
    'cannon_twin': ('weapon-ballistic', 'cannon'), 'autocannon': ('weapon-ballistic', 'autocannon'), 'rotary': ('weapon-ballistic', 'minigun'),
    'rocket': ('weapon-explosive', 'rocket'), 'missile': ('weapon-explosive', 'missile'), 'salvo': ('weapon-explosive', 'salvo'),
    'rocket_pods': ('weapon-explosive', 'salvo'), 'flame': ('weapon-flame', 'flamethrower'), 'spray': ('weapon-flame', 'spray'), 'spray_wet': ('weapon-flame', 'spray'),
    'throw': ('weapon-explosive', 'grenade'), 'bomb': ('weapon-explosive', 'bomb'), 'howitzer': ('weapon-ballistic', 'artillery'),
    'howitzer_big': ('weapon-ballistic', 'artillery'), 'microwave': ('weapon-energy', 'microwave'), 'jammer': ('weapon-energy', 'microwave'),
    'laser': ('weapon-energy', 'laser'), 'twin_laser': ('weapon-energy', 'laser'), 'heavy_laser': ('weapon-energy', 'beam'),
    'suicide': ('weapon-explosive', 'bomb'), 'drone_gun': ('weapon-energy', 'laser'), 'pulse': ('weapon-energy', 'electric'),
}
SPECIAL_CATEGORY = {'stun_grenade': ('weapon-explosive', 'grenade'), 'paint': ('ability', 'scan'), 'guided_missile': ('weapon-explosive', 'missile'),
                    'charge_timed': ('ability', 'power-up'), 'charge_remote': ('ability', 'power-up'), 'breach': ('explosion', 'large'),
                    'designator': ('weapon-energy', 'beam'), 'shutdown': ('weapon-energy', 'electric')}
UI_SUB = {'UiClick': 'click', 'UiQueueAdd': 'confirm', 'UiQueueCancel': 'click', 'UiPlaceOk': 'confirm', 'UiPlaceInvalid': 'error', 'UiInsufficientFunds': 'error'}
DIE_POOL = {
    'DiePoolLight': ('death', 'vehicle'), 'DiePoolHeavy': ('death', 'vehicle'), 'DiePoolAir': ('death', 'aircraft'),
    'DiePoolDrone': ('death', 'drone'), 'DiePoolBuilding': ('death', 'structure'), 'DiePoolImpactLight': ('impact', 'bullet'),
    'DiePoolImpactHeavy': ('impact', 'armor'), 'DiePoolBlast': ('explosion', 'medium'),
}
VOICE_KINDS = {'VoiceSelect': 'select', 'VoiceMove': 'move', 'VoiceAttack': 'attack', 'VoiceCreate': 'create', 'VoiceDie': 'die'}
EVA_SUB = {'BaseUnderAttack': 'base-under-attack', 'BuildingComplete': 'building-complete', 'UnitUnderAttack': 'unit-under-attack', 'LowPower': 'low-power',
           'UpgradeComplete': 'upgrade-complete', 'Victory': 'victory', 'Defeat': 'defeat', 'InsufficientFunds': 'insufficient-funds'}

# words in a file's name, folder or pack description -> the subcategory they point at (weighted against CLAP, not instead of it)
KEYWORDS: list[tuple[str, str, str]] = [
    (r'footstep (carpet|concrete|grass|wood|snow|gravel|metal)', 'infantry', 'footsteps'),  # Kenney's human footsteps, before mech footsteps
    (r'\b(select|ready|action|underattack)\b', 'voice-other', 'radio'),  # qubodup's RTS acknowledgements (artil.select ...)
    (r'pistol|handgun|revolver|1911|glock|walther|ruger mark|bersa|single six|smith ?& ?wesson', 'weapon-ballistic', 'pistol'),
    (r'shotgun|mossberg|model 12|\bnova\b', 'weapon-ballistic', 'shotgun'),
    (r'machine ?gun|\bmg\b|\blmg\b|\bhmg\b|ppsh|full auto|automatic|burst', 'weapon-ballistic', 'machine-gun'),
    (r'minigun|gatling|rotary', 'weapon-ballistic', 'minigun'),
    (r'sniper|bolt action', 'weapon-ballistic', 'sniper'),
    (r'rifle|carbine|ak-?47|ar-?15|sks|mosin|arisaka|marlin|tikka|savage', 'weapon-ballistic', 'rifle'),
    (r'silenc|suppress', 'weapon-ballistic', 'suppressed'),
    (r'tank ?(fire|shot|cannon)|cannon|carl gustav', 'weapon-ballistic', 'cannon'),
    (r'artil|howitz', 'weapon-ballistic', 'artillery'),
    (r'\bflak\b|anti.?air', 'weapon-ballistic', 'flak'),
    (r'rocket|launch', 'weapon-explosive', 'rocket'),
    (r'missile', 'weapon-explosive', 'missile'),
    (r'grenade', 'weapon-explosive', 'grenade'),
    (r'mortar', 'weapon-explosive', 'mortar'),
    (r'\bbomb', 'weapon-explosive', 'bomb'),
    (r'la[sz]er|blaster|zap|pew|shoot', 'weapon-energy', 'laser'),
    (r'\bbeam', 'weapon-energy', 'beam'),
    (r'plasma', 'weapon-energy', 'plasma'),
    (r'rail ?gun|coil ?gun|gauss', 'weapon-energy', 'railgun'),
    (r'electric|\bemp\b|shock|spark', 'weapon-energy', 'electric'),
    (r'flame|fire ?thrower|burn', 'weapon-flame', 'flamethrower'),
    (r'reload|magazine|\bmag\b', 'weapon-handling', 'reload'),
    (r'cock|bolt|slide|chamber', 'weapon-handling', 'cock'),
    (r'casing|shell drop|brass', 'weapon-handling', 'casing'),
    (r'wind ?up|charge|build ?up|energy build', 'weapon-handling', 'charge'),
    (r'ricochet', 'impact', 'ricochet'),
    (r'impact|hit|punch', 'impact', 'bullet'),
    (r'debris|rubble|rocks', 'impact', 'debris'),
    (r'explo|blast|boom|detonat', 'explosion', 'medium'),
    (r'collapse|crumble', 'explosion', 'collapse'),
    (r'damaged|malfunction', 'mech', 'malfunction'),
    (r'\bdie\b|death|destroy|dying', 'death', 'vehicle'),
    (r'engine|motor|idle', 'vehicle', 'engine-move'),
    (r'tread|track', 'vehicle', 'treads'),
    (r'hover', 'vehicle', 'hover'),
    (r'turret|servo|whir', 'mech', 'servo'),
    (r'foot ?step|footstep|foosteps|\bstep', 'mech', 'footstep'),
    (r'turn on|turn off|power ?(up|down|on|off)', 'mech', 'power'),
    (r'fly ?by|flyby|swoop|whoosh', 'aircraft', 'vtol'),
    (r'\bjet|afterburner', 'aircraft', 'jet-flyby'),
    (r'heli|chopper|rotor', 'aircraft', 'helicopter'),
    (r'drone', 'aircraft', 'drone'),
    (r'\bship\b|spaceship|enemy ship|thruster', 'aircraft', 'vtol'),
    (r'door', 'base', 'door'),
    (r'alarm|siren|warning', 'base', 'alarm'),
    (r'factory|shipyard|construct', 'base', 'construction'),
    (r'shield|force ?field', 'ability', 'shield'),
    (r'teleport|warp|portal', 'ability', 'teleport'),
    (r'power-?up|level-?up|pickup', 'ability', 'power-up'),
    (r'radar|ping|sonar|scan', 'ability', 'scan'),
    (r'click|ui|button|interface|menu', 'ui', 'click'),
    (r'beep|bleep|blip', 'ui', 'beep'),
    (r'error|deny|fail', 'ui', 'error'),
    (r'confirm|success|accept', 'ui', 'confirm'),
    (r'terminal|computer|console|data', 'ui', 'terminal'),
    (r'radio|transmission|comm', 'comms', 'radio'),
    (r'static|noise', 'comms', 'static'),
    (r'ambien|atmos|interior|spooky|eerie', 'ambience', 'interior'),
    (r'alien|creature', 'ambience', 'alien'),
    (r'hum\b|mechanical_hum|drone loop', 'ambience', 'machinery'),
]


def slug(s: str) -> str:
    return re.sub(r'[^A-Za-z0-9._/-]+', '-', s).strip('-')


# names that say only roughly what a pack is (Helton Yan's raw "Mecha SOUND SOURCE" clips are lasers, blasts and servos alike): never used,
# so the classifier decides; kept so a later reader sees why they are not hints
WEAK: list[tuple[str, str, str]] = []


def keyword_hits(text: str) -> list[tuple[str, str]]:
    """The (category, subcategory) pairs a hint text names, in KEYWORDS order (more specific patterns first); the WEAK ones only when nothing else matches."""
    t = re.sub(r'[_./]', ' ', text.lower())
    hits = [(c, s) for pat, c, s in KEYWORDS if re.search(pat, t)]
    return hits or [(c, s) for pat, c, s in WEAK if re.search(pat, t)][:1]


def firearm_notes(root: str) -> dict[str, str]:
    """The Free Firearm Sound Library's master sheet: file name -> its description (weapon, action, calibre, distance)."""
    out: dict[str, str] = {}
    sheet = os.path.join(root, 'Prepared SFX Library', 'Prepared Master Sheet.csv')
    if os.path.exists(sheet):
        with open(sheet, newline='', encoding='utf-8', errors='replace') as f:
            for row in csv.reader(f):
                if len(row) >= 6 and row[0].lower().endswith('.wav'):
                    out[row[0]] = f'{row[1]} {row[5]}'
    return out


def voice_lines() -> dict[str, list[str]]:
    """Event -> its script lines in take order (`SabreVoiceSelect` -> ["Sabre online.", ...]): docs/skins/2050/voice/<faction>.json."""
    sys.path.insert(0, os.path.dirname(__file__))
    from pack import stem  # noqa: E402  (the pack builder's own event names)
    from script import FACTIONS, side_of  # noqa: E402
    out: dict[str, list[str]] = {}
    for fac in FACTIONS:
        doc = json.load(open(os.path.join(SCRIPTS, f'{fac}.json')))
        for u in doc['units']:
            for k, suffix in (('select', 'VoiceSelect'), ('move', 'VoiceMove'), ('attack', 'VoiceAttack'), ('create', 'VoiceCreate'), ('die', 'VoiceDie')):
                lines = u.get(k, [])
                if lines:
                    out[f"{stem(u['name'])}{suffix}"] = [x if isinstance(x, str) else x.get('text', '') for x in lines]
        for e, lines in doc.get('eva', {}).items():
            out[f'Eva{side_of(fac)}_{e}'] = [x if isinstance(x, str) else x.get('text', '') for x in lines]
    return out


def null_voice(treatment: str, base: str) -> dict | None:
    """`fixed` category and voice record of a Null Directive pilot take (`<treatment>/<Event>_<take>.wav`), from docs/skins/2050/voice/null.json."""
    sys.path.insert(0, os.path.dirname(__file__))
    import script  # noqa: E402
    m = re.match(r'^(?P<event>.+)_(?P<take>\d+)$', base)
    if not m:
        return None
    ls, _ = script.load(os.path.join(SCRIPTS, 'null.json'))
    text = next((l.text for l in ls if l.event == m.group('event') and l.take == int(m.group('take'))), None)
    ev, take = m.group('event'), int(m.group('take'))
    em = re.match(r'^Eva(?P<side>[A-Za-z]+)_(?P<e>.+)$', ev)
    if em:
        fixed = ('voice-announcer', EVA_SUB.get(em.group('e'), 'base-under-attack'))
        voice = dict(faction='Null', unit='Announcer', line=em.group('e'), text=text, take=take, treatment=treatment)
    else:
        km = re.match(r'^(?P<unit>.+?)Voice(?P<k>Select|Move|Attack|Create|Hack)$', ev)
        if not km:
            return None
        sub = {'Hack': 'attack'}.get(km.group('k'), km.group('k').lower())
        fixed = ('voice-unit', sub)
        voice = dict(faction='Null', unit=km.group('unit'), line=km.group('k').lower(), text=text, take=take, treatment=treatment)
    return dict(fixed=fixed, voice=voice)


def faction_of_unit() -> tuple[dict[str, str], set[str]]:
    """Unit stem -> faction name, and the stems of the synth-voiced (unmanned) units."""
    sys.path.insert(0, os.path.dirname(__file__))
    from pack import stem  # noqa: E402
    from script import FACTIONS, side_of  # noqa: E402
    fac: dict[str, str] = {}
    for f in FACTIONS:
        for u in json.load(open(os.path.join(SCRIPTS, f'{f}.json')))['units']:
            fac[stem(u['name'])] = side_of(f)
    synth = set()
    sp = os.path.join(SCRIPTS, 'synth.json')
    if os.path.exists(sp):
        for u in json.load(open(sp))['units']:
            fac[stem(u['name'])] = u['faction'].capitalize()
            synth.add(stem(u['name']))
    return fac, synth


# ── scanning ────────────────────────────────────────────────────────────────

def scan(library: str = LIBRARY) -> list[dict]:
    """Every audio file of every source that exists, with what is known before listening: id, path, kind, hint text, and a fixed
    category when what made the sound says it (our recipes, our voice lines)."""
    items: list[dict] = []
    lines = faction = synth_units = None
    recipes: dict[str, str] = {}
    for src in SOURCES:
        root = os.path.join(library, src['root'])
        if not os.path.isdir(root):
            continue
        notes = firearm_notes(root) if src['id'] == 'oga-firearms' else {}
        titles = {}
        if os.path.exists(os.path.join(root, 'album.json')):  # an album file (Warzone 2100's layout): trackN.ogg -> its title and tempo
            for t in json.load(open(os.path.join(root, 'album.json'))).get('tracks', []):
                titles[os.path.splitext(t['filename'])[0]] = (t['title'], t.get('bpm'))
        if src['id'] == 'tc-sfx' and os.path.exists(os.path.join(root, 'manifest.json')):
            recipes = {m['event']: m.get('recipe', '') for m in json.load(open(os.path.join(root, 'manifest.json')))}
        if src['id'] == 'tc-voices':
            lines = voice_lines()
            faction, synth_units = faction_of_unit()
        for dirpath, dirnames, files in os.walk(root):
            dirnames[:] = sorted(d for d in dirnames if not d.startswith('.') and not d.endswith('_data'))
            for f in sorted(files):
                if f.startswith('.') or not f.lower().endswith(AUDIO_EXT):
                    continue
                full = os.path.join(dirpath, f)
                rel = os.path.relpath(full, library)
                inner = os.path.relpath(full, root)
                base = os.path.splitext(f)[0]
                shown = f'{titles[base][0]} ({titles[base][1]} bpm)' if base in titles else base
                item: dict = dict(id=slug(f"{src['id']}/{os.path.splitext(inner)[0]}"), source=src['id'], path=rel, name=shown,
                            kind=src['kind'], hint=f"{inner} {src.get('hint', '')} {notes.get(f, '')}".strip(), fixed=None, voice=None)
                if src['id'] == 'tc-voices':
                    if not f.endswith('.wav'):
                        continue  # the .m4a beside each take is a preview copy of the same line
                    m = re.match(r'^(?P<event>.+)_(?P<take>\d+)$', base)
                    if not m or os.path.basename(dirpath) != m.group('event'):
                        continue  # only the shipped takes: <event>/<event>_<n>.wav
                    ev, take = m.group('event'), int(m.group('take'))
                    script = (lines or {}).get(ev, [])
                    text = script[take - 1] if 0 < take <= len(script) else None
                    em = re.match(r'^Eva(?P<side>[A-Za-z]+)_(?P<e>.+)$', ev)
                    if em:
                        item['fixed'] = ('voice-announcer', EVA_SUB.get(em.group('e'), 'base-under-attack'))
                        item['voice'] = dict(faction=em.group('side'), unit='Announcer', line=em.group('e'), text=text, take=take)
                    else:
                        km = re.match(r'^(?P<unit>.+?)(?P<k>Voice(Select|Move|Attack|Create|Die))$', ev)
                        if not km:
                            continue
                        unit = km.group('unit')
                        cat = 'voice-synth' if unit in (synth_units or set()) else 'voice-unit'
                        item['fixed'] = (cat, VOICE_KINDS[km.group('k')])
                        item['voice'] = dict(faction=(faction or {}).get(unit), unit=unit, line=VOICE_KINDS[km.group('k')], text=text, take=take)
                elif src['id'] == 'tc-null-voices':
                    if not f.endswith('.wav'):
                        continue
                    nv = null_voice(os.path.basename(dirpath), base)
                    if nv is None:
                        continue
                    item['fixed'], item['voice'] = nv['fixed'], nv['voice']
                    item['name'] = f"{os.path.basename(dirpath)} · {base}"
                elif src['id'] == 'tc-sfx':
                    ev = os.path.basename(dirpath)
                    if ev in DIE_POOL:
                        item['fixed'] = DIE_POOL[ev]
                    elif recipes.get(ev) in RECIPE:
                        item['fixed'] = RECIPE[recipes[ev]]
                    elif recipes.get(ev, '').startswith('special:'):
                        item['fixed'] = SPECIAL_CATEGORY.get(recipes[ev].split(':', 1)[1], ('ability', 'power-up'))
                    elif recipes.get(ev, '').startswith('select:'):
                        item['fixed'] = ('base', 'select')
                    elif ev in UI_SUB:
                        item['fixed'] = ('ui', UI_SUB[ev])
                    item['hint'] += f" {recipes.get(ev, '')}"
                elif 'music' in src:
                    sub = next((v for k, v in src['music'].items() if k and k in base), None) or src['music'].get('', 'calm')
                    item['fixed'] = ('music', sub)
                elif src['id'] == 'itch-lentikula-voices':
                    item['fixed'] = ('voice-other', 'computer')
                items.append(item)
    return items


# ── measuring and rating ────────────────────────────────────────────────────

def db(x: float) -> float:
    return 20 * math.log10(max(x, 1e-9))


def waveform(y: np.ndarray, bins: int = 64) -> list[float]:
    """Peak of each of `bins` equal slices, scaled so the loudest is 1."""
    a = np.abs(y)
    if a.size == 0:
        return [0.0] * bins
    edges = np.linspace(0, a.size, bins + 1).astype(int)
    peaks = np.array([a[edges[i]:max(edges[i + 1], edges[i] + 1)].max() if edges[i] < a.size else 0.0 for i in range(bins)])
    top = peaks.max() or 1.0
    return [round(float(p / top), 3) for p in peaks]


def measure(y: np.ndarray, sr: int, native_sr: int, channels: int) -> dict:
    """The numbers the rating is made of. `y` is mono float in -1..1 at `sr`."""
    n = y.size
    dur = n / sr if sr else 0.0
    a = np.abs(y)
    peak = float(a.max()) if n else 0.0
    frame = max(1, int(sr * 0.02))
    nf = max(1, n // frame)
    rms = np.sqrt(np.mean(y[: nf * frame].reshape(nf, frame) ** 2, axis=1)) if n >= frame else np.array([math.sqrt(float(np.mean(y ** 2))) if n else 0.0])
    rms_db = np.array([db(float(r)) for r in rms])
    loud = float(np.percentile(rms_db, 95)) if rms_db.size else -120.0
    # the noise floor: the quietest frames (5th percentile). Gaps of true silence and a tail that decays away read far down;
    # hiss or room tone under the whole sound does not.
    floor = float(np.percentile(rms_db, 5)) if rms_db.size >= 5 else -120.0
    gate = loud - 40
    active = np.where(rms_db > gate)[0]
    lead = float(active[0] * frame / sr) if active.size else dur
    trail = float((nf - 1 - active[-1]) * frame / sr) if active.size else dur
    tail_db = float(rms_db[-1]) if rms_db.size else -120.0
    clip = float(np.mean(a >= 0.999)) if n else 0.0
    dc = float(abs(np.mean(y))) if n else 0.0
    # bandwidth: the highest frequency still within 60 dB of the spectrum's peak (smoothed). A heavy sound sits low but still reaches
    # up there; a band-limited one (low sample rate, a low-bitrate encode) stops dead.
    seg = y[: min(n, sr * 10)]
    rolloff = 0.0
    if seg.size >= 2048:
        spec = np.abs(np.fft.rfft(seg * np.hanning(seg.size))) ** 2
        bins = 256
        edges = np.linspace(0, spec.size, bins + 1).astype(int)
        band = np.array([spec[edges[i]:max(edges[i + 1], edges[i] + 1)].mean() for i in range(bins)])
        lvl = 10 * np.log10(band + 1e-20)
        above = np.where(lvl > lvl.max() - 60)[0]
        if above.size:
            rolloff = float((above[-1] + 1) * (sr / 2) / bins)
    steady = float(np.std(rms[active]) / (np.mean(rms[active]) + 1e-9)) if active.size > 5 else 1.0
    return dict(duration=round(dur, 3), sampleRate=int(native_sr), channels=int(channels), peakDb=round(db(peak), 1), loudnessDb=round(loud, 1),
                floorDb=round(floor, 1), leadSec=round(lead, 3), trailSec=round(trail, 3), tailDb=round(tail_db, 1), clip=clip, dc=dc,
                rolloffHz=round(rolloff), steadiness=round(steady, 3))


LOOP_WORDS = re.compile(r'loop|ambien|idle|hum|interior|engine running', re.I)


def is_loop(m: dict, hint: str) -> bool:
    return bool(LOOP_WORDS.search(hint)) or (m['duration'] > 2.5 and m['steadiness'] < 0.25)


def rate(m: dict, kind: str, loop: bool) -> tuple[int, str]:
    """Claude's 1-5 from the measurements, and why. Not a listen: technical faults (clipping, noise, cut-off tails, dead air,
    lo-fi bandwidth, odd length) take points off a clean 5."""
    score, why = 5.0, []
    if m['clip'] > 0.001:
        score -= 1.5; why.append(f"clipping ({m['clip'] * 100:.2f}% of samples at full scale)")
    elif m['clip'] > 0.0001:
        score -= 0.5; why.append('a little clipping')
    if m['peakDb'] < -20:
        score -= 0.5; why.append(f"quiet (peak {m['peakDb']} dBFS)")
    noisy = m['loudnessDb'] - m['floorDb']
    if not loop and m['duration'] > 0.3 and m['floorDb'] > -55 and noisy < 35:
        score -= 1.5 if noisy < 25 else 0.75; why.append(f"audible noise floor ({m['floorDb']} dB, {noisy:.0f} dB under the sound)")
    if not loop and m['tailDb'] > m['loudnessDb'] - 15 and m['duration'] > 0.15:
        score -= 1.0; why.append('ends abruptly (tail cut off)')
    if m['leadSec'] > 0.25:
        score -= 0.5; why.append(f"{m['leadSec']:.2f}s of silence before it starts")
    if not loop and m['trailSec'] > 1.5:
        score -= 0.25; why.append(f"{m['trailSec']:.1f}s of silence at the end")
    if m['dc'] > 0.02:
        score -= 0.5; why.append('DC offset')
    if m['sampleRate'] < 22050:
        score -= 1.0; why.append(f"low sample rate ({m['sampleRate']} Hz)")
    elif m['rolloffHz'] and m['rolloffHz'] < 7000:
        score -= 0.75; why.append(f"lo-fi (nothing above {m['rolloffHz'] / 1000:.1f} kHz)")
    elif m['rolloffHz'] and m['rolloffHz'] < 11000:
        score -= 0.25; why.append(f"band-limited (stops at {m['rolloffHz'] / 1000:.1f} kHz)")
    if m['duration'] < 0.05:
        score -= 1.0; why.append('very short')
    if kind == 'voice' and m['duration'] > 6:
        score -= 0.5; why.append('long for a voice line')
    r = int(min(5, max(1, round(score))))
    if not why:
        why = ['clean: no clipping, quiet floor, natural tail']
    return r, '; '.join(why)


# ── classifying ─────────────────────────────────────────────────────────────

def softmax(x: np.ndarray, t: float = 0.03) -> np.ndarray:
    z = (x - x.max()) / t
    e = np.exp(z)
    return e / e.sum()


def combine(clap: np.ndarray | None, hits: list[tuple[str, str]]) -> tuple[str, str, float, list[dict]]:
    """The pick. A sound's own name (its file, folder or pack description) is the author saying what it is, so when it names
    subcategories CLAP only chooses among those (the first named wins a tie); with no name to go on, CLAP's best guess.
    Returns the pick, how sure (CLAP's share among the candidates, scaled down when the name decided alone), and CLAP's own top five."""
    k = len(PROMPTS)
    p = np.full(k, 1.0 / k) if clap is None else softmax(clap)
    named = [i for i, (c, s, _) in enumerate(PROMPTS) if (c, s) in set(hits)]
    if named:
        order = {pair: n for n, pair in enumerate(hits)}
        cand = sorted(named, key=lambda i: (-p[i], order[(PROMPTS[i][0], PROMPTS[i][1])])) if clap is not None else sorted(named, key=lambda i: order[(PROMPTS[i][0], PROMPTS[i][1])])
        best = cand[0]
        share = float(p[best] / max(p[named].sum(), 1e-9))
        conf = 0.6 + 0.4 * share if len(named) > 1 else 0.9
    else:
        best = int(p.argmax())
        conf = float(p[best])
    q = np.zeros(k); q[best] = conf
    labels = [] if clap is None else [dict(label=PROMPTS[i][2], category=PROMPTS[i][0], subcategory=PROMPTS[i][1], score=round(float(p[i]), 3))
                                      for i in np.argsort(-p)[:5]]
    return PROMPTS[best][0], PROMPTS[best][1], round(float(q[best]), 3), labels


class Clap:
    """laion/larger_clap_general on the GPU: text embeddings of the PROMPTS once, audio embeddings per batch."""

    def __init__(self) -> None:
        import torch
        from transformers import ClapModel, ClapProcessor
        self.torch = torch
        self.dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
        self.model = ClapModel.from_pretrained(CLAP_MODEL).to(self.dev).eval()
        self.proc = ClapProcessor.from_pretrained(CLAP_MODEL)
        with torch.no_grad():
            t = self.proc(text=[p[2] for p in PROMPTS], return_tensors='pt', padding=True)
            e = self._t(self.model.get_text_features(**{k: v.to(self.dev) for k, v in t.items()}))
            self.text = torch.nn.functional.normalize(e, dim=-1)

    @staticmethod
    def _t(out):
        """The projected embedding: a tensor in older transformers, `.pooler_output` of the output object in newer ones."""
        return out if hasattr(out, 'norm') else out.pooler_output

    def embed(self, clips: list[np.ndarray]) -> np.ndarray:
        with self.torch.no_grad():
            a = self.proc(audio=[c[: SR * 10] for c in clips], sampling_rate=SR, return_tensors='pt')
            e = self._t(self.model.get_audio_features(**{k: v.to(self.dev) for k, v in a.items()}))
            return self.torch.nn.functional.normalize(e, dim=-1).cpu().numpy()

    def scores(self, emb: np.ndarray) -> np.ndarray:
        return emb @ self.text.cpu().numpy().T


def ffmpeg_decode(path: str) -> np.ndarray:
    """Mono float32 at SR through ffmpeg, for what libsndfile cannot open (.m4a, some .mp3)."""
    import subprocess
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def load(path: str) -> tuple[np.ndarray, int, int]:
    """Mono float at SR, the file's own rate and channel count."""
    import librosa
    import soundfile as sf
    try:
        info = sf.info(path)
        native, ch = info.samplerate, info.channels
    except Exception:
        native, ch = 0, 0
    try:
        y, _ = librosa.load(path, sr=SR, mono=True)
    except Exception:
        y = ffmpeg_decode(path)
    if not native:
        native = SR
        ch = ch or 1
    return y.astype(np.float32), native, ch


# CLAP cosine above which two sounds are near-identical
DUPLICATE = 0.97


def family(row: dict) -> str:
    """Takes of one sound are meant to be alike: the folder they share (`SabreWeapon/SabreWeapon_2` -> `SabreWeapon`), else the name without its number."""
    head, _, tail = row['id'].rpartition('/')
    return head if head.count('/') >= 1 else re.sub(r'[\s_#-]*\d+$', '', tail)


def adjust(row: dict, delta: float, why: str) -> None:
    ai = row['ai']
    ai['rating'] = int(min(5, max(1, round(ai['rating'] + delta))))
    ai['reason'] = why if ai['reason'].startswith('clean') else f"{ai['reason']}; {why}"


def build(library: str = LIBRARY, use_clap: bool = True, limit: int | None = None, log=print, only: set[str] | None = None) -> dict:
    items = [it for it in scan(library) if only is None or it['source'] in only]
    if limit:
        items = items[:limit]
    clap = Clap() if use_clap else None
    embs: list[np.ndarray | None] = []
    out: list[dict] = []
    batch: list[tuple[int, np.ndarray]] = []

    def flush() -> None:
        if not batch or clap is None:
            batch.clear()
            return
        e = clap.embed([y for _, y in batch])
        for (i, _), v in zip(batch, e):
            embs[i] = v
        batch.clear()

    for n, it in enumerate(items):
        try:
            y, native, ch = load(os.path.join(library, it['path']))
        except Exception as e:  # unreadable file: listed, rated 1, so the page shows it
            log(f"unreadable {it['path']}: {e}")
            y, native, ch = np.zeros(1, np.float32), 0, 0
        m = measure(y, SR, native, ch)
        it['_m'] = m
        it['_wave'] = waveform(y)
        embs.append(None)
        batch.append((n, y if y.size >= SR // 10 else np.pad(y, (0, SR // 10 - y.size))))
        if len(batch) >= 16:
            flush()
        if n % 200 == 0:
            log(f'{n}/{len(items)} {it["path"]}')
    flush()

    emb_arr = np.stack([e for e in embs if e is not None]) if clap is not None and any(e is not None for e in embs) else None
    clap_scores = clap.scores(emb_arr) if emb_arr is not None else None
    row_of = {}
    if emb_arr is not None:
        j = 0
        for i, e in enumerate(embs):
            if e is not None:
                row_of[i] = j; j += 1

    named: list[bool] = []
    for i, it in enumerate(items):
        m = it.pop('_m')
        wave = it.pop('_wave')
        hits = keyword_hits(it['hint'])
        named.append(bool(hits) and not it['fixed'])
        sc = clap_scores[row_of[i]] if clap_scores is not None and i in row_of else None
        c, s, conf, labels = combine(sc, hits)
        if it['fixed']:
            c, s = it['fixed']
            conf = 1.0
        kind = it['kind']
        if kind == 'auto':
            kind = 'voice' if c.startswith('voice') else 'sfx'
        if kind == 'voice' and not c.startswith('voice'):
            c, s = 'voice-other', 'radio'
        if kind == 'sfx' and c.startswith('voice'):
            kind = 'voice'
        loop = is_loop(m, it['hint']) or (it['fixed'] or ('', ''))[0] == 'music'
        r, reason = rate(m, kind, loop)
        tags = sorted({x for x in [s, 'loop' if loop else None, 'short' if m['duration'] < 0.4 else None, 'long' if m['duration'] > 4 else None] if x})
        row = dict(id=it['id'], source=it['source'], path=it['path'], name=it['name'], kind=kind, category=c, subcategory=s, tags=tags,
                   duration=m['duration'], sampleRate=m['sampleRate'], channels=m['channels'], peakDb=m['peakDb'], loudnessDb=m['loudnessDb'], loop=loop,
                   waveform=wave, ai=dict(rating=r, reason=reason, confidence=conf, labels=labels,
                                          measured=dict(floorDb=m['floorDb'], tailDb=m['tailDb'], rolloffHz=m['rolloffHz'], clip=round(m['clip'], 5))),
                   similar=[])
        if it['voice']:
            row['voice'] = it['voice']
        out.append(row)

    # nearest sounds of the same kind by CLAP embedding (cosine)
    if emb_arr is not None:
        idx = [i for i in range(len(items)) if i in row_of]
        E = emb_arr[[row_of[i] for i in idx]]
        sim = E @ E.T
        kinds = np.array([out[i]['kind'] for i in idx])
        for a, i in enumerate(idx):
            s_row = sim[a].copy()
            s_row[a] = -2
            s_row[kinds != kinds[a]] = -2
            near = np.argsort(-s_row)[:6]
            out[i]['similar'] = [out[idx[b]]['id'] for b in near if s_row[b] > -1]
            if kinds[a] == 'sfx' and near.size and s_row[near[0]] > DUPLICATE:
                twin = out[idx[near[0]]]
                if family(twin) != family(out[i]):
                    adjust(out[i], -0.5, f"sounds almost the same as {twin['name']} ({twin['source']})")
        # does it sound like what it is filed as? (sound effects only; the voice categories have no sentence)
        for i in idx:
            r = out[i]
            if r['kind'] != 'sfx' or clap_scores is None or named[i]:
                continue  # a pack author's own name for a sound outranks the classifier's ear
            p = softmax(clap_scores[row_of[i]])
            top_cats = [PROMPTS[j][0] for j in np.argsort(-p)[:8]]
            if r['category'] not in top_cats:
                adjust(r, -0.75, f"the classifier doesn't hear it as {r['category']} (hears {PROMPTS[int(p.argmax())][2]!r})")

    used = {r['source'] for r in out}
    sources = [{k: v for k, v in s.items() if k not in ('root', 'kind', 'hint', 'music')} for s in SOURCES if s['id'] in used]
    categories = [dict(id=c, label=label, kind=k, subcategories=[dict(id=s, label=sl) for s, sl, _ in subs]) for c, label, k, subs in TAXONOMY]
    return {'format': 'gen.audio-library/1', 'generated': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'classifier': CLAP_MODEL if use_clap else None, 'sources': sources, 'categories': categories, 'items': out}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--library', default=LIBRARY)
    ap.add_argument('--no-clap', action='store_true', help='skip the classifier (hints and measurements only)')
    ap.add_argument('--limit', type=int, default=None)
    ap.add_argument('--sources', default=None, help='comma-separated source ids (default: all)')
    a = ap.parse_args()
    doc = build(a.library, not a.no_clap, a.limit, only=set(a.sources.split(',')) if a.sources else None)
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    tmp = a.out + '.tmp'
    with open(tmp, 'w') as f:
        json.dump(doc, f, separators=(',', ':'))
    os.replace(tmp, a.out)
    by = {}
    for it in doc['items']:
        by[it['kind']] = by.get(it['kind'], 0) + 1
    print(f"{len(doc['items'])} items {by} -> {a.out}")


if __name__ == '__main__':
    main()
