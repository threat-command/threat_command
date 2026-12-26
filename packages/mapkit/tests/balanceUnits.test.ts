// Unit bugs the duels found (docs/decisions.md "2026-11-02 · Balance Argent, Kiln and Fray"): real 2050 rules on a flat arena, one engagement each.
// The break-and-restore proofs are in the commit notes.
import { describe, expect, it } from 'vitest';
import { createSim, flat, realParts } from '@threat-command/sim';
import type { SimEvent, World } from '@threat-command/sim';
import { u2050Content } from '../cli/u2050Host';
import { playDuel } from '../cli/balance/duel';
import type { DuelSpec } from '../cli/balance/duel';

const spec = (a: string, b: string, over: Partial<DuelSpec> = {}): DuelSpec => ({ a: `u2050.${a}`, b: `u2050.${b}`, budget: 3000, simSeed: 1, seconds: 180, ...over });

interface Arena { world: World; spawn: (template: string, owner: 1 | 2, x: number, y: number) => number }
function arena(a: string, b: string): Arena {
  const content = u2050Content();
  const ta = content.template(`u2050.${a}`)!;
  const tb = content.template(`u2050.${b}`)!;
  const map = flat(160, 100);
  const parts = realParts(map, content);
  const world = createSim({
    seed: 1, content: parts.content ?? content, map,
    players: [
      { index: 1, faction: ta.faction!, color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: tb.faction!, color: 2, money: 0, relations: [{ with: 1, relation: 'enemies' }] },
    ],
    factories: parts.factories, services: parts.services, debugCommands: true,
  });
  parts.bind?.(world);
  const spawn = (template: string, owner: 1 | 2, x: number, y: number): number => {
    const before = new Set(world.objects().map((o) => o.id));
    world.enqueue({ type: 'debug.spawn', player: owner, template: `u2050.${template}`, owner, pos: { x, y, z: 0 }, yaw: 0 });
    world.step();
    const made = world.objects().find((o) => !before.has(o.id) && o.template.id === `u2050.${template}`);
    if (made === undefined) throw new Error(`spawn ${template} failed`);
    return made.id;
  };
  return { world, spawn };
}

describe('units that never contest a duel are disablers, not broken (intended)', () => {
  it('the Static carries no weapon and no jam (Kiln 6b-1, 207b7412): an attack order builds no subdual on an unarmed Mason', () => {
    const { world, spawn } = arena('Static', 'Mason');
    const stat = spawn('Static', 1, 560, 500);
    const mason = spawn('Mason', 2, 640, 500);
    world.enqueue({ type: 'attackObject', player: 1, objects: [stat], target: mason });
    for (let t = 0; t < 30 * 20; t++) world.step();
    const body = world.get(mason)!.slots.body as unknown as { subdualDamage(): number };
    expect(body.subdualDamage()).toBe(0);
  });

  it('the Hush carries no weapon (FI-6a-1): an attack order builds no subdual on a Fusion Plant', () => {
    const { world, spawn } = arena('Hush', 'FusionPlant');
    const hush = spawn('Hush', 1, 560, 500);
    const plant = spawn('FusionPlant', 2, 640, 500);
    world.enqueue({ type: 'attackObject', player: 1, objects: [hush], target: plant });
    for (let t = 0; t < 30 * 20; t++) world.step();
    const body = world.get(plant)!.slots.body as unknown as { subdualDamage(): number };
    expect(body.subdualDamage()).toBe(0);
  });
});

describe('the Tick (Fray latching drone, FI-6c-8)', () => {
  const damageOn = (world: World, from: number, victim: number, seconds: number): { amount: number; first: number } => {
    let amount = 0;
    let first = -1;
    for (let t = 0; t < 30 * seconds; t++) {
      for (const e of world.step().events as readonly SimEvent[]) if (e.type === 'damaged' && e.source === from && e.victim === victim) { amount += e.amount; if (first < 0) first = t; }
    }
    return { amount, first };
  };

  it('carries no gun: sent at an unarmed Rigger it latches on (the latch order) and the whole blast comes only when the hold ends, 15 s later', () => {
    const { world, spawn } = arena('Tick', 'Rigger');
    const tick = spawn('Tick', 1, 560, 500);
    const rigger = spawn('Rigger', 2, 760, 500);
    world.enqueue({ type: 'enterAndCollide', player: 1, objects: [tick], target: rigger, kind: 'latch' });
    const before = world.get(rigger)!.slots.body!.health;
    let gone = -1;
    for (let t = 0; t < 30 * 25 && gone < 0; t++) {
      world.step();
      if (world.get(tick) === undefined) gone = t;
    }
    expect(gone).toBeGreaterThan(30 * 15); // the Tick blows only when the hold has run its 15 seconds
    expect(world.get(rigger)!.slots.body!.health).toBeLessThan(before); // and the blast hurts the Rigger it rode
  });

  it('attack-move alone never blows it: a Tick on attack-move beside an unarmed enemy does nothing, as it has no weapon to attack with', () => {
    const { world, spawn } = arena('Tick', 'Rigger');
    const tick = spawn('Tick', 1, 560, 500);
    const rigger = spawn('Rigger', 2, 700, 500);
    world.enqueue({ type: 'attackMove', player: 1, objects: [tick], to: { x: 1040, y: 500 } });
    expect(damageOn(world, tick, rigger, 12).amount).toBe(0);
    expect(world.get(tick)).toBeDefined();
  });

  it('is no duelist: with no gun a lone Tick deals no damage in the duel harness, which only orders attacks (it works through the latch)', () => {
    const r = playDuel(spec('Tick', 'Ram'));
    expect(r.damageA).toBe(0);
    expect(r.winner).toBe('noContest');
  });
});
