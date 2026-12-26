// A restart keeps the page, the HUD and the frame loop. The last match's "Promotion available — click Rank 2" stayed up over the new one at Rank 1: the loop read the old state while the worker
// built the new world, and nothing took a message down.
import { describe, expect, it } from 'vitest';
import { App } from '../src/app';

describe('a new match starts with no message from the last one', () => {
  it('clears the HUD line said before and during the load, and forgets what the notices last saw', async () => {
    let toast = 'Power restored';
    const noop = (): void => undefined;
    const app = Object.assign(Object.create(App.prototype) as object, {
      replays: { recording: null }, saves: { gameStarted: noop }, quality: { noteLoad: noop }, endScreen: { hide: noop }, groups: { clear: noop }, powerUi: { reset: noop },
      clearMovementAudio: noop, endTargeting: noop, withMods: async (s: unknown) => s, cueLog: [], pendingStart: null, pendingRestore: null,
      lastPromoPoints: 1, lastRank: 2, brownedOut: true, lostRun: { tick: 5, text: 'old' },
      hud: { say: (t: string) => { toast = t; } },
      // while the worker builds, the loop speaks for the old match
      client: { init: async () => { toast = 'Promotion available \u2014 click Rank 2'; (app as { lastPromoPoints: number }).lastPromoPoints = 1; return { skirmish: null }; } },
      // the first thing after the worker is ready: the start stops here, the rest of it needs a renderer
      tuning: { worldStarted: () => { throw new Error('far enough'); } },
    }) as unknown as { beginGame(setup: unknown): Promise<void>; lastPromoPoints: number | null; lastRank: number; brownedOut: boolean; lostRun: unknown };
    await expect(app.beginGame({ kind: 'rules' })).rejects.toThrow('far enough');
    expect(toast).toBe('');
    expect([app.lastPromoPoints, app.lastRank, app.brownedOut, app.lostRun]).toEqual([null, 1, false, null]);
  });
});
