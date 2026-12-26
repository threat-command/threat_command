// The Blind rule (aiplayer/doctrine/visionPowers.ts, FI-7 slice V). The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at a time as the controller drives it, with the
// 2050 rules. The positive layout checks that the press is one the sim accepts (no `commandRejected`) and that the enemy side is blinded; the controls give no press.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent } from '../../src';
import type { BitWords } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { setStatus } from '../../src/core/status';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const BLIND = 'u2050.Power_Blind';

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent' }), ['abilities']));
  const issued: Command[] = [];
  const aiEvents: { type: string; rule?: string; source?: number }[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: (e) => { aiEvents.push(e); } });
  ai.ctx = ctx();
  ai.w = view;
  const events: SimEvent[] = [];
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      events.push(...w.run(1));
      ai.update(ctx());
    }
  };
  return { ...w, ai, issued, aiEvents, events, tick };
}
type G = ReturnType<typeof game>;

const sturdy = (o: { slots: { body?: { health: number; maxHealth: number } } }): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};
const presses = (g: G): Command[] => g.issued.filter((c) => c.type === 'specialPower' && c.power === BLIND);
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');

/** An Argent Hub that owns Blind and has it ready, and one own Longbow at (`lx`, 400). */
function base(g: G, lx = 400) {
  const hub = g.make('u2050.CommandHub', ME, 200, 200);
  g.world.players[ME]!.sciences.add('u2050.Science_Blind');
  const longbow = g.make('u2050.Longbow', ME, lx, 400);
  sturdy(longbow);
  g.tick(2);
  for (const m of g.world.powers.modulesOf(ME, BLIND)) m.setReadyTick(0);
  return { hub, longbow };
}

/** `n` Kiln Rotary Turrets in a clump around (520, 400): all within 200 of each other, and the Longbow is within 300 of each. A Fusion Furnace (6 power, 200 away from the clump) powers them: a Rotary Turret draws 1 and is offline in a brown-out, and an offline one is no Blind target. */
const clump = (g: G, n: number): void => {
  for (let i = 0; i < n; i++) sturdy(g.make('u2050.RotaryTurret', FOE, 520 + 20 * i, 400 + 15 * i));
  g.make('u2050.FusionFurnace', FOE, 900, 900);
};

describe('the Blind rule', () => {
  it('four Kiln turrets in a fight with an own Longbow: Blind is pressed once at their centre, the sim accepts it, and the helpers stand', () => {
    const g = game();
    const { hub } = base(g);
    clump(g, 4);
    g.tick(40);
    const orders = presses(g);
    expect(orders, 'one Blind order').toHaveLength(1);
    expect(orders[0]).toMatchObject({ type: 'specialPower', player: ME, objects: [hub.id], power: BLIND, pos: { x: 550, y: 423 } });
    g.tick(5);
    expect(rejected(g)).toEqual([]);
    expect(g.world.objects().filter((o) => o.template.id === 'u2050.BlindSight'), 'the blind helper stands').toHaveLength(1);
  });

  it('control: the same turrets with no own unit near them draw no press', () => {
    const g = game();
    base(g, 100);
    clump(g, 4);
    g.tick(60);
    expect(presses(g)).toEqual([]);
  });

  it('control: one turret is under the 1000 value floor', () => {
    const g = game();
    base(g);
    clump(g, 1);
    g.tick(60);
    expect(presses(g)).toEqual([]);
  });

  // Blind is aimed only at what the AI perceives (threat.ts `perceives`): a stealthed enemy nobody has detected is not a target and does not count towards the value
  const hide = (o: { status: unknown }, detected = false): void => {
    setStatus(o.status as BitWords, 'stealthed');
    if (detected) setStatus(o.status as BitWords, 'detected');
  };
  it('a stealthed, undetected turret is not counted: two turrets with one hidden are worth 950, under the floor, so no press', () => {
    const g = game();
    base(g);
    const seen = g.make('u2050.RotaryTurret', FOE, 520, 400);
    const hidden = g.make('u2050.RotaryTurret', FOE, 540, 415);
    sturdy(seen);
    sturdy(hidden);
    hide(hidden);
    g.tick(60);
    expect(presses(g)).toEqual([]);
  });
  it('the point is the centre of the turrets the AI perceives: four turrets with one hidden aim at the other three', () => {
    const g = game();
    base(g);
    clump(g, 4);
    hide(g.world.objects().filter((o) => o.template.id === 'u2050.RotaryTurret').sort((a, b) => a.id - b.id)[3]!);
    g.tick(40);
    const orders = presses(g);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ pos: { x: 540, y: 415 } }); // the centroid of (520,400), (540,415), (560,430), not of all four (550, 423)
  });
  it('control: the same stealthed turrets once detected are targets again', () => {
    const g = game();
    base(g);
    clump(g, 4);
    for (const o of g.world.objects().filter((x) => x.template.id === 'u2050.RotaryTurret')) hide(o, true);
    g.tick(40);
    expect(presses(g)).toHaveLength(1);
    expect(presses(g)[0]).toMatchObject({ pos: { x: 550, y: 423 } });
  });
});
