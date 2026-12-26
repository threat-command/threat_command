// Save and load on the real 2050 ruleset (content/packs/u2050-rules, committed): four Hard AIs on a generated 4-player map, the human slot under autopilot, so four controllers
// carry state across the save. The load must reach the save tick with both hashes and continue with the same hashes as the game that was never saved.
import { describe, expect, it } from 'vitest';
import { setup2050 } from './fixtures2050';
import type { FromSim, RestoreResult, SimSaveState, SimSetup } from '../../src/sim/protocol';
import { SimHost } from '../../src/sim/simHost';

const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');
function host() {
  const posted: FromSim[] = [];
  return { h: new SimHost({ now: () => 0 }, (m) => void posted.push(m)), posted };
}

describe('save and load on the 2050 ruleset', () => {
  it('four AI controllers: two minutes of play, saved, loaded to the same hashes, and the next 300 ticks match the unsaved game', async () => {
    const setup = await setup2050();
    const a = host();
    a.h.handle({ t: 'init', setup });
    const wa = a.h.currentWorld as NonNullable<SimHost['currentWorld']>;
    for (let i = 0; i < 3600; i++) a.h.stepOnce(i % 2 === 0);
    a.h.handle({ t: 'save', id: 1 });
    const state = (a.posted.find((p) => p.t === 'save') as { state: SimSaveState }).state;
    expect(state.tick).toBe(3600);
    expect(state.log.filter((c) => c.source === 'ai').length).toBeGreaterThan(50);
    expect(state.checkpoints).toHaveLength(12);

    const b = host();
    b.h.handle({ t: 'init', setup, restore: { tick: state.tick, log: state.log, pending: state.pending, checkpoints: state.checkpoints, hash: state.hash, controllersHash: state.controllersHash, contentHash: state.contentHash as string } });
    for (let i = 0; i < 1000 && b.h.isRestoring; i++) b.h.pump(i);
    const result = (b.posted.find((p) => p.t === 'restored') as { result: RestoreResult } | undefined)?.result;
    expect(result).toMatchObject({ ok: true, tick: 3600, hash: state.hash, controllersHash: state.controllersHash });
    const wb = b.h.currentWorld as NonNullable<SimHost['currentWorld']>;
    const straight: string[] = [];
    const loaded: string[] = [];
    for (let i = 0; i < 300; i++) {
      a.h.stepOnce(); straight.push(hex(wa.hash()));
      b.h.stepOnce(); loaded.push(hex(wb.hash()));
    }
    expect(loaded).toEqual(straight);
    expect(hex(wb.controllersHash())).toBe(hex(wa.controllersHash()));
  }, 120_000);

  it('No rush: a game saved inside its window loads to the same hashes, plays on across the end of the window like the unsaved game, and is refused by a setup without the window', async () => {
    const base = await setup2050();
    // a window of 3,700 ticks: the save at tick 3,600 is inside it (the AIs hold their attack orders), and the window ends 100 ticks into the 300 that follow
    const setup: SimSetup = { ...base, skirmish: { ...(base as { skirmish: object }).skirmish, noRushTicks: 3700 } } as SimSetup;
    const a = host();
    a.h.handle({ t: 'init', setup });
    const wa = a.h.currentWorld as NonNullable<SimHost['currentWorld']>;
    expect(wa.noRushTicks).toBe(3700);
    for (let i = 0; i < 3600; i++) a.h.stepOnce(i % 2 === 0);
    a.h.handle({ t: 'save', id: 1 });
    const state = (a.posted.find((p) => p.t === 'save') as { state: SimSaveState }).state;
    const restore = { tick: state.tick, log: state.log, pending: state.pending, checkpoints: state.checkpoints, hash: state.hash, controllersHash: state.controllersHash, contentHash: state.contentHash as string };

    const b = host();
    b.h.handle({ t: 'init', setup, restore });
    for (let i = 0; i < 1000 && b.h.isRestoring; i++) b.h.pump(i);
    expect((b.posted.find((p) => p.t === 'restored') as { result: RestoreResult } | undefined)?.result).toMatchObject({ ok: true, tick: 3600, hash: state.hash, controllersHash: state.controllersHash });
    const wb = b.h.currentWorld as NonNullable<SimHost['currentWorld']>;
    expect(wb.noRushTicks).toBe(3700);
    const straight: string[] = [];
    const loaded: string[] = [];
    for (let i = 0; i < 300; i++) {
      a.h.stepOnce(); straight.push(hex(wa.hash()));
      b.h.stepOnce(); loaded.push(hex(wb.hash()));
    }
    expect(loaded).toEqual(straight);
    expect(hex(wb.controllersHash())).toBe(hex(wa.controllersHash()));

    // the same save into a game without the window is not that game
    const c = host();
    c.h.handle({ t: 'init', setup: base, restore });
    for (let i = 0; i < 1000 && c.h.isRestoring; i++) c.h.pump(i);
    expect((c.posted.find((p) => p.t === 'restored') as { result: RestoreResult } | undefined)?.result?.ok).toBe(false);
  }, 240_000);

  it('Superweapons None: a game saved with it loads as a None game with the same hashes, and a setup without it is not that game', async () => {
    const base = await setup2050();
    const setup: SimSetup = { ...base, skirmish: { ...(base as { skirmish: object }).skirmish, noSuperweapons: true } } as SimSetup;
    const a = host();
    a.h.handle({ t: 'init', setup });
    const wa = a.h.currentWorld as NonNullable<SimHost['currentWorld']>;
    expect(wa.noSuperweapons).toBe(true);
    for (let i = 0; i < 300; i++) a.h.stepOnce(i % 2 === 0);
    a.h.handle({ t: 'save', id: 1 });
    const state = (a.posted.find((p) => p.t === 'save') as { state: SimSaveState }).state;
    const restore = { tick: state.tick, log: state.log, pending: state.pending, checkpoints: state.checkpoints, hash: state.hash, controllersHash: state.controllersHash, contentHash: state.contentHash as string };

    const b = host();
    b.h.handle({ t: 'init', setup, restore });
    for (let i = 0; i < 1000 && b.h.isRestoring; i++) b.h.pump(i);
    expect((b.posted.find((p) => p.t === 'restored') as { result: RestoreResult } | undefined)?.result).toMatchObject({ ok: true, tick: 300, hash: state.hash });
    expect((b.h.currentWorld as NonNullable<SimHost['currentWorld']>).noSuperweapons).toBe(true);

    const c = host();
    c.h.handle({ t: 'init', setup: base, restore });
    for (let i = 0; i < 1000 && c.h.isRestoring; i++) c.h.pump(i);
    expect((c.posted.find((p) => p.t === 'restored') as { result: RestoreResult } | undefined)?.result?.ok).toBe(false);
    expect((c.h.currentWorld as NonNullable<SimHost['currentWorld']>).noSuperweapons).toBe(false);
  }, 240_000);
});
