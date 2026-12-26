// A player report (2026-12-18): "Null units disappear and do not turn into wreckage when destroyed." Every Null Directive vehicle and structure leaves a wreck. Its units of the infantry
// class (the small walkers) leave none in the sim, as no soldier does; how they die on screen is the game's (apps/game/tests/deathLook.test.ts).
import { describe, expect, it } from 'vitest';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const NULL = 'u2050.FactionNullDirective';
interface Entry { id: string; faction: string | null; kinds: string[] }

const targets = (loadU2050Files()['objects']?.entries as Entry[])
  .filter((o) => o.faction === NULL && !['infantry', 'aircraft', 'projectile', 'inert'].some((k) => o.kinds.includes(k)))
  .map((o) => o.id);

describe('every Null Directive vehicle and structure leaves a wreck', () => {
  it('the list holds the vehicles and the structures', () => {
    expect(targets).toEqual(expect.arrayContaining(['u2050.Herald', 'u2050.Mandate', 'u2050.Tote', 'u2050.Core', 'u2050.Sentinel', 'u2050.Blackout']));
    expect(targets).toHaveLength(15);
  });

  for (const id of targets) {
    it(id, () => {
      const g = u2050World(1, undefined, 300, undefined, [
        { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
        { index: 2, faction: NULL, color: 2, money: 100000 },
      ]);
      const victim = g.make(id, 2, 500, 500);
      g.run(2);
      victim.slots.body?.kill();
      g.run(2);
      expect(g.world.objects().filter((o) => o.template.id === 'u2050.Wreck')).toHaveLength(1);
    });
  }
});
