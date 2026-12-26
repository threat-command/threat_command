// The audio catalog reader and the synthesised stand-ins (Milestone 6 plan 7.4 item 7).
import { describe, expect, it } from 'vitest';
import { parseCatalog, standIn } from '../src/audio/player';

describe('parseCatalog', () => {
  it('reads a record of cue names, with volume and limit defaults', () => {
    const c = parseCatalog({ events: { fire: { files: ['a.wav', 'b.wav'], volume: 0.5, limit: 2 }, 'death.unit': { files: ['d.wav'] } } });
    expect(c.find('fire', undefined)).toEqual({ files: ['a.wav', 'b.wav'], volume: 0.5, limit: 2 });
    expect(c.find('death.unit', undefined)).toEqual({ files: ['d.wav'], volume: 1, limit: 4 });
    expect(c.find('missing', undefined)).toBeNull();
  });

  it('reads a list of named entries, and a bare record without the events wrapper', () => {
    expect(parseCatalog({ events: [{ name: 'ack.move', files: ['m.wav'] }] }).find('ack.move', undefined)?.files).toEqual(['m.wav']);
    expect(parseCatalog({ fire: { files: ['x.wav'] } }).find('fire', undefined)?.files).toEqual(['x.wav']);
  });

  it('a variant entry (name:variant) wins over the plain name, case-insensitively; entries without files are ignored', () => {
    const c = parseCatalog({ fire: { files: ['plain.wav'] }, 'fire:zh.Rifle': { files: ['rifle.wav'] }, 'ack.select': { files: [] } });
    expect(c.find('fire', 'zh.Rifle')?.files).toEqual(['rifle.wav']);
    expect(c.find('FIRE', 'other')?.files).toEqual(['plain.wav']);
    expect(c.find('ack.select', undefined)).toBeNull();
  });

  it('tolerates junk', () => {
    expect(parseCatalog(null).find('fire', undefined)).toBeNull();
    expect(parseCatalog(42).find('fire', undefined)).toBeNull();
    expect(parseCatalog({ events: { fire: 7 } }).find('fire', undefined)).toBeNull();
  });
});

describe('standIn', () => {
  it('is a deterministic buffer whose length is the cue\'s duration at the sample rate', () => {
    expect(standIn('fire', 48000)).toHaveLength(Math.floor(48000 * 0.09));
    expect(standIn('death.structure', 48000)).toHaveLength(Math.floor(48000 * 0.3));
    expect(standIn('eva.victory', 44100)).toHaveLength(Math.floor(44100 * 0.5));
    expect([...standIn('fire', 8000)]).toEqual([...standIn('fire', 8000)]);
  });

  it('fades out, stays within [-1, 1] and is not silent; each cue family sounds different', () => {
    for (const name of ['fire', 'death.unit', 'ack.move', 'eva.lowPower', 'whatever']) {
      const s = standIn(name, 8000);
      expect(Math.max(...s.map(Math.abs))).toBeGreaterThan(0.05);
      expect(Math.max(...s.map(Math.abs))).toBeLessThanOrEqual(1);
    }
    expect([...standIn('ack.select', 8000)]).not.toEqual([...standIn('ack.move', 8000)]);
    const fire = standIn('fire', 8000);
    expect(Math.abs(fire[fire.length - 1] ?? 1)).toBeLessThan(0.05);
  });
});
