// A load tried offline (F9) ended on the menu with "could not be loaded" and no word of the connection, and the HUD's line lay under the menu.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { CHECKPOINT_EVERY } from '../../src/sim/protocol';
import { SaveService, adviceFor } from '../../src/save/saveService';
import type { SaveHost } from '../../src/save/saveService';
import { Shell2050 } from '../../src/ui/theme2050/shell';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const save = { meta: { game: '2050' }, start: { kind: '2050.skirmish' }, sim: { checkpointEvery: CHECKPOINT_EVERY, checkpoints: [] }, client: {} };

async function load(online: boolean): Promise<{ said: string; told: string[] }> {
  vi.stubGlobal('navigator', { onLine: online });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const say = vi.fn();
  const host = { content: { id: '2050' }, gameStart: null, skirmishLive: false, say, leaveGame: () => undefined, client: {} };
  const saves = new SaveService(host as unknown as SaveHost, async () => new MemoryContentStore());
  saves.register('2050.skirmish', async () => { throw new TypeError('Failed to fetch'); });
  const told: string[] = [];
  saves.onLoadFailed = (line) => { told.push(line); return false; };
  expect(await saves.loadSave(save as never)).toBe(false);
  return { said: say.mock.calls[0]?.[0] as string, told };
}

describe('a load that fails for want of a connection', () => {
  it('says the browser is offline, to the HUD and to whatever covers it', async () => {
    const { said, told } = await load(false);
    expect(said).toContain('The save could not be loaded. You are offline');
    expect(told).toEqual([said]);
  });

  it('keeps the general advice when the browser is online, and the specific advice offline', async () => {
    expect((await load(true)).said).not.toContain('offline');
    vi.stubGlobal('navigator', { onLine: false });
    expect(adviceFor(Object.assign(new Error('full'), { name: 'QuotaExceededError' }))).toContain('storage is full');
  });

  it.each([['menu'], ['loading'], ['game']])('shows a refused save once, from the %s', async (state) => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let toast = '';
    const say = (text: string): void => { toast = text; };
    const host = { content: { id: '2050' }, gameStart: null, skirmishLive: false, say, leaveGame: () => undefined, client: {} };
    const saves = new SaveService(host as unknown as SaveHost, async () => new MemoryContentStore());
    // the failed start leaves a line of its own on the HUD, which must not stay beside the screen's
    saves.register('2050.skirmish', async () => { say('The game could not start.'); throw new Error('This save was made with different game content'); });
    const notice = { textContent: '', hidden: true };
    const shell = Object.assign(Object.create(Shell2050.prototype) as object, { state, notice, noticeTimer: null }) as unknown as { takeLoadFailure(line: string): boolean };
    saves.onLoadFailed = (line) => shell.takeLoadFailure(line);
    expect(await saves.loadSave(save as never)).toBe(false);
    const boxes = [toast, notice.hidden ? '' : notice.textContent].filter((t) => t !== '');
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toContain('The game has been updated since you saved');
    vi.useRealTimers();
  });

  it('is put on the menu by the shell', () => {
    vi.useFakeTimers();
    const notice = { textContent: '', hidden: true };
    const shell = Object.assign(Object.create(Shell2050.prototype) as object, { notice, noticeTimer: null });
    (shell as unknown as { showNotice(line: string): void }).showNotice('You are offline.');
    expect(notice).toEqual({ textContent: 'You are offline.', hidden: false });
    vi.advanceTimersByTime(15000);
    expect(notice.hidden).toBe(true);
    vi.useRealTimers();
  });
});
