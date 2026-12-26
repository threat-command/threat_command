// What the 2050 screens say about a general (generalView.ts, G2): the setup card split into Adds / Gives up / Tilt, the load screen's line under a side's faction (a picked general,
// Standard, or "General unknown" for a random draw after `publicSlots`), and the HUD's label for the person's own general.
import { describe, expect, it } from 'vitest';
import type { GeneralEntry } from '@threat-command/client/content/contentSet';
import { GENERAL_UNKNOWN, generalCard, loadGeneralLine, ownGeneralLabel, randomGeneralLine, splitGeneralDesc, standardLine } from '../../src/ui/theme2050/generalView';
import { publicSlots } from '../../src/ui/theme2050/modeView';
import type { SkirmishSlotSetup } from '../../src/sim/protocol';

const GENERALS: GeneralEntry[] = [
  { key: 'skyward', faction: 'u2050.FactionArgent', label: 'Skyward', upgrade: 'u2050.Upgrade_GeneralSkyward' },
  { key: 'hardlight', faction: 'u2050.FactionArgent', label: 'Hardlight', upgrade: 'u2050.Upgrade_GeneralHardlight' },
];
const ARGENT = 'u2050.FactionArgent';

describe('splitGeneralDesc: what a general adds, gives up and tilts, from its description', () => {
  it('splits at the "Gives up" sentence and drops the "Adds" lead', () => {
    const d = splitGeneralDesc('Adds the Talon, a cheap interceptor drone, and the Stratos, a flying Mesh node (by card). Gives up the Vigil and the Longbow. Aircraft have 15% more health and rearm a third faster. Ground vehicles cost 10% more.');
    expect(d).toEqual({
      adds: 'The Talon, a cheap interceptor drone, and the Stratos, a flying Mesh node (by card)',
      loses: 'The Vigil and the Longbow',
      tilt: ['Aircraft have 15% more health and rearm a third faster', 'Ground vehicles cost 10% more'],
    });
  });

  it('keeps a first sentence that does not start with "Adds" whole, and a bracket with commas inside its sentence', () => {
    const d = splitGeneralDesc('The Relay Pylons carry a light arc gun against infantry and drones, and the Canopy (by card) covers the base. Gives up the Comet and the Shade. Defences (base defences, walls and Relay Pylons) cost 20% less and build 20% faster. Aircraft cost 15% more.');
    expect(d.adds).toBe('The Relay Pylons carry a light arc gun against infantry and drones, and the Canopy (by card) covers the base');
    expect(d.loses).toBe('The Comet and the Shade');
    expect(d.tilt).toEqual(['Defences (base defences, walls and Relay Pylons) cost 20% less and build 20% faster', 'Aircraft cost 15% more']);
  });

  it('a description with no "Gives up" sentence is all adds; an empty one is nothing', () => {
    expect(splitGeneralDesc('Adds the Talon.')).toEqual({ adds: 'The Talon', loses: '', tilt: [] });
    expect(splitGeneralDesc('')).toEqual({ adds: '', loses: '', tilt: [] });
  });
});

describe('generalCard and the setup lines', () => {
  it('reads the name, tagline and description from the strings; without them it shows the label only', () => {
    const strings = new Map([['general.skyward.name', 'Skyward'], ['general.skyward.tagline', 'Air first.'], ['general.skyward.desc', 'Adds the Talon. Gives up the Vigil. Aircraft are tougher.']]);
    expect(generalCard(GENERALS[0] as GeneralEntry, (k) => strings.get(k))).toEqual({ key: 'skyward', name: 'Skyward', tagline: 'Air first.', adds: 'The Talon', loses: 'The Vigil', tilt: ['Aircraft are tougher'] });
    expect(generalCard(GENERALS[1] as GeneralEntry, () => undefined)).toEqual({ key: 'hardlight', name: 'Hardlight', tagline: '', adds: '', loses: '', tilt: [] });
  });

  it('Standard says it is the whole roster; Random names the generals it draws from and that you are not told', () => {
    expect(standardLine('Argent')).toBe('The full Argent roster, no tilt.');
    expect(randomGeneralLine(['Skyward', 'Hardlight', 'Netrunner'])).toBe('One of Skyward, Hardlight or Netrunner, drawn when the game starts. You are not told which.');
    expect(randomGeneralLine(['Skyward'])).toBe('One of Skyward, drawn when the game starts. You are not told which.');
  });
});

describe('the load screen line under a side (after publicSlots)', () => {
  const slots: SkirmishSlotSetup[] = [
    { kind: 'human', difficulty: null, faction: ARGENT, color: 0, start: 1, general: 'standard' },
    { kind: 'ai', difficulty: 'normal', faction: ARGENT, color: 1, start: 2, general: 'hardlight' },
    { kind: 'ai', difficulty: 'normal', faction: ARGENT, color: 2, start: 3, general: 'skyward', generalHidden: true },
    { kind: 'ai', difficulty: 'normal', faction: 'u2050.FactionKiln', color: 3, start: 4, mode: 'aggressive' },
  ];
  const lines = publicSlots(slots).map((s) => loadGeneralLine(s, GENERALS));

  it('names a picked general, says Standard, hides a random draw, and says nothing for a faction without generals', () => {
    expect(lines).toEqual(['Standard', 'Hardlight', GENERAL_UNKNOWN, null]);
  });

  it('a random draw never reaches the line, even by its strings', () => {
    const shown = publicSlots(slots)[2] as SkirmishSlotSetup;
    expect(shown.general).toBeUndefined();
    expect(loadGeneralLine(shown, GENERALS, () => 'Skyward')).toBe(GENERAL_UNKNOWN);
  });

  it('uses the general\'s string name when there is one', () => {
    expect(loadGeneralLine({ general: 'hardlight' }, GENERALS, (k) => (k === 'hardlight' ? 'Hard Light' : undefined))).toBe('Hard Light');
  });
});

describe('the HUD label for the person\'s own general', () => {
  it('"<name> general" for a general, "Standard <faction>" for none, null for a faction without generals', () => {
    const me = (general?: string): SkirmishSlotSetup[] => [{ kind: 'human', difficulty: null, faction: ARGENT, color: 0, start: 1, ...(general === undefined ? {} : { general }) }];
    expect(ownGeneralLabel(me('skyward'), GENERALS, 'Argent')).toBe('Skyward general');
    expect(ownGeneralLabel(me('standard'), GENERALS, 'Argent')).toBe('Standard Argent');
    expect(ownGeneralLabel(me(), GENERALS, 'Kiln')).toBeNull();
  });

  it('reads the viewer\'s slot only', () => {
    const slots: SkirmishSlotSetup[] = [
      { kind: 'human', difficulty: null, faction: 'u2050.FactionKiln', color: 0, start: 1, mode: 'defensive' },
      { kind: 'ai', difficulty: 'normal', faction: ARGENT, color: 1, start: 2, general: 'hardlight' },
    ];
    expect(ownGeneralLabel(slots, GENERALS, 'Kiln')).toBeNull();
  });
});
