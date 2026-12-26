// A Levy claim on a `u2050.Wreck` is refused, for a player order and for the computer. The Kiln AI's real doctrine pressed Claim building on neutral wrecks on the old objective maps
// (ticks 6450, 5299 and 5816 in the three traces); a wreck is scenery (`NOT_A_BUILDING`), not an objective, and the hold-to-claim verdict (`combat/claims.ts`) refuses it.
//
// Two real paths share that verdict: a player's `specialPower` command is refused the ordinary way (`invalidTarget`, no claim opened), and the claim doctrine's scan skips the wreck and
// presses a neutral, claimable control structure instead. The units, the targets and the 2050 rules are real (the `u2050World` fixture; the `AiPlayer` of Kiln); only the two outcomes are pinned.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { claimsOf } from '../../src/combat/claims';
import { def, scriptedRng } from '../aiplayer/harness';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const KILN = 2;
const CLAIM = 'u2050.Ability_LevyCapture';

/** Runs to tick `t` exactly. */
function to(w: U2050World, t: number): void {
  while (w.world.tick < t) w.run(1);
}

/** A Kiln AI with the doctrine on, driven one tick at a time as the controller drives it (the shape of aiplayer/kilnAbilities.test.ts). */
function game(): { w: U2050World; issued: Command[]; until(done: () => boolean, max: number): boolean } {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(KILN, 'normal', withDoctrine(def({ faction: 'u2050.FactionKiln' }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      w.run(1);
      ai.update(ctx());
    }
  };
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max; i++) {
      if (done()) return true;
      tick(1);
    }
    return done();
  };
  return { w, issued, until };
}

const rejections = (w: U2050World): Extract<SimEvent, { type: 'commandRejected' }>[] =>
  w.events.filter((e): e is Extract<SimEvent, { type: 'commandRejected' }> => e.type === 'commandRejected');
const claimPresses = (issued: Command[]): Extract<Command, { type: 'specialPower' }>[] =>
  issued.filter((c): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === CLAIM);

describe('a Levy claim on a wreck', () => {
  it('a player order is refused with the ordinary invalidTarget and opens no claim', () => {
    const w = u2050World(5);
    const wreck = w.make('u2050.Wreck', 0, 800, 800);
    // Beside the wreck's edge (reach ~17 + the Levy's 30 stand range); its vision covers the target, so only the rule itself can refuse the press.
    const levy = w.make('u2050.Levy', KILN, 760, 800);
    to(w, 195); // the power's 6 s reload is over; a notReady refusal is therefore not what this pins
    w.world.enqueue({ type: 'specialPower', player: KILN, objects: [levy.id], power: CLAIM, target: wreck.id } as never);
    w.run(1);
    expect(rejections(w)).toEqual([
      { type: 'commandRejected', tick: 196, player: KILN, commandType: 'specialPower', objects: [levy.id], reason: 'invalidTarget' },
    ]);
    expect(claimsOf(w.world)?.size ?? 0, 'no claim is opened').toBe(0);
    expect(wreck.owner, 'the wreck stays neutral').toBe(0);
  });

  it('the computer doctrine does not order the claim on it, and does press a neutral claimable building in the same scan', () => {
    const g = game();
    const wreck = g.w.make('u2050.Wreck', 0, 500, 300); // 200 from the Levy, nearer than the control: a wreck the doctrine would take if it counted
    const depot = g.w.make('u2050.Depot', 0, 500, 900); // 400 from the Levy, inside the free reach (700)
    g.w.make('u2050.Levy', KILN, 500, 500);
    to(g.w, 181); // the Levy's power is ready
    expect(g.until(() => claimPresses(g.issued).length > 0, 120), 'the doctrine presses in this layout').toBe(true);
    expect(claimPresses(g.issued).map((c) => c.target), 'the wreck is never the target').not.toContain(wreck.id);
    expect(claimPresses(g.issued).map((c) => c.target), 'the control is pressed instead').toContain(depot.id);
    expect(g.until(() => claimsOf(g.w.world)?.has(depot.id) === true, 5), 'the control press is accepted and opens a claim').toBe(true);
    expect(rejections(g.w)).toEqual([]);
  });
});
