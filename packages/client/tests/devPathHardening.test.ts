// Windows pass D3: the dev data server's resolveInside accepted a segment like `C:` (resolved to the root listing) and `file::$DATA` (an NTFS stream) on Windows.
// Contained, but refused now on every OS, so this runs on a Mac.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isWindowsSpecial, resolveInside } from '../src/dev/devDataPlugin';

let root: string;
beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'gen-dev-harden-')));
  mkdirSync(join(root, 'Data'));
  writeFileSync(join(root, 'Data', 'ok.txt'), 'x');
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('resolveInside refuses Windows-special segments', () => {
  it.each([['C:'], ['c:'], ['ok.txt::$DATA'], ['ok.txt:stream'], ['NUL'], ['con'], ['Aux.txt'], ['COM1'], ['lpt9.ini'], ['name.'], ['name '], ['a?b'], ['a*b'], ['a|b'], ['a<b'], ['a"b']])('%s', async (seg) => {
    expect(await resolveInside(root, [seg])).toBeNull();
    expect(await resolveInside(root, ['Data', seg])).toBeNull();
  });
  it('percent-encoded forms too', async () => {
    expect(await resolveInside(root, ['C%3A'])).toBeNull();
    expect(await resolveInside(root, ['Data', 'ok.txt%3A%3A%24DATA'])).toBeNull();
  });
  it('ordinary names still resolve', async () => {
    expect(await resolveInside(root, ['Data', 'ok.txt'])).toBe(join(root, 'Data', 'ok.txt'));
    expect(await resolveInside(root, ['Data', 'a b.txt'])).toBe(join(root, 'Data', 'a b.txt'));
    expect(await resolveInside(root, ['Data', 'console.ini'])).toBe(join(root, 'Data', 'console.ini'));
    expect(await resolveInside(root, ['Data', 'com10.ini'])).toBe(join(root, 'Data', 'com10.ini'));
    expect(isWindowsSpecial('INI.big')).toBe(false);
  });
});

// The cases above also pass on Windows with `isWindowsSpecial` neutered (the OS's own containment check catches `C:` there), so the predicate is pinned directly.
describe('isWindowsSpecial', () => {
  it.each(['C:', 'c:', 'ok.txt::$DATA', 'ok.txt:stream', 'NUL', 'con', 'Aux.txt', 'COM1', 'lpt9.ini', 'name.', 'name ', 'a?b', 'a*b', 'a|b', 'a<b', 'a"b', 'a\u0001b'])('refuses %j', (seg) => {
    expect(isWindowsSpecial(seg)).toBe(true);
  });
  it.each(['ok.txt', 'a b.txt', 'console.ini', 'com10.ini', 'INI.big', 'Data', 'aux2', '.hidden', 'a.b.c'])('allows %j', (seg) => {
    expect(isWindowsSpecial(seg)).toBe(false);
  });
});
