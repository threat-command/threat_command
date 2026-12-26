// The copy detector on solar.io's real install (read only): Steam Ultimate Collection 1.04 with an edited INIZH.big (stock backup beside it) and four mod archives.
import { expect, it } from 'vitest';
import { fsDirectory } from '../../src/node';
import { detectInstall } from '../../src/source/detect';
import { ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

describeReal('copy detector on the real install', () => {
  it('is ready on the stock backup, ignores the four mods and recognises the edition', async () => {
    const r = await detectInstall(fsDirectory(ZH as string));
    expect(r.verdict).toBe('ready');
    expect(r.profile).toBe('stock');
    expect(r.edition).toBe('steam-tuc-1.04');
    expect(r.stockBakUsed).toContain('INIZH.big.stock.bak');
    expect(r.modArchives).toHaveLength(4);
    expect(r.corrupt).toEqual([]);
    expect(r.missing).toEqual([]);
    expect(r.messages.filter((m) => m.level === 'warn' || m.level === 'block').map((m) => m.code)).toEqual(['mods-ignored']);
  }, 120_000);
});
