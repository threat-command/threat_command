// A structure under construction shows no damage look (EA ActiveBody.cpp:1235-1245): the sim keeps the damaged / reallyDamaged bits, the client's poses drop them, so no
// damaged model and no fire or smoke particle systems show on a half-built structure.
import { describe, expect, it } from 'vitest';
import { conditionBit } from '@threat-command/packs/sim';
import { createSnapshotDecoder, createSnapshotEncoder, setCondition } from '@threat-command/sim';
import { glaWorld } from '../../../packages/sim/tests/fixtures/glaWorld';
import { posesOf } from '../src/sim/snapshotStore';

const has = (w: Uint32Array, name: string): boolean => (((w[conditionBit(name) >> 5] ?? 0) >>> (conditionBit(name) & 31)) & 1) === 1;

function poseOf(percent: number | null, extra: string[] = []) {
  const g = glaWorld();
  const o = percent === null ? g.spawn('fx.Tank', 1, 100, 100) : g.world.create('fx.Tank', 1, { x: 100, y: 100, z: 0 }, 0, { underConstruction: true });
  if (percent !== null) o.constructionPercent = percent;
  g.step(1);
  setCondition(o.conditions, 'reallyDamaged');
  for (const n of extra) setCondition(o.conditions, n);
  return posesOf(createSnapshotDecoder().decode(createSnapshotEncoder().encode(g.world, 1))).get(o.id)!;
}

describe('damage look of a structure under construction', () => {
  it('a half-built structure at low health carries neither damage bit', () => {
    const p = poseOf(40, ['damaged']);
    expect(p.construction).toBe(40);
    expect(has(p.conditions, 'reallyDamaged')).toBe(false);
    expect(has(p.conditions, 'damaged')).toBe(false);
  });
  it('a finished object keeps them', () => {
    const p = poseOf(null, ['damaged']);
    expect(has(p.conditions, 'reallyDamaged')).toBe(true);
    expect(has(p.conditions, 'damaged')).toBe(true);
  });
  it('a sold structure (construction counting down) keeps them', () => {
    const p = poseOf(40, ['sold']);
    expect(has(p.conditions, 'reallyDamaged')).toBe(true);
  });
});
