// The flight recorder's fixed-size memories (flight/ring.ts) and the byte arithmetic behind its texture events (flight/glFormats.ts).
import { describe, expect, it } from 'vitest';
import { EventRing, FrameRing } from '../src/flight/ring';
import { chainBytes, formatName, imageBytes } from '../src/flight/glFormats';

describe('FrameRing', () => {
  it('keeps the newest frames in order after it wraps, and exports only the window asked for', () => {
    const r = new FrameRing(4);
    for (let i = 1; i <= 6; i++) r.push(i * 100, 16 + i, 5, 10 * i, 2000 * i);
    expect(r.total).toBe(6);
    const all = r.export(0, 10_000);
    expect(all.count).toBe(4);
    expect(all.fields).toEqual(['tMs', 'frameMs', 'cpuMs', 'draws', 'indicesK']);
    expect(all.flat).toEqual([300, 19, 5, 30, 6, 400, 20, 5, 40, 8, 500, 21, 5, 50, 10, 600, 22, 5, 60, 12]);
    expect(all.spanMs).toBe(300);
    expect(r.export(300, 500).flat).toEqual([400, 20, 5, 40, 8, 500, 21, 5, 50, 10]); // (300, 500]
    expect(r.export(900, 1000).count).toBe(0);
  });

  it('costs well under 2 microseconds a frame', () => {
    const r = new FrameRing();
    const n = 2_000_000;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) r.push(i, 16.6, 4.2, 300, 120000);
    const perFrameUs = ((performance.now() - t0) * 1000) / n;
    expect(perFrameUs).toBeLessThan(2);
  });
});

describe('EventRing', () => {
  it('drops the oldest past its capacity, counts all it was given, and filters by time', () => {
    const e = new EventRing(3);
    for (let i = 1; i <= 5; i++) e.add({ tMs: i * 10, kind: 'k', data: { i } });
    expect(e.added).toBe(5);
    expect(e.since(0, 100).map((x) => x.data.i)).toEqual([3, 4, 5]);
    expect(e.since(30, 40).map((x) => x.data.i)).toEqual([4]);
  });
});

describe('glFormats', () => {
  it('names formats and sizes plain, mipmapped and block-compressed images', () => {
    expect(formatName(0x8058)).toBe('RGBA8');
    expect(formatName(0x93b0)).toBe('ASTC_4x4');
    expect(formatName(0x1234)).toBe('0x1234');
    expect(imageBytes(0x8058, 4096, 4096)).toBe(67_108_864);
    expect(imageBytes(0x93b0, 2048, 2048)).toBe(4_194_304); // 4x4 blocks of 16 bytes: 1 byte a pixel
    expect(imageBytes(0x83f1, 1024, 1024)).toBe(524_288); // DXT1: half a byte a pixel
    expect(imageBytes(0x9999, 4, 4)).toBeNull();
    expect(chainBytes(0x8058, 4, 4, 3)).toBe(64 + 16 + 4);
    expect(chainBytes(0x9999, 4, 4, 3)).toBeNull();
  });
});
