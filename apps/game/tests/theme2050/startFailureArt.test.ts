// A 2050 start that fails after its art began must end the match's art retry lifetime, as the App's own setup failure and leaving a match do. The shell's start catch
// (themed setup, a save, Play again) returns to the setup screen; without this, the failed start's timers keep asking for unit art that no match will show.
import { describe, expect, it } from 'vitest';
import { Shell2050 } from '../../src/ui/theme2050/shell';
import type { ShellHost } from '../../src/ui/theme2050/host';
import type { Setup2050 } from '../../src/ui/theme2050/setupModel';
import type { GeneratedMapResult } from '../../src/maps/protocol';
import type { SkirmishSlotSetup } from '../../src/sim/protocol';

const slots: SkirmishSlotSetup[] = [
  { kind: 'human', difficulty: null, faction: 'argent', color: 1, start: 1 },
  { kind: 'ai', difficulty: 'normal', faction: 'kiln', color: 2, start: 2 },
];

describe('the 2050 shell: a start that fails after its art began', () => {
  it.each([
    ['ends the match art retries before returning to the setup screen, which then says the game could not start', false, ['endArtRetries', 'toSetup', 'notice']],
    ['stays on the load screen with its reload notice when the page is older than the server', true, ['endArtRetries']],
  ])('%s', async (_name, stale, expected) => {
    const calls: string[] = [];
    const app = {
      content: { label: '2050' },
      pendingStart: null,
      beginRulesSkirmishOn: async (): Promise<void> => { throw new Error('the map would not start'); },
      endArtRetries: (): void => { calls.push('endArtRetries'); },
      hud: { say: (): void => undefined },
    } as unknown as ShellHost;
    const shell = Object.assign(Object.create(Shell2050.prototype) as object, {
      app,
      deps: { maps: {} },
      state: 'loading',
      lastError: null,
      setup: { hide: (): void => undefined },
      menu: { hide: (): void => undefined },
      offer: { hide: (): void => undefined },
      tips: { hide: (): void => undefined },
      guide: null,
      escape: { screen: 'closed', render: (): void => undefined },
      manual: { dismiss: (): void => undefined },
      view: null,
      load: { show: (): void => undefined, reach: (): void => undefined, setMap: (): void => undefined, hide: (): void => undefined, showIfUpdated: async (): Promise<boolean> => stale },
      backdrop: { stop: (): void => undefined },
      backdropLoading: null,
      newSource: (): { add: (r: unknown) => string } => ({ add: (): string => 'map-1' }),
      paintShell: (): void => undefined,
      toSetup: (): void => { calls.push('toSetup'); },
      // the shell's own line: the HUD's is under the setup screen
      showNotice: (line: string): void => { if (line.startsWith('The game could not start.')) calls.push('notice'); },
    }) as unknown as Shell2050;
    const setup = { map: { source: 'core', slug: 'x' }, starts: 2, model: { mapId: 'x', cash: 1000, slots: [] }, teams: [0, 0] } as unknown as Setup2050;
    const map = { id: 'm', map: { label: 'QA map' }, sourceHash: '', logicHash: 'l' } as unknown as GeneratedMapResult;
    await shell.launch(setup, map, slots);
    expect(shell.lastError).toBe('the map would not start');
    expect(calls).toEqual(expected);
  });
});
