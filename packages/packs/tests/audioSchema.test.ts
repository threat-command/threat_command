// gen.audio/0 (Milestone 6, docs/formats/audio.md): the JSON Schema file is rendered from the validator table, and the validator refuses what the format forbids.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AUDIO_SCHEMA_FILES, renderAudioSchema, validateAudioEvents } from '../src/validateAudio';

const dir = new URL('../schemas/', import.meta.url);

const event = (id: string, over: Record<string, unknown> = {}): any => ({
  id, kind: 'sound', files: ['audio/sounds/vmigweaa.wav'], filesMorning: [], filesEvening: [], filesNight: [], attack: [], decay: [],
  volume: 100, minVolume: 40, volumeShift: 0, pitchShift: [-10, 10], delayMs: [0, 800], limit: 4, loopCount: 0, priority: 'high', control: ['random'], type: ['ui', 'player'],
  minRange: 175, maxRange: 800, lowPassCutoff: 0, ...over,
});
const doc = (): any => ({
  schema: 'gen.audio/0',
  events: [event('Alpha'), event('beta', { kind: 'dialog', files: ['audio/speech/egbasof.wav'] })],
  eva: [{ id: 'LowPower', priority: 2, timeBetweenChecksMs: 120000, expirationTimeMs: 5000, sideSounds: [{ side: 'America', sounds: ['EvaUSA_LowPower'] }] }],
  misc: [{ key: 'radarNotifyOnline', event: 'RadarOn' }],
});

describe('gen.audio/0 schema file', () => {
  it('there is one audio schema file', () => {
    expect(Object.keys(AUDIO_SCHEMA_FILES)).toEqual(['audio.schema.json']);
  });
  it('audio.schema.json on disk equals the rendering (set UPDATE_SCHEMAS=1 to rewrite)', () => {
    const rendered = renderAudioSchema('audio.schema.json');
    if (process.env.UPDATE_SCHEMAS === '1') writeFileSync(new URL('audio.schema.json', dir), rendered);
    expect(JSON.parse(readFileSync(new URL('audio.schema.json', dir), 'utf8'))).toEqual(JSON.parse(rendered));
    expect(JSON.parse(rendered).properties.schema.const).toBe('gen.audio/0');
  });
});

describe('validateAudioEvents', () => {
  it('accepts a document', () => {
    expect(validateAudioEvents(doc())).toMatchObject({ ok: true });
  });
  it('rejects a duplicate id (case-insensitive), an unsorted list, an unknown control and a pitch range turned round', () => {
    const dup = doc();
    dup.events.push(event('ALPHA'));
    expect(validateAudioEvents(dup).errors.map((e) => e.path)).toContain('$.events[2].id');
    const unsorted = doc();
    unsorted.events.reverse();
    expect(validateAudioEvents(unsorted).errors.map((e) => e.message).join()).toContain('sorted');
    const control = doc();
    control.events[0].control = ['bounce'];
    expect(validateAudioEvents(control).ok).toBe(false);
    const pitch = doc();
    pitch.events[0].pitchShift = [10, -10];
    expect(validateAudioEvents(pitch).errors.map((e) => e.path)).toEqual(['$.events[0].pitchShift']);
  });
  it('rejects a missing key and an unknown key', () => {
    const missing = doc();
    delete missing.events[0].limit;
    expect(validateAudioEvents(missing).errors.map((e) => e.path)).toEqual(['$.events[0].limit']);
    const extra = doc();
    extra.events[0].bogus = 1;
    expect(validateAudioEvents(extra).errors.map((e) => e.path)).toEqual(['$.events[0].bogus']);
  });
});
