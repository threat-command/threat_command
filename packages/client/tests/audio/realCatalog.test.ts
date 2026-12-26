// The install's audio catalogue as the game's sound lookup (src/audio/realCatalog.ts): the naming convention that links a cue to an event, EVA by the viewer's side, and the
// real stock catalogue (GEN_PACKS) resolving the core roster. Expected values are typed by hand from the event names the stock install uses (SoundEffects.ini, Voice.ini, Eva.ini).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AudioEventsV0, AudioEventV0 } from '@threat-command/packs';
import { validateAudioEvents } from '@threat-command/packs';
import { catalogFromAudio, layeredCatalog, sideOfFaction, unitStems } from '../../src/audio/realCatalog';
import { realPacks } from '../../../../tests/realData';

const ev = (id: string, files: string[], over: Partial<AudioEventV0> = {}): AudioEventV0 => ({
  id, kind: 'sound', files, filesMorning: [], filesEvening: [], filesNight: [], attack: [], decay: [], volume: 70, minVolume: 40, volumeShift: 0, pitchShift: [0, 0], delayMs: [0, 0],
  limit: 3, loopCount: 0, priority: 'normal', control: [], type: [], minRange: 0, maxRange: 0, lowPassCutoff: 0, ...over,
});
const doc: AudioEventsV0 = {
  schema: 'gen.audio/0',
  events: [
    ev('CrusaderTankVoiceSelect', ['audio/sounds/vcrusea.wav', 'audio/sounds/vcruseb.wav'], { volume: 110, limit: 0 }),
    ev('CrusaderTankVoiceMove', ['audio/sounds/vcrusma.wav']),
    ev('CrusaderTankWeapon', ['audio/sounds/wcrus.wav'], { limit: 2 }),
    ev('DozerUSAVoiceSelect', ['audio/sounds/vdozusa.wav']),
    ev('DozerChinaVoiceSelect', ['audio/sounds/vdozchi.wav']),
    ev('RangerWeapon', ['audio/sounds/wrang.wav']),
    ev('PatriotBatteryWeapon', ['audio/sounds/wpat.wav']),
    ev('RangerVoiceCreate', ['audio/sounds/vrangcr.wav']),
    ev('BuildingDie', ['audio/sounds/bdie.wav']),
    ev('CrusaderTankDie', ['audio/sounds/cdie.wav']),
    ev('EvaUSA_LowPower', ['audio/speech/eupower.wav'], { kind: 'dialog' }),
    ev('EvaChina_LowPower', ['audio/speech/ecpower.wav'], { kind: 'dialog' }),
    ev('RadarNotifyUnitUnderAttack', ['audio/sounds/radar.wav']),
  ],
  eva: [{
    id: 'LowPower', priority: 2, timeBetweenChecksMs: 120000, expirationTimeMs: 5000,
    sideSounds: [{ side: 'America', sounds: ['EvaUSA_LowPower'] }, { side: 'AmericaLaserGeneral', sounds: ['EvaUSA_LowPower'] }, { side: 'China', sounds: ['EvaChina_LowPower'] }],
  }],
  misc: [{ key: 'radarNotifyUnitUnderAttackSound', event: 'RadarNotifyUnitUnderAttack' }],
};

describe('unitStems', () => {
  it('drops the ruleset prefix, a general prefix and the faction word, then offers the class word either side', () => {
    expect(unitStems('zh.AmericaTankCrusader')).toEqual(expect.arrayContaining(['TankCrusader', 'Crusader', 'CrusaderTank']));
    expect(unitStems('zh.AirF_AmericaJetRaptor')).toEqual(expect.arrayContaining(['JetRaptor', 'Raptor', 'RaptorJet']));
    expect(unitStems('zh.ChinaVehicleDozer')).toEqual(expect.arrayContaining(['Dozer', 'DozerChina']));
    expect(unitStems('zh.AmericaVehicleDozer')).toEqual(expect.arrayContaining(['Dozer', 'DozerUSA']));
  });
});

describe('the catalogue as a lookup', () => {
  const cat = catalogFromAudio(doc, 'America');

  it('a unit\'s voice is the <Unit>Voice<Kind> event: files, volume as a fraction (110 percent is 1.1), a limit of 0 becomes the default of 6', () => {
    expect(cat.find('ack.select', 'zh.AmericaTankCrusader')).toMatchObject({ files: ['audio/sounds/vcrusea.wav', 'audio/sounds/vcruseb.wav'], volume: 1.1, limit: 6 });
    expect(cat.find('ack.move', 'zh.AmericaTankCrusader')?.files).toEqual(['audio/sounds/vcrusma.wav']);
    expect(cat.find('eva.unitReady', 'zh.AmericaInfantryRanger')?.files).toEqual(['audio/sounds/vrangcr.wav']);
    expect(cat.find('ack.attack', 'zh.AmericaTankCrusader')).toBeNull(); // no VoiceAttack event in this catalogue: the stand-in plays
  });

  it('the two dozers have their own events (DozerUSA, DozerChina)', () => {
    expect(cat.find('ack.select', 'zh.AmericaVehicleDozer')?.files).toEqual(['audio/sounds/vdozusa.wav']);
    expect(cat.find('ack.select', 'zh.ChinaVehicleDozer')?.files).toEqual(['audio/sounds/vdozchi.wav']);
  });

  it('a shot is the shooter\'s <Unit>Weapon, whatever the weapon id is called', () => {
    expect(cat.find('fire', 'zh.CrusaderTankGun', 'zh.AmericaTankCrusader')).toMatchObject({ files: ['audio/sounds/wcrus.wav'], volume: 0.7, limit: 2 });
    expect(cat.find('fire', 'zh.PatriotMissileWeapon', 'zh.AmericaPatriotBattery')?.files).toEqual(['audio/sounds/wpat.wav']);
    expect(cat.find('fire', 'zh.RangerAdvancedCombatRifle', 'zh.AmericaInfantryRanger')?.files).toEqual(['audio/sounds/wrang.wav']);
    expect(cat.find('fire', 'zh.SomethingElse', 'zh.AmericaVehicleHumvee')).toBeNull();
  });

  it('deaths: a structure is BuildingDie, a unit its <Unit>Die', () => {
    expect(cat.find('death.structure', 'zh.AmericaPowerPlant')?.files).toEqual(['audio/sounds/bdie.wav']);
    expect(cat.find('death.unit', 'zh.AmericaTankCrusader')?.files).toEqual(['audio/sounds/cdie.wav']);
    expect(cat.find('death.unit', 'zh.ChinaTankBattleMaster')).toBeNull();
  });

  it('EVA speaks for the viewer\'s side: America and its generals one line, China another, an unknown side nothing', () => {
    expect(cat.find('eva.lowPower', undefined)?.files).toEqual(['audio/speech/eupower.wav']);
    expect(catalogFromAudio(doc, 'AmericaLaserGeneral').find('eva.lowPower', undefined)?.files).toEqual(['audio/speech/eupower.wav']);
    expect(catalogFromAudio(doc, 'China').find('eva.lowPower', undefined)?.files).toEqual(['audio/speech/ecpower.wav']);
    expect(catalogFromAudio(doc, 'GLA').find('eva.lowPower', undefined)).toBeNull();
    expect(catalogFromAudio(doc, null).find('eva.lowPower', undefined)).toBeNull();
  });

  it('the unit-under-attack cue is the radar notification of MiscAudio.ini', () => {
    expect(cat.find('eva.unitUnderAttack', undefined)?.files).toEqual(['audio/sounds/radar.wav']);
  });

  it('a cue the catalogue has no event for is null (the stand-in plays)', () => {
    expect(cat.find('eva.victory', undefined)).toBeNull();
    expect(cat.find('no.such.cue', 'x')).toBeNull();
  });

  it('sideOfFaction reads the side off a faction id', () => {
    expect(sideOfFaction('zh.FactionAmericaAirForceGeneral')).toBe('AmericaAirForceGeneral');
    expect(sideOfFaction('zh.FactionChina')).toBe('China');
    expect(sideOfFaction(undefined)).toBeNull();
    // the 2050 pack prefix holds digits: with `[a-z]+\.` the side stayed `u2050.FactionArgent`, the announcer found no lines, and every EVA line played the stand-in tone
    expect(sideOfFaction('u2050.FactionArgent')).toBe('Argent');
    expect(sideOfFaction('u2050.FactionFray')).toBe('Fray');
  });

  it('the 2050 viewer\'s announcer resolves from the faction id the game starts with (not a stand-in)', () => {
    const argent = catalogFromAudio(skinDoc, sideOfFaction('u2050.FactionArgent'), { fileRoot: ROOT });
    expect(argent.find('eva.lowPower', undefined)?.files[0]).toBe(`${ROOT}audio/voice/EvaArgent_LowPower_1.ogg`);
  });

  it('income and the cargo drone\'s fly-by exist only in a skin catalogue: the install\'s lookups for them stay empty', () => {
    const extra = [ev('CashReceived', ['audio/sfx/CashReceived_1.ogg']), ev('DropPadDroneFlyby', ['audio/sfx/DropPadDroneFlyby_1.ogg'])];
    const skin = catalogFromAudio({ ...skinDoc, events: [...skinDoc.events, ...extra] }, 'Argent', { fileRoot: ROOT });
    expect(skin.find('cash', undefined)?.files).toEqual([`${ROOT}audio/sfx/CashReceived_1.ogg`]);
    expect(skin.find('flyby', 'u2050.DropPadDrone')?.files).toEqual([`${ROOT}audio/sfx/DropPadDroneFlyby_1.ogg`]);
    expect(skin.find('flyby', 'u2050.CarpetBomber')).toBeNull(); // another delivery aircraft: no fly-by of its own
    expect(skin.find('flyby', undefined)).toBeNull();
    const install = catalogFromAudio({ ...doc, events: [...doc.events, ...extra] }, 'America');
    expect(install.find('cash', undefined)).toBeNull();
    expect(install.find('flyby', 'u2050.DropPadDrone')).toBeNull();
  });
});

const real = realPacks({ label: 'stock audio catalogue', need: ['zh-skin/audio/events.json', 'zh-rules/rules/objects.json'] });
const PACKS = real.dir;
const eventsFile = join(PACKS, 'zh-skin', 'audio', 'events.json');
const rosterFile = join(PACKS, 'zh-rules', 'rules', 'objects.json');
const haveReal = existsSync(eventsFile) && existsSync(rosterFile);

describe.skipIf(!haveReal && process.env.GEN_REAL_REQUIRED !== '1')('the stock catalogue', () => {
  it('resolves the select and move voice of every unit of the core roster, the weapon sound of most of what fires, and the EVA lines of both sides (literal counts read off the files)', () => {
    expect(haveReal, `no audio events at ${eventsFile}`).toBe(true);
    const audio = JSON.parse(readFileSync(eventsFile, 'utf8')) as AudioEventsV0;
    const objects = new Map((JSON.parse(readFileSync(rosterFile, 'utf8')) as { entries: { id: string; kinds: string[]; weaponSets: { weapons: { ref: string }[] }[] }[] }).entries.map((o) => [o.id, o]));
    const roster = (JSON.parse(readFileSync(new URL('../../../../content/rosters/zh-core-m6.json', import.meta.url), 'utf8')) as { objects: string[] }).objects;
    const units = roster.filter((id) => objects.get(id) !== undefined && !(objects.get(id)?.kinds ?? []).includes('structure'));
    expect(units).toHaveLength(18);
    const cat = catalogFromAudio(audio, 'America');
    const noSelect = units.filter((u) => cat.find('ack.select', u) === null);
    const noMove = units.filter((u) => cat.find('ack.move', u) === null);
    expect(noSelect).toEqual([]);
    expect(noMove).toEqual([]);
    // every file the hits name is in the document (the importer wrote them: the lookup never invents a path)
    const files = new Set(audio.events.flatMap((e) => e.files));
    for (const u of units) for (const f of cat.find('ack.select', u)?.files ?? []) expect(files.has(f), f).toBe(true);
    // a shot: the shooter's own <Unit>Weapon for the infantry and tanks that have one
    for (const [shooter, weapon, file] of [
      ['zh.AmericaInfantryRanger', 'zh.RangerAdvancedCombatRifle', 'RangerWeapon'],
      ['zh.AmericaVehicleHumvee', 'zh.HumveeMachineGun', 'HumveeWeapon'],
      ['zh.AmericaPatriotBattery', 'zh.PatriotMissileWeapon', 'PatriotBatteryWeapon'],
    ] as const) {
      const want = audio.events.find((e) => e.id === file)?.files;
      expect(want?.length ?? 0, file).toBeGreaterThan(0);
      expect(cat.find('fire', weapon, shooter)?.files, shooter).toEqual(want);
    }
    for (const side of ['America', 'AmericaLaserGeneral', 'China', 'ChinaTankGeneral']) {
      for (const cue of ['eva.baseUnderAttack', 'eva.lowPower', 'eva.upgradeComplete']) {
        const h = catalogFromAudio(audio, side).find(cue, undefined);
        expect(h, `${side} ${cue}`).not.toBeNull();
        // the stock BaseUnderAttack is a unit's voice line (RangerVoiceBaseAttack, RedGuardVoiceBaseAttack), the other two are announcer dialogs
        expect(h?.files[0]?.startsWith(cue === 'eva.baseUnderAttack' ? 'audio/sounds/' : 'audio/speech/'), `${side} ${cue} ${h?.files[0]}`).toBe(true);
      }
    }
  });
});

// The 2050 game's catalogue (tools/audio/pack.py, docs/skins/2050/audio.md "In the game"): a `skin` marker, units found by their ruleset names, the announcer by the viewer's own side.
const skinDoc: AudioEventsV0 = {
  schema: 'gen.audio/0',
  events: [
    ev('EvaArgent_LowPower', ['audio/voice/EvaArgent_LowPower_1.ogg', 'audio/voice/EvaArgent_LowPower_2.ogg'], { kind: 'dialog', volume: 100 }),
    ev('EvaArgent_UnitUnderAttack', ['audio/voice/EvaArgent_UnitUnderAttack_1.ogg'], { kind: 'dialog' }),
    ev('EvaArgent_Victory', ['audio/voice/EvaArgent_Victory_1.ogg'], { kind: 'dialog' }),
    ev('EvaKiln_LowPower', ['audio/voice/EvaKiln_LowPower_1.ogg'], { kind: 'dialog' }),
    ev('GlareVoiceSelect', ['audio/voice/GlareVoiceSelect_1.ogg']),
    ev('SabreVoiceMove', ['audio/voice/SabreVoiceMove_1.ogg']),
    ev('SabreVoiceSelect', ['audio/voice/SabreVoiceSelect_1.ogg', 'audio/voice/SabreVoiceSelect_2.ogg'], { volume: 90, limit: 0 }),
    ev('WraithVoiceDie', ['audio/voice/WraithVoiceDie_1.ogg']),
  ],
  eva: [
    { id: 'LowPower', priority: 1, timeBetweenChecksMs: 0, expirationTimeMs: -1, sideSounds: [{ side: 'Argent', sounds: ['EvaArgent_LowPower'] }, { side: 'Kiln', sounds: ['EvaKiln_LowPower'] }] },
    { id: 'UnitUnderAttack', priority: 1, timeBetweenChecksMs: 0, expirationTimeMs: -1, sideSounds: [{ side: 'Argent', sounds: ['EvaArgent_UnitUnderAttack'] }] },
    { id: 'Victory', priority: 1, timeBetweenChecksMs: 0, expirationTimeMs: -1, sideSounds: [{ side: 'Argent', sounds: ['EvaArgent_Victory'] }] },
  ],
  misc: [],
  skin: {},
};
const ROOT = 'pack:u2050-audio/';

describe('the 2050 game\'s catalogue', () => {
  it('unitStems takes a pack prefix with digits off (u2050.Sabre is Sabre)', () => {
    expect(unitStems('u2050.Sabre')[0]).toBe('Sabre');
  });

  it('a 2050 unit is found by its ruleset name and the files carry the pack root; a Zero Hour template is not re-voiced', () => {
    const cat = catalogFromAudio(skinDoc, 'Argent', { fileRoot: ROOT });
    expect(cat.find('ack.select', 'u2050.Sabre')).toMatchObject({ files: [`${ROOT}audio/voice/SabreVoiceSelect_1.ogg`, `${ROOT}audio/voice/SabreVoiceSelect_2.ogg`], volume: 0.9, limit: 6 });
    expect(cat.find('ack.move', 'u2050.Sabre')?.files).toEqual([`${ROOT}audio/voice/SabreVoiceMove_1.ogg`]);
    expect(cat.find('ack.select', 'u2050.Glare')?.files).toEqual([`${ROOT}audio/voice/GlareVoiceSelect_1.ogg`]);
    expect(cat.find('death.unit', 'u2050.Wraith')?.files).toEqual([`${ROOT}audio/voice/WraithVoiceDie_1.ogg`]);
    expect(cat.find('ack.select', 'u2050.Dart')).toBeNull();
    // the pack no longer maps a Zero Hour template onto a 2050 voice: the Crusader is not the Sabre, the Burton is not the Wraith
    expect(cat.find('ack.select', 'zh.AmericaTankCrusader')).toBeNull();
    expect(cat.find('ack.select', 'zh.Lazr_AmericaTankCrusader')).toBeNull();
    expect(cat.find('death.unit', 'zh.AmericaInfantryColonelBurton')).toBeNull();
  });

  it('the announcer is the viewer\'s own 2050 side, including the lines the install has no EvaEvent for; a Zero Hour side hears nothing', () => {
    const argent = catalogFromAudio(skinDoc, sideOfFaction('u2050.FactionArgent'), { fileRoot: ROOT });
    expect(argent.find('eva.lowPower', undefined)?.files[0]).toBe(`${ROOT}audio/voice/EvaArgent_LowPower_1.ogg`);
    expect(argent.find('eva.unitUnderAttack', undefined)?.files).toEqual([`${ROOT}audio/voice/EvaArgent_UnitUnderAttack_1.ogg`]);
    expect(argent.find('eva.victory', undefined)?.files).toEqual([`${ROOT}audio/voice/EvaArgent_Victory_1.ogg`]);
    expect(catalogFromAudio(skinDoc, 'Kiln').find('eva.lowPower', undefined)?.files).toEqual(['audio/voice/EvaKiln_LowPower_1.ogg']);
    expect(catalogFromAudio(skinDoc, 'Fray').find('eva.lowPower', undefined)).toBeNull();
    expect(catalogFromAudio(skinDoc, 'America').find('eva.lowPower', undefined)).toBeNull(); // no America -> Argent table any more
    expect(catalogFromAudio(skinDoc, 'AmericaAirForceGeneral').find('eva.lowPower', undefined)).toBeNull();
  });

  it('a unit\'s weapon and death sounds are its own <Unit>Weapon and <Unit>Die; a structure dies as BuildingDie', () => {
    const armed: AudioEventsV0 = {
      ...skinDoc,
      events: [...skinDoc.events, ev('SabreWeapon', ['audio/sfx/SabreWeapon_1.ogg']), ev('SabreDie', ['audio/sfx/DiePoolHeavy_1.ogg']), ev('BuildingDie', ['audio/sfx/DiePoolBuilding_1.ogg'])],
    };
    const cat = catalogFromAudio(armed, 'Argent', { fileRoot: ROOT });
    expect(cat.find('fire', 'u2050.Weapon_Coilgun', 'u2050.Sabre')?.files).toEqual([`${ROOT}audio/sfx/SabreWeapon_1.ogg`]);
    expect(cat.find('death.unit', 'u2050.Sabre')?.files).toEqual([`${ROOT}audio/sfx/DiePoolHeavy_1.ogg`]);
    expect(cat.find('death.structure', 'u2050.CommandHub')?.files).toEqual([`${ROOT}audio/sfx/DiePoolBuilding_1.ogg`]);
    expect(cat.find('fire', 'zh.CrusaderTankGun', 'zh.AmericaTankCrusader')).toBeNull(); // the Zero Hour Crusader does not fire as the Sabre
  });

  it('a skin names a special weapon and an ability by their ids: the weapon\'s own sound beats the shooter\'s gun; the install keeps its order', () => {
    // docs/plans/2050-abilities.md 2.6: the stun grenade, the laser paint, the breach charges
    const skin: AudioEventsV0 = {
      ...skinDoc,
      events: [...skinDoc.events, ev('WardenWeapon', ['audio/sfx/WardenWeapon_1.ogg']), ev('Weapon_WardenStunGrenade', ['audio/sfx/Weapon_WardenStunGrenade_1.ogg']),
        ev('Ability_LancerPaintTarget', ['audio/sfx/Ability_LancerPaintTarget_1.ogg'])],
    };
    const cat = catalogFromAudio(skin, 'Argent');
    expect(cat.find('fire', 'u2050.Weapon_WardenStunGrenade', 'u2050.Warden')?.files).toEqual(['audio/sfx/Weapon_WardenStunGrenade_1.ogg']);
    expect(cat.find('fire', 'u2050.Weapon_Rifle', 'u2050.Warden')?.files).toEqual(['audio/sfx/WardenWeapon_1.ogg']); // its everyday gun
    expect(cat.find('power.initiate', 'u2050.Ability_LancerPaintTarget')?.files).toEqual(['audio/sfx/Ability_LancerPaintTarget_1.ogg']);
    expect(cat.find('power.initiate', 'u2050.Ability_Unknown')).toBeNull();
    // the install (no skin block): the same events are found shooter first, as before
    const { skin: _drop, ...plain } = skin;
    const zh = catalogFromAudio(plain as AudioEventsV0, 'America');
    expect(zh.find('fire', 'u2050.Weapon_WardenStunGrenade', 'u2050.Warden')?.files).toEqual(['audio/sfx/WardenWeapon_1.ogg']);
    expect(zh.find('power.initiate', 'u2050.Ability_LancerPaintTarget')).toBeNull();
  });

  it('a hit is the struck template\'s own <Unit>Hit, else its class\'s Hit<Class>; the install has none (the Zero Hour game keeps its own sounds)', () => {
    const skin: AudioEventsV0 = { ...skinDoc, events: [...skinDoc.events, ev('SabreHit', ['audio/sfx/SabreHit_1.ogg']), ev('HitVehicle', ['audio/sfx/HitVehicle_1.ogg'])] };
    const cat = catalogFromAudio(skin, 'Argent');
    expect(cat.find('hit', 'u2050.Sabre', 'vehicle')?.files).toEqual(['audio/sfx/SabreHit_1.ogg']);
    expect(cat.find('hit', 'u2050.Dart', 'vehicle')?.files).toEqual(['audio/sfx/HitVehicle_1.ogg']);
    expect(cat.find('hit', 'u2050.Warden', 'infantry')).toBeNull();
    expect(catalogFromAudio(doc, 'America').find('hit', 'zh.AmericaTankCrusader', 'vehicle')).toBeNull();
  });

  it('layered over a base: the skin first, the base for what the skin lacks', () => {
    const cat = layeredCatalog(catalogFromAudio(skinDoc, 'Argent', { fileRoot: ROOT }), catalogFromAudio(doc, 'America'));
    expect(cat.find('ack.select', 'u2050.Sabre')?.files[0]).toBe(`${ROOT}audio/voice/SabreVoiceSelect_1.ogg`);
    expect(cat.find('fire', 'zh.CrusaderTankGun', 'zh.AmericaTankCrusader')?.files).toEqual(['audio/sounds/wcrus.wav']);
    expect(cat.find('ack.select', 'zh.AmericaVehicleDozer')?.files).toEqual(['audio/sounds/vdozusa.wav']);
    expect(cat.find('eva.lowPower', undefined)?.files[0]).toBe(`${ROOT}audio/voice/EvaArgent_LowPower_1.ogg`);
  });
});

// The built pack (content/packs/u2050-audio, written by `python3 tools/audio/pack.py <takes> content/packs/u2050-audio`).
const SKIN_PACK = process.env.GEN_SKIN_AUDIO ?? fileURLToPath(new URL('../../../../content/packs/u2050-audio', import.meta.url));
const skinEvents = join(SKIN_PACK, 'audio', 'events.json');
const readJson = <T>(rel: string): T => JSON.parse(readFileSync(new URL(`../../../../${rel}`, import.meta.url), 'utf8')) as T;
describe.skipIf(!existsSync(skinEvents) && process.env.GEN_REAL_REQUIRED !== '1')('the built 2050 audio pack', () => {
  it('is valid gen.audio/0 with the skin marker alone; every voiced 2050 unit acknowledges by its ruleset name with the takes its script has, files on disk; each side\'s announcer has all its lines', () => {
    const v = validateAudioEvents(JSON.parse(readFileSync(skinEvents, 'utf8')));
    expect(v.errors).toEqual([]);
    const skin = v.value as AudioEventsV0;
    expect(skin.skin).toEqual({});
    const cat = catalogFromAudio(skin, 'Argent', { fileRoot: '' });
    type Script = { units: { name: string; select?: unknown[]; move?: unknown[]; attack?: unknown[]; create?: unknown[] }[] };
    const spoken = ['argent', 'kiln', 'fray'].flatMap((f) => readJson<Script>(`docs/skins/2050/voice/${f}.json`).units);
    const synth = readJson<{ takes: Record<string, number>; units: { name: string }[] }>('docs/skins/2050/voice/synth.json');
    const counts = [...spoken.map((u) => ({ name: u.name, n: [u.select?.length ?? 0, u.move?.length ?? 0, u.attack?.length ?? 0, u.create?.length ?? 0] })),
      ...synth.units.map((u) => ({ name: u.name, n: [synth.takes.select!, synth.takes.move!, synth.takes.attack!, synth.takes.create!] }))];
    expect(counts.length).toBeGreaterThan(60); // 3 factions' voiced units and the 8 unmanned
    let checked = 0;
    for (const { name, n } of counts) {
      const stem = name.replace(/ /g, '');
      const id = `u2050.${stem}`;
      for (const [i, cue] of (['ack.select', 'ack.move', 'ack.attack', 'eva.unitReady'] as const).entries()) {
        if (n[i] === 0) continue;
        const files = cat.find(cue, id)?.files ?? [];
        expect(files, `${id} ${cue}`).toHaveLength(n[i]!);
        for (const f of files) {
          expect(f.startsWith(`audio/voice/${stem}Voice`), `${id} ${cue} ${f}`).toBe(true);
          expect(existsSync(join(SKIN_PACK, f)), f).toBe(true);
        }
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(200);
    for (const side of ['Argent', 'Kiln', 'Fray']) {
      const c = catalogFromAudio(skin, sideOfFaction(`u2050.Faction${side}`));
      for (const cue of ['eva.baseUnderAttack', 'eva.lowPower', 'eva.upgradeComplete', 'eva.unitUnderAttack', 'eva.victory', 'eva.defeat']) {
        expect(c.find(cue, undefined)?.files[0]?.startsWith(`audio/voice/Eva${side}_`), `${side} ${cue}`).toBe(true);
      }
      expect(c.find('eva.buildingComplete', 'u2050.Mason')?.files[0]?.startsWith(`audio/voice/Eva${side}_BuildingComplete`), side).toBe(true);
    }
  });
});
