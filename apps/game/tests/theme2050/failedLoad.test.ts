// A load from the in-game Load screen that fails must not leave the match stopped: the Escape menu paused it, and the menu is closed by then.
import { describe, expect, it, vi } from 'vitest';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { SaveService } from '../../src/save/saveService';
import type { SaveHost } from '../../src/save/saveService';
import { Shell2050 } from '../../src/ui/theme2050/shell';

describe('a save that cannot be read, loaded from the Escape menu', () => {
  it('leaves the match running, with the message shown', async () => {
    const store = new MemoryContentStore();
    await store.write('saves/s-1/save.json', new TextEncoder().encode('corrupted'));
    const say = vi.fn();
    const saves = new SaveService({ content: { id: '2050' }, say } as unknown as SaveHost, async () => store);
    let paused = true; // by the Escape menu, on the way to the Load screen
    const toMenu = vi.fn();
    const shell = Object.assign(Object.create(Shell2050.prototype) as Shell2050, {
      app: { saves, hud: { say }, uiHost: { bridge: { actions: { hud: { pause: (on: boolean) => { paused = on; } } } } } },
      state: 'game', escape: { screen: 'saves', render: () => undefined }, menu: { hide: () => undefined }, toMenu,
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await shell['savesPort']().load('s-1');
    warn.mockRestore();
    expect(say).toHaveBeenCalledWith(expect.stringContaining('This save cannot be read. The file is damaged'), 8000);
    expect(paused).toBe(false);
    expect(toMenu).not.toHaveBeenCalled();
  });
});
