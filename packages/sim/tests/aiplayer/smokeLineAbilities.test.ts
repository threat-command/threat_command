// The Smoke Line rule (aiplayer/doctrine/visionPowers.ts, FI-7 slice V). The AI is the real one (`AiPlayer` of Kiln, player 2), driven one tick at a time as the controller drives it, with the
// 2050 rules. The positive layout checks that the line is the one the sim accepts (no `commandRejected`) and that segments are laid; the controls give no press.
import { describe, expect, it } from 'vitest';
import type { BitWords, Command, ControllerCtx, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { setStatus } from '../../src/core/status';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 2; // Kiln: the AI
const FOE = 3; // Fray: owns the defence
const SMOKE = 'u2050.Power_SmokeLine';

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionKiln' }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => undefined });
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

const sturdy = (o: { slots: { body?: { health: number; maxHealth: number } } }): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};
const presses = (g: G): Command[] => g.issued.filter((c) => c.type === 'specialPower' && c.power === SMOKE);
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');

/** A Kiln Command Bunker that owns Smoke Line and has it ready, `rams` Kiln Rams in a column at x = 400, and a Fray turret at (`dx`, 600). */
function layout(g: G, rams: number, dx = 700) {
  const bunker = g.make('u2050.CommandBunker', ME, 200, 200);
  g.world.players[ME]!.sciences.add('u2050.Science_SmokeLine');
  for (let i = 0; i < rams; i++) sturdy(g.make('u2050.Ram', ME, 400, 580 + 20 * i));
  sturdy(g.make('u2050.RotaryTurret', FOE, dx, 600));
  g.tick(2);
  for (const m of g.world.powers.modulesOf(ME, SMOKE)) m.setReadyTick(0);
  return bunker;
}

describe('the Smoke Line rule', () => {
  it('three Rams (2100) 300 short of a Fray turret: one line across the path, centred halfway, the sim accepts it, and smoke is laid', () => {
    const g = game();
    const bunker = layout(g, 3);
    g.tick(40);
    const orders = presses(g);
    expect(orders, 'one Smoke Line order').toHaveLength(1);
    expect(orders[0]).toMatchObject({ type: 'specialPower', player: ME, objects: [bunker.id], power: SMOKE, pos: { x: 550, y: 400 }, to: { x: 550, y: 800 } });
    g.tick(30);
    expect(rejected(g)).toEqual([]);
    expect(g.world.objects().filter((o) => o.template.id === 'u2050.SmokeLineSegment').length, 'segments are laid').toBeGreaterThan(0);
  });

  it('control: two Rams are under the wave of three', () => {
    const g = game();
    layout(g, 2);
    g.tick(60);
    expect(presses(g)).toEqual([]);
  });

  it('control: a turret 700 from the wave is out of reach', () => {
    const g = game();
    layout(g, 3, 1100);
    g.tick(60);
    expect(presses(g)).toEqual([]);
  });

  // The line is aimed only at defences the AI perceives (threat.ts `perceives`, used by `enemyArmed`, which feeds `smokeLineEnds`): a stealthed defence nobody has detected neither draws a line nor shapes one.
  const hide = (o: { status: unknown }, detected = false): void => {
    setStatus(o.status as BitWords, 'stealthed');
    if (detected) setStatus(o.status as BitWords, 'detected');
  };
  const hideTurretAt = (g: G, x: number, y: number, detected = false): void => {
    const t = g.make('u2050.RotaryTurret', FOE, x, y);
    sturdy(t);
    hide(t, detected);
  };

  it('a stealthed, undetected turret is the only defence in reach: it draws no line', () => {
    const g = game();
    layout(g, 3, 1100); // the visible turret is out of reach (see the control above)
    hideTurretAt(g, 700, 600); // in reach of the wave, as the seen turret is in the first test
    g.tick(60);
    expect(presses(g)).toEqual([]);
  });

  it('a stealthed turret nearer than the seen one does not shape the line: it is centred on the seen turret, not halfway to the hidden one', () => {
    const g = game();
    layout(g, 3); // the seen turret at (700, 600), the wave centred at (400, 600)
    hideTurretAt(g, 600, 600); // nearer (200 from the wave): if it were used the line would be centred at x = 500
    g.tick(40);
    const orders = presses(g);
    expect(orders, 'one Smoke Line order').toHaveLength(1);
    expect(orders[0]).toMatchObject({ pos: { x: 550, y: 400 }, to: { x: 550, y: 800 } });
  });

  it('control: the same stealthed turret once detected is a defence again, and the nearest one shapes the line', () => {
    const g = game();
    layout(g, 3);
    hideTurretAt(g, 600, 600, true);
    g.tick(40);
    const orders = presses(g);
    expect(orders, 'one Smoke Line order').toHaveLength(1);
    expect(orders[0]).toMatchObject({ pos: { x: 500, y: 400 }, to: { x: 500, y: 800 } });
  });
});
