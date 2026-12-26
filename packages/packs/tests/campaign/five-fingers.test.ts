// Mission 2.1 "Five Fingers" (content/campaign/act2/five-fingers.json): its compiled hash on each difficulty, pinned, and the shape the headless test and the probe rely on.
// The map and words checks run in `npm run mission -- validate` and `npm run content -- check`, which read the core map and the words this file cannot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act2/five-fingers.json', import.meta.url), 'utf8')) as MissionDoc;

describe('five-fingers (mission 2.1)', () => {
  it('pins its compiled hash on each difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy').hash).toBe(1275081197);
    expect(compileMission(d, 'normal').hash).toBe(1600643078);
    expect(compileMission(d, 'hard').hash).toBe(2407256013);
  });

  it('is Act 2\'s opener on Marrowdyke, with the theft switch for the Jack\'s Override and ChopShop denied', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'five-fingers', number: '2.1', act: 2, after: ['dark-harbour'], map: { core: 'marrowdyke' } });
    expect(d.setup.overrideTheft).toEqual({ power: 'u2050.Ability_JackJackOverride', kinds: ['vehicle'] });
    expect(compileMission(d).setup.overrideTheft).toEqual({ power: 'u2050.Ability_JackJackOverride', kinds: ['vehicle'] });
    expect(d.players.find((p) => p.slot === 1)).toMatchObject({ kind: 'human', faction: 'fray', start: 3, deny: ['u2050.ChopShop'] });
  });

  it('holds five motor pools; three owned at once complete `fingers`, and the Kiln base falling wins', () => {
    const d = doc();
    expect(d.teams.filter((t) => /^finger\d$/.test(t.id)).map((t) => t.id)).toEqual(['finger1', 'finger2', 'finger3', 'finger4', 'finger5']);
    const done = d.triggers.find((t) => t.id === 'fingersDone');
    expect(done?.when).toEqual([{ type: 'atLeast', count: 3, of: ['finger1', 'finger2', 'finger3', 'finger4', 'finger5'].map((team) => ({ type: 'owns', player: 1, team, count: 1 })) }]);
    const won = d.triggers.find((t) => t.do.some((a) => a.type === 'end' && a.result === 'win'));
    expect(won?.when).toEqual([{ type: 'playerDefeated', player: 2 }]);
  });

  it('a mission without the field compiles with no theft in its setup', () => {
    const d = doc();
    delete d.setup.overrideTheft;
    expect(Object.keys(compileMission(d).setup)).not.toContain('overrideTheft');
  });

  it('Normal (Kaiya, 2026-12-21): ten minutes of no rush and six Jacks, a lighter guard at the first two pools; Easy and Hard keep six minutes, four Jacks and their guards', () => {
    const d = doc();
    type D = 'easy' | 'normal' | 'hard';
    const jacks = (diff: D) => compileMission(d, diff).units.find((g) => g.team === 'jacks')?.units[0]?.count;
    const levies = (diff: D) => ['guard1', 'guard2', 'guard3'].map((id) => compileMission(d, diff).teams.find((t) => t.id === id)?.units[0]?.count);
    expect((['easy', 'normal', 'hard'] as D[]).map((x) => compileMission(d, x).setup.noRushMinutes)).toEqual([6, 10, 6]);
    expect((['easy', 'normal', 'hard'] as D[]).map(jacks)).toEqual([4, 6, 4]);
    expect([levies('easy'), levies('normal'), levies('hard')]).toEqual([[1, 1, 2], [1, 1, 3], [3, 3, 4]]);
  });

  it('Normal, against the buffed Kiln: twelve Barbs hold the camp, and the recovery column is Easy\'s size', () => {
    const d = doc();
    type D = 'easy' | 'normal' | 'hard';
    const of = (diff: D, list: 'units' | 'teams', id: string, template: string) => {
      const c = compileMission(d, diff);
      const units = list === 'units' ? c.units.find((g) => g.team === id)?.units : c.teams.find((t) => t.id === id)?.units;
      return units?.find((u) => u.template === template)?.count;
    };
    const all: D[] = ['easy', 'normal', 'hard'];
    expect(all.map((x) => of(x, 'units', 'crew', 'u2050.Barb'))).toEqual([0, 12, 0]);
    expect(all.map((x) => of(x, 'teams', 'recovery', 'u2050.Ram'))).toEqual([2, 2, 4]);
    expect(all.map((x) => of(x, 'teams', 'recovery', 'u2050.Levy'))).toEqual([4, 4, 8]);
  });
});
