// The skin audio step (Milestone 6 plan 7.3 item 6, spec docs/formats/audio.md): the IMA ADPCM decoder against hand-computed vectors, the event INIs on top of
// their defaults, sample lookup (language folder first), and the document the step writes. Synthetic bytes and INI text built here; the real-data twin is
// tests/realdata/m6.real.test.ts.
import { VfsNotFoundError, normalizeVfsPath, parseIni } from '@threat-command/formats';
import type { Vfs, VfsFile } from '@threat-command/formats';
import { validateAudioEvents } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { buildAudio, hasAudioIni, readAudioIni, readAudioSample } from '../../src/skin/audio';
import { WavError, decodeImaAdpcm, pcm16Wav, readWavFormat, toPlayableWav } from '../../src/skin/audio/wav';

const enc = new TextEncoder();

/** A WAV: RIFF, a `fmt ` chunk of `fmtBody`, optional `fact`, `data`. */
function wav(fmtBody: number[], data: number[], fact?: number): Uint8Array {
  const chunk = (id: string, body: number[]): number[] => [...enc.encode(id), ...le32(body.length), ...body, ...(body.length & 1 ? [0] : [])];
  const body = [...enc.encode('WAVE'), ...chunk('fmt ', fmtBody), ...(fact === undefined ? [] : chunk('fact', le32(fact))), ...chunk('data', data)];
  return new Uint8Array([...enc.encode('RIFF'), ...le32(body.length), ...body]);
}
const le16 = (n: number): number[] => [n & 255, (n >> 8) & 255];
const le32 = (n: number): number[] => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const fmtPcm = (ch: number, rate: number, bits: number): number[] => [...le16(1), ...le16(ch), ...le32(rate), ...le32(rate * ch * (bits / 8)), ...le16(ch * (bits / 8)), ...le16(bits)];
const fmtAdpcm = (ch: number, rate: number, blockAlign: number, perBlock: number): number[] =>
  [...le16(17), ...le16(ch), ...le32(rate), ...le32(0), ...le16(blockAlign), ...le16(4), ...le16(2), ...le16(perBlock)];

describe('IMA ADPCM', () => {
  it('a mono block: the header predictor is the first sample, then nibbles low first (hand-computed with the step table 7, 8 ..., 16 (index 8), 34 (index 16), 31 (index 15))', () => {
    // nibbles 7 7 0 15: predictor 0, index 0.
    // 7 at step 7: 7>>3 + 7 + 3 + 1 = 11 -> 11, index 8 (step 16); 7 at step 16: 2 + 16 + 8 + 4 = 30 -> 41, index 16 (step 34);
    // 0 at step 34: 4 -> 45, index 15 (step 31); 15 at step 31: -(3 + 31 + 15 + 7) = -56 -> -11
    const block = [...le16(0), 0, 0, 0x77, 0xf0];
    const bytes = wav(fmtAdpcm(1, 22050, 8, 5), block);
    const out = decodeImaAdpcm(bytes, readWavFormat(bytes));
    expect([...out]).toEqual([0, 11, 41, 45, -11]);
  });

  it('a starting predictor and step index come from the header; the predictor clamps to 16 bits', () => {
    // predictor 32000, index 80 (step 1552); nibble 7: 194 + 1552 + 776 + 388 = 2910 -> clamps to 32767; nibble 15 (negative 7): back down by 2910 only after the index moved
    const bytes = wav(fmtAdpcm(1, 22050, 6, 3), [...le16(32000), 80, 0, 0xf7]);
    const out = decodeImaAdpcm(bytes, readWavFormat(bytes));
    expect(out[0]).toBe(32000);
    expect(out[1]).toBe(32767);
    // index after the first nibble: 80 + 8 = 88 (step 32767); nibble 15: 4095 + 32767 + 16383 + 8191 = 61436 down -> clamps to -28669? computed: 32767 - 61436 = -28669
    expect(out[2]).toBe(-28669);
  });

  it('a stereo block alternates 4 bytes of channel 0 with 4 bytes of channel 1 (eight samples each), interleaved in the output', () => {
    // two headers (predictors 100 and -100, index 0), then ch0: eight nibbles of 0 (diff 0 at step 7: 7>>3 = 0, index stays 0), ch1: eight nibbles of 8 (negative zero)
    const bytes = wav(fmtAdpcm(2, 22050, 16, 9), [...le16(100), 0, 0, ...le16(-100), 0, 0, 0, 0, 0, 0, 0x88, 0x88, 0x88, 0x88]);
    const out = decodeImaAdpcm(bytes, readWavFormat(bytes));
    expect(out.length).toBe(18);
    for (let i = 0; i < 9; i++) expect([out[i * 2], out[i * 2 + 1]]).toEqual([100, -100]);
  });

  it('a stereo block reads channel 1 from its own four bytes: different nibbles give different samples', () => {
    // ch0 nibbles 1 (diff 0 + 1 at step 7 -> 0+1 = 1 wait: bit0 adds step>>2 = 1; 7>>3 = 0; so +1, index -1 -> 0) repeated; ch1 nibbles 2 (step>>1 = 3) repeated
    const bytes = wav(fmtAdpcm(2, 22050, 16, 9), [...le16(0), 0, 0, ...le16(0), 0, 0, 0x11, 0x11, 0x11, 0x11, 0x22, 0x22, 0x22, 0x22]);
    const out = decodeImaAdpcm(bytes, readWavFormat(bytes));
    expect([out[2], out[3]]).toEqual([1, 3]); // first nibble of each channel
    expect([out[4], out[5]]).toEqual([2, 6]); // the second
  });

  it('the fact chunk trims the last block', () => {
    const bytes = wav(fmtAdpcm(1, 22050, 8, 5), [...le16(0), 0, 0, 0x77, 0xf0], 3);
    expect([...decodeImaAdpcm(bytes, readWavFormat(bytes))]).toEqual([0, 11, 41]);
  });

  it('toPlayableWav: PCM goes through unchanged, IMA ADPCM becomes a 16-bit PCM file, anything else is refused', () => {
    const pcm = wav(fmtPcm(1, 22050, 16), [1, 0, 2, 0]);
    expect(toPlayableWav(pcm)).toEqual({ bytes: pcm, decoded: false });
    const ima = toPlayableWav(wav(fmtAdpcm(1, 22050, 8, 5), [...le16(0), 0, 0, 0x77, 0xf0]));
    expect(ima.decoded).toBe(true);
    const f = readWavFormat(ima.bytes);
    expect([f.tag, f.channels, f.sampleRate, f.bitsPerSample, f.dataSize]).toEqual([1, 1, 22050, 16, 10]);
    expect([...new Int16Array(ima.bytes.buffer, ima.bytes.byteOffset + f.dataOffset, 5)]).toEqual([0, 11, 41, 45, -11]);
    expect(() => toPlayableWav(wav([...le16(2), ...le16(1), ...le32(22050), ...le32(0), ...le16(8), ...le16(4)], [0, 0, 0, 0]))).toThrow(WavError);
    expect(() => toPlayableWav(new Uint8Array(20))).toThrow(WavError);
  });

  it('pcm16Wav writes a header readWavFormat reads back', () => {
    const w = pcm16Wav(Int16Array.of(1, -2, 3, -4), 2, 44100);
    const f = readWavFormat(w);
    expect([f.tag, f.channels, f.sampleRate, f.bitsPerSample, f.blockAlign, f.dataSize]).toEqual([1, 2, 44100, 16, 4, 8]);
  });
});

const SOUND_INI = `AudioEvent DefaultSoundEffect
  Volume = 100
  Priority = high
  MinVolume = 40
  Control = random
  Limit = 4
  MinRange = 175.00
  MaxRange = 800.00
  PitchShift = -0 0
  Type = ui player
End
AudioEvent RangerVoiceSelect
  Sounds = iransea iranseb missing1
  Volume = 90
  Type = ui voice player
End
AudioEvent TankLoop
  Control = loop all
  Sounds = loopa
  Attack = loopa
  Decay = loopb
  Volume = 40
  Limit = 2
  Priority = low
  PitchShift = -10 10
  Delay = 6000 10000
  VolumeShift = -20
  LowPassCutoff = 50
  Type = world shrouded everyone
End
`;
const SPEECH_INI = `DialogEvent DefaultDialog
  Volume = 100
  Type = ui everyone
End
DialogEvent EvaUSA_LowPower
  Filename = eulowpw.wav
  Volume = 90
End
DialogEvent BriefingChina02
  Filename = mc2xoc01.wav
End
`;
const EVA_INI = `EvaEvent LowPower
  Priority = 2
  TimeBetweenChecksMS = 120000
  ExpirationTimeMS = 5000
  SideSounds
    Side = America
    Sounds = EvaUSA_LowPower
  End
End
`;
const MISC_INI = `MiscAudio
  RadarNotifyOnlineSound = RadarOn ; played when radar goes online
  GUIClickSound = GUIClick
End
`;
const doc = (text: string) => parseIni(text, 't.ini');

describe('readAudioIni', () => {
  const r = readAudioIni([doc(SOUND_INI)], [doc(SPEECH_INI)], doc(EVA_INI), doc(MISC_INI));

  it('an AudioEvent starts from DefaultSoundEffect and the template itself is not an event', () => {
    expect(r.sounds.map((e) => e.id)).toEqual(['RangerVoiceSelect', 'TankLoop']);
    expect(r.sounds[0]).toMatchObject({
      sounds: ['iransea', 'iranseb', 'missing1'], volume: 90, minVolume: 40, limit: 4, priority: 'high', control: ['random'], type: ['ui', 'voice', 'player'], minRange: 175, maxRange: 800,
    });
  });

  it('every key of a looping event: control and type are lists that replace the default, ranges, shifts, delay, attack and decay', () => {
    expect(r.sounds[1]).toMatchObject({
      control: ['loop', 'all'], type: ['world', 'shrouded', 'everyone'], volume: 40, limit: 2, priority: 'low', pitchShift: [-10, 10], delayMs: [6000, 10000], volumeShift: -20,
      lowPassCutoff: 50, attackNames: ['loopa'], decayNames: ['loopb'], loopCount: 0,
    });
  });

  it('dialogs are read with their file; EVA events keep their side sounds; misc keys start lower case and lose comments', () => {
    expect(r.dialogs.get('evausa_lowpower')).toMatchObject({ kind: 'dialog', sounds: ['eulowpw.wav'], volume: 90, type: ['ui', 'everyone'] });
    expect(r.eva).toEqual([{ id: 'LowPower', priority: 2, timeBetweenChecksMs: 120000, expirationTimeMs: 5000, sideSounds: [{ side: 'America', sounds: ['EvaUSA_LowPower'] }] }]);
    expect(r.misc).toEqual([{ key: 'radarNotifyOnlineSound', event: 'RadarOn' }, { key: 'guiClickSound', event: 'GUIClick' }]);
  });
});

/** An in-memory Vfs of arbitrary paths. */
function memVfs(files: Readonly<Record<string, string | Uint8Array>>): Vfs {
  const slots = new Map<string, { file: VfsFile; bytes: Uint8Array }>();
  for (const [name, content] of Object.entries(files)) {
    const bytes = typeof content === 'string' ? enc.encode(content) : content;
    slots.set(normalizeVfsPath(name), { file: { key: normalizeVfsPath(name), path: name, archive: 'test.big', size: bytes.length }, bytes });
  }
  const keys = [...slots.keys()].sort();
  return {
    archives: ['test.big'],
    get: (p) => slots.get(normalizeVfsPath(p))?.file,
    async read(p) {
      const s = slots.get(normalizeVfsPath(p));
      if (!s) throw new VfsNotFoundError(p);
      return s.bytes;
    },
    list: (prefix) => keys.filter((k) => k.startsWith(normalizeVfsPath(prefix))).map((k) => slots.get(k)!.file),
    shadowedBy: () => [],
  };
}

describe('buildAudio', () => {
  const pcm = (n: number) => wav(fmtPcm(1, 22050, 16), [n, 0, n, 0]);
  const adpcm = wav(fmtAdpcm(1, 22050, 8, 5), [...le16(0), 0, 0, 0x77, 0xf0]);
  const vfs = memVfs({
    'data/ini/default/soundeffects.ini': SOUND_INI.split('AudioEvent RangerVoiceSelect')[0]!,
    'data/ini/soundeffects.ini': `AudioEvent RangerVoiceSelect${SOUND_INI.split('AudioEvent RangerVoiceSelect')[1]!}`,
    'data/ini/default/speech.ini': SPEECH_INI.split('DialogEvent EvaUSA_LowPower')[0]!,
    'data/ini/speech.ini': `DialogEvent EvaUSA_LowPower${SPEECH_INI.split('DialogEvent EvaUSA_LowPower')[1]!}`,
    'data/ini/eva.ini': EVA_INI,
    'data/ini/miscaudio.ini': MISC_INI,
    'data/audio/sounds/iransea.wav': pcm(1),
    'data/audio/sounds/english/iranseb.wav': adpcm, // the language folder wins over the plain one
    'data/audio/sounds/iranseb.wav': pcm(9),
    'data/audio/sounds/loopa.wav': pcm(2),
    'data/audio/sounds/loopb.wav': wav([...le16(2), ...le16(1), ...le32(22050), ...le32(0), ...le16(8), ...le16(4)], [0, 0, 0, 0]), // a format the step cannot play
    'data/audio/speech/english/eulowpw.wav': pcm(3),
    'data/audio/speech/mc2xoc01.wav': pcm(4),
  });

  it('writes the samples the events play (PCM as is, ADPCM decoded, the language folder first), reports the missing and unsupported ones, and keeps only EVA dialogs', async () => {
    expect(hasAudioIni(vfs)).toBe(true);
    const written = new Map<string, Uint8Array>();
    const r = await buildAudio(vfs, 'English', async (path, bytes) => void written.set(path, bytes));
    expect([...written.keys()].sort()).toEqual(['audio/sounds/iransea.wav', 'audio/sounds/iranseb.wav', 'audio/sounds/loopa.wav', 'audio/speech/eulowpw.wav']);
    expect(written.get('audio/sounds/iransea.wav')).toEqual(pcm(1));
    // iranseb came from english/, decoded
    const f = readWavFormat(written.get('audio/sounds/iranseb.wav')!);
    expect([f.tag, f.bitsPerSample, f.dataSize]).toEqual([1, 16, 10]);
    expect(r.events.events.map((e) => [e.id, e.kind, e.files])).toEqual([
      ['EvaUSA_LowPower', 'dialog', ['audio/speech/eulowpw.wav']],
      ['RangerVoiceSelect', 'sound', ['audio/sounds/iransea.wav', 'audio/sounds/iranseb.wav']],
      ['TankLoop', 'sound', ['audio/sounds/loopa.wav']],
    ]);
    expect(r.events.events[2]).toMatchObject({ attack: ['audio/sounds/loopa.wav'], decay: [], control: ['loop', 'all'] });
    expect(r.totals).toMatchObject({ audioEvents: 3, audioEva: 1, audioMisc: 2, audioDialogs: 1, audioSamples: 4, audioSamplesCopied: 3, audioSamplesDecoded: 1, audioSamplesMissing: 1, audioSamplesUnsupported: 1 });
    expect(r.problems.missing).toEqual(['missing1.wav (RangerVoiceSelect)']);
    expect(r.problems.unsupported).toHaveLength(1);
    expect(validateAudioEvents(r.events)).toMatchObject({ ok: true });
  });

  it('a sample shared by two events is converted once', async () => {
    let writes = 0;
    await buildAudio(vfs, 'English', async () => void writes++);
    expect(writes).toBe(4); // iransea, iranseb, loopa (used as sound and as attack), eulowpw
  });

  it('deferred samples: the document lists the files the install has, nothing is read or written, and readAudioSample converts one on request (the browser path)', async () => {
    let writes = 0;
    const r = await buildAudio(vfs, 'English', async () => void writes++, { deferSamples: true });
    expect(writes).toBe(0);
    // same events and files as the eager step, except that the unplayable loopb is listed (its format is found out when it is read) and a file the install lacks still is not
    expect(r.events.events.map((e) => [e.id, e.files])).toEqual([
      ['EvaUSA_LowPower', ['audio/speech/eulowpw.wav']],
      ['RangerVoiceSelect', ['audio/sounds/iransea.wav', 'audio/sounds/iranseb.wav']],
      ['TankLoop', ['audio/sounds/loopa.wav']],
    ]);
    expect(r.totals).toMatchObject({ audioSamples: 0, audioSamplesMissing: 1 });
    expect(await readAudioSample(vfs, 'English', 'audio/sounds/iransea.wav')).toEqual(pcm(1));
    const decoded = readWavFormat((await readAudioSample(vfs, 'English', 'audio/sounds/iranseb.wav'))!); // the language folder's ADPCM, decoded
    expect([decoded.tag, decoded.bitsPerSample, decoded.dataSize]).toEqual([1, 16, 10]);
    expect(await readAudioSample(vfs, 'English', 'audio/speech/eulowpw.wav')).toEqual(pcm(3));
    expect(await readAudioSample(vfs, 'English', 'audio/sounds/loopb.wav')).toBeNull(); // unplayable format
    expect(await readAudioSample(vfs, 'English', 'audio/sounds/nothere.wav')).toBeNull();
    expect(await readAudioSample(vfs, 'English', '../data/ini/eva.ini')).toBeNull(); // only pack sample paths
  });

  it('an install without the sound INIs has no audio step', () => {
    expect(hasAudioIni(memVfs({ 'data/ini/object.ini': '' }))).toBe(false);
  });
});
