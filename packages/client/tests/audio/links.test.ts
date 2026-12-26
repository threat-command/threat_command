// Audio links (Look milestone WP-C): the lookup over `gen.audio-links/0`, and the catalogue trying the links before the naming convention (mutation C-6: "audio links ignored").
import type { AudioEventsV0, AudioEventV0, AudioLinksV0 } from '@threat-command/packs';
import { afterEach, describe, expect, it } from 'vitest';
import { audioLinkLookup, setActiveAudioLinks } from '../../src/audio/links';
import { catalogFromAudio } from '../../src/audio/realCatalog';

const links: AudioLinksV0 = {
  schema: 'gen.audio-links/0',
  objects: [
    {
      object: 'zh.AmericaTankCrusader',
      voices: [{ key: 'select', event: 'CrusaderLinkedSelect' }, { key: 'move', event: 'CrusaderTankVoiceMove' }, { key: 'attack', event: 'CrusaderTankVoiceAttack' }],
      sounds: [{ key: 'moveStart', event: 'CrusaderTankMoveStart' }, { key: 'die', event: 'Explosion' }, { key: 'die2', event: 'ExplosionBarrel' }],
      unitSpecific: [{ key: 'create', event: 'CrusaderTankVoiceCreate' }],
    },
    { object: 'zh.AmericaVehicleDozer', voices: [{ key: 'taskComplete', event: 'DozerUSAVoiceBuildComplete' }], sounds: [], unitSpecific: [] },
    { object: 'zh.AmericaBarracks', voices: [], sounds: [{ key: 'die', event: 'BuildingDieLinked' }], unitSpecific: [] },
  ],
  weapons: [{ weapon: 'zh.CrusaderTankGun', fireSound: 'CrusaderTankWeapon', fireSoundLoopTicks: null }, { weapon: 'zh.GattlingCannonGun', fireSound: 'GattlingFire', fireSoundLoopTicks: 5 }],
  upgrades: [{ upgrade: 'zh.Upgrade_AmericaAdvancedTraining', researchSound: 'TrainingResearched' }],
  powers: [{ power: 'zh.SuperweaponParticleUplinkCannon', initiateSound: 'ParticleCannonInitiate', initiateAtLocationSound: null }, { power: 'zh.SuperweaponCarpetBomb', initiateSound: null, initiateAtLocationSound: 'CarpetAt' }],
};

const ev = (id: string, files: string[], over: Partial<AudioEventV0> = {}): AudioEventV0 => ({
  id, kind: 'sound', files, filesMorning: [], filesEvening: [], filesNight: [], attack: [], decay: [], volume: 100, minVolume: 40, volumeShift: 0, pitchShift: [0, 0], delayMs: [0, 0],
  limit: 3, loopCount: 0, priority: 'normal', control: [], type: [], minRange: 0, maxRange: 0, lowPassCutoff: 0, ...over,
});
const doc: AudioEventsV0 = {
  schema: 'gen.audio/0',
  events: [
    ev('CrusaderLinkedSelect', ['audio/sounds/linkedsel.wav']), ev('CrusaderTankVoiceSelect', ['audio/sounds/conv-select.wav']), ev('CrusaderTankVoiceMove', ['audio/sounds/move.wav']),
    ev('CrusaderTankDie', ['audio/sounds/conv-die.wav']), ev('Explosion', ['audio/sounds/explosion.wav']), ev('BuildingDie', ['audio/sounds/conv-bdie.wav']), ev('BuildingDieLinked', ['audio/sounds/bdie-linked.wav']),
    ev('CrusaderTankWeapon', ['audio/sounds/crusader-gun.wav']), ev('GattlingFire', ['audio/sounds/gattling.wav']), ev('RangerWeapon', ['audio/sounds/ranger.wav']),
    ev('DozerUSAVoiceBuildComplete', ['audio/sounds/dozer-done.wav']), ev('TrainingResearched', ['audio/sounds/trained.wav']), ev('ParticleCannonInitiate', ['audio/sounds/pc.wav']), ev('CarpetAt', ['audio/sounds/carpet.wav']),
    ev('EvaUSA_Victory', ['audio/speech/euplvic.wav'], { kind: 'dialog' }), ev('EvaUSA_Defeat', ['audio/speech/eupldef.wav'], { kind: 'dialog' }), ev('EvaChina_Victory', ['audio/speech/ecplvic.wav'], { kind: 'dialog' }),
    ev('EvaGLA_Defeat', ['audio/speech/egpldef.wav'], { kind: 'dialog' }),
  ],
  eva: [], misc: [],
};

afterEach(() => setActiveAudioLinks(null));

describe('audioLinkLookup', () => {
  const l = audioLinkLookup(links);
  it('names the event of a cue from the object\'s voices, sounds and unit specific sounds, with or without the zh word and in any case', () => {
    expect(l.objectCue('zh.AmericaTankCrusader', 'select')).toBe('CrusaderLinkedSelect');
    expect(l.objectCue('AmericaTankCrusader', 'moveStart')).toBe('CrusaderTankMoveStart');
    expect(l.objectCue('zh.americatankcrusader', 'create')).toBe('CrusaderTankVoiceCreate');
    expect(l.objectCue('zh.AmericaTankCrusader', 'die')).toBe('Explosion');
    expect(l.objectCue('zh.AmericaVehicleDozer', 'taskComplete')).toBe('DozerUSAVoiceBuildComplete');
  });
  it('is null for an object or a cue the links do not name', () => {
    expect(l.objectCue('zh.Nothing', 'select')).toBeNull();
    expect(l.objectCue('zh.AmericaTankCrusader', 'taskComplete')).toBeNull();
    expect(audioLinkLookup(null).objectCue('zh.AmericaTankCrusader', 'select')).toBeNull();
  });
  it('weapons, upgrades and powers (the point initiate sound only when there is no other)', () => {
    expect(l.weaponFire('zh.CrusaderTankGun')).toBe('CrusaderTankWeapon');
    expect(l.weaponFire('CrusaderTankGun')).toBe('CrusaderTankWeapon');
    expect(l.weaponFire('zh.Unknown')).toBeNull();
    expect(l.upgradeResearch('zh.Upgrade_AmericaAdvancedTraining')).toBe('TrainingResearched');
    expect(l.powerInitiate('zh.SuperweaponParticleUplinkCannon')).toBe('ParticleCannonInitiate');
    expect(l.powerInitiate('zh.SuperweaponCarpetBomb')).toBe('CarpetAt');
  });
});

describe('the catalogue with links', () => {
  it('Crusader death plays its FX sound (the link), not the convention\'s CrusaderTankDie', () => {
    setActiveAudioLinks(links);
    const cat = catalogFromAudio(doc, 'America');
    expect(cat.find('death.unit', 'zh.AmericaTankCrusader')?.files).toEqual(['audio/sounds/explosion.wav']);
    expect(cat.find('death.structure', 'zh.AmericaBarracks')?.files).toEqual(['audio/sounds/bdie-linked.wav']);
  });

  it('without links the convention answers, so the same cues fall back to CrusaderTankDie and BuildingDie', () => {
    const cat = catalogFromAudio(doc, 'America');
    expect(cat.find('death.unit', 'zh.AmericaTankCrusader')?.files).toEqual(['audio/sounds/conv-die.wav']);
    expect(cat.find('death.structure', 'zh.AmericaBarracks')?.files).toEqual(['audio/sounds/conv-bdie.wav']);
    expect(cat.find('ack.select', 'zh.AmericaTankCrusader')?.files).toEqual(['audio/sounds/conv-select.wav']);
  });

  it('select, move and fire come from the links first and fall back to the convention for what the links lack', () => {
    setActiveAudioLinks(links);
    const cat = catalogFromAudio(doc, 'America');
    expect(cat.find('ack.select', 'zh.AmericaTankCrusader')?.files).toEqual(['audio/sounds/linkedsel.wav']);
    expect(cat.find('ack.move', 'zh.AmericaTankCrusader')?.files).toEqual(['audio/sounds/move.wav']);
    expect(cat.find('fire', 'zh.CrusaderTankGun', 'zh.AmericaTankCrusader')?.files).toEqual(['audio/sounds/crusader-gun.wav']);
    // a weapon the convention could not find (its event is not `<Unit>Weapon`): only the link names it
    expect(cat.find('fire', 'zh.GattlingCannonGun', 'zh.AmericaGattlingCannon')?.files).toEqual(['audio/sounds/gattling.wav']);
    // a weapon the links do not name still resolves by `<Unit>Weapon`
    expect(cat.find('fire', 'zh.RangerSomething', 'zh.AmericaInfantryRanger')?.files).toEqual(['audio/sounds/ranger.wav']);
  });

  it('building complete is the builder\'s VoiceTaskComplete: the dozer\'s, with the dozer as the cue\'s variant', () => {
    setActiveAudioLinks(links);
    const cat = catalogFromAudio(doc, 'America');
    expect(cat.find('eva.buildingComplete', 'zh.AmericaVehicleDozer', 'zh.AmericaBarracks')?.files).toEqual(['audio/sounds/dozer-done.wav']);
    expect(cat.find('eva.buildingComplete', 'zh.AmericaTankCrusader', 'zh.AmericaBarracks')).toBeNull();
  });

  it('an upgrade plays its ResearchSound and a power its initiate sound', () => {
    setActiveAudioLinks(links);
    const cat = catalogFromAudio(doc, 'America');
    expect(cat.find('eva.upgradeComplete', 'zh.Upgrade_AmericaAdvancedTraining')?.files).toEqual(['audio/sounds/trained.wav']);
    expect(cat.find('power.initiate', 'zh.SuperweaponParticleUplinkCannon')?.files).toEqual(['audio/sounds/pc.wav']);
    expect(cat.find('power.initiate', 'zh.Nothing')).toBeNull();
  });

  it('victory and defeat are the side\'s Eva dialogs, USA for America and its generals, and null when the install has no dialog for the side', () => {
    expect(catalogFromAudio(doc, 'America').find('eva.victory', undefined)?.files).toEqual(['audio/speech/euplvic.wav']);
    expect(catalogFromAudio(doc, 'AmericaLaserGeneral').find('eva.defeat', undefined)?.files).toEqual(['audio/speech/eupldef.wav']);
    expect(catalogFromAudio(doc, 'China').find('eva.victory', undefined)?.files).toEqual(['audio/speech/ecplvic.wav']);
    expect(catalogFromAudio(doc, 'GLA').find('eva.defeat', undefined)?.files).toEqual(['audio/speech/egpldef.wav']);
    expect(catalogFromAudio(doc, 'GLA').find('eva.victory', undefined)).toBeNull();
    expect(catalogFromAudio(doc, null).find('eva.victory', undefined)).toBeNull();
  });
});
