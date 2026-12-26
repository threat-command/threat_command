// The generalised aura (FI-6a-3, docs/components/aura.md): a node of a condition may work on the enemy side (`side`), on objects of listed kinds (`affectKinds`), and join through no anchor
// (the Hush, the Sensor stake). One sweep per condition across all players. Real 2050 rules, flat map. The Hush at (800,500), jam radius 200, `jammed` on enemy structures that shoot.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { compileContent, rulesetFromFiles } from '../../src';
import { bodyOf, weaponsOf } from '../../src/combat/slots';
import { partsU2050 } from '../../src/parts/u2050';
import { glaRuleset } from '../fixtures/glaEngine';
import { loadU2050Files } from '../fixtures/u2050';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;

describe('the gate: a Zero Hour ruleset registers none of the 2050 factories this task added', () => {
  it('the 2050 content registers aura and ai.flyingHarvester; a Zero Hour-shaped ruleset registers neither (so no Zero Hour hash moves)', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(rulesetFromFiles(loadU2050Files())))).toEqual(expect.arrayContaining(['aura', 'ai.flyingHarvester']));
    expect(types(compileContent(glaRuleset()))).toEqual([]);
  });
});

const has = (o: SimObject, cond: string): boolean => (weaponsOf(o)?.bonusConditions() ?? []).includes(cond);

describe('the Hush: enemy defences within 200 are jammed, and nothing else is', () => {
  it('an enemy Blockhouse 150 away is jammed; the Hush\'s own Blockhouse, an enemy Sabre and an enemy Blockhouse 300 away are not', () => {
    const w = u2050World(1);
    w.make('u2050.Hush', ARGENT, 800, 500);
    const enemyNear = w.make('u2050.Blockhouse', KILN, 800, 650);
    const enemyFar = w.make('u2050.Blockhouse', KILN, 800, 800);
    const own = w.make('u2050.Blockhouse', ARGENT, 900, 500);
    const sabre = w.make('u2050.Sabre', KILN, 700, 500);
    w.run(2);
    expect(has(enemyNear, 'jammed')).toBe(true);
    expect(has(enemyFar, 'jammed')).toBe(false);
    expect(has(own, 'jammed')).toBe(false);
    expect(has(sabre, 'jammed')).toBe(false); // a vehicle: affectKinds lists structure and canAttack
  });

  it('the flag follows the Hush: it clears once the Hush dies, in the same tick', () => {
    const w = u2050World(1);
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    const bh = w.make('u2050.Blockhouse', KILN, 800, 650);
    w.run(2);
    expect(has(bh, 'jammed')).toBe(true);
    bodyOf(hush)!.kill(null);
    w.run(1);
    expect(has(bh, 'jammed')).toBe(false);
  });

  it('two sides\' Hushes do not clear each other\'s flag: each jams the other\'s defence (one sweep for the condition)', () => {
    const w = u2050World(1);
    w.make('u2050.Hush', ARGENT, 800, 500);
    w.make('u2050.Hush', KILN, 1600, 500);
    const kilnBh = w.make('u2050.Blockhouse', KILN, 800, 650); // beside the Argent Hush
    const argentBh = w.make('u2050.Blockhouse', ARGENT, 1600, 650); // beside the Kiln Hush
    w.run(12);
    expect(has(kilnBh, 'jammed')).toBe(true);
    expect(has(argentBh, 'jammed')).toBe(true);
  });

  it('the Mesh is untouched by the jam: a Longbow beside a Hub is Mesh and not jammed, the Hush adds no Mesh to an enemy', () => {
    const w = u2050World(1);
    w.make('u2050.CommandHub', ARGENT, 600, 500);
    w.make('u2050.Hush', KILN, 600, 640);
    const longbow = w.make('u2050.Longbow', ARGENT, 600, 620);
    w.run(2);
    expect(has(longbow, 'mesh')).toBe(true);
    expect(has(longbow, 'jammed')).toBe(false); // a vehicle, not a structure
  });
});

describe('the Sensor stake: a node with no anchor, own side, radius 150', () => {
  it('the helper object gives a Longbow within 150 the Mesh condition with no Hub on the map, and not one beyond it', () => {
    const w = u2050World(1);
    const stake = w.make('u2050.SensorStakeStake', ARGENT, 600, 500);
    const near = w.make('u2050.Longbow', ARGENT, 600, 620);
    const far = w.make('u2050.Longbow', ARGENT, 600, 700);
    const enemy = w.make('u2050.Longbow', KILN, 600, 560);
    w.run(2);
    expect(stake.template.id).toBe('u2050.SensorStakeStake');
    expect(has(near, 'mesh')).toBe(true);
    expect(has(far, 'mesh')).toBe(false);
    expect(has(enemy, 'mesh')).toBe(false); // the stake is its owner's node
  });

  it('it lapses after 20 seconds and the condition goes with it', () => {
    const w = u2050World(1);
    w.make('u2050.SensorStakeStake', ARGENT, 600, 500);
    const near = w.make('u2050.Longbow', ARGENT, 600, 620);
    w.run(500);
    expect(has(near, 'mesh')).toBe(true);
    w.run(200);
    expect(has(near, 'mesh')).toBe(false);
  });
});

describe('the sweep draws nothing from the logic RNG stream', () => {
  it('a Hush and a stake with nothing in reach leave the stream where the same run without them leaves it', () => {
    const state = (extra: boolean): string => {
      const w = u2050World(7);
      w.make('u2050.Longbow', ARGENT, 300, 300);
      w.make('u2050.Depot', KILN, 1500, 1500);
      if (extra) {
        w.make('u2050.Hush', ARGENT, 2500, 2500); // no enemy structure within 200
        w.make('u2050.SensorStakeStake', KILN, 2500, 100); // no Kiln weapon unit within 150
      }
      w.run(120);
      return w.world.rng.getState().join(',');
    };
    expect(state(true)).toBe(state(false));
  });
});
