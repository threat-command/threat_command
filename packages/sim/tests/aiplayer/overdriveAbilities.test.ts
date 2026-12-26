// Kiln's Overdrive toggle on the Fusion Furnace (aiplayer/doctrine/overdrive.ts, docs/plans/2050-long-term-income.md section 4). The AI is the real one (`AiPlayer` of Kiln, player 2), driven one tick
// at a time as the controller drives it; the furnaces and the toggle are the 2050 rules. Every press the AI makes must be one the sim accepts (no `commandRejected`).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { heatOf } from '../../src/combat/heat';
import { hasStatus } from '../../src/core/status';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const KILN = 2;
const OVERDRIVE = 'u2050.Ability_FusionFurnaceOverdrive';
const UPGRADE = 'u2050.Upgrade_Overdrive';

function game(upgrade = true) {
  const w = u2050World(1);
  if (upgrade) w.world.players[KILN]!.upgrades.add(UPGRADE);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(KILN, 'normal', withDoctrine(def({ faction: 'u2050.FactionKiln' }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  const events: SimEvent[] = [];
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      events.push(...w.run(1));
      ai.update(ctx());
    }
  };
  return { ...w, ai, issued, events, tick };
}
type G = ReturnType<typeof game>;
type Furnace = { components: readonly { type: string }[]; id: number };

const presses = (g: G): Extract<Command, { type: 'specialPower' }>[] => g.issued.filter((c): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === OVERDRIVE);
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const on = (o: Furnace): boolean => (o.components.find((c) => c.type === 'exchange') as unknown as { selling(): boolean }).selling();
const share = (o: Furnace): number => {
  const h = o.components.find((c) => c.type === 'heat') as unknown as { heat: number; cap(): number };
  return h.heat / h.cap();
};

describe('the Fusion Furnace rule: Overdrive toggle', () => {
  it('cycles one furnace for 3 minutes: money rises, the heat never passes 85% of the cap, no press is refused', () => {
    const g = game();
    const f = g.make('u2050.FusionFurnace', KILN, 500, 500) as Furnace;
    g.run(60); // the toggle is ready one second after the furnace stands
    const money0 = g.world.players[KILN]!.money;
    let peak = 0;
    let wasOn = 0;
    for (let t = 0; t < 180 * 30; t++) {
      g.tick(1);
      peak = Math.max(peak, share(f));
      if (on(f)) wasOn++;
    }
    expect(peak, 'the furnace is run hot').toBeGreaterThan(0.75);
    expect(peak, 'but never past 85%').toBeLessThanOrEqual(0.85);
    expect(presses(g).length, 'the toggle is pressed on and off many times').toBeGreaterThan(10);
    expect(rejected(g)).toEqual([]);
    // about a third of the time on (320 a minute): 3 minutes pay 850 to 1,150
    const gained = g.world.players[KILN]!.money - money0;
    expect(gained).toBeGreaterThan(800);
    expect(gained).toBeLessThan(1200);
    expect(wasOn / (180 * 30), 'on about a third of the time').toBeGreaterThan(0.25);
    expect(wasOn / (180 * 30)).toBeLessThan(0.45);
  });

  it('with Coolant the gain is halved: the same cycle is on longer, and still never passes 85%', () => {
    const g = game();
    g.world.players[KILN]!.upgrades.add('u2050.Upgrade_Coolant');
    const f = g.make('u2050.FusionFurnace', KILN, 500, 500) as Furnace;
    g.run(60);
    let peak = 0;
    let wasOn = 0;
    for (let t = 0; t < 180 * 30; t++) {
      g.tick(1);
      peak = Math.max(peak, share(f));
      if (on(f)) wasOn++;
    }
    expect(peak).toBeLessThanOrEqual(0.85);
    expect(wasOn / (180 * 30), 'half the gain: on 20 of every 40 seconds, half the time').toBeGreaterThan(0.4);
    expect(rejected(g)).toEqual([]);
  });

  it('without the upgrade the AI never presses the toggle', () => {
    const g = game(false);
    const f = g.make('u2050.FusionFurnace', KILN, 500, 500) as Furnace;
    g.run(60);
    g.tick(600);
    expect(presses(g)).toEqual([]);
    expect(on(f)).toBe(false);
    expect(rejected(g)).toEqual([]);
  });

  it('with five furnaces no more than 3 are ever on, and no press is refused', () => {
    const g = game();
    const fs = [0, 1, 2, 3, 4].map((i) => g.make('u2050.FusionFurnace', KILN, 300 + i * 100, 500) as Furnace);
    g.run(60);
    let most = 0;
    let peak = 0;
    for (let t = 0; t < 120 * 30; t++) {
      g.tick(1);
      most = Math.max(most, fs.filter(on).length);
      for (const f of fs) peak = Math.max(peak, share(f));
    }
    expect(most, 'three run together').toBe(3);
    expect(peak).toBeLessThanOrEqual(0.85);
    expect(rejected(g)).toEqual([]);
  });

  it('skips both Overdrive presses during a Hush pulse but counts the running silenced furnace', () => {
    const g = game();
    g.world.players[KILN]!.upgrades.add('u2050.Upgrade_Coolant'); // keep the hot furnace below its cap during the pulse
    const hush = g.make('u2050.Hush', 1, 500, 500);
    g.run(1801); // the Hush's 60 s reload is over
    const hot = g.make('u2050.FusionFurnace', KILN, 350, 500);
    const cold = g.make('u2050.FusionFurnace', KILN, 650, 500);
    const first = g.make('u2050.FusionFurnace', KILN, 900, 500);
    const second = g.make('u2050.FusionFurnace', KILN, 1050, 500);
    const third = g.make('u2050.FusionFurnace', KILN, 1200, 500);
    g.run(31);
    g.world.enqueue({ type: 'specialPower', player: KILN, objects: [hot.id], power: OVERDRIVE });
    g.run(31);
    g.world.enqueue({ type: 'specialPower', player: 1, objects: [hush.id], power: 'u2050.Ability_HushPulse' });
    g.run(1);
    heatOf(hot)!.setHeat(82);
    expect([hot, cold].map((f) => hasStatus(f.status, 'silenced'))).toEqual([true, true]);
    expect([hot, cold].map((f) => g.world.powers.slotsOf(f).find((s) => s.def.id === OVERDRIVE)?.isReady())).toEqual([true, true]);
    expect([on(hot), on(cold)]).toEqual([true, false]);

    g.tick(149);
    expect(presses(g).map((c) => c.objects)).toEqual([[first.id], [second.id]]);
    expect([on(hot), on(cold), on(third)]).toEqual([true, false, false]);
    expect(hasStatus(hot.status, 'silenced')).toBe(true);

    g.tick(3);
    expect(hasStatus(hot.status, 'silenced')).toBe(false);
    expect(presses(g).map((c) => c.objects)).toEqual([[first.id], [second.id], [hot.id], [cold.id]]);
    expect([on(hot), on(cold), on(third)]).toEqual([false, true, false]);
    expect(rejected(g)).toEqual([]);
  });

  it('a furnace is turned on at most once in 5 seconds, however its heat swings', () => {
    const g = game();
    const f = g.make('u2050.FusionFurnace', KILN, 500, 500) as Furnace;
    g.run(60);
    const heat = f.components.find((c) => c.type === 'heat') as unknown as { setHeat(v: number): void };
    const risings: number[] = [];
    let was = false;
    for (let t = 0; t < 40 * 15; t++) {
      if (t % 15 === 0) heat.setHeat(Math.floor(t / 15) % 2 === 0 ? 95 : 0);
      g.tick(1);
      const now = on(f);
      if (now && !was) risings.push(g.world.tick);
      was = now;
    }
    expect(risings.length, 'the swing makes it turn on again and again').toBeGreaterThan(2);
    for (let i = 1; i < risings.length; i++) expect(risings[i]! - risings[i - 1]!, 'two turn-ons at least 5 s apart').toBeGreaterThanOrEqual(150);
    expect(rejected(g)).toEqual([]);
  });
});
