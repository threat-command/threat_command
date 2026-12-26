// The USTAR container: round trip, the names it refuses, and the damage it must catch (a bad checksum, a truncated archive, a name that climbs out).
import { mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BLOCK, TarError, readTar, tarHeader, writeTar } from '../tar';
import { sha } from './synth';

let dir: string;
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'assets-tar-')); });
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

function file(name: string, bytes: Buffer): string {
  const p = join(dir, name.replace(/\//g, '_'));
  writeFileSync(p, bytes);
  return p;
}

describe('tar container', () => {
  it('round-trips names, sizes and bodies, and the archive hash is the hash of the bytes written', async () => {
    const big = Buffer.alloc((1 << 20) + 5, 0x37);
    const srcs = [
      { name: 'PROVENANCE.json', from: file('p', Buffer.from('{}')), size: 2 },
      { name: 'empty.txt', from: file('e', Buffer.alloc(0)), size: 0 },
      { name: 'c/' + 'a'.repeat(64), from: file('b', big), size: big.length },
      { name: 'x.json', from: file('x', Buffer.from('x'.repeat(513))), size: 513 },
    ];
    const out = join(dir, 'rt.tar');
    const w = await writeTar(out, srcs);
    expect(w.bytes).toBe(readFileSync(out).length);
    expect(w.sha256).toBe(sha(readFileSync(out)));
    const got: { name: string; body: Buffer }[] = [];
    const n = await readTar(out, async (e) => {
      const chunks: Buffer[] = [];
      await e.read((c) => { chunks.push(c); });
      got.push({ name: e.name, body: Buffer.concat(chunks) });
    });
    expect(n).toBe(srcs.length);
    expect(got.map((g) => g.name)).toEqual(srcs.map((s) => s.name));
    expect(got[2]?.body.equals(big)).toBe(true);
    expect(got[1]?.body.length).toBe(0);
    expect(got[3]?.body.toString()).toBe('x'.repeat(513));
  });

  it('is deterministic: the same inputs give the same bytes', async () => {
    const from = file('d', Buffer.from('same'));
    const a = await writeTar(join(dir, 'd1.tar'), [{ name: 'f', from, size: 4 }]);
    const b = await writeTar(join(dir, 'd2.tar'), [{ name: 'f', from, size: 4 }]);
    expect(a.sha256).toBe(b.sha256);
  });

  it('refuses to write names that are not plain relative names', () => {
    for (const bad of ['../x', '/abs', 'a//b', 'a/./b', 'sp ace', 'x'.repeat(101), 'ünï']) {
      expect(() => tarHeader(bad, 1), bad).toThrow(TarError);
    }
  });

  it('a body the callback leaves unread is skipped, and a second read throws', async () => {
    const from = file('s', Buffer.from('skip me'));
    const out = join(dir, 'skip.tar');
    await writeTar(out, [{ name: 'one', from, size: 7 }, { name: 'two', from, size: 7 }]);
    const names: string[] = [];
    await readTar(out, async (e) => { names.push(e.name); });
    expect(names).toEqual(['one', 'two']);
    await expect(readTar(out, async (e) => {
      await e.read(() => {});
      await e.read(() => {});
    })).rejects.toThrow(/already read/);
  });

  it('catches a header whose checksum does not match', async () => {
    const out = join(dir, 'bad-sum.tar');
    await writeTar(out, [{ name: 'f', from: file('q', Buffer.from('abc')), size: 3 }]);
    const bytes = Buffer.from(readFileSync(out));
    bytes[10] ^= 0x01; // inside the name field
    writeFileSync(out, bytes);
    await expect(readTar(out, async () => {})).rejects.toThrow(/checksum/);
  });

  it('catches a truncated archive', async () => {
    const out = join(dir, 'trunc.tar');
    await writeTar(out, [{ name: 'f', from: file('t', Buffer.alloc(3000, 0x41)), size: 3000 }]);
    truncateSync(out, BLOCK + 100);
    await expect(readTar(out, async (e) => { await e.read(() => {}); })).rejects.toThrow(TarError);
  });

  it('refuses a name that climbs out of the archive, even with a valid checksum', async () => {
    const out = join(dir, 'climb.tar');
    await writeTar(out, [{ name: 'safe', from: file('k', Buffer.from('k')), size: 1 }]);
    const bytes = Buffer.from(readFileSync(out));
    const evil = Buffer.from('../evil');
    bytes.fill(0, 0, 100);
    evil.copy(bytes, 0);
    // recompute the checksum so only the name is wrong
    bytes.fill(0x20, 148, 156);
    let sum = 0;
    for (let i = 0; i < BLOCK; i++) sum += bytes[i] ?? 0;
    bytes.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
    writeFileSync(out, bytes);
    await expect(readTar(out, async () => {})).rejects.toThrow(/unsafe name/);
  });
});
