// The catalogue's UI, game-state, music and structure lookups, and what a hit tells the budget.
import { describe, expect, it } from 'vitest';
import type { AudioEventsV0 } from '@threat-command/packs';
import { catalogFromAudio } from '../../src/audio/realCatalog';

const ev = (id: string, o: Record<string, unknown> = {}) =>
  ({ id, kind: 'sound', files: [`audio/${id}.ogg`], volume: 100, limit: 0, priority: 'normal', control: [], type: ['world'], minRange: 0, maxRange: 0, lowPassCutoff: 0, ...o });
const eva = (id: string, line: string) => ({ id, priority: 1, timeBetweenChecksMs: 0, expirationTimeMs: -1, sideSounds: [{ side: 'Argent', sounds: [line] }] });
const doc = (events: ReturnType<typeof ev>[], evas: unknown[] = []): AudioEventsV0 =>
  ({ format: 'gen.audio/0', events, eva: evas, misc: [], skin: {} }) as unknown as AudioEventsV0;

describe('the hook lookups', () => {
  const cat = catalogFromAudio(doc([
    ev('UiClick'), ev('UiQueueAdd'), ev('UiQueueCancel'), ev('UiPlaceOk'), ev('UiPlaceInvalid'),
    ev('EvaArgent_InsufficientFunds', { kind: 'dialog' }), ev('MusicMenu'), ev('MusicGame'), ev('BuildingSelect'), ev('DepotSelect'),
  ], [eva('InsufficientFunds', 'EvaArgent_InsufficientFunds')]), 'Argent');

  it('the UI hooks are the Ui* events of the catalogue', () => {
    expect(cat.find('ui.click', undefined)?.id).toBe('UiClick');
    expect(cat.find('ui.queueAdd', undefined)?.id).toBe('UiQueueAdd');
    expect(cat.find('ui.queueCancel', undefined)?.id).toBe('UiQueueCancel');
    expect(cat.find('ui.placeOk', undefined)?.id).toBe('UiPlaceOk');
    expect(cat.find('ui.placeInvalid', undefined)?.id).toBe('UiPlaceInvalid');
  });

  it('insufficient funds is the announcer\'s line for the viewer\'s side', () => {
    expect(cat.find('eva.insufficientFunds', undefined)).toMatchObject({ id: 'EvaArgent_InsufficientFunds', speech: true });
  });

  it('the 2050 game\'s factions are the skin\'s own sides (Argent), and the announcer speaks for them: this lookup used to give no side, so every EVA line was a stand-in', () => {
    const c = catalogFromAudio(doc([ev('EvaArgent_InsufficientFunds', { kind: 'dialog' })], [eva('InsufficientFunds', 'EvaArgent_InsufficientFunds')]), 'Argent');
    expect(c.find('eva.insufficientFunds', undefined)?.id).toBe('EvaArgent_InsufficientFunds');
  });

  it('a screen\'s music is its Music<Screen> event, or none', () => {
    expect(cat.music?.('menu')?.id).toBe('MusicMenu');
    expect(cat.music?.('game')?.id).toBe('MusicGame');
    expect(cat.music?.('score')).toBeNull();
  });

  it('a structure\'s selection is its own <Stem>Select, else the generic BuildingSelect; a unit with no voice gets neither', () => {
    expect(cat.find('ack.select', 'u2050.Depot', undefined, true)?.id).toBe('DepotSelect');
    expect(cat.find('ack.select', 'u2050.Foundry', undefined, true)?.id).toBe('BuildingSelect');
    expect(cat.find('ack.select', 'u2050.Anvil', undefined, false)).toBeNull();
  });

  it('a hit carries what the budget needs: identity, priority, type flags, interrupt and ranges', () => {
    const c = catalogFromAudio(doc([ev('RamWeapon', { limit: 2, priority: 'high', control: ['interrupt'], type: ['world', 'shrouded', 'global'], minRange: 50, maxRange: 800 })]), 'America');
    expect(c.find('fire', 'x.RamGun', 'u.Ram')).toMatchObject({ id: 'RamWeapon', limit: 2, priority: 3, shrouded: true, global: true, interrupt: true, minRange: 50, maxRange: 800 });
  });
});
