// The Null Directive's Blackout on the client (WP7, docs/components/blackout.md): who hears what from `blackoutStarted` / `blackoutEnded`, the announcer pacing of the three lines, the
// words of the on-screen notice (as long as the cut), and that only the 2050 skin catalogue resolves the stings and lines (a side with none is silent). Expected names are typed by hand.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import type { AudioEventsV0, AudioEventV0 } from '@threat-command/packs';
import type { CueContext } from '../../src/audio/cues';
import { cuesFor } from '../../src/audio/cues';
import { EVA_RULES, isEvaMessage } from '../../src/audio/eva';
import { isBlackoutPower } from '../../src/audio/hacking';
import { catalogFromAudio } from '../../src/audio/realCatalog';
import { blackoutNote } from '../../src/ui/hudModel';

const ctx = (viewer: number): CueContext => ({
  viewer, ownerOf: () => undefined, kindsOf: () => undefined, templateOf: () => undefined, posOf: () => undefined, relation: (a, b) => (a === b ? 'allies' : 'enemies'),
});
const started = (by: number, victims: number[]): SimEvent => ({ type: 'blackoutStarted', tick: 7, by, victims, durationTicks: 150 });
const ended = (target: number, by: number): SimEvent => ({ type: 'blackoutEnded', tick: 157, target, by });

describe('the cues of a Blackout', () => {
  it('a victim hears the warning sting and the announcer line; the launcher the launch sound and "launched"; a bystander (even an ally of the launcher) nothing', () => {
    expect(cuesFor([started(1, [2, 3])], ctx(2))).toEqual([{ name: 'blackout.incoming', priority: 8 }, { name: 'eva.blackoutIncoming', priority: 8 }]);
    expect(cuesFor([started(1, [2, 3])], ctx(3))).toEqual([{ name: 'blackout.incoming', priority: 8 }, { name: 'eva.blackoutIncoming', priority: 8 }]);
    expect(cuesFor([started(1, [2, 3])], ctx(1))).toEqual([{ name: 'blackout.launch', priority: 6 }, { name: 'eva.blackoutLaunched', priority: 6 }]);
    expect(cuesFor([started(1, [2])], ctx(4))).toEqual([]);
  });

  it('the restore is the victim\'s alone, and the launcher hears nothing when it ends', () => {
    expect(cuesFor([ended(2, 1)], ctx(2))).toEqual([{ name: 'blackout.restored', priority: 6 }, { name: 'eva.blackoutRestored', priority: 6 }]);
    expect(cuesFor([ended(2, 1)], ctx(1))).toEqual([]);
    expect(cuesFor([ended(2, 1)], ctx(3))).toEqual([]);
  });

  it('the three announcer lines are paced by the announcer queue, the warning ahead of "base under attack" (7)', () => {
    for (const n of ['eva.blackoutIncoming', 'eva.blackoutLaunched', 'eva.blackoutRestored']) expect(isEvaMessage(n), n).toBe(true);
    expect(EVA_RULES['eva.blackoutIncoming']!.priority).toBeGreaterThan(EVA_RULES['eva.baseUnderAttack']!.priority);
    expect(EVA_RULES['eva.blackoutRestored']).toMatchObject({ priority: 4, gapMs: 0, expireMs: 8000 });
  });

  it('knows its power by id, and no other', () => {
    expect(isBlackoutPower('u2050.Power_Blackout')).toBe(true);
    for (const p of [undefined, 'u2050.Power_Hack', 'u2050.Power_BlackoutX', 'u2050.Ability_Blackout', 'Power_Blackout x']) expect(isBlackoutPower(p), String(p)).toBe(false);
  });
});

describe('the notice of a Blackout', () => {
  const name = (p: number): string => `Player ${p}`;
  it('tells a victim for as long as the sim says the cut lasts, and again when the power returns', () => {
    expect(blackoutNote(started(1, [2]), 2)).toEqual({ text: 'Blackout: your power is cut for 5 s (defences, production and radar are off)', ms: 5000 });
    expect(blackoutNote(ended(2, 1), 2)).toEqual({ text: 'Power restored: systems back online', ms: 3000 });
  });

  it('tells the launcher it went out, and when it ended for each victim; a bystander is told nothing', () => {
    expect(blackoutNote(started(1, [2]), 1)).toEqual({ text: 'Blackout launched: enemy power cut for 5 s', ms: 5000 });
    expect(blackoutNote(ended(2, 1), 1)).toEqual({ text: 'Your Blackout ended: enemy power is back', ms: 2500 });
    expect(blackoutNote(started(1, [2]), 4)).toBeNull();
    expect(blackoutNote(ended(2, 1), 4)).toBeNull();
  });
});

const ev = (id: string, files: string[], over: Partial<AudioEventV0> = {}): AudioEventV0 => ({
  id, kind: 'sound', files, filesMorning: [], filesEvening: [], filesNight: [], attack: [], decay: [], volume: 80, minVolume: 0, volumeShift: 0, pitchShift: [0, 0], delayMs: [0, 0],
  limit: 1, loopCount: 0, priority: 'high', control: [], type: [], minRange: 0, maxRange: 0, lowPassCutoff: 0, ...over,
});
const line = (side: string, e: string) => ev(`Eva${side}_${e}`, [`audio/voice/Eva${side}_${e}_1.ogg`], { kind: 'dialog' });
const eva = (e: string, sides: string[]) => ({ id: e, priority: 1, timeBetweenChecksMs: 0, expirationTimeMs: -1, sideSounds: sides.map((s) => ({ side: s, sounds: [`Eva${s}_${e}`] })) });
const doc = (withSkin: boolean): AudioEventsV0 => ({
  schema: 'gen.audio/0',
  events: [
    ev('BlackoutIncoming', ['audio/sfx/BlackoutIncoming_1.ogg']), ev('BlackoutLaunch', ['audio/sfx/BlackoutLaunch_1.ogg']), ev('BlackoutRestored', ['audio/sfx/BlackoutRestored_1.ogg']),
    line('Argent', 'BlackoutIncoming'), line('Argent', 'BlackoutLaunched'), line('Argent', 'BlackoutRestored'),
  ],
  eva: [eva('BlackoutIncoming', ['Argent']), eva('BlackoutLaunched', ['Argent']), eva('BlackoutRestored', ['Argent'])],
  misc: [],
  ...(withSkin ? { skin: {} } : {}),
});

describe('the catalogue of a Blackout', () => {
  const opts = { fileRoot: 'pack:u2050-audio/' };
  const files = (c: ReturnType<typeof catalogFromAudio>, name: string) => c.find(name)?.files ?? null;

  it('a 2050 skin resolves the stings and the viewer\'s own announcer lines; a side with no line gets the sting alone', () => {
    const argent = catalogFromAudio(doc(true), 'Argent', opts);
    expect(files(argent, 'blackout.incoming')).toEqual(['pack:u2050-audio/audio/sfx/BlackoutIncoming_1.ogg']);
    expect(files(argent, 'blackout.launch')).toEqual(['pack:u2050-audio/audio/sfx/BlackoutLaunch_1.ogg']);
    expect(files(argent, 'blackout.restored')).toEqual(['pack:u2050-audio/audio/sfx/BlackoutRestored_1.ogg']);
    expect(files(argent, 'eva.blackoutIncoming')).toEqual(['pack:u2050-audio/audio/voice/EvaArgent_BlackoutIncoming_1.ogg']);
    expect(files(argent, 'eva.blackoutLaunched')).toEqual(['pack:u2050-audio/audio/voice/EvaArgent_BlackoutLaunched_1.ogg']);
    expect(files(argent, 'eva.blackoutRestored')).toEqual(['pack:u2050-audio/audio/voice/EvaArgent_BlackoutRestored_1.ogg']);
    const kiln = catalogFromAudio(doc(true), 'Kiln', opts);
    expect(files(kiln, 'blackout.incoming')).not.toBeNull();
    expect(files(kiln, 'eva.blackoutIncoming')).toBeNull();
  });

  it('the Zero Hour catalogue (no skin marker) resolves none of it', () => {
    const zh = catalogFromAudio(doc(false), 'Argent', opts);
    for (const n of ['blackout.incoming', 'blackout.launch', 'blackout.restored', 'eva.blackoutIncoming', 'eva.blackoutLaunched', 'eva.blackoutRestored']) expect(files(zh, n), n).toBeNull();
  });
});
