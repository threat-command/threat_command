// The Null Directive's Lease Power rule (aiplayer/doctrine/lease.ts, docs/plans/2050-long-term-income.md section 4). The AI is the real one (`AiPlayer` of the Null Directive, player 1), driven one tick at a
// time as the controller drives it; the Reactors and the toggle are the 2050 rules. Every press the AI makes must be one the sim accepts (no `commandRejected`).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, PlayerSetup, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ND = 1;
const LEASE = 'u2050.Ability_ReactorGridLease';
const GRID_LEASE = 'u2050.Upgrade_GridLease';
const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionNullDirective', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0 },
];

function game(upgrade = true) {
  const w = u2050World(1, undefined, 300, undefined, PLAYERS);
  if (upgrade) w.world.players[ND]!.upgrades.add(GRID_LEASE);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ND, 'normal', withDoctrine(def({ faction: 'u2050.FactionNullDirective' }), ['abilities']));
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

const presses = (g: G): number => g.issued.filter((c) => c.type === 'specialPower' && c.power === LEASE).length;
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const leased = (g: G): number => g.world.objects().filter((o) => o.owner === ND && o.components.some((c) => c.type === 'exchange' && (c as unknown as { selling(): boolean }).selling())).length;
const spare = (g: G): number => g.world.players[ND]!.energyProduction - g.world.players[ND]!.energyConsumption;

/** A Core (+4) and `n` Reactors (+6): a spare of 4 + 6n. */
function base(g: G, n: number): void {
  g.make('u2050.Core', ND, 100, 100);
  for (let i = 0; i < n; i++) g.make('u2050.Reactor', ND, 200 + 80 * i, 200);
  g.run(60); // the toggle is ready one second after the Reactor stands
}

describe('the Lease Power rule', () => {
  it('leases a Reactor while the spare power is 18 or more, and no more once it is under 18', () => {
    const g = game();
    base(g, 3); // a spare of 22: one lease takes it to 16, under 18
    g.tick(400);
    expect(presses(g), 'one press: after it the spare is 16, under 18').toBe(1);
    expect(leased(g)).toBe(1);
    expect(spare(g)).toBe(16); // the lease took the Reactor's 6 off the grid
    expect(rejected(g)).toEqual([]);
    const money = g.world.players[ND]!.money;
    g.tick(310);
    expect(g.world.players[ND]!.money - money, 'the lease pays').toBeGreaterThanOrEqual(40);
  });

  it('never leases more than the three the content allows, and each press is accepted', () => {
    const g = game();
    base(g, 8); // a spare of 52
    g.tick(1500);
    expect(leased(g)).toBe(3);
    expect(presses(g)).toBe(3);
    expect(rejected(g)).toEqual([]);
  });

  it('ends a lease at the first deficit', () => {
    const g = game();
    base(g, 6); // a spare of 40
    g.tick(1500);
    const before = leased(g);
    expect(before).toBeGreaterThan(0);
    for (let i = 0; i < 12; i++) g.make('u2050.Mite', ND, 300 + 10 * i, 400); // twelve Mites draw 12 more
    for (let i = 0; i < 8; i++) g.make('u2050.Stalker', ND, 300 + 10 * i, 450); // and eight Stalkers 16
    expect(spare(g)).toBeLessThan(0);
    g.tick(400);
    expect(leased(g), 'a lease went').toBeLessThan(before);
    expect(rejected(g)).toEqual([]);
  });

  it('leases nothing without Grid Lease, and the sim is never asked', () => {
    const g = game(false);
    base(g, 6);
    g.tick(600);
    expect(presses(g)).toBe(0);
    expect(rejected(g)).toEqual([]);
    expect(leased(g)).toBe(0);
  });
  it('a leased Reactor that is disabled is not ended; it is ended once the disable ends', () => {
    const g = game();
    base(g, 6); // a spare of 40
    g.tick(1500);
    const leasedOnes = g.world.objects().filter((o) => o.owner === ND && o.components.some((c) => c.type === 'exchange' && (c as unknown as { selling(): boolean }).selling()));
    expect(leasedOnes.length).toBeGreaterThan(0);
    const before = leased(g);
    for (const r of leasedOnes) g.world.setDisabled(r, 'held', true);
    for (let i = 0; i < 12; i++) g.make('u2050.Mite', ND, 300 + 10 * i, 400);
    for (let i = 0; i < 8; i++) g.make('u2050.Stalker', ND, 300 + 10 * i, 450);
    expect(spare(g)).toBeLessThan(0);
    g.tick(400);
    expect(leased(g), 'the leased Reactors are disabled: none is ended').toBe(before);
    for (const r of leasedOnes) g.world.setDisabled(r, 'held', false);
    g.tick(400);
    expect(leased(g), 'a lease went once the disable ended').toBeLessThan(before);
    expect(rejected(g)).toEqual([]);
  });
});
