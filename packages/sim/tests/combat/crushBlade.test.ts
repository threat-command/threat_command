// `crushBlade` (FI-6b-1, docs/components/crush-blade.md): the Anvil's dozer blade, beyond what the `anvil-crush-*` scenarios reach: the registration gate, the logic RNG stream, what the blade leaves alone and the crusher level.
import { describe, expect, it } from 'vitest';
import { compileContent, rulesetFromFiles } from '../../src';
import { partsU2050 } from '../../src/parts/u2050';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const withoutBlade = (files: RulesFiles): void => {
  const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
  for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'crushBlade');
};

/** The Anvil's crusher level set to 2 (a wall's crushable level is 2: a blade crushes only what is below its level). */
const crusherLevelTwo = (files: RulesFiles): void => {
  const objects = files['objects'] as unknown as { entries: { id: string; crush: { crusherLevel: number } }[] };
  for (const o of objects.entries) if (o.id === 'u2050.Anvil') o.crush.crusherLevel = 2;
};

// player 1 is Argent, player 2 is Kiln, they are enemies; the Anvil is player 2's and faces +x (yaw 0)
const WALL = 'u2050.ArgentWall';

describe('the gate', () => {
  it('the 2050 content registers the component; a ruleset without it registers none (a Zero Hour world gets no blade)', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(rulesetFromFiles(loadU2050Files())))).toContain('crushBlade');
    const files = loadU2050Files();
    withoutBlade(files);
    expect(types(compileContent(rulesetFromFiles(files)))).not.toContain('crushBlade');
  });
});

describe('the logic RNG stream', () => {
  it('an Anvil with nothing to crush (a wall behind it, a friend\'s wall beside it, a wall out of reach) leaves the stream where the same world without the blade leaves it', () => {
    const state = (strip: boolean): string => {
      const w = u2050World(9, strip ? withoutBlade : undefined);
      w.make('u2050.Anvil', 2, 300, 300);
      w.make(WALL, 1, 240, 300); // behind
      w.make('u2050.KilnWall', 2, 340, 300); // an ally's, ahead
      w.make(WALL, 1, 420, 300); // out of reach
      w.run(300);
      return w.world.rng.getState().join(',');
    };
    expect(state(false)).toBe(state(true));
  });
});

describe('what the blade crushes', () => {
  const alive = (w: ReturnType<typeof u2050World>, id: number): boolean => w.world.get(id) !== undefined && (w.world.get(id)!.slots.body?.health ?? 0) > 0;

  it('a wall of another side right in front of the nose is crushed within a scan', () => {
    const w = u2050World(21);
    w.make('u2050.Anvil', 2, 300, 300);
    const wall = w.make(WALL, 1, 335, 300);
    expect(alive(w, wall.id)).toBe(true);
    w.run(10);
    expect(alive(w, wall.id)).toBe(false);
  });

  it('a wall behind it, to its side, out of reach ahead, and a wall of its own side stand', () => {
    const w = u2050World(22);
    w.make('u2050.Anvil', 2, 300, 300);
    const behind = w.make(WALL, 1, 250, 300);
    const side = w.make(WALL, 1, 310, 360);
    const far = w.make(WALL, 1, 400, 300);
    const own = w.make('u2050.KilnWall', 2, 335, 300);
    w.run(60);
    for (const o of [behind, side, far, own]) expect(alive(w, o.id), `${o.template.id} at ${o.pos.x},${o.pos.y}`).toBe(true);
  });

  it('a wreck in front of the nose is removed, not killed (no scrap is left behind)', () => {
    const w = u2050World(23);
    w.make('u2050.Anvil', 2, 300, 300);
    const wreck = w.make('u2050.Wreck', 0, 335, 300);
    w.run(10);
    expect(w.world.get(wreck.id)).toBeUndefined();
  });

  it('the crusher level is what decides: an Anvil of level 2 does not crush a wall of crushable level 2', () => {
    const w = u2050World(24, crusherLevelTwo);
    w.make('u2050.Anvil', 2, 300, 300);
    const wall = w.make(WALL, 1, 335, 300);
    w.run(60);
    expect(alive(w, wall.id)).toBe(true);
  });
});
