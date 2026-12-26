// Mission 2.2 Rail Ghosts (content/campaign/act2/rail-ghosts.json): the file validates with the spacing standard on its real map, its compiled hashes are pinned on each difficulty, and the fields the
// compiler leaves out (`after`, a shown area's `shown`) never reach the hash.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';
import { checkMissionFile, templateIds } from '../../../../tools/content/lib/missions';

const repo = new URL('../../../../', import.meta.url).pathname;
const file = `${repo}content/campaign/act2/rail-ghosts.json`;
const doc = (): MissionDoc => JSON.parse(readFileSync(file, 'utf8')) as MissionDoc;

describe('Rail Ghosts (2.2)', () => {
  it('validates against Ironvale Yards, the ruleset and its words, spacing S1 and S2 included', async () => {
    expect(await checkMissionFile(repo, file, templateIds(repo))).toEqual([]);
  });

  it('pins the compiled hash on each difficulty', () => {
    const d = doc();
    expect([compileMission(d, 'easy').hash, compileMission(d, 'normal').hash, compileMission(d, 'hard').hash]).toEqual([1440308794, 1219040115, 647464966]);
  });

  it('is act 2\'s mission 2.2, after Dark Harbour, a Ghost Cell Fray with no base, and the two signal towers\' rings are shown at the Hark\'s detection range', () => {
    const d = doc();
    expect([d.id, d.number, d.act, d.after]).toEqual(['rail-ghosts', '2.2', 2, ['five-fingers']]);
    expect(d.players[0]).toMatchObject({ slot: 1, kind: 'human', faction: 'fray', general: 'ghost-cell', base: 'none' });
    const shown = d.areas.filter((a) => (a as { shown?: boolean }).shown === true).map((a) => [a.id, a.circle[2]]);
    expect(shown).toEqual([['eTower', 500], ['wTower', 500]]);
  });

  it('`after` and `shown` are not compiled: removing them moves no hash', () => {
    const d = doc();
    const hashes = (x: MissionDoc): number[] => (['easy', 'normal', 'hard'] as const).map((l) => compileMission(x, l).hash);
    const before = hashes(d);
    const plain = JSON.parse(JSON.stringify(d)) as MissionDoc & { after?: string[] };
    delete plain.after;
    for (const a of plain.areas as { shown?: boolean }[]) delete a.shown;
    expect(hashes(plain)).toEqual(before);
  });
});
