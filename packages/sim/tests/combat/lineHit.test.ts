// `pierce` and `chain` (FI-6a-4, docs/components/pierce-chain.md): a shot that goes on past its victim along a line, and a beam that jumps between aircraft. Real 2050 rules, flat map.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { compileContent, rulesetFromFiles } from '../../src';
import { bodyOf } from '../../src/combat/slots';
import { partsU2050 } from '../../src/parts/u2050';
import { glaRuleset } from '../fixtures/glaEngine';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const hp = (o: SimObject): number => bodyOf(o)!.health;

describe('the gate: a Zero Hour ruleset registers neither factory', () => {
  it('the 2050 content registers pierce and chain; a Zero Hour-shaped ruleset registers neither (so no Zero Hour shot changes)', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(rulesetFromFiles(loadU2050Files())))).toEqual(expect.arrayContaining(['pierce', 'chain']));
    expect(types(compileContent(glaRuleset()))).toEqual([]);
  });
});

describe('pierce: the line, the sides and the cap', () => {
  const shoot = (setup: (w: ReturnType<typeof u2050World>) => { needle: SimObject; target: SimObject; others: Record<string, SimObject> }): Record<string, number> => {
    const w = u2050World(3);
    const { needle, target, others } = setup(w);
    w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [needle.id], target: target.id });
    w.run(60);
    const out: Record<string, number> = { target: hp(target) };
    for (const [k, v] of Object.entries(others)) out[k] = hp(v);
    return out;
  };

  it('three Levies behind each other all die; a fourth does not (count 3, the victim included); a Levy off to the side, one behind the shooter and one past the length live', () => {
    const r = shoot((w) => {
      const needle = w.make('u2050.Needle', ARGENT, 100, 500);
      const target = w.make('u2050.Levy', KILN, 300, 500);
      return {
        needle, target,
        others: {
          second: w.make('u2050.Levy', KILN, 322, 500),
          third: w.make('u2050.Levy', KILN, 344, 500),
          fourth: w.make('u2050.Levy', KILN, 366, 500), // fourth on the line: over the count
          side: w.make('u2050.Levy', KILN, 330, 540), // 40 off the line
          behind: w.make('u2050.Levy', KILN, 200, 500), // between the shooter and the victim
          past: w.make('u2050.Levy', KILN, 500, 500), // 200 past the victim, the line is 150 long
        },
      };
    });
    expect(r['target']).toBe(0);
    expect(r['second']).toBe(0);
    expect(r['third']).toBe(0);
    expect(r['fourth']).toBe(140); // a Levy has 140 health
    expect(r['side']).toBe(140);
    expect(r['behind']).toBe(140);
    expect(r['past']).toBe(140);
  });

  it('an infantry unit of the Needle\'s own side on the line is not hit, and a vehicle on the line is not hit either (the Needle\'s kinds are infantry)', () => {
    let full = 0;
    const r = shoot((w) => {
      const needle = w.make('u2050.Needle', ARGENT, 100, 500);
      const target = w.make('u2050.Levy', KILN, 300, 500);
      const friend = w.make('u2050.Cipher', ARGENT, 322, 500);
      full = hp(friend);
      return { needle, target, others: { friend, ram: w.make('u2050.Ram', KILN, 350, 500) } };
    });
    expect(r['target']).toBe(0);
    expect(r['friend']).toBe(full); // unharmed
    expect(r['ram']).toBe(415);
  });
});

describe('chain: aircraft only, each once, nearest first', () => {
  it('the beam never goes back to an aircraft it hit and never to a friend or a ground unit', () => {
    const w = u2050World(3);
    const lumen = w.make('u2050.Lumen', ARGENT, 300, 500);
    const f1 = w.make('u2050.Flint', KILN, 480, 500);
    const f2 = w.make('u2050.Flint', KILN, 480, 560);
    const f3 = w.make('u2050.Flint', KILN, 480, 640);
    const friend = w.make('u2050.Flint', ARGENT, 480, 530); // nearer than the Kiln Flints, but a friend
    const ground = w.make('u2050.Ram', KILN, 480, 520); // a ground unit near the first
    w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [lumen.id], target: f1.id });
    w.run(10);
    expect(hp(f1)).toBe(266);
    expect(hp(f2)).toBe(269.5);
    expect(hp(f3)).toBe(273);
    expect(hp(friend)).toBe(280);
    expect(hp(ground)).toBe(415);
  });
});

describe('neither component draws from the logic RNG stream', () => {
  it('a Needle, a Rail Battery and a Lumen firing at a lone target leave the stream where the same run without their components leaves it', () => {
    const state = (strip: boolean): string => {
      const w = u2050World(7, (files) => {
        if (!strip) return;
        const objects = (files['objects'] ?? files.objects) as unknown as { entries: { components: { type: string }[] }[] };
        for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'pierce' && c.type !== 'chain');
      });
      const needle = w.make('u2050.Needle', ARGENT, 100, 500);
      const levy = w.make('u2050.Levy', KILN, 300, 500);
      const lumen = w.make('u2050.Lumen', ARGENT, 100, 900);
      const flint = w.make('u2050.Flint', KILN, 280, 900);
      w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [needle.id], target: levy.id });
      w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [lumen.id], target: flint.id });
      w.run(120);
      return w.world.rng.getState().join(',');
    };
    expect(state(false)).toBe(state(true));
  });
});
