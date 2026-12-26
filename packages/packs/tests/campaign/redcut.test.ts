// Mission 3.1 "Redcut" (content/campaign/act3/redcut.json): its compiled hash on each difficulty, pinned, and the shape the headless test and the probe rely on.
// The map, spacing and words checks run in `npm run mission -- validate` and `npm run content -- check`, which read the core map and the words this file cannot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act3/redcut.json', import.meta.url), 'utf8')) as MissionDoc;

describe('redcut (mission 3.1)', () => {
  it('pins its compiled hash on each difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy').hash).toBe(3783310204);
    expect(compileMission(d, 'normal').hash).toBe(3209815911);
    expect(compileMission(d, 'hard').hash).toBe(1216873628);
  });

  it('is Act 3, after Contagion, on Redcut, with four neutral crusher heads under one team', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'redcut', number: '3.1', act: 3, after: ['contagion'], map: { core: 'redcut' } });
    const heads = (d.objects ?? []).filter((o) => o.team === 'works');
    expect(heads).toHaveLength(4);
    expect(heads.every((o) => o.owner === 0 && o.template === 'u2050.obj.SolarTower')).toBe(true);
    expect((d.objects ?? []).some((o) => (o as { later?: boolean }).later === true)).toBe(false);
  });

  it('wins on all four heads held with the garrison (12 objects in the ring, the four heads among them) for one unbroken 120 seconds, on the shown timer "hold"', () => {
    const d = doc();
    const won = d.triggers.find((t) => t.do.some((a) => a.type === 'end' && a.result === 'win'));
    expect(won?.when).toEqual([{
      type: 'all', forSeconds: 120, timer: 'hold',
      of: [{ type: 'owns', player: 1, team: 'works', count: 4, brokenSay: 'holdBrokenHead' }, { type: 'areaHas', area: 'worksRing', player: 1, count: 12, brokenSay: 'holdBrokenRing' }],
    }]);
    expect(d.timers).toContainEqual({ id: 'hold', shown: true });
  });

  it('tells the player the soldiers the ring needs: the 12 the trigger counts, less the four heads that stand in it', () => {
    const words = readFileSync(new URL('../../../../content/campaign/words/redcut.md', import.meta.url), 'utf8');
    const card = (key: string): string => words.split('\n## ').find((s) => s.startsWith(`${key}\n`)) ?? '';
    const won = doc().triggers.find((t) => t.id === 'won')!.when[0] as { of: { type: string; count?: number }[] };
    const [heads, ring] = [won.of.find((c) => c.type === 'owns')!.count!, won.of.find((c) => c.type === 'areaHas')!.count!];
    expect(ring - heads).toBe(8);
    for (const key of ['redcut.objective.hold', 'redcut.timer.hold']) {
      expect(card(key)).toContain('eight soldiers');
      expect(card(key)).not.toContain('twelve');
    }
  });

  it('moves no camera after the opening', () => {
    expect(doc().triggers.flatMap((t) => t.do).filter((a) => a.type === 'camera')).toEqual([]);
  });

  it('wakes the pit on the first claim, or at 11:30 (Hard 8:30) with 30 s of warning, and the frames come out of the pit gate', () => {
    const d = doc();
    const byId = (id: string) => d.triggers.find((t) => t.id === id);
    expect(byId('warnClaim')?.when[0]).toEqual({ type: 'owns', player: 1, team: 'works', count: 1 });
    expect(byId('warnLate')?.when[0]).toEqual({ type: 'time', atLeast: 690 });
    expect(byId('warnLate')?.difficulty).toEqual(['easy', 'normal']);
    expect(byId('warnLateHard')?.when[0]).toEqual({ type: 'time', atLeast: 510 });
    expect(byId('warnLateHard')?.difficulty).toEqual(['hard']);
    expect(byId('wakes')?.do).toContainEqual({ type: 'spawnTeam', team: 'frames', at: 'pitGate' });
  });
});
