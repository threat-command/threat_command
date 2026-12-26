// The 2050 shell appends its menu before `mount` has the ruleset (and so the sides). A Skirmish or Start pressed in that window (a slow page, a click on a menu the boot splash had
// let go) made a setup with no side, which `requestOf` refused ("no sides are configured") and which `mount`'s own menu then replaced: Start "returned to the main menu".
import { describe, expect, it } from 'vitest';
import { Shell2050 } from '../../src/ui/theme2050/shell';

const shellIn = (state: string): { shell: Shell2050; calls: string[] } => {
  const calls: string[] = [];
  const shell = Object.assign(Object.create(Shell2050.prototype) as object, {
    state,
    setup: null,
    menu: { hide: () => calls.push('menu.hide') },
    paintShell: () => calls.push('paintShell'),
    launch: () => { calls.push('launch'); return Promise.resolve(); },
  }) as Shell2050;
  return { shell, calls };
};

describe('the shell before its ruleset is loaded', () => {
  it('ignores Skirmish: no setup screen is made and the state stays starting', () => {
    const { shell, calls } = shellIn('starting');
    shell.toSetup();
    expect(shell.state).toBe('starting');
    expect(calls).toEqual([]);
  });

  it('ignores Start: it neither draws the slots (which need the sides) nor launches', async () => {
    const { shell, calls } = shellIn('starting');
    // a setup that `slotsForGame` would reject: no side is configured in this test
    await expect(shell.start({ map: { source: 'core', slug: 'x' }, starts: 2, model: { mapId: 'x', cash: 1, slots: [{ mode: 'human', side: 'random', color: 1, start: 1 }, { mode: 'easy', side: 'random', color: 2, start: 2 }] }, teams: [0, 0] }, null)).resolves.toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('still starts once it is on the menu (the guard is only for starting): it gets as far as the content set', async () => {
    const { shell } = shellIn('menu');
    await expect(shell.start({ map: { source: 'core', slug: 'x' }, starts: 2, model: { mapId: 'x', cash: 1, slots: [{ mode: 'human', side: 'random', color: 1, start: 1 }, { mode: 'easy', side: 'random', color: 2, start: 2 }] }, teams: [0, 0] }, null)).rejects.toThrow(/no content set is active/);
  });
});
