import { describe, expect, it } from 'vitest';
import type { UiCameosV0, UiImagesV0, UiStringsV0 } from '@threat-command/packs';
import { CameoBook, fallbackName, parseLabel } from '../../src/ui/cameoBook';

const images: UiImagesV0 = {
  schema: 'gen.ui-images/0', atlases: ['sa_001', 'sn_001'],
  images: [
    { name: 'SAPowerPlant', atlas: 'sa_001', rect: [10, 20, 60, 48], rotated: false },
    { name: 'SARanger', atlas: 'sa_001', rect: [0, 0, 60, 48], rotated: true },
    { name: 'SNBarracks', atlas: 'sn_001', rect: [5, 5, 60, 48], rotated: false },
  ],
};
const cameos: UiCameosV0 = {
  schema: 'gen.ui-cameos/0',
  cameos: [
    { kind: 'commands', id: 'zh.Cmd_Plant', buttonImage: 'saPOWERplant', selectPortrait: null, upgradeCameos: [], textLabel: 'CONTROLBAR:ConstructPlant', descriptLabel: 'CONTROLBAR:TipPlant' },
    { kind: 'commands', id: 'zh.Cmd_NoImage', buttonImage: 'NotInThisInstall', selectPortrait: null, upgradeCameos: [], textLabel: 'CONTROLBAR:Missing', descriptLabel: null },
    { kind: 'objects', id: 'zh.Ranger', buttonImage: 'SARanger', selectPortrait: 'SNBarracks', upgradeCameos: ['zh.Up_Flash'], textLabel: null, descriptLabel: null },
    { kind: 'upgrades', id: 'zh.Up_Flash', buttonImage: 'SAPowerPlant', selectPortrait: null, upgradeCameos: [], textLabel: null, descriptLabel: null },
  ],
};
const strings: UiStringsV0 = { schema: 'gen.strings/0', language: 'English', strings: [{ key: 'controlbar:constructplant', value: 'Power &Plant' }, { key: 'controlbar:tipplant', value: 'Builds power.' }] };
const book = new CameoBook({ images, cameos, strings });

describe('parseLabel', () => {
  it('takes the letter after & as the hotkey and drops the marker', () => {
    expect(parseLabel('Power &Plant')).toEqual({ text: 'Power Plant', hotkey: 'P', hotkeyIndex: 6 });
    expect(parseLabel('&Sell')).toEqual({ text: 'Sell', hotkey: 'S', hotkeyIndex: 0 });
  });
  it('&& is a literal ampersand, and a label with no marker has no hotkey', () => {
    expect(parseLabel('Arms && Armor')).toEqual({ text: 'Arms & Armor', hotkey: null, hotkeyIndex: -1 });
    expect(parseLabel('Rally')).toMatchObject({ hotkey: null });
  });
  it('only the first marker counts', () => {
    expect(parseLabel('&A&B')).toEqual({ text: 'AB', hotkey: 'A', hotkeyIndex: 0 });
  });
});

describe('fallbackName', () => {
  it('spaces the tail of a label key that has no string', () => {
    expect(fallbackName('CONTROLBAR:ConstructAmericaLaserCannon')).toBe('America Laser Cannon');
    expect(fallbackName('OBJECT:TooltipFireParticleUplinkCannon')).toBe('Fire Particle Uplink Cannon');
  });
});

describe('CameoBook', () => {
  it('finds an image whatever its case, and returns the page rectangle', () => {
    expect(book.command('zh.Cmd_Plant').image).toEqual({ atlas: 'sa_001', rect: [10, 20, 60, 48], rotated: false });
    expect(book.image('sapowerplant')).not.toBeNull();
  });
  it('gives a command its label and tooltip from the strings', () => {
    const c = book.command('zh.Cmd_Plant');
    expect(c.label).toMatchObject({ text: 'Power Plant', hotkey: 'P' });
    expect(c.tooltip).toBe('Builds power.');
  });
  it('a command whose image the install lacks has no image but keeps its label (the bar draws a placeholder tile)', () => {
    const c = book.command('zh.Cmd_NoImage');
    expect(c.image).toBeNull();
    expect(c.label?.text).toBe('Missing');
  });
  it('an unknown command has nothing', () => {
    expect(book.command('zh.Nope')).toEqual({ image: null, label: null, tooltip: null });
  });
  it('objects give a button, a portrait and their upgrade cameos; upgrades give a button', () => {
    expect(book.object('zh.Ranger')).toEqual({
      button: { atlas: 'sa_001', rect: [0, 0, 60, 48], rotated: true }, portrait: { atlas: 'sn_001', rect: [5, 5, 60, 48], rotated: false }, upgradeCameos: ['zh.Up_Flash'],
    });
    expect(book.upgrade('zh.Up_Flash')?.atlas).toBe('sa_001');
    expect(book.object('zh.Nobody')).toEqual({ button: null, portrait: null, upgradeCameos: [] });
    expect(book.upgrade('zh.Nobody')).toBeNull();
  });
  it('lists the atlases its images use', () => {
    expect(book.atlases).toEqual(['sa_001', 'sn_001']);
  });
});
