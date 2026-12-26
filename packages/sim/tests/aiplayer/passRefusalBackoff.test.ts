// A refused order is remembered past one tick (the pass-level backoff of `ctx.backedOff`): a pass that scans a unit once in 15 ticks must not press the order the sim just refused again at the
// next scan. The AI is the real one with the Jack's Override pass (a 15-tick scan); the orders are not applied, so the Jack stays ready and the target stays in reach, and the refusal comes in
// as a `commandRejected` event the tick after the press, as the controller hands it back.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 3; // Fray: the AI
const OVERRIDE = 'u2050.Ability_JackJackOverride';
const READY = 1500;

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionFray', teams: [teamDef('Squad', { units: [{ template: 'u2050.Jack', min: 1, max: 1 }] })] }), ['abilities']));
  const presses: { tick: number; cmd: Command }[] = [];
  let events: SimEvent[] = [];
  let lastPressed: ObjectId[] = [];
  const ctx = (): ControllerCtx => ({
    tick: w.world.tick,
    world: view,
    rng: scriptedRng(),
    issue: (c) => { if (c.type === 'specialPower' && c.power === OVERRIDE) presses.push({ tick: w.world.tick, cmd: c }); },
    emit: () => {},
    events,
  });
  ai.ctx = ctx();
  ai.w = view;
  /** One tick; with `refuse`, every press of the last tick is refused, the event arriving with this update. */
  const tick = (refuse: boolean): void => {
    const before = presses.length;
    w.run(1);
    events = refuse ? lastPressed.map((id) => ({ type: 'commandRejected', tick: w.world.tick, player: ME, commandType: 'specialPower', objects: [id], reason: 'invalidTarget' }) as SimEvent) : [];
    ai.update(ctx());
    lastPressed = presses.slice(before).flatMap((p) => ('objects' in p.cmd ? [...p.cmd.objects] : []));
  };
  return { ...w, ai, presses, tick };
}

describe('a refused order is backed off for a pass that scans every 15 ticks', () => {
  it('the Jack pass does not press the refused Override again inside the backoff window, and asks again after it', () => {
    const g = game();
    const jack = g.make('u2050.Jack', ME, 500, 500);
    const stalker = g.make('u2050.Stalker', 1, 600, 500);
    stalker.slots.body!.maxHealth = 100000;
    stalker.slots.body!.health = 100000;
    g.run(READY);
    for (let i = 0; i < 60 && g.presses.length === 0; i++) g.tick(true);
    expect(g.presses.length, 'the pass presses once').toBe(1);
    expect(g.presses[0]?.cmd).toMatchObject({ objects: [jack.id], target: stalker.id });
    const first = g.presses[0]!.tick;
    for (let i = 0; i < 140; i++) g.tick(true);
    expect(g.presses.length, 'no second press within 140 ticks of the refusal').toBe(1);
    for (let i = 0; i < 400 && g.presses.length < 2; i++) g.tick(true);
    expect(g.presses.length, 'asked again once the backoff is over').toBe(2);
    expect(g.presses[1]!.tick - first).toBeGreaterThanOrEqual(150);
  });
});
