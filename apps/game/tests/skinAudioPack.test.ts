// The 2050 audio pack the 2050 game plays (content/packs/u2050-audio, apps/game/src/audio/skinAudioPack.ts). Before it was wired, the 2050 game had no sound
// catalogue at all and every shot was the stand-in tick (solar.io, 2026-10-22).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { catalogFromAudio, sideOfFaction } from '@threat-command/client/audio/realCatalog';
import { parseMusicDoc } from '@threat-command/client/audio/musicPlayer';
import { loadSkinAudioDoc, readSkinAudioFile, SKIN_AUDIO_DIR, skinAudioUrl } from '../src/audio/skinAudioPack';

const PACK = fileURLToPath(new URL('../../../content/packs/u2050-audio/', import.meta.url));
// In vitest the glob's ?url imports are file paths; read them from disk.
const diskFetch = (async (url: string) => {
  const path = url.startsWith('/@fs') ? url.slice(4) : url.startsWith('/') ? fileURLToPath(new URL(`../../..${url}`, import.meta.url)) : url;
  const bytes = readFileSync(path.split('?')[0] as string);
  return { ok: true, status: 200, json: async () => JSON.parse(bytes.toString('utf8')), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
}) as unknown as typeof fetch;

describe('the bundled 2050 audio pack', () => {
  it('is in the build and valid, with voices, weapons, the 2050 game\'s generic death and hit events and no Zero Hour combat event', async () => {
    const doc = await loadSkinAudioDoc(diskFetch);
    expect(doc).not.toBeNull();
    const ids = new Set(doc!.events.map((e) => e.id));
    for (const id of ['SabreVoiceSelect', 'SabreWeapon', 'LevyWeapon', 'gen.sound.Die.Vehicle', 'gen.sound.Hit.Cannon', 'BuildingDie']) expect(ids, id).toContain(id);
    // the Zero Hour game keeps Zero Hour's own sounds: the pack carries none of its shared combat events, and no mapping of Zero Hour objects onto 2050 voices
    for (const id of ['TankDie', 'VehicleImpactLight', 'VehicleImpactHeavy', 'Explosion', 'ExplosionGeneric', 'ComancheDie', 'RaptorCrash']) expect(ids, id).not.toContain(id);
    expect(doc!.skin).toEqual({});
  });

  it.each(['MoveTracked', 'MoveWheeled', 'MoveMechanicalSteps', 'MoveInfantrySteps', 'MoveHover', 'MoveRotor', 'MoveJet'])('bundles %s as a positional 2050 movement loop only', async (id) => {
    const doc = (await loadSkinAudioDoc(diskFetch))!;
    const cat = catalogFromAudio(doc, 'Argent');
    expect(cat.find('movement.loop', id)).toMatchObject({ id, files: [`audio/movement/${id}.ogg`], shrouded: true, limit: 2 });
    const bytes = await readSkinAudioFile(`pack:${SKIN_AUDIO_DIR}/audio/movement/${id}.ogg`, 'pack:', diskFetch);
    expect([...bytes!.slice(0, 4)]).toEqual([79, 103, 103, 83]); // OggS
    const { skin: _skin, ...base } = doc;
    expect(catalogFromAudio(base, 'USA').find('movement.loop', id)).toBeNull();
  });

  it('gives the Nomad\'s jet pack a launch and a landing sound, found by the engine\'s own power lookups (2026-11-08)', async () => {
    const doc = (await loadSkinAudioDoc(diskFetch))!;
    const cat = catalogFromAudio(doc, 'Argent', { fileRoot: `pack:${SKIN_AUDIO_DIR}/` });
    const launch = cat.find('power.initiate', 'u2050.Ability_NomadJetPack');
    expect(launch?.id).toBe('Ability_NomadJetPackLaunch');
    expect(launch?.files).toEqual([1, 2, 3].map((i) => `pack:u2050-audio/audio/sfx/Ability_NomadJetPackLaunch_${i}.ogg`));
    const land = cat.find('power.land', 'u2050.Ability_NomadJetPack');
    expect(land?.id).toBe('Ability_NomadJetPackLand');
    expect(land?.files).toEqual([1, 2, 3].map((i) => `pack:u2050-audio/audio/sfx/Ability_NomadJetPackLand_${i}.ogg`));
    // an older power keeps its one event, and a power with no landing has none
    expect(cat.find('power.initiate', 'u2050.Ability_LancerPaintTarget')?.id).toBe('Ability_LancerPaintTarget');
    expect(cat.find('power.land', 'u2050.Ability_LancerPaintTarget')).toBeNull();
  });

  it('resolves a 2050 unit\'s shot, voice and death to its files under pack:u2050-audio/, and every file named is in the bundle', async () => {
    const doc = (await loadSkinAudioDoc(diskFetch))!;
    const cat = catalogFromAudio(doc, 'Argent', { fileRoot: `pack:${SKIN_AUDIO_DIR}/` });
    expect(cat.find('fire', 'u2050.Weapon_Coilgun', 'u2050.Sabre')?.files[0]).toBe('pack:u2050-audio/audio/sfx/SabreWeapon_1.ogg');
    expect(cat.find('ack.select', 'u2050.Warden')?.files[0]).toBe('pack:u2050-audio/audio/voice/WardenVoiceSelect_1.ogg');
    expect(cat.event?.('gen.sound.Die.Vehicle')?.files[0]).toMatch(/^pack:u2050-audio\/audio\/sfx\/DiePoolHeavy_\d\.ogg$/);
    const missing: string[] = [];
    for (const e of doc.events) for (const f of e.files) if ((await skinAudioUrl(f)) === null) missing.push(f);
    expect(missing).toEqual([]);
  }, 300_000);

  it('has a sound for every gap the 2050 audit listed: infantry deaths, structure selects, the UI set, funds, the armed objects with no shot', async () => {
    // docs/qa/2050-audit-2026-10-22.md "Status after the engine fixes": every one of these played the engine stand-in or nothing
    const doc = (await loadSkinAudioDoc(diskFetch))!;
    const cat = catalogFromAudio(doc, 'Argent', { fileRoot: `pack:${SKIN_AUDIO_DIR}/` });
    const file = (h: { files: string[] } | null) => h?.files[0] ?? null;
    for (const unit of ['Warden', 'Levy', 'Partisan', 'VenomPartisan', 'Glitch', 'Rabble'])
      expect(file(cat.find('death.unit', `u2050.${unit}`)), unit).toMatch(new RegExp(`/${unit}VoiceDie_1\\.ogg$`));
    // VenomWarren and PulseBattery left the 2050 ruleset (sfx-slots.json retired them), so their selects are retired with them
    for (const s of ['CommandHub', 'KilnWall'])
      expect(file(cat.find('ack.select', `u2050.${s}`, undefined, true)), s).toMatch(new RegExp(`/${s}Select_\\d\\.ogg$`));
    expect(file(cat.find('ack.select', 'u2050.SomeNewStructure', undefined, true))).toMatch(/Select_\d\.ogg$/); // BuildingSelect
    for (const [cue, ev] of [['ui.click', 'UiClick'], ['ui.queueAdd', 'UiQueueAdd'], ['ui.queueCancel', 'UiQueueCancel'], ['ui.placeOk', 'UiPlaceOk'], ['ui.placeInvalid', 'UiPlaceInvalid']] as const)
      expect(file(cat.find(cue, undefined)), cue).toMatch(new RegExp(`/${ev}_\\d\\.ogg$`));
    for (const side of ['Argent', 'Kiln', 'Fray'])
      expect(file(catalogFromAudio(doc, side).find('eva.insufficientFunds', undefined)), side).toBe(`audio/voice/Eva${side}_InsufficientFunds_1.ogg`);
    for (const unit of ['Trojan', 'Tick', 'VenomTick', 'Conductor', 'Razor', 'Sling', 'Lightwall', 'PulseBattery', 'RailBattery', 'RotaryTurret', 'FlakNest', 'SwarmDrone', 'CarpetBomber'])
      expect(file(cat.find('fire', 'u2050.Weapon_Any', `u2050.${unit}`)), unit).toBe(`pack:u2050-audio/audio/sfx/${unit}Weapon_1.ogg`);
    // abilities and special weapons by their ruleset ids (docs/plans/2050-abilities.md 2.6): the weapon's own sound, not the shooter's gun
    for (const [weapon, by] of [['Weapon_WardenStunGrenade', 'Warden'], ['Weapon_LancerPaintTarget', 'Lancer'], ['Weapon_WraithTimedCharge', 'Wraith'],
      ['Weapon_WraithRemoteCharge', 'Wraith'], ['Weapon_LumenDesignator', 'Lumen'], ['Weapon_LumenBeam', 'Lumen']] as const)
      expect(file(cat.find('fire', `u2050.${weapon}`, `u2050.${by}`)), weapon).toBe(`pack:u2050-audio/audio/sfx/${weapon}_1.ogg`);
    expect(file(cat.find('fire', 'u2050.Weapon_Rifle', 'u2050.Warden'))).toBe('pack:u2050-audio/audio/sfx/WardenWeapon_1.ogg');
    // the Lumen's ground beam (938e3c53) has its own short sound; its anti-air zaps and its designator keep theirs. It fires every 0.4 s: few voices, quiet
    expect(cat.find('fire', 'u2050.Weapon_LumenBeam', 'u2050.Lumen')?.id).toBe('Weapon_LumenBeam');
    expect(cat.find('fire', 'u2050.Weapon_LumenBeam', 'u2050.Lumen')?.files).toHaveLength(3);
    expect(cat.find('fire', 'u2050.Weapon_LumenDesignator', 'u2050.Lumen')?.id).toBe('Weapon_LumenDesignator');
    expect(file(cat.find('fire', 'u2050.Weapon_Laser', 'u2050.Lumen'))).toBe('pack:u2050-audio/audio/sfx/LumenWeapon_1.ogg');
    const beam = (await loadSkinAudioDoc(diskFetch))!.events.find((e) => e.id === 'Weapon_LumenBeam')!;
    expect(beam.limit).toBeLessThanOrEqual(2);
    expect(beam.volume).toBeLessThanOrEqual(60);
    for (const power of ['Ability_LancerPaintTarget', 'Ability_WraithTimedCharge', 'Ability_WraithRemoteCharge', 'Ability_SplicerDisableBuilding'])
      expect(file(cat.find('power.initiate', `u2050.${power}`)), power).toBe(`pack:u2050-audio/audio/sfx/${power}_1.ogg`);
    // hits by what was struck (solar.io, 2026-10-25): each object's own, a tank not a soldier not a building, and a class fallback
    for (const [t, cls] of [['Sabre', 'vehicle'], ['Anvil', 'vehicle'], ['Warden', 'infantry'], ['CommandHub', 'structure'], ['Comet', 'aircraft']] as const)
      expect(file(cat.find('hit', `u2050.${t}`, cls)), t).toBe(`pack:u2050-audio/audio/sfx/${t}Hit_1.ogg`);
    expect(file(cat.find('hit', 'u2050.NoSuchUnit', 'vehicle'))).toBe('pack:u2050-audio/audio/sfx/HitVehicle_1.ogg');
    // the projectile's own impact is no longer the light metal clank
    expect(file(cat.event?.('gen.sound.Hit.Laser') ?? null)).toMatch(/DiePoolImpactEnergy_\d\.ogg$/);
    // the new events carry the fields the engine obeys
    const ev = new Map(doc.events.map((e) => [e.id, e]));
    for (const id of ['WardenVoiceDie', 'CommandHubSelect', 'UiClick', 'TrojanWeapon', 'SabreHit', 'HitStructure']) {
      const e = ev.get(id)!;
      expect(e.limit, id).toBeGreaterThan(0);
      expect(e.type.length, id).toBeGreaterThan(0);
    }
    expect(ev.get('WardenVoiceDie')!.type).toContain('world');
    expect(ev.get('UiClick')!.type).toContain('ui');
  });

  it('has the economy sounds (2026-10-25): an income chime heard by the player alone, the cargo drone\'s fly-by, the announcer for every 2050 faction id, and a swarm drone that cannot stack', async () => {
    const doc = (await loadSkinAudioDoc(diskFetch))!;
    const ev = new Map(doc.events.map((e) => [e.id, e]));
    const cat = catalogFromAudio(doc, 'Argent', { fileRoot: `pack:${SKIN_AUDIO_DIR}/` });
    // income: a few takes, 2-D and the player's own, quiet and rare-voiced
    expect(cat.find('cash', undefined)?.files).toEqual([1, 2, 3].map((i) => `pack:u2050-audio/audio/sfx/CashReceived_${i}.ogg`));
    const cash = ev.get('CashReceived')!;
    expect(cash.type).toEqual(expect.arrayContaining(['ui', 'player']));
    expect(cash.type).not.toContain('world');
    expect(cash.limit).toBeGreaterThan(0);
    expect(cash.limit).toBeLessThanOrEqual(2);
    expect(cash.volume).toBeLessThanOrEqual(60);
    expect(cash.priority).toBe('low');
    // the Drop Pad's drone passes over the pad as it lets go of the crate; a bomber has no fly-by
    expect(cat.find('flyby', 'u2050.DropPadDrone')?.files[0]).toBe('pack:u2050-audio/audio/sfx/DropPadDroneFlyby_1.ogg');
    expect(cat.find('flyby', 'u2050.CarpetBomber')).toBeNull();
    expect(ev.get('DropPadDroneFlyby')!.type).toContain('world');
    expect(ev.get('DropPadDroneFlyby')!.limit).toBeLessThanOrEqual(2);
    // the low-power line, by the faction id the game starts with, is the pack's take for that side
    for (const side of ['Argent', 'Kiln', 'Fray'])
      expect(catalogFromAudio(doc, sideOfFaction(`u2050.Faction${side}`), { fileRoot: `pack:${SKIN_AUDIO_DIR}/` }).find('eva.lowPower', undefined)?.files[0], side).toBe(`pack:u2050-audio/audio/voice/Eva${side}_LowPower_1.ogg`);
    // a Conductor's four drones and itself fire every 0.4 s: few voices at once, quiet, short
    const swarm = ev.get('SwarmDroneWeapon')!;
    const conductor = ev.get('ConductorWeapon')!;
    expect(swarm.limit).toBeLessThanOrEqual(2);
    expect(conductor.limit).toBeLessThanOrEqual(2);
    expect(swarm.volume).toBeLessThanOrEqual(50);
    expect(conductor.volume).toBeLessThanOrEqual(60);
    expect(cat.find('fire', 'u2050.Weapon_DroneGun', 'u2050.SwarmDrone')?.id).toBe('SwarmDroneWeapon');
    expect(cat.find('fire', 'u2050.Weapon_DroneGun', 'u2050.Conductor')?.id).toBe('ConductorWeapon');
  });

  it('has the Null Directive combat and structure sounds (2026-10-26): shots, hits, structure selects, machine deaths, its voices and its announcer', async () => {
    const doc = (await loadSkinAudioDoc(diskFetch))!;
    const cat = catalogFromAudio(doc, 'NullDirective', { fileRoot: `pack:${SKIN_AUDIO_DIR}/` });
    const file = (h: { files: string[] } | null) => h?.files[0] ?? null;
    for (const [unit, weapon] of [['Stalker', 'Weapon_Rifle'], ['Ripper', 'Weapon_Rifle'], ['Packet', 'Weapon_AaMissile'], ['Sentinel', 'Weapon_TurretGun'], ['Spindle', 'Weapon_SpindleRifle'], ['Spindle', 'Weapon_SpindleHighDraw'], ['Phalanx', 'Weapon_PhalanxHammer'], ['Auger', 'Weapon_AugerDrill'], ['Mandate', 'Weapon_MandateGun'], ['Mandate', 'Weapon_MandateRockets']] as const)
      expect(file(cat.find('fire', `u2050.${weapon}`, `u2050.${unit}`)), unit).toBe(`pack:u2050-audio/audio/sfx/${unit}Weapon_1.ogg`);
    for (const unit of ['Mite', 'Stalker', 'Ripper', 'Packet', 'Assembler', 'Tote', 'Herald', 'Spindle', 'Phalanx', 'Auger', 'Mandate'])  // a hit on a machine is its own, not the class fallback
      expect(file(cat.find('hit', `u2050.${unit}`, 'infantry')), unit).toBe(`pack:u2050-audio/audio/sfx/${unit}Hit_1.ogg`);
    for (const s of ['Core', 'Reactor', 'Fabricator', 'Intake', 'Sentinel', 'Blackout']) {
      expect(file(cat.find('ack.select', `u2050.${s}`, undefined, true)), s).toBe(`pack:u2050-audio/audio/sfx/${s}Select_1.ogg`);
      expect(file(cat.find('hit', `u2050.${s}`, 'structure')), s).toBe(`pack:u2050-audio/audio/sfx/${s}Hit_1.ogg`);
    }
    for (const unit of ['Mite', 'Stalker', 'Ripper', 'Packet', 'Spindle', 'Phalanx', 'Auger']) expect(file(cat.find('death.unit', `u2050.${unit}`)), unit).toMatch(/\/DiePoolMachine_\d\.ogg$/);
    for (const unit of ['Assembler', 'Tote', 'Herald', 'Mandate']) expect(file(cat.find('death.unit', `u2050.${unit}`)), unit).toMatch(/\/DiePoolMachineHeavy_\d\.ogg$/);
    // treatment C of the pilot (2026-10-31): every unit's four kinds of line, and the announcer under the side the game names
    const ids = doc.events.map((e) => e.id);
    for (const unit of ['Mite', 'Assembler', 'Tote', 'Stalker', 'Ripper', 'Packet', 'Herald', 'Spindle', 'Phalanx', 'Auger', 'Mandate']) {
      expect(cat.find('ack.select', `u2050.${unit}`)?.files.length, unit).toBe(4);
      expect(cat.find('ack.move', `u2050.${unit}`)?.files.length, unit).toBe(4);
      expect(cat.find('ack.attack', `u2050.${unit}`)?.files.length, unit).toBe(4);
      expect(file(cat.find('eva.unitReady', `u2050.${unit}`)), unit).toBe(`pack:u2050-audio/audio/voice/${unit}VoiceCreate_1.ogg`);
    }
    expect(ids.filter((id) => /^EvaNullDirective_/.test(id)).length).toBe(18 + 3 + 3); // + the three brown-out tier lines (2026-11-02) and the three Blackout lines (2026-11-03)
    expect(cat.find('eva.hackIncoming', 'power')?.files[0]).toBe('pack:u2050-audio/audio/voice/EvaNullDirective_HackedPower_1.ogg');
    // the structure hums (2026-10-27): the three loops with a hum, found by the engine's own lookup; the other structures have none (and so make no loop), the audition names are not events
    expect(ids.filter((id) => /^(Core|Reactor|Fabricator|Intake|Sentinel|CommandHub|Depot)\w*(Ambien|Loop)/.test(id)).sort()).toEqual(['CoreAmbient', 'CoreAmbientDamaged', 'FabricatorAmbient', 'FabricatorAmbientDamaged', 'ReactorAmbient', 'ReactorAmbientDamaged']);
    for (const s of ['Core', 'Reactor', 'Fabricator']) {
      // the damaged hum (2026-11-08): found by the same lookup with the damaged state, a file and loop settings of its own; no state is the plain hum
      const dmg = cat.find('loop.start', `u2050.${s}`, 'damaged', true);
      expect(dmg?.id, s).toBe(`${s}AmbientDamaged`);
      expect(dmg?.files, s).toEqual([`pack:u2050-audio/audio/sfx/${s}AmbientDamaged_1.ogg`]);
      expect([dmg?.limit, dmg?.priority, dmg?.minRange, dmg?.maxRange, dmg?.shrouded], s).toEqual([1, 0, 40, 350, true]);
      const hit = cat.find('loop.start', `u2050.${s}`, undefined, true);
      expect(hit?.id, s).toBe(`${s}Ambient`);
      expect(hit?.files, s).toEqual([`pack:u2050-audio/audio/sfx/${s}Ambient_1.ogg`]);
      expect([hit?.limit, hit?.priority, hit?.minRange, hit?.maxRange, hit?.shrouded], s).toEqual([1, 0, 40, 350, true]);
    }
    for (const s of ['Intake', 'Sentinel', 'CommandHub', 'Depot']) expect(cat.find('loop.start', `u2050.${s}`, undefined, true), s).toBeNull();
    const missing: string[] = [];
    for (const e of doc.events.filter((x) => /^(Mite|Assembler|Tote|Stalker|Ripper|Packet|Herald|Spindle|Phalanx|Auger|Mandate|Core|Reactor|Fabricator|Intake|Sentinel|Blackout)(Weapon|Hit|Select|Die|Ambient|AmbientDamaged)$/.test(x.id)))
      for (const f of e.files) if ((await skinAudioUrl(f)) === null) missing.push(f);
    expect(missing).toEqual([]);
  });

  it('has the three Aggressive vehicles (2026-10-31): a voice, a hit of its own and a heavy death, with every file in the bundle', async () => {
    const doc = (await loadSkinAudioDoc(diskFetch))!;
    for (const [side, unit] of [['Argent', 'ForwardRelay'], ['Kiln', 'ForgeCrawler'], ['Fray', 'WarRig']] as const) {
      const cat = catalogFromAudio(doc, side, { fileRoot: `pack:${SKIN_AUDIO_DIR}/` });
      const id = `u2050.${unit}`;
      expect(cat.find('ack.select', id)?.files.length, unit).toBe(4);
      expect(cat.find('ack.move', id)?.files.length, unit).toBe(4);
      expect(cat.find('ack.attack', id)?.files.length, unit).toBe(4);
      expect(cat.find('eva.unitReady', id)?.files, unit).toEqual([`pack:u2050-audio/audio/voice/${unit}VoiceCreate_1.ogg`]);
      expect(cat.find('hit', id, 'vehicle')?.files[0], unit).toBe(`pack:u2050-audio/audio/sfx/${unit}Hit_1.ogg`);
      expect(cat.find('death.unit', id)?.files[0], unit).toMatch(/\/DiePoolHeavy_\d\.ogg$/);
    }
    const missing: string[] = [];
    for (const e of doc.events.filter((x) => /^(ForwardRelay|ForgeCrawler|WarRig)/.test(x.id)))
      for (const f of e.files) if ((await skinAudioUrl(f)) === null) missing.push(f);
    expect(missing).toEqual([]);
  });

  it('has the hacking, Firewall and mode sounds (2026-10-27): the stings for every side, an announcer line per category for Argent, Kiln and Fray, and the sting alone for Null Directive', async () => {
    const doc = (await loadSkinAudioDoc(diskFetch))!;
    const root = `pack:${SKIN_AUDIO_DIR}/`;
    const stings = [['hack.incoming', 'power', 'HackIncoming'], ['hack.launch', 'power', 'HackLaunch'], ['hack.restored', 'power', 'HackRestored'],
      ['hack.firewall', 'u2050.Upgrade_FirewallI', 'Firewall'], ['ui.modePick', 'defensive', 'ModePickDefensive'], ['ui.modePick', 'aggressive', 'ModePickAggressive']] as const;
    const categories = ['power', 'supply', 'production', 'defences', 'radar', 'cash'];
    for (const side of ['Argent', 'Kiln', 'Fray', 'NullDirective']) {
      const cat = catalogFromAudio(doc, side, { fileRoot: root });
      for (const [cue, variant, id] of stings) {
        const hit = cat.find(cue, variant);
        expect(hit?.id, `${side} ${cue}`).toBe(id);
        expect(hit?.files.length, `${side} ${id}`).toBe(3);
        expect([hit?.limit, hit?.minRange, hit?.maxRange, hit?.speech], `${side} ${id}`).toEqual([1, 0, 0, false]);
      }
      for (const c of categories) {
        const hit = cat.find('eva.hackIncoming', c);
        expect(hit?.id, `${side} ${c}`).toBe(`Eva${side}_Hacked${c[0]!.toUpperCase()}${c.slice(1)}`);
        expect(hit?.speech, `${side} ${c}`).toBe(true);
      }
      for (const [cue, id] of [['eva.hackLaunched', 'HackLaunched'], ['eva.systemsRestored', 'SystemsRestored']] as const)
        expect(cat.find(cue, 'power')?.id ?? null, `${side} ${cue}`).toBe(`Eva${side}_${id}`);
      expect(cat.find('eva.upgradeComplete', 'u2050.Upgrade_MeshFirewallII')?.id ?? null, side).toBe(`Eva${side}_FirewallOnline`);
      expect(cat.find('eva.upgradeComplete', 'u2050.Upgrade_Armour')?.id ?? null, side).toBe(`Eva${side}_UpgradeComplete`);
    }
    // an unknown category falls back to the side's generic line
    expect(catalogFromAudio(doc, 'Kiln', { fileRoot: root }).find('eva.hackIncoming', 'weather')?.id).toBe('EvaKiln_HackIncoming');
    const missing: string[] = [];
    for (const e of doc.events.filter((x) => /^(Hack|Firewall|ModePick|Eva\w+_(Hack|SystemsRestored|FirewallOnline))/.test(x.id)))
      for (const f of e.files) if ((await skinAudioUrl(f)) === null) missing.push(f);
    expect(missing).toEqual([]);
    expect(doc.events.filter((x) => /^(Hack|Firewall|ModePick|Eva\w+_(Hack|SystemsRestored|FirewallOnline))/.test(x.id)).length).toBe(6 + 40);
  });

  it('reads a pack sample by its catalogue path, and leaves files of other roots to the caller', async () => {
    const bytes = await readSkinAudioFile('pack:u2050-audio/audio/sfx/SabreWeapon_1.ogg', 'pack:', diskFetch);
    expect(bytes).not.toBeNull();
    expect(new TextDecoder().decode(bytes!.slice(0, 4))).toBe('OggS');
    expect(await readSkinAudioFile('audio/sounds/vcruweaa.wav', 'pack:', diskFetch)).toBeNull();
    await expect(readSkinAudioFile('pack:u2050-audio/audio/sfx/NoSuch_1.ogg', 'pack:', diskFetch)).rejects.toThrow('no skin sample');
  });

  it('the pack dir exists on disk (built by tools/audio/pack.py)', () => {
    expect(readFileSync(`${PACK}pack.json`, 'utf8')).toContain('u2050.audio');
  });
});

describe('the 2050 game asks for its own sounds', () => {
  it('start2050 installs the 2050 audio pack as the whole catalogue', async () => {
    const { start2050, sabreSkins } = await import('../src/games/placeholder2050');
    const calls: string[] = [];
    const host = {
      altSkins: null as unknown,
      beginFixtureSkirmish: async () => { calls.push('skirmish'); },
      useSkinAudioOnly: async () => { calls.push('audio'); },
    };
    await start2050(host as never, new URLSearchParams('game=2050&rules=fixture'), sabreSkins({}));
    expect(calls).toContain('audio');
  });
});

describe('the 2050 pack music (solar.io\'s picks, 2026-10-25)', () => {
  it('names electric_stream for the menu, strange_experiments for the setup and a six-track playlist for the game, each file in the bundle; the score screen and the stings have their own', async () => {
    const doc = (await loadSkinAudioDoc(diskFetch))!;
    const cat = catalogFromAudio(doc, 'Argent', { fileRoot: `pack:${SKIN_AUDIO_DIR}/` });
    expect(cat.music?.('menu')?.files).toEqual(['pack:u2050-audio/audio/music/electric_stream_180bpm.ogg']);
    expect(cat.music?.('setup')?.files).toEqual(['pack:u2050-audio/audio/music/strange_experiments_80bpm.ogg']);
    const game = cat.music?.('game')?.files ?? [];
    expect(game.map((f) => f.replace(/^.*\/music\//, '').replace(/\.ogg$/, '')).sort()).toEqual(
      ['jumping_cyborg_110bpm', 'new_factory_129bpm_0', 'system_overload_154bpm', 'the_casino_120bpm', 'through_the_sewers_1766bpm', 'welcome_mix_110bpm']);
    expect(cat.music?.('score')?.files).toEqual(['pack:u2050-audio/audio/music/score_test_subject_0.ogg']);
    expect(cat.music?.('victory')?.files).toEqual(['pack:u2050-audio/audio/music/victory_jumping_cyborg.ogg']);
    expect(cat.music?.('defeat')?.files).toEqual(['pack:u2050-audio/audio/music/defeat_system_overload.ogg']);
    for (const state of ['menu', 'setup', 'game'] as const) {
      for (const f of cat.music?.(state)?.files ?? []) {
        const bytes = await readSkinAudioFile(f, 'pack:', diskFetch);
        expect(String.fromCharCode(...(bytes?.subarray(0, 4) ?? [])), f).toBe('OggS');
        expect(bytes!.length, f).toBeGreaterThan(500_000); // a real track, not a stub
      }
    }
  });

  it('is credited in the pack CREDITS.md', () => {
    const credits = readFileSync(`${PACK}CREDITS.md`, 'utf8');
    expect(credits).toMatch(/T&T Free Cyberpunk Pack 2\*\* by Alexander Ehlers.*CC0 1\.0.*AI Fight, Electric Stream.*Night Club Chill.*The Casino/);
  });
});

describe('the pack\'s music.json (gen.music/1, the in-match music player)', () => {
  it('parses clean, every track file is in the bundle, the menu and setup keep their one track and the game list is the six rated 4 to 5', async () => {
    const url = await skinAudioUrl('audio/music.json');
    expect(url).not.toBeNull();
    const doc = parseMusicDoc(await (await diskFetch(url!)).json())!;
    expect(doc.warnings).toEqual([]);
    expect(doc.tracks).toHaveLength(11); // ten for the match player plus the score loop
    const missing: string[] = [];
    for (const t of doc.tracks) if ((await skinAudioUrl(t.file)) === null) missing.push(t.file);
    expect(missing).toEqual([]);
    expect(doc.defaults.menu).toEqual(['electric_stream']);
    expect(doc.defaults.setup).toEqual(['strange_experiments']);
    expect(doc.defaults.score).toEqual(['score_test_subject_0']);
    expect(doc.defaults.game).toEqual(['jumping_cyborg', 'through_the_sewers', 'welcome_mix', 'system_overload', 'new_factory', 'the_casino']);
    const by = new Map(doc.tracks.map((t) => [t.id, t]));
    for (const id of ['night_club_chill', 'ai_fight', 'electric_stream', 'strange_experiments']) {
      expect(by.get(id)!.defaultOn, id).toBe(false);
      expect(by.get(id)!.contexts, id).toContain('game');
    }
    for (const id of doc.defaults.game) expect(by.get(id)!.defaultOn, id).toBe(true);
    for (const t of doc.tracks) expect(t.licence, t.id).toBe('CC0 1.0'); // a CC-BY track would also need its `credit` line
  });

  it('the event the catalogue keeps for each screen names the same files as the defaults', async () => {
    const events = new Map((await loadSkinAudioDoc(diskFetch))!.events.map((e) => [e.id, e.files]));
    const doc = parseMusicDoc(await (await diskFetch((await skinAudioUrl('audio/music.json'))!)).json())!;
    const file = (id: string) => doc.tracks.find((t) => t.id === id)!.file;
    expect(events.get('MusicMenu')).toEqual(doc.defaults.menu.map(file));
    expect(events.get('MusicSetup')).toEqual(doc.defaults.setup.map(file));
    expect(events.get('MusicGame')).toEqual(doc.defaults.game.map(file));
    expect(events.get('MusicScore')).toEqual(doc.defaults.score.map(file));
  });

  it('the pack carries MusicVictory, MusicDefeat and MusicScore, each naming a real Ogg file of the right length (the old pack had none of the three)', async () => {
    const events = new Map((await loadSkinAudioDoc(diskFetch))!.events.map((e) => [e.id, e.files]));
    // hardcoded: the file each event plays, and the seconds solar.io's cut runs (the stings include their ~2 s ending)
    const want: [string, string, number][] = [
      ['MusicVictory', 'audio/music/victory_jumping_cyborg.ogg', 11.03],
      ['MusicDefeat', 'audio/music/defeat_system_overload.ogg', 8.53],
      ['MusicScore', 'audio/music/score_test_subject_0.ogg', 44.14],
    ];
    for (const [id, file, seconds] of want) {
      expect(events.get(id), id).toEqual([file]);
      const url = await skinAudioUrl(file);
      expect(url, file).not.toBeNull();
      const bytes = new Uint8Array(await (await diskFetch(url!)).arrayBuffer());
      expect(new TextDecoder().decode(bytes.slice(0, 4)), file).toBe('OggS');
      // the last Ogg page's granule position (48 kHz samples) is the length
      let last = -1;
      for (let i = bytes.length - 14; i >= 0; i--) if (bytes[i] === 0x4f && bytes[i + 1] === 0x67 && bytes[i + 2] === 0x67 && bytes[i + 3] === 0x53) { last = i; break; }
      const dv = new DataView(bytes.buffer, bytes.byteOffset + last + 6, 8);
      const granule = Number(dv.getBigUint64(0, true));
      expect(granule / 48000, file).toBeCloseTo(seconds, 0);
    }
  });
});
