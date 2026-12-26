// Mission 2.4 "Turbine Hall" (content/campaign/act2/turbine-hall.json): its compiled hash on each difficulty, pinned, and the shape the headless test and the probe rely on.
// The map and words checks run in `npm run mission -- validate` and `npm run content -- check`, which read the core map and the words this file cannot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act2/turbine-hall.json', import.meta.url), 'utf8')) as MissionDoc;

describe('turbine-hall (mission 2.4)', () => {
  it('pins its compiled hash on each difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy').hash).toBe(268462337);
    expect(compileMission(d, 'normal').hash).toBe(3817967769);
    expect(compileMission(d, 'hard').hash).toBe(3009026214);
  });

  it('is Act 2, after Dark Harbour, on Coldwater, with six neutral halls under one team', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'turbine-hall', number: '2.4', act: 2, after: ['five-fingers'], map: { core: 'coldwater' } });
    const halls = (d.objects ?? []).filter((o) => o.team === 'halls');
    expect(halls).toHaveLength(6);
    expect(halls.every((o) => o.owner === 0 && o.template === 'u2050.obj.SolarTower')).toBe(true);
  });

  it('wins on three halls held for 180 seconds, under the shown timer "hold"', () => {
    const d = doc();
    const won = d.triggers.find((t) => t.do.some((a) => a.type === 'end' && a.result === 'win'));
    expect(won?.when).toEqual([{ type: 'owns', player: 1, team: 'halls', count: 3, forSeconds: 180, timer: 'hold' }]);
    expect(d.timers).toContainEqual({ id: 'hold', shown: true });
  });
});
