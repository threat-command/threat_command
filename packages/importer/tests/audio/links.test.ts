// The audio links importer (Look milestone WP-C) on synthetic INI text: the keys of an object, its unit specific sounds, the death sound from its FX list, weapons, upgrades and powers.
import { ZERO_HOUR_INI_SYNTAX, parseIni } from '@threat-command/formats';
import { validateAudioLinks } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { buildObjectIndex } from '../../src/ini/objects';
import { fxListSounds, linkKey, objectLinks, powerLinks, upgradeLinks, weaponLinks } from '../../src/skin/audio/links';

const ini = (text: string, file = 'x.ini') => parseIni(text, file, ZERO_HOUR_INI_SYNTAX);

const OBJECTS = ini(`
Object DefaultThingTemplate
End
Object AmericaTankCrusader
  VoiceSelect = CrusaderTankVoiceSelect
  VoiceMove = CrusaderTankVoiceMove
  VoiceAttack = NoSound
  SoundMoveStart = CrusaderTankMoveStart
  UnitSpecificSounds
    VoiceCreate = CrusaderTankVoiceCreate
    VoiceEject = PilotVoiceEject
    SoundEject = PilotSoundEject
  End
  Behavior = FXListDie ModuleTag_14
    DeathFX = FX_CarCrush
  End
End
Object GLAInfantryRebel
  VoiceSelect = RebelVoiceSelect
  Behavior = SlowDeathBehavior ModuleTag_Death01
    FX = MIDPOINT FX_Mid
    FX = INITIAL FX_RebelDie
  End
  Behavior = SlowDeathBehavior ModuleTag_Death02
    FX = INITIAL FX_Silent
  End
  Behavior = SlowDeathBehavior ModuleTag_Death03
    FX = INITIAL FX_DieByFire
  End
End
ObjectReskin AmericaTankCrusaderSnow AmericaTankCrusader
  VoiceSelect = SnowVoiceSelect
End
Object Tree
  Geometry = CYLINDER
End
`, 'object.ini');

const FX = ini(`
FXList FX_CarCrush
  Sound
    Name = CarCrush
  End
  ParticleSystem
    Name = Smoke
  End
End
FXList FX_RebelDie
  Sound
    Name = RebelVoiceDie
  End
End
FXList FX_Silent
  ParticleSystem
    Name = Dust
  End
End
FXList FX_DieByFire
  Sound
    Name = DieByFire
  End
End
FXList FX_Mid
  Sound
    Name = MidBoom
  End
End
`, 'fxlist.ini');

describe('object links', () => {
  const index = buildObjectIndex([OBJECTS]);
  const links = objectLinks(index, fxListSounds([FX]));
  const get = (id: string) => links.find((l) => l.object === id)!;

  it('turns Voice* and Sound* keys into camel case cue keys, leaves out NoSound, and reads the UnitSpecificSounds block', () => {
    const c = get('zh.AmericaTankCrusader');
    expect(c.voices).toEqual([{ key: 'move', event: 'CrusaderTankVoiceMove' }, { key: 'select', event: 'CrusaderTankVoiceSelect' }]);
    expect(c.sounds.filter((s) => s.key === 'moveStart')).toEqual([{ key: 'moveStart', event: 'CrusaderTankMoveStart' }]);
    expect(c.unitSpecific).toEqual([{ key: 'create', event: 'CrusaderTankVoiceCreate' }, { key: 'eject', event: 'PilotVoiceEject' }, { key: 'ejectSound', event: 'PilotSoundEject' }]);
  });

  it('a unit\'s death sound is the first Sound nugget of the FX list of its FXListDie module', () => {
    expect(get('zh.AmericaTankCrusader').sounds.find((s) => s.key === 'die')).toEqual({ key: 'die', event: 'CarCrush' });
  });

  it('a slow death module starts with its INITIAL list; several modules give die, die2 ...; a list with no sound gives none', () => {
    const r = get('zh.GLAInfantryRebel');
    expect(r.sounds.filter((s) => s.key.startsWith('die'))).toEqual([{ key: 'die', event: 'RebelVoiceDie' }, { key: 'die2', event: 'DieByFire' }]);
  });

  it('a reskin copies its parent\'s fields and death, and its own keys win; an object with no sound at all has no entry', () => {
    const s = get('zh.AmericaTankCrusaderSnow');
    expect(s.voices.find((v) => v.key === 'select')?.event).toBe('SnowVoiceSelect');
    expect(s.voices.find((v) => v.key === 'move')?.event).toBe('CrusaderTankVoiceMove');
    expect(s.sounds.find((x) => x.key === 'die')?.event).toBe('CarCrush');
    expect(links.find((l) => l.object === 'zh.Tree')).toBeUndefined();
  });

  it('linkKey drops the Voice or Sound word', () => {
    expect(linkKey('VoiceTaskComplete')).toBe('taskComplete');
    expect(linkKey('SoundMoveStartDamaged')).toBe('moveStartDamaged');
  });

  it('the objects, sorted, make a document its schema accepts', () => {
    const doc = { schema: 'gen.audio-links/0' as const, objects: links, weapons: [], upgrades: [], powers: [] };
    expect(validateAudioLinks(doc).ok).toBe(true);
    expect(links.map((l) => l.object)).toEqual([...links.map((l) => l.object)].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
  });
});

describe('weapons, upgrades and powers', () => {
  it('weapons: FireSound, with FireSoundLoopTime in milliseconds as ticks, and NoSound left out', () => {
    const w = weaponLinks([ini('Weapon CrusaderTankGun\n  FireSound = CrusaderTankWeapon\nEnd\nWeapon Gattling\n  FireSound = GattlingFire\n  FireSoundLoopTime = 500\nEnd\nWeapon Quiet\n  FireSound = NoSound\nEnd\nWeapon Plain\nEnd\n')]);
    expect(w).toEqual([
      { weapon: 'zh.CrusaderTankGun', fireSound: 'CrusaderTankWeapon', fireSoundLoopTicks: null }, { weapon: 'zh.Gattling', fireSound: 'GattlingFire', fireSoundLoopTicks: 15 },
    ]);
  });
  it('upgrades: ResearchSound; powers: both initiate sounds', () => {
    expect(upgradeLinks([ini('Upgrade Upgrade_Training\n  ResearchSound = TrainingDone\nEnd\nUpgrade Upgrade_None\nEnd\n')])).toEqual([{ upgrade: 'zh.Upgrade_Training', researchSound: 'TrainingDone' }]);
    expect(powerLinks([ini('SpecialPower SuperweaponA\n  InitiateSound = A1\n  InitiateAtLocationSound = A2\nEnd\nSpecialPower SuperweaponB\nEnd\n')])).toEqual([{ power: 'zh.SuperweaponA', initiateSound: 'A1', initiateAtLocationSound: 'A2' }]);
  });
});
