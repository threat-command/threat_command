// Who sees the test saves on the load screen: the private build does, a public build does not (docs/qa/test-saves.md).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const index = readFileSync(new URL('../../../../content/test-saves/index.json', import.meta.url), 'utf8');
const fetcher = async () => ({ ok: true, status: 200, text: async () => index });

/** The module as a build with `__GEN_SERVER_INSTALL__` set to `value` has it. */
async function build(value: boolean) {
  vi.resetModules();
  vi.stubGlobal('__GEN_SERVER_INSTALL__', value);
  return import('../../src/save/testSaves');
}
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('the listed test saves', () => {
  it('are none in a public build', async () => {
    expect(await (await build(false)).listedTestSaves(undefined, fetcher)).toEqual([]);
  });

  it('are all of them in a private build', async () => {
    const ids = (await (await build(true)).listedTestSaves(undefined, fetcher)).map((e) => e.id);
    expect(ids).toHaveLength(13);
    expect(ids.every((id) => id.startsWith('test:'))).toBe(true);
  });
});
