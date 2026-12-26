// Mission 2.3 "Burned Out": the committed file's compiled hashes on each difficulty, pinned, so a change to the mission or to the canonical form is noticed (docs/plans/campaign-act2.md section 5).
// Re-pin only in a commit that changes content/campaign/act2/burned-out.json on purpose, and re-record burned-out-probe.json beside it.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../content/campaign/act2/burned-out.json', import.meta.url)), 'utf8')) as MissionDoc;

describe('Burned Out compiled', () => {
  it('pins the compiled hash on each difficulty', () => {
    expect(compileMission(doc, 'easy').hash).toBe(1342494887);
    expect(compileMission(doc, 'normal').hash).toBe(1554591513);
    expect(compileMission(doc, 'hard').hash).toBe(2966010315);
    expect(compileMission(doc).hash).toBe(compileMission(doc, 'easy').hash); // Easy is the default
  });

  it('is mission 2.3 of Act 2 on Hollow Pines and opens after Dark Harbour, which the compile leaves out', () => {
    expect(doc).toMatchObject({ id: 'burned-out', number: '2.3', act: 2, map: { core: 'hollow-pines' }, after: ['five-fingers'] });
    expect(compileMission(doc)).not.toHaveProperty('after');
  });

  it('scales the noose and the sweep with the difficulty', () => {
    // the compile keeps a trigger's scaled seconds as the file has them; the director picks the difficulty's
    const seconds = (d: 'easy' | 'normal' | 'hard') => (compileMission(doc, d).triggers.find((t) => t.id === 'open')!.do.find((a) => a.type === 'startTimer') as { seconds: unknown }).seconds;
    for (const d of ['easy', 'normal', 'hard'] as const) expect(seconds(d)).toEqual({ easy: 960, normal: 900, hard: 840 });
    const mantis = (d: 'easy' | 'normal' | 'hard') => compileMission(doc, d).teams.find((t) => t.id === 'sweep')!.units[0]!.count;
    expect([mantis('easy'), mantis('normal'), mantis('hard')]).toEqual([3, 4, 6]);
  });
});
