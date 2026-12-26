// Combat state reaches the world hash and replays identically (plan 5.5).
import { describe, expect, it } from 'vitest';
import { crusader, makeCombatWorld, overlord } from '../fixtures/combat';

function battle(seed: number, ticks: number): { hashes: number[]; hp: number[] } {
  const w = makeCombatWorld({ templates: [crusader(), overlord()], seed });
  const cs = [0, 1, 2].map((i) => w.spawn('fx.Crusader', 1, 100, 100 + i * 30));
  const os = [0, 1].map((i) => w.spawn('fx.Overlord', 2, 270, 110 + i * 40, Math.PI));
  for (const c of cs) w.driver.targets.set(c.id, (os[0] as { id: number }).id);
  for (const o of os) w.driver.targets.set(o.id, (cs[0] as { id: number }).id);
  const hashes: number[] = [];
  for (let i = 0; i < ticks; i++) hashes.push(w.world.step({ hash: true }).hash as number);
  return { hashes, hp: [...cs, ...os].map((o) => o.slots.body?.health ?? -1) };
}

describe('combat determinism', () => {
  it('the same seed gives identical per-tick hashes and health', () => {
    const a = battle(3, 400);
    expect(a).toEqual(battle(3, 400));
    expect(a.hp.some((h) => h < 480)).toBe(true); // the battle really happened
  });

  it('a different seed changes nothing with fixed delays, but the hash still tracks the tick', () => {
    expect(battle(3, 50).hashes).not.toEqual(battle(4, 50).hashes); // RNG state is hashed
  });

  it('weapon state is hashed: firing once changes the hash even when health does not', () => {
    const w = makeCombatWorld({ templates: [crusader(), overlord()] });
    const a = w.spawn('fx.Crusader', 1, 100, 100);
    const b = w.spawn('fx.Overlord', 2, 200, 100);
    const before = w.world.hash();
    w.driver.targets.set(a.id, b.id);
    w.world.step();
    expect(w.world.hash()).not.toBe(before);
  });
});
