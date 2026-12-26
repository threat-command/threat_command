// Hacking, Firewall and mode sounds (2050 game, 2026-10-27): who hears what from `hackIncoming` / `hackEnded` / `upgradeCompleted`, how the skin catalogue resolves the stings and
// the announcer's lines (a line per category, the generic one as the fallback, none for a side without an announcer), the pacing of the lines, and that the Zero Hour catalogue
// (no `skin` marker) resolves none of it. Expected names are typed by hand from the cue table in docs/audio-handoff.md.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import type { AudioEventsV0, AudioEventV0 } from '@threat-command/packs';
import type { CueContext } from '../../src/audio/cues';
import { cuesFor, modePickCue, ownModeCue } from '../../src/audio/cues';
import { EvaQueue, EVA_RULES } from '../../src/audio/eva';
import { categoryWord, isFirewallUpgrade, isHackPower, isModeGrant } from '../../src/audio/hacking';
import { catalogFromAudio } from '../../src/audio/realCatalog';

const T = 5;
const ctx = (viewer: number): CueContext => ({
  viewer, ownerOf: () => undefined, kindsOf: () => undefined, templateOf: () => undefined, posOf: () => undefined, relation: (a, b) => (a === b ? 'allies' : 'enemies'),
});
const incoming = (target: number, by: number, category: string): SimEvent => ({ type: 'hackIncoming', tick: T, target, by, category, durationTicks: 300 });
// `hackEnded` is added to the sim's union by the core lane; the cue path reads it by shape, so the test feeds the exact shape the sim will emit.
const ended = (target: number, by: number, category: string): SimEvent => ({ type: 'hackEnded', tick: T, target, by, category } as unknown as SimEvent);
const names = (cs: { name: string }[]): string[] => cs.map((c) => c.name);

describe('the cues of a hack', () => {
  it('the target hears the warning sting and the announcer line for the category', () => {
    const cs = cuesFor([incoming(1, 2, 'power')], ctx(1));
    expect(cs).toEqual([{ name: 'hack.incoming', variant: 'power', priority: 8 }, { name: 'eva.hackIncoming', variant: 'power', priority: 8 }]);
  });

  it('the hacker hears the launch sound and "launched" (and not the warning)', () => {
    const cs = cuesFor([incoming(1, 2, 'cash')], ctx(2));
    expect(cs).toEqual([{ name: 'hack.launch', variant: 'cash', priority: 6 }, { name: 'eva.hackLaunched', variant: 'cash', priority: 6 }]);
  });

  it('a bystander hears nothing, and neither does a viewer of a hack between two others', () => {
    expect(cuesFor([incoming(1, 2, 'radar')], ctx(3))).toEqual([]);
    expect(cuesFor([ended(1, 2, 'radar')], ctx(3))).toEqual([]);
  });

  it('every category is carried through as the cue variant, in order', () => {
    const cats = ['power', 'supply', 'production', 'defences', 'radar', 'cash'];
    expect(cuesFor(cats.map((c) => incoming(1, 2, c)), ctx(1)).filter((c) => c.name === 'eva.hackIncoming').map((c) => c.variant)).toEqual(cats);
  });

  it('hackEnded: the target hears its systems restored; the hacker hears nothing for it', () => {
    expect(cuesFor([ended(1, 2, 'supply')], ctx(1))).toEqual([{ name: 'hack.restored', variant: 'supply', priority: 6 }, { name: 'eva.systemsRestored', variant: 'supply', priority: 6 }]);
    expect(cuesFor([ended(1, 2, 'supply')], ctx(2))).toEqual([]);
  });

  it('a cash hack ends on the tick it takes the money: no "systems restored" for it', () => {
    expect(cuesFor([ended(1, 2, 'cash')], ctx(1))).toEqual([]);
  });

  it('the cues carry no place and never name the other player (a hack is heard, not located)', () => {
    for (const c of cuesFor([incoming(1, 2, 'power'), ended(1, 2, 'power')], ctx(1))) {
      expect(c.at).toBeUndefined();
      expect(c.by).toBeUndefined();
    }
  });

  it('a Firewall upgrade adds the shield sting to the generic upgrade line; any other upgrade does not; only the viewer\'s own', () => {
    const up = (player: number, upgrade: string): SimEvent => ({ type: 'upgradeCompleted', tick: T, player, target: null, upgrade });
    expect(names(cuesFor([up(1, 'u2050.Upgrade_FirewallI')], ctx(1)))).toEqual(['eva.upgradeComplete', 'hack.firewall']);
    expect(names(cuesFor([up(1, 'u2050.Upgrade_MeshFirewallII')], ctx(1)))).toEqual(['eva.upgradeComplete', 'hack.firewall']);
    expect(names(cuesFor([up(1, 'u2050.Upgrade_ArmorPlating')], ctx(1)))).toEqual(['eva.upgradeComplete']);
    expect(cuesFor([up(2, 'u2050.Upgrade_FirewallII')], ctx(1))).toEqual([]);
  });

  it('the Firewall ids are exactly the ruleset\'s four', () => {
    for (const id of ['FirewallI', 'FirewallII', 'MeshFirewallI', 'MeshFirewallII']) expect(isFirewallUpgrade(`u2050.Upgrade_${id}`), id).toBe(true);
    for (const id of ['u2050.Upgrade_FirewallIII', 'u2050.Upgrade_Firewall', 'u2050.Cmd_UpgradeFirewallI', 'u2050.Upgrade_ModeDefensive', 'zh.Upgrade_FirewallI x']) expect(isFirewallUpgrade(id), id).toBe(false);
  });

  it('the tick-0 mode grant never earns an upgrade-complete line, for the local player or anyone (even if the sim ever reported it)', () => {
    const up = (player: number, upgrade: string): SimEvent => ({ type: 'upgradeCompleted', tick: 0, player, target: null, upgrade });
    for (const id of ['u2050.Upgrade_ModeDefensive', 'u2050.Upgrade_ModeAggressive']) {
      expect(isModeGrant(id), id).toBe(true);
      expect(cuesFor([up(1, id), up(2, id)], ctx(1)), id).toEqual([]);
    }
    expect(isModeGrant('u2050.Upgrade_ModeSomething')).toBe(false);
    expect(names(cuesFor([up(1, 'u2050.Upgrade_ArmorPlating')], ctx(1)))).toEqual(['eva.upgradeComplete']); // an ordinary upgrade still announces
  });

  it('the mode cue is the local player\'s own, by its variant, and comes only from a setup slot that carries a mode', () => {
    expect(modePickCue('aggressive')).toEqual({ name: 'ui.modePick', variant: 'aggressive', priority: 4 });
    expect(modePickCue('defensive').variant).toBe('defensive');
    expect(ownModeCue({ mode: 'Aggressive' })).toEqual({ name: 'ui.modePick', variant: 'aggressive', priority: 4 });
    expect(ownModeCue({ mode: 'defensive' })?.variant).toBe('defensive');
    for (const slot of [undefined, {}, { mode: undefined }, { mode: 'human' }, { mode: 3 }, { mode: '' }]) expect(ownModeCue(slot), JSON.stringify(slot)).toBeNull();
    expect(cuesFor([], ctx(1))).toEqual([]); // no event ever makes a mode cue: nothing about another player's mode can reach the sound
  });
});

describe('the category word', () => {
  it('capitalises the category as the announcer\'s event names it', () => {
    expect(categoryWord('defences')).toBe('Defences');
    expect(categoryWord('POWER')).toBe('Power');
    expect(categoryWord(undefined)).toBe('');
    expect(categoryWord('../x')).toBe('X');
  });
});

const ev = (id: string, files: string[], over: Partial<AudioEventV0> = {}): AudioEventV0 => ({
  id, kind: 'sound', files, filesMorning: [], filesEvening: [], filesNight: [], attack: [], decay: [], volume: 80, minVolume: 0, volumeShift: 0, pitchShift: [0, 0], delayMs: [0, 0],
  limit: 1, loopCount: 0, priority: 'high', control: [], type: [], minRange: 0, maxRange: 0, lowPassCutoff: 0, ...over,
});
const line = (side: string, e: string) => ev(`Eva${side}_${e}`, [`audio/voice/Eva${side}_${e}_1.ogg`], { kind: 'dialog' });
const eva = (e: string, sides: string[]) => ({ id: e, priority: 1, timeBetweenChecksMs: 0, expirationTimeMs: -1, sideSounds: sides.map((s) => ({ side: s, sounds: [`Eva${s}_${e}`] })) });
const skinDoc = (withSkin: boolean): AudioEventsV0 => ({
  schema: 'gen.audio/0',
  events: [
    ev('HackIncoming', ['audio/sfx/HackIncoming_1.ogg']), ev('HackLaunch', ['audio/sfx/HackLaunch_1.ogg']), ev('HackRestored', ['audio/sfx/HackRestored_1.ogg']),
    ev('Firewall', ['audio/sfx/Firewall_1.ogg']), ev('ModePickDefensive', ['audio/sfx/ModePickDefensive_1.ogg']), ev('ModePickAggressive', ['audio/sfx/ModePickAggressive_1.ogg']),
    line('Argent', 'HackedPower'), line('Argent', 'HackedDefences'), line('Argent', 'HackIncoming'), line('Argent', 'HackLaunched'), line('Argent', 'SystemsRestored'),
    line('Argent', 'FirewallOnline'), line('Argent', 'UpgradeComplete'),
    line('Kiln', 'HackIncoming'), line('Kiln', 'UpgradeComplete'),
  ],
  eva: [
    eva('HackedPower', ['Argent']), eva('HackedDefences', ['Argent']), eva('HackIncoming', ['Argent', 'Kiln']), eva('HackLaunched', ['Argent']), eva('SystemsRestored', ['Argent']),
    eva('FirewallOnline', ['Argent']), eva('UpgradeComplete', ['Argent', 'Kiln']),
  ],
  misc: [],
  ...(withSkin ? { skin: {} } : {}),
});

describe('the 2050 catalogue\'s hacking lookups', () => {
  const argent = catalogFromAudio(skinDoc(true), 'Argent', { fileRoot: 'pack:u2050-audio/' });
  const files = (c: ReturnType<typeof catalogFromAudio>, name: string, variant?: string) => c.find(name, variant)?.files ?? null;

  it('the stings are the pack\'s events, whatever the side', () => {
    for (const side of ['Argent', 'Kiln', 'NullDirective']) {
      const c = catalogFromAudio(skinDoc(true), side, { fileRoot: 'pack:u2050-audio/' });
      expect(files(c, 'hack.incoming', 'power'), side).toEqual(['pack:u2050-audio/audio/sfx/HackIncoming_1.ogg']);
      expect(files(c, 'hack.launch'), side).toEqual(['pack:u2050-audio/audio/sfx/HackLaunch_1.ogg']);
      expect(files(c, 'hack.restored'), side).toEqual(['pack:u2050-audio/audio/sfx/HackRestored_1.ogg']);
      expect(files(c, 'hack.firewall', 'u2050.Upgrade_FirewallI'), side).toEqual(['pack:u2050-audio/audio/sfx/Firewall_1.ogg']);
    }
  });

  it('the target\'s line is its category\'s, else the side\'s generic HackIncoming line', () => {
    expect(files(argent, 'eva.hackIncoming', 'power')).toEqual(['pack:u2050-audio/audio/voice/EvaArgent_HackedPower_1.ogg']);
    expect(files(argent, 'eva.hackIncoming', 'defences')).toEqual(['pack:u2050-audio/audio/voice/EvaArgent_HackedDefences_1.ogg']);
    expect(files(argent, 'eva.hackIncoming', 'radar')).toEqual(['pack:u2050-audio/audio/voice/EvaArgent_HackIncoming_1.ogg']); // no radar line in this pack: the generic one
    expect(files(argent, 'eva.hackIncoming', undefined)).toEqual(['pack:u2050-audio/audio/voice/EvaArgent_HackIncoming_1.ogg']);
    const kiln = catalogFromAudio(skinDoc(true), 'Kiln', { fileRoot: 'pack:u2050-audio/' });
    expect(files(kiln, 'eva.hackIncoming', 'power')).toEqual(['pack:u2050-audio/audio/voice/EvaKiln_HackIncoming_1.ogg']);
  });

  it('launched and restored lines are the viewer\'s own side\'s; a side with no announcer (Null Directive) has no line and the sting alone', () => {
    expect(files(argent, 'eva.hackLaunched', 'cash')).toEqual(['pack:u2050-audio/audio/voice/EvaArgent_HackLaunched_1.ogg']);
    expect(files(argent, 'eva.systemsRestored', 'cash')).toEqual(['pack:u2050-audio/audio/voice/EvaArgent_SystemsRestored_1.ogg']);
    const nd = catalogFromAudio(skinDoc(true), 'NullDirective', { fileRoot: 'pack:u2050-audio/' });
    for (const cue of ['eva.hackIncoming', 'eva.hackLaunched', 'eva.systemsRestored']) expect(nd.find(cue, 'power'), cue).toBeNull();
    expect(nd.find('hack.incoming', 'power')).not.toBeNull();
    const kiln = catalogFromAudio(skinDoc(true), 'Kiln', { fileRoot: 'pack:u2050-audio/' });
    expect(kiln.find('eva.hackLaunched', 'cash')).toBeNull(); // Kiln has no launched line in this pack
  });

  it('a Firewall upgrade is announced by the side\'s Firewall line when it has one, otherwise by the generic upgrade line; other upgrades keep the generic one', () => {
    expect(files(argent, 'eva.upgradeComplete', 'u2050.Upgrade_MeshFirewallII')).toEqual(['pack:u2050-audio/audio/voice/EvaArgent_FirewallOnline_1.ogg']);
    expect(files(argent, 'eva.upgradeComplete', 'u2050.Upgrade_ArmorPlating')).toEqual(['pack:u2050-audio/audio/voice/EvaArgent_UpgradeComplete_1.ogg']);
    const kiln = catalogFromAudio(skinDoc(true), 'Kiln', { fileRoot: 'pack:u2050-audio/' });
    expect(files(kiln, 'eva.upgradeComplete', 'u2050.Upgrade_FirewallI')).toEqual(['pack:u2050-audio/audio/voice/EvaKiln_UpgradeComplete_1.ogg']);
  });

  it('the mode-pick sting is the mode\'s own', () => {
    expect(files(argent, 'ui.modePick', 'defensive')).toEqual(['pack:u2050-audio/audio/sfx/ModePickDefensive_1.ogg']);
    expect(files(argent, 'ui.modePick', 'aggressive')).toEqual(['pack:u2050-audio/audio/sfx/ModePickAggressive_1.ogg']);
  });

  it('a catalogue without the skin marker (the Zero Hour install) resolves none of it, even with the events present', () => {
    const zh = catalogFromAudio(skinDoc(false), 'Argent');
    for (const [cue, variant] of [['hack.incoming', 'power'], ['hack.launch', undefined], ['hack.restored', undefined], ['hack.firewall', 'u2050.Upgrade_FirewallI'], ['ui.modePick', 'defensive'],
      ['eva.hackIncoming', 'power'], ['eva.hackLaunched', undefined], ['eva.systemsRestored', undefined]] as const) {
      expect(zh.find(cue, variant), cue).toBeNull();
    }
    expect(zh.find('eva.upgradeComplete', 'u2050.Upgrade_FirewallI')?.files).toEqual(['audio/voice/EvaArgent_UpgradeComplete_1.ogg']); // the generic line, never Firewall's
  });
});

describe('the announcer\'s pacing for a hack', () => {
  const cue = (name: string, priority: number) => ({ name, priority });

  it('a waiting hack warning goes before a waiting "base under attack", and is not suppressed by the recent gap of an unrelated line', () => {
    expect(EVA_RULES['eva.hackIncoming']!.priority).toBeGreaterThan(EVA_RULES['eva.baseUnderAttack']!.priority);
    const q = new EvaQueue();
    expect(q.request(cue('eva.baseUnderAttack', 6), 0)).toBe(true);
    expect(q.next(0, false)?.name).toBe('eva.baseUnderAttack'); // said; its 30 s gap now runs
    expect(q.request(cue('eva.hackIncoming', 8), 100)).toBe(true); // asked for 0.1 s later: not refused by that gap
    expect(q.request(cue('eva.baseUnderAttack', 6), 200)).toBe(false); // (the same line still is)
    expect(q.next(100, true)).toBeNull(); // the announcer is speaking: it waits
    expect(q.next(3000, false)?.name).toBe('eva.hackIncoming'); // and is said when the announcer is free, inside its 8 s wait
  });

  it('with both waiting the hack warning is said first; it waits longer than the stock 5 s before it is dropped', () => {
    const q = new EvaQueue();
    q.request(cue('eva.baseUnderAttack', 6), 0);
    q.request(cue('eva.hackIncoming', 8), 10);
    expect(q.next(20, false)?.name).toBe('eva.hackIncoming');
    const q2 = new EvaQueue();
    q2.request(cue('eva.hackIncoming', 8), 0);
    expect(q2.next(7000, false)?.name).toBe('eva.hackIncoming');
    const q3 = new EvaQueue();
    q3.request(cue('eva.hackIncoming', 8), 0);
    expect(q3.next(9000, false)).toBeNull();
    expect(q3.expired).toBe(1);
  });

  it('a second hack line inside its 3 s gap is refused (the sting still plays); after the gap it is asked for again', () => {
    const q = new EvaQueue();
    expect(q.request(cue('eva.hackIncoming', 8), 0)).toBe(true);
    q.next(0, false);
    expect(q.request(cue('eva.hackIncoming', 8), 1000)).toBe(false);
    expect(q.request(cue('eva.hackIncoming', 8), 3500)).toBe(true);
  });
});

describe('which powers are hacks', () => {
  it('the four hack powers are, and no other power of the ruleset or of Zero Hour is', () => {
    for (const id of ['u2050.Power_Hack', 'u2050.Power_MeshHack', 'u2050.Power_StreetHack', 'u2050.Power_WireHack']) expect(isHackPower(id), id).toBe(true);
    for (const id of ['u2050.Power_FeedHijack', 'u2050.Power_SneakAttack', 'u2050.Power_HackBonus', 'u2050.Upgrade_Hack', 'SuperweaponParticleUplinkCannon', 'Hack', '']) expect(isHackPower(id), id).toBe(false);
    expect(isHackPower(undefined)).toBe(false);
  });
});
