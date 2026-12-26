// The audio links against solar.io's install (Look milestone WP-C): the Crusader, Overlord and Rebel resolve select, move, attack and death from the INI keys (not the naming convention), the dozer's
// VoiceTaskComplete is the building-complete sound, and the victory and defeat speech is in the audio catalogue. Local only (reads the install READ ONLY).
import { validateAudioLinks, validateAudioEvents } from '@threat-command/packs';
import type { AudioEventsV0, AudioLinksV0 } from '@threat-command/packs';
import { expect, it } from 'vitest';
import { catalogFromAudio } from '../../../client/src/audio/realCatalog';
import { audioLinkLookup, setActiveAudioLinks } from '../../../client/src/audio/links';
import { fsDirectory } from '../../src/node';
import { findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { buildAudio } from '../../src/skin/audio';
import { buildAudioLinks } from '../../src/skin/audio/links';
import { ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

describeReal('real data: audio links', () => {
  it('links.json validates and names the Crusader, Overlord and Rebel cues from the INI keys', async () => {
    const zh = fsDirectory(ZH!);
    const data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    const links = (await buildAudioLinks({ data, session: null, text: null })) as AudioLinksV0;
    expect(validateAudioLinks(links).ok).toBe(true);
    const l = audioLinkLookup(links);
    // the three units of the plan, every cue a link
    expect(l.objectCue('zh.AmericaTankCrusader', 'select')).toBe('CrusaderTankVoiceSelect');
    expect(l.objectCue('zh.AmericaTankCrusader', 'move')).toBe('CrusaderTankVoiceMove');
    expect(l.objectCue('zh.AmericaTankCrusader', 'attack')).toBe('CrusaderTankVoiceAttack');
    expect(l.objectCue('zh.AmericaTankCrusader', 'die')).toBe('Explosion');
    expect(l.objectCue('zh.ChinaTankOverlord', 'select')).toBe('OverlordTankVoiceSelect');
    expect(l.objectCue('zh.ChinaTankOverlord', 'move')).toBe('OverlordTankVoiceMove');
    expect(l.objectCue('zh.ChinaTankOverlord', 'attack')).toBe('OverlordTankVoiceAttack');
    expect(l.objectCue('zh.ChinaTankOverlord', 'die')).toBe('TankDie');
    expect(l.objectCue('zh.GLAInfantryRebel', 'select')).toBe('RebelVoiceSelect');
    expect(l.objectCue('zh.GLAInfantryRebel', 'move')).toBe('RebelVoiceMove');
    expect(l.objectCue('zh.GLAInfantryRebel', 'attack')).toBe('RebelVoiceAttack');
    expect(l.objectCue('zh.GLAInfantryRebel', 'die')).toBe('RebelVoiceDie');
    // building complete: the dozer's VoiceTaskComplete
    expect(l.objectCue('zh.AmericaVehicleDozer', 'taskComplete')).toBe('DozerUSAVoiceBuildComplete');
    expect(l.objectCue('zh.ChinaVehicleDozer', 'taskComplete')).not.toBeNull();
    expect(l.objectCue('zh.GLAInfantryWorker', 'taskComplete')).not.toBeNull();
    // a weapon the convention could not find: the Crusader's gun is not named `<Unit>Weapon`
    expect(links.weapons.length).toBeGreaterThan(200);
    expect(links.weapons.every((w) => w.weapon.startsWith('zh.') && (w.fireSound?.length ?? 0) > 0)).toBe(true);
    expect(links.upgrades.length).toBeGreaterThan(40);
    expect(links.powers.length).toBeGreaterThan(15);
    await zh.close();
  }, 120_000);

  it('through the catalogue the same cues resolve to sample files, and victory and defeat to the side\'s Eva speech (not a stand-in)', async () => {
    const zh = fsDirectory(ZH!);
    const data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    const links = (await buildAudioLinks({ data, session: null, text: null })) as AudioLinksV0;
    const audio = await buildAudio(data.vfs, data.language, async () => undefined, { deferSamples: true });
    const doc: AudioEventsV0 = audio.events;
    expect(validateAudioEvents(doc).ok).toBe(true);
    setActiveAudioLinks(links);
    try {
      const usa = catalogFromAudio(doc, 'America');
      for (const [cue, variant] of [['ack.select', 'zh.AmericaTankCrusader'], ['ack.move', 'zh.AmericaTankCrusader'], ['ack.attack', 'zh.AmericaTankCrusader'], ['death.unit', 'zh.AmericaTankCrusader'],
        ['ack.select', 'zh.ChinaTankOverlord'], ['ack.attack', 'zh.ChinaTankOverlord'], ['death.unit', 'zh.ChinaTankOverlord'], ['ack.select', 'zh.GLAInfantryRebel'], ['death.unit', 'zh.GLAInfantryRebel']] as const) {
        expect(usa.find(cue, variant)?.files.length ?? 0, `${cue} ${variant}`).toBeGreaterThan(0);
      }
      const has = (name: string, h: { files: string[] } | null | undefined): [string, number] => [name, h?.files.length ?? 0];
      expect([
        has('building complete', usa.find('eva.buildingComplete', 'zh.AmericaVehicleDozer', 'zh.AmericaBarracks')), has('usa victory', usa.find('eva.victory', undefined)),
        has('china victory', catalogFromAudio(doc, 'China').find('eva.victory', undefined)), has('gla defeat', catalogFromAudio(doc, 'GLA').find('eva.defeat', undefined)), has('cheer', usa.event?.('UI_AllCheerSound')),
      ].filter(([, n]) => n === 0)).toEqual([]);
      expect(usa.find('eva.victory', undefined)?.files).toEqual(['audio/speech/euplvic.wav']);
      expect(usa.find('eva.defeat', undefined)?.files).toEqual(['audio/speech/eupldef.wav']);
    } finally {
      setActiveAudioLinks(null);
    }
    await zh.close();
  }, 120_000);
});
