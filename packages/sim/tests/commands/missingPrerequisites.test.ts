// `missingPrerequisites`: what the bar names when a build or train button is refused for `prerequisites` / `needsUpgrade`. The same rules as `prerequisitesMet` (an object counts
// only when completed), listed in the template's order; the UI query puts them on the button (`missing`, with the rank of a promotion science).
import { describe, expect, it } from 'vitest';
import type { ScienceDef, TemplateDef } from '../../src';
import { commandButtons } from '../../src';
import { missingPrerequisites, prerequisitesMet } from '../../src/commands/availability';
import { aWorld } from '../fixtures/baseA';

const UP = 'fx.UpgradeSupplyLines';
const gated = (a: ReturnType<typeof aWorld>, extra: TemplateDef['prerequisites'] = []): TemplateDef => {
  const base = a.world.content.template('fx.Gated')!; // fx.SCIENCE_Rank2 then an object group of fx.PowerPlant
  return { ...base, prerequisites: [...base.prerequisites, ...extra] };
};

describe('missingPrerequisites', () => {
  it('lists every unmet entry in the template order when nothing is met', () => {
    const a = aWorld({ money: 5000 });
    expect(missingPrerequisites(a.world, 1, gated(a, [{ upgrade: UP }]))).toEqual([
      { kind: 'science', id: 'fx.SCIENCE_Rank2' }, { kind: 'objects', ids: ['fx.PowerPlant'] }, { kind: 'upgrade', id: UP },
    ]);
  });

  it('names only the science once the building stands, and only the building once the science is owned', () => {
    const a = aWorld({ money: 5000 });
    a.world.create('fx.PowerPlant', 1, { x: 700, y: 700, z: 0 }, 0);
    expect(missingPrerequisites(a.world, 1, gated(a))).toEqual([{ kind: 'science', id: 'fx.SCIENCE_Rank2' }]);
    const b = aWorld({ money: 5000 });
    b.world.players[1]!.sciences.add('fx.SCIENCE_Rank2');
    expect(missingPrerequisites(b.world, 1, gated(b))).toEqual([{ kind: 'objects', ids: ['fx.PowerPlant'] }]);
  });

  it('counts a building still under construction as missing, as prerequisitesMet does', () => {
    const a = aWorld({ money: 5000 });
    a.world.players[1]!.sciences.add('fx.SCIENCE_Rank2');
    const site = a.world.create('fx.PowerPlant', 1, { x: 700, y: 700, z: 0 }, 0, { underConstruction: true });
    site.constructionPercent = 60;
    expect(prerequisitesMet(a.world, 1, gated(a))).toBe(false);
    expect(missingPrerequisites(a.world, 1, gated(a))).toEqual([{ kind: 'objects', ids: ['fx.PowerPlant'] }]);
  });

  it('is empty exactly when every prerequisite is met, and for a template without any', () => {
    const a = aWorld({ money: 5000 });
    a.world.players[1]!.sciences.add('fx.SCIENCE_Rank2');
    a.world.create('fx.PowerPlant', 1, { x: 700, y: 700, z: 0 }, 0);
    expect(missingPrerequisites(a.world, 1, gated(a))).toEqual([]);
    expect(prerequisitesMet(a.world, 1, gated(a))).toBe(true);
    expect(missingPrerequisites(a.world, 1, a.world.content.template('fx.Plain')!)).toEqual([]);
    expect(missingPrerequisites(a.world, 2, gated(a))).toHaveLength(2); // the other player owns neither
  });
});

describe('the button view carries the missing prerequisites', () => {
  const view = (a: ReturnType<typeof aWorld>) => {
    const f = a.world.create('fx.TestFactory', 1, { x: 300, y: 300, z: 0 }, 0);
    return commandButtons(a.world, 1, [f.id]).find((b) => b.command === 'fx.CmdGated')!;
  };

  it('lists the promotion with its rank and the building for a refused train button (the Vigil case)', () => {
    const a = aWorld({ money: 5000 });
    // the promotion science behind the Rank 1 promotion, as u2050.Science_Vigil sits behind Science_Rank1
    (a.world.content.sciences as Map<string, ScienceDef>).set('fx.SCIENCE_Rank2', { id: 'fx.SCIENCE_Rank2', prerequisites: ['fx.SCIENCE_Rank1'], purchaseCost: 1, grantable: true });
    const b = view(a);
    expect(b.reason).toBe('prerequisites');
    expect(b.missing).toEqual([{ kind: 'science', id: 'fx.SCIENCE_Rank2', rank: 1 }, { kind: 'objects', ids: ['fx.PowerPlant'] }]);
    // with the building up only the promotion is left; with both there is no refusal and no list
    a.world.create('fx.PowerPlant', 1, { x: 700, y: 700, z: 0 }, 0);
    expect(view(a).missing).toEqual([{ kind: 'science', id: 'fx.SCIENCE_Rank2', rank: 1 }]);
    a.world.players[1]!.sciences.add('fx.SCIENCE_Rank2');
    const ok = view(a);
    expect(ok.missing).toBeUndefined();
    expect(ok.reason).toBeUndefined();
  });

  it('a science with no rank prerequisite carries none', () => {
    const a = aWorld({ money: 5000 });
    expect(view(a).missing?.[0]).toEqual({ kind: 'science', id: 'fx.SCIENCE_Rank2' });
  });
});
