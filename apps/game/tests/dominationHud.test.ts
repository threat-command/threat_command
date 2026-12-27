// The domination countdown the player sees in a real 2050 game (ways to win, D5): the REAL sim and the real SimHost, the HUD's own model (`dominationLeft`) read from what the host posts.
// Two ways to play it: a live skirmish (the host steps the world) and `?game=2050&scenario=<id>` (the host plays back a recording).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dominationLeft } from '@threat-command/client/ui/timersModel';
import type { SimObject } from '@threat-command/sim';
import { readU2050Rules } from '../../../packages/mapkit/cli/u2050Host';
import type { FromSim, SimSetup } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';
import { setup2050 } from './save/fixtures2050';

type UiMsg = Extract<FromSim, { t: 'ui' }>['ui'];
/** What the page keeps: the latest tick and the latest `ui` answer, and the countdown row the HUD would draw from them (local player 1). */
function hud(posted: FromSim[]) {
  let tick = 0;
  let ui: UiMsg | null = null;
  return {
    sync(): void { for (const m of posted.splice(0)) { if (m.t === 'tick') tick = m.tick; else if (m.t === 'ui') ui = m.ui; } },
    get tick(): number { return tick; },
    row: (local = 1) => dominationLeft(tick, ui?.domination, local),
    tally: () => ui?.objectives,
  };
}

describe('the domination countdown, live (real 2050 world, one human and AIs, Domination)', () => {
  it('ours reads at most 3:00 and counts down; an enemy hold reads enemy; a broken hold goes and the next one restarts at 3:00', async () => {
    const base = await setup2050();
    const setup = { ...base, skirmish: { ...(base as { skirmish: object }).skirmish, victoryMode: 'domination', noRushTicks: 0 } } as SimSetup;
    const posted: FromSim[] = [];
    const h = new SimHost({ now: () => 0 }, (m) => void posted.push(m));
    h.handle({ t: 'init', setup });
    const world = h.currentWorld as NonNullable<SimHost['currentWorld']>;
    const screen = hud(posted);
    // the generated test map has no objectives, so two towers are put down for the match to be won on
    const objectives = [0, 1].map((i) => world.create('u2050.obj.SolarTower', 0, { x: 700 + i * 300, y: 2000, z: 0 }, 0));
    const give = (o: SimObject, p: number): void => void world.changeOwner(o, p, 'capture');
    const step = (n: number): void => { for (let i = 0; i < n; i++) h.stepOnce(); screen.sync(); };

    step(5);
    expect(screen.row()).toBeNull();
    // how far along the person is shows from the start, not only once a side holds everything
    expect(screen.tally()).toEqual({ held: 0, total: 2 });
    give(objectives[0] as SimObject, 1);
    step(2);
    expect(screen.tally()).toEqual({ held: 1, total: 2 });
    expect(screen.row()).toBeNull();
    for (const o of objectives) give(o, 1);
    step(2);
    expect(screen.row()).toMatchObject({ text: '3:00', ours: true });
    step(300);
    expect(screen.row()).toMatchObject({ text: '2:50', ours: true });
    expect(screen.row(2)?.ours, 'to another player the same hold is the enemy\'s').toBe(false);

    give(objectives[0] as SimObject, 2);
    step(2);
    expect(screen.row(), 'an enemy holds one: no hold runs').toBeNull();
    for (const o of objectives) give(o, 2);
    step(2);
    expect(screen.row()).toMatchObject({ text: '3:00', ours: false });
    for (const o of objectives) give(o, 1);
    step(2);
    expect(screen.row()).toMatchObject({ text: '3:00', ours: true });
  }, 120_000);
});

describe('the domination countdown, in a watched scenario (`?game=2050&scenario=<id>`)', () => {
  function watch(id: string) {
    const text = readFileSync(new URL(`../../../packages/sim/scenarios/u2050/victory/${id}.json`, import.meta.url), 'utf8');
    const posted: FromSim[] = [];
    const h = new SimHost({ now: () => 0 }, (m) => void posted.push(m));
    const setup: SimSetup = { kind: 'rules', seed: 1, files: readU2050Rules(), spawns: [], scenario: { id: `u2050.victory.${id}`, text } };
    h.handle({ t: 'init', setup });
    return { h, screen: hud(posted) };
  }
  const run = (w: ReturnType<typeof watch>, to: number): void => { while (w.screen.tick < to) { w.h.stepOnce(); w.screen.sync(); } };

  it('a hold from tick 0 shows ours with at most 3:00, whatever the recording ends as', () => {
    const w = watch('domination-hold');
    run(w, 40);
    // the hold began on tick 1 and wins on tick 5401 (the scenario's own expectation)
    expect(w.screen.row()).toMatchObject({ text: '2:59', ours: true });
    run(w, 1801);
    expect(w.screen.row()).toMatchObject({ text: '2:00', remaining: 3600, ours: true });
  }, 120_000);

  it('a broken hold: ours while it runs, never over 3:00, then the enemy\'s own hold counting from a fresh 3:00', () => {
    const w = watch('domination-broken');
    run(w, 3001);
    expect(w.screen.row()).toMatchObject({ text: '1:20', remaining: 2400, ours: true });
    const rows: { tick: number; remaining: number; ours: boolean }[] = [];
    while (w.screen.tick < 4800) {
      w.h.stepOnce(); w.screen.sync();
      const r = w.screen.row();
      rows.push({ tick: w.screen.tick, remaining: r?.remaining ?? -1, ours: r?.ours ?? false });
    }
    expect(Math.max(...rows.map((r) => r.remaining)), 'no countdown over the hold').toBeLessThanOrEqual(5400);
    const flip = rows.findIndex((r) => !r.ours);
    expect(flip, 'the hold changes hands in view').toBeGreaterThan(0);
    // the enemy's row is its own hold from a full 3:00 (a tick or two of the capture's own step), and counts down from there
    expect(rows[flip]?.remaining).toBeGreaterThanOrEqual(5399);
    expect(rows.slice(flip).every((r) => !r.ours && r.remaining > 0)).toBe(true);
    expect(rows[rows.length - 1]?.remaining).toBe((rows[flip]?.remaining as number) - (rows.length - 1 - flip));
  }, 120_000);
});
