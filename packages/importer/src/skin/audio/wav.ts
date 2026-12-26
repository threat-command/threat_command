// WAV reading for the audio step: the format chunk, and the IMA ADPCM (format tag 17) decoder that turns the ~3,000 four-bit samples of the install into 16-bit
// PCM, which Web Audio decodes everywhere. Browser-safe: bytes in, bytes out.
//
// IMA ADPCM in WAV (Microsoft's layout): a block is `blockAlign` bytes; each channel starts with 4 bytes (int16 predictor, uint8 step index, uint8 zero),
// the predictor being the block's first sample; then the nibbles: mono is one byte after another (low nibble first), stereo alternates 4 bytes of channel 0
// (8 samples) with 4 bytes of channel 1. A nibble adds `step/8 (+step if bit 2, +step/2 if bit 1, +step/4 if bit 0)` to the predictor, negated by bit 3, and moves
// the step index by `INDEX_TABLE[nibble & 7]`.

export interface WavFormat {
  tag: number;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  blockAlign: number;
  /** IMA ADPCM only: samples per channel in a block (the format chunk's extra word). */
  samplesPerBlock: number;
  dataOffset: number;
  dataSize: number;
  /** The `fact` chunk's sample count per channel, when there is one. */
  factSamples: number | null;
}

export class WavError extends Error {}

const tag4 = (b: Uint8Array, p: number): string => String.fromCharCode(b[p] ?? 0, b[p + 1] ?? 0, b[p + 2] ?? 0, b[p + 3] ?? 0);

export function readWavFormat(bytes: Uint8Array): WavFormat {
  if (bytes.length < 12 || tag4(bytes, 0) !== 'RIFF' || tag4(bytes, 8) !== 'WAVE') throw new WavError('not a RIFF/WAVE file');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fmt: Omit<WavFormat, 'dataOffset' | 'dataSize' | 'factSamples'> | null = null;
  let fact: number | null = null;
  let p = 12;
  while (p + 8 <= bytes.length) {
    const id = tag4(bytes, p);
    const size = dv.getUint32(p + 4, true);
    const body = p + 8;
    if (id === 'fmt ') {
      if (size < 16 || body + 16 > bytes.length) throw new WavError('truncated fmt chunk');
      fmt = {
        tag: dv.getUint16(body, true), channels: dv.getUint16(body + 2, true), sampleRate: dv.getUint32(body + 4, true),
        blockAlign: dv.getUint16(body + 12, true), bitsPerSample: dv.getUint16(body + 14, true),
        samplesPerBlock: size >= 20 && body + 20 <= bytes.length ? dv.getUint16(body + 18, true) : 0,
      };
    } else if (id === 'fact' && size >= 4 && body + 4 <= bytes.length) {
      fact = dv.getUint32(body, true);
    } else if (id === 'data') {
      if (fmt === null) throw new WavError('data chunk before the fmt chunk');
      return { ...fmt, dataOffset: body, dataSize: Math.min(size, bytes.length - body), factSamples: fact };
    }
    p = body + size + (size & 1);
  }
  throw new WavError('no data chunk');
}

const STEP_TABLE = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253,
  279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660,
  4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
] as const;
const INDEX_TABLE = [-1, -1, -1, -1, 2, 4, 6, 8] as const;

class ChannelState {
  constructor(public predictor: number, public index: number) {}
  /** One nibble to one sample. */
  step(nibble: number): number {
    const step = STEP_TABLE[this.index]!;
    let diff = step >> 3;
    if (nibble & 4) diff += step;
    if (nibble & 2) diff += step >> 1;
    if (nibble & 1) diff += step >> 2;
    this.predictor += nibble & 8 ? -diff : diff;
    if (this.predictor > 32767) this.predictor = 32767;
    else if (this.predictor < -32768) this.predictor = -32768;
    this.index += INDEX_TABLE[nibble & 7]!;
    if (this.index < 0) this.index = 0;
    else if (this.index > 88) this.index = 88;
    return this.predictor;
  }
}

/** Decodes the data chunk of an IMA ADPCM WAV to interleaved 16-bit samples. */
export function decodeImaAdpcm(bytes: Uint8Array, f: WavFormat): Int16Array {
  const ch = f.channels;
  if (ch < 1 || ch > 2) throw new WavError(`IMA ADPCM with ${ch} channels`);
  if (f.blockAlign < 4 * ch + 1) throw new WavError(`IMA ADPCM block of ${f.blockAlign} bytes`);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const data = f.dataOffset;
  const end = f.dataOffset + f.dataSize;
  const blocks = Math.ceil(f.dataSize / f.blockAlign);
  const perBlock = 1 + (((f.blockAlign - 4 * ch) * 2) / ch);
  const out = new Int16Array(blocks * perBlock * ch);
  let n = 0; // samples written per channel
  for (let b = 0; b < blocks; b++) {
    const start = data + b * f.blockAlign;
    const stop = Math.min(start + f.blockAlign, end);
    if (stop - start < 4 * ch) break;
    const states: ChannelState[] = [];
    for (let c = 0; c < ch; c++) {
      const predictor = dv.getInt16(start + 4 * c, true);
      states.push(new ChannelState(predictor, Math.min(88, bytes[start + 4 * c + 2]!)));
      out[(n * ch) + c] = predictor;
    }
    let at = n + 1;
    let p = start + 4 * ch;
    if (ch === 1) {
      for (; p < stop; p++) {
        const v = bytes[p]!;
        out[at++] = states[0]!.step(v & 15);
        out[at++] = states[0]!.step(v >> 4);
      }
    } else {
      for (; p + 8 <= stop; p += 8) {
        for (let c = 0; c < 2; c++) {
          for (let i = 0; i < 4; i++) {
            const v = bytes[p + c * 4 + i]!;
            out[((at + i * 2) * 2) + c] = states[c]!.step(v & 15);
            out[((at + i * 2 + 1) * 2) + c] = states[c]!.step(v >> 4);
          }
        }
        at += 8;
      }
    }
    n = at;
  }
  const frames = f.factSamples !== null && f.factSamples > 0 ? Math.min(f.factSamples, n) : n;
  return out.subarray(0, frames * ch);
}

/** A 16-bit PCM WAV file around interleaved samples. */
export function pcm16Wav(samples: Int16Array, channels: number, sampleRate: number): Uint8Array {
  const dataBytes = samples.length * 2;
  const out = new Uint8Array(44 + dataBytes);
  const dv = new DataView(out.buffer);
  const put = (p: number, s: string): void => { for (let i = 0; i < 4; i++) out[p + i] = s.charCodeAt(i); };
  put(0, 'RIFF'); dv.setUint32(4, 36 + dataBytes, true); put(8, 'WAVE'); put(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, channels, true); dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * channels * 2, true); dv.setUint16(32, channels * 2, true); dv.setUint16(34, 16, true);
  put(36, 'data'); dv.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) dv.setInt16(44 + i * 2, samples[i]!, true);
  return out;
}

/**
 * Bytes Web Audio can decode: PCM 8/16-bit files as they are, IMA ADPCM decoded to 16-bit PCM. Anything else throws `WavError`
 * (the caller reports the file and leaves it out).
 */
export function toPlayableWav(bytes: Uint8Array): { bytes: Uint8Array; decoded: boolean } {
  const f = readWavFormat(bytes);
  if (f.tag === 1 && (f.bitsPerSample === 16 || f.bitsPerSample === 8)) return { bytes, decoded: false };
  if (f.tag === 17 && f.bitsPerSample === 4) return { bytes: pcm16Wav(decodeImaAdpcm(bytes, f), f.channels, f.sampleRate), decoded: true };
  throw new WavError(`format tag ${f.tag}, ${f.bitsPerSample} bits is not PCM or IMA ADPCM`);
}
