// Refused doctrine orders (FI-5g piece G1, .scratch/fi5g-architect.md section 2b): a unit rule offers only the targets the power's own button accepts (the verdict the sim gives an AI
// order, `queries.powerTargetVerdict`), and a source whose order is refused anyway is asked again after 150 ticks, then 300, 600 ... not every 180. The AI is the real one, driven as
// the controller drives it, with last tick's events handed back to it (the refusals come in as `commandRejected`).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the Warden's faction
const KILN = 2;
const NEUTRAL = 0;

function game(apply = true) {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: 'u2050.Warden', min: 1, max: 2 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const rejected: SimEvent[] = [];
  let events: SimEvent[] = [];
  const pushed: SimEvent[] = [];
  const all: SimEvent[] = [];
  const ctx = (): ControllerCtx => ({
    tick: w.world.tick,
    world: view,
    rng: scriptedRng(),
    issue: (c) => { issued.push(c); if (apply) w.world.enqueue(c, 'ai'); },
    emit: () => {},
    events,
  });
  ai.ctx = ctx();
  ai.w = view;
  return {
    ...w, ai, issued, rejected, all,
    /** Puts units into one active instance of the AI's team 0, as the team logic does. */
    team(...units: { id: ObjectId }[]): void {
      const inst = ai.teams.createInstance(0, true);
      for (const u of units) ai.teams.join(inst, u.id);
    },
    /** The sim refuses the last order of this unit: the event reaches the AI on its next update. */
    refuseNext(id: ObjectId): void { pushed.push({ type: 'commandRejected', tick: w.world.tick, player: ME, commandType: 'specialPower', objects: [id], reason: 'invalidTarget' }); },
    tick(n = 1): void {
      for (let i = 0; i < n; i++) {
        events = [...w.run(1), ...pushed.splice(0)];
        all.push(...events);
        for (const e of events) if (e.type === 'commandRejected' && e.player === ME) rejected.push(e);
        ai.update(ctx());
      }
    },
  };
}

describe('a unit rule offers only what the power accepts', () => {
  it('Wardens beside an enemy structure and a neutral one: no order is refused, and the neutral structure is captured', () => {
    const g = game();
    g.team(g.make('u2050.Warden', ME, 500, 500), g.make('u2050.Warden', ME, 520, 500));
    const enemy = g.make('u2050.Depot', KILN, 640, 500);
    const neutral = g.make('u2050.Depot', NEUTRAL, 360, 500);
    g.tick(1500);
    expect(g.rejected.length).toBe(0);
    const captures = g.issued.filter((c): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower');
    expect(captures.length).toBeGreaterThan(0); // not vacuous: the rule gave orders
    expect(captures.every((c) => c.target === neutral.id)).toBe(true);
    expect(g.world.get(neutral.id)?.owner).toBe(ME);
    expect(g.world.get(enemy.id)?.owner).toBe(KILN);
  });

  it('with only an enemy structure in reach, a Warden gives no capture order at all', () => {
    const g = game();
    g.make('u2050.Warden', ME, 500, 500);
    g.make('u2050.Depot', KILN, 640, 500);
    g.tick(900);
    expect(g.issued.filter((c) => c.type === 'specialPower').length).toBe(0);
    expect(g.rejected.length).toBe(0);
  });
});

describe('a capture rule offers only what Zero Hour would capture (EA canCaptureBuilding)', () => {
  const orders = (g: ReturnType<typeof game>) => g.issued.filter((c): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower');

  it('trees, a car wreck, a rock, a house and a supply dock in reach: no capture order is given', () => {
    const g = game();
    g.team(g.make('u2050.Warden', ME, 500, 500));
    for (const [t, x, y] of [['u2050.prop.TreeOak', 440, 500], ['u2050.prop.CarWreck', 560, 500], ['u2050.prop.RockMedium', 500, 440], ['u2050.prop.CivHouse', 500, 560], ['u2050.SupplyDock', 450, 450], ['u2050.Wreck', 550, 550]] as const) g.make(t, NEUTRAL, x, y);
    g.tick(900);
    expect(orders(g).length).toBe(0);
  });

  it('the same props beside a neutral Depot: the Depot is the only target, and it is captured', () => {
    const g = game();
    g.team(g.make('u2050.Warden', ME, 500, 500));
    for (const [t, x, y] of [['u2050.prop.TreeOak', 490, 500], ['u2050.prop.CarWreck', 505, 500], ['u2050.SupplyDock', 500, 490]] as const) g.make(t, NEUTRAL, x, y); // nearer than the Depot
    const depot = g.make('u2050.Depot', NEUTRAL, 360, 500);
    g.tick(1500);
    expect(orders(g).length).toBeGreaterThan(0); // not vacuous
    expect(orders(g).every((c) => c.target === depot.id)).toBe(true);
    expect(g.world.get(depot.id)?.owner).toBe(ME);
  });
});

describe('the end of a capture', () => {
  it('a Warden that takes a Depot ends its ability with one specialAbilityEnded, after specialPowerFired and the owner change', () => {
    const g = game();
    const warden = g.make('u2050.Warden', ME, 500, 500);
    g.team(warden);
    const depot = g.make('u2050.Depot', NEUTRAL, 360, 500);
    g.tick(1500);
    expect(g.world.get(depot.id)?.owner).toBe(ME);
    const types = g.all.filter((e) => e.type === 'specialPowerFired' || e.type === 'specialAbilityEnded' || e.type === 'ownerChanged').map((e) => e.type);
    expect(types).toEqual(['specialPowerFired', 'ownerChanged', 'specialAbilityEnded']);
    expect(g.all.find((e) => e.type === 'specialAbilityEnded')).toMatchObject({ source: warden.id, player: ME, power: 'u2050.Ability_WardenCapture' });
  });

  it('a capture whose target dies while it is being taken also ends (a refused capture does not leave its marker up)', () => {
    const g = game();
    const warden = g.make('u2050.Warden', ME, 500, 500);
    g.team(warden);
    const depot = g.make('u2050.Depot', NEUTRAL, 360, 500);
    g.world.enqueue({ type: 'specialPower', player: ME, objects: [warden.id], power: 'u2050.Ability_WardenCapture', target: depot.id }, 'ai');
    let fired = false;
    for (let i = 0; i < 1500 && !fired; i++) {
      g.tick(1);
      fired = g.all.some((e) => e.type === 'specialPowerFired');
    }
    expect(fired).toBe(true);
    expect(g.all.some((e) => e.type === 'specialAbilityEnded')).toBe(false); // still taking it
    g.world.destroy(depot.id);
    g.tick(60);
    expect(g.all.filter((e) => e.type === 'specialAbilityEnded').length).toBe(1);
  });
});

describe('the refusal backoff', () => {
  /** The ticks at which the Warden is given a capture order, when every order is refused (a `commandRejected` handed back to the AI) until `accept` ticks have passed. */
  function givenAt(ticks: number, acceptFrom = Number.POSITIVE_INFINITY): { at: number[]; counts: (number | undefined)[]; ab: AiPlayer['doctrine']['abilities']; id: ObjectId } {
    const g = game(false);
    const warden = g.make('u2050.Warden', ME, 500, 500);
    g.make('u2050.Depot', NEUTRAL, 360, 500);
    const at: number[] = [];
    const counts: (number | undefined)[] = [];
    for (let i = 0; i < ticks; i++) {
      const before = g.issued.length;
      g.tick(1);
      if (g.issued.length > before) {
        at.push(g.world.tick);
        if (g.world.tick < acceptFrom) g.refuseNext(warden.id);
      }
      counts.push(g.ai.doctrine.abilities.refusedCount.get(warden.id));
    }
    return { at, counts, ab: g.ai.doctrine.abilities, id: warden.id };
  }

  it('a source whose order is refused is asked again after 150, 300, then 600 ticks', () => {
    const r = givenAt(1500);
    expect(r.at.length).toBeGreaterThanOrEqual(4);
    const gaps = r.at.slice(1).map((t, i) => t - (r.at[i] as number));
    // the order is seen refused one tick after it was given, and the wait counts from then
    // (the source is checked once in 15 ticks at its own offset, so the wait is met at the next scan)
    expect(gaps.slice(0, 3).map((x, i) => x >= [151, 301, 601][i]! && x <= [151, 301, 601][i]! + 15)).toEqual([true, true, true]);
  });

  it('the wait stops growing at 3600 ticks', () => {
    const r = givenAt(9000);
    const gaps = r.at.slice(1).map((t, i) => t - (r.at[i] as number));
    const waits = [151, 301, 601, 1201, 2401, 3601];
    expect(gaps.length).toBe(6);
    expect(gaps.map((x, i) => x >= waits[i]! && x <= waits[i]! + 15)).toEqual([true, true, true, true, true, true]);
  });

  it('an order that goes off starts the count again', () => {
    const r = givenAt(1200, 400); // orders are refused until tick 400, accepted after
    expect(r.counts.some((c) => c !== undefined && c >= 2)).toBe(true);
    expect(r.counts[r.counts.length - 1]).toBeUndefined();
  });
});
