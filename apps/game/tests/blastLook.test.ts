// E10 proof (docs/plans/environment-look.md): the big-blast look is behind `?game=2050&blasts=big`, adds systems and replaces three effects without touching its input.
import { describe, expect, it } from 'vitest';
import type { FxDocs } from '@threat-command/client/fx/index';
import { BLAST_SCORCH, applyBlastLook, blastLookOn } from '../src/render/fx/blastLook';

const sys = (id: string): never => ({ id, texture: 'textures/generic-puff.png' }) as never;
const docs = (): FxDocs => ({
  particles: { systems: [sys('gen.Old')] },
  fxLists: { lists: [{ id: 'gen.fx.CollapseInitial', nuggets: [] }, { id: 'gen.fx.Other', nuggets: [] }] },
  damage: null,
  objects: { objects: [{ object: '*', die: [{ fx: 'gen.fx.Die' }] }] },
} as unknown as FxDocs);

describe('blast look flag', () => {
  it('is on only for the 2050 game with blasts=big', () => {
    expect(blastLookOn('?game=2050&blasts=big')).toBe(true);
    expect(blastLookOn('?game=2050')).toBe(false);
    expect(blastLookOn('?game=zh&blasts=big')).toBe(false);
    expect(blastLookOn('?blasts=big')).toBe(false);
    expect(blastLookOn('')).toBe(false);
  });
});

describe('applyBlastLook', () => {
  it('adds the new systems and replaces the three effects, keeping the rest', () => {
    const out = applyBlastLook(docs());
    const ids = out.particles!.systems.map((p) => p.id);
    expect(ids).toContain('gen.Old');
    expect(ids).toContain('gen.BigH.Fire');
    expect(ids).toContain('gen.BigL.Flash');
    const lists = out.fxLists!.lists;
    expect(lists.find((l) => l.id === 'gen.fx.CollapseInitial')!.nuggets.length).toBeGreaterThan(3);
    expect(lists.map((l) => l.id)).toEqual(expect.arrayContaining(['gen.fx.Other', 'gen.fx.CollapseMiddle', 'gen.fx.CollapseFinal', 'gen.fx.Hit.Artillery', 'gen.fx.BigStrike']));
  });

  it('never changes its argument', () => {
    const d = docs();
    const before = JSON.stringify(d);
    applyBlastLook(d);
    expect(JSON.stringify(d)).toBe(before);
  });

  it('every nugget names a system that exists', () => {
    const out = applyBlastLook(docs());
    const have = new Set(out.particles!.systems.map((p) => p.id));
    for (const l of out.fxLists!.lists) {
      for (const n of l.nuggets) {
        const name = (n as { system?: string }).system;
        if (name !== undefined && name.startsWith('gen.Big')) expect(have.has(name), `${l.id} -> ${name}`).toBe(true);
      }
    }
  });

  it('leaves docs alone when particles are missing', () => {
    const d = { particles: null, fxLists: null, damage: null, objects: null } as unknown as FxDocs;
    expect(applyBlastLook(d)).toBe(d);
  });

  it('keeps scorch marks for 30 minutes', () => {
    expect(BLAST_SCORCH.holdSeconds).toBe(1800);
  });
});
