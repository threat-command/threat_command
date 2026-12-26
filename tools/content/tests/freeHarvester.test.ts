// Every faction's supply structure spawns its free gatherer (EA: the supply centre's one-shot `SpawnBehavior`). Fray's Cache lost it when Fray had no `harvester` role in assignments.json
// (the Tinker both builds and gathers): the skirmish AI then waited for ever for a free worker that never came and never gathered (balance baseline, Fray earned 0 from supply).
import { describe, expect, it } from 'vitest';
import { objectOf, toolchain } from './helpers';

describe('the supply structure of every faction spawns one free gatherer', () => {
  const { built, models } = toolchain();
  const expected: Record<string, [string, string]> = {
    'u2050.FactionArgent': ['u2050.Depot', 'u2050.Ferry'],
    'u2050.FactionKiln': ['u2050.SupplyYard', 'u2050.Hauler'],
    'u2050.FactionFray': ['u2050.Cache', 'u2050.Tinker'],
    'u2050.FactionNullDirective': ['u2050.Intake', 'u2050.Tote'],
  };
  it('names the faction roles the table below expects', () => {
    expect(models.map((m) => m.id).sort()).toEqual(Object.keys(expected).sort());
  });
  for (const [faction, [centre, gatherer]] of Object.entries(expected)) {
    it(`${faction}: ${centre} has a one-shot spawn of ${gatherer}`, () => {
      const free = (objectOf(built, centre)['components'] as { key: string; type: string; config: Record<string, unknown> }[]).find((c) => c.key === 'free');
      expect(free, `${centre} has no free-gatherer spawn`).toBeDefined();
      expect(free!.type).toBe('spawn');
      expect(free!.config['spawnTemplates']).toEqual([gatherer]);
      expect(free!.config['oneShot']).toBe(true);
    });
  }
  it('the Fray gatherer is the Tinker, which is also the builder (it gathers on foot: kind harvester, a supply-truck slot)', () => {
    const fray = models.find((m) => m.id === 'u2050.FactionFray')!;
    expect(fray.harvester).toBe(fray.builder);
    expect(objectOf(built, 'u2050.Tinker')['kinds']).toEqual(expect.arrayContaining(['dozer', 'harvester']));
  });
});
