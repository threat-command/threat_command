// Mission 3.4 "Firebreak" (content/campaign/act3/firebreak.json): its compiled hash on each difficulty, pinned, and the shape the headless test and the probe rely on.
// The map, spacing and words checks run in `npm run mission -- validate` and `npm run content -- check`, which read the core map and the words this file cannot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act3/firebreak.json', import.meta.url), 'utf8')) as MissionDoc;
type Placed = { team: string; owner: number; template: string; at: [number, number]; later?: boolean };

describe('firebreak (mission 3.4)', () => {
  it('pins its compiled hash on each difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy').hash).toBe(1987326958);
    expect(compileMission(d, 'normal').hash).toBe(170680393);
    expect(compileMission(d, 'hard').hash).toBe(3636848292);
  });

  it('names the Brand\'s Thermal Purge by its button label wherever it warns of heat: the brief and the objective card', () => {
    const read = (path: string): string => readFileSync(new URL(`../../../../content/${path}`, import.meta.url), 'utf8');
    const label = (JSON.parse(read('packs/u2050-rules/ui/strings/en.json')) as { strings: { value: string }[] }).strings.find((e) => e.value === 'Thermal Purge')!.value;
    const cards = new Map(read('campaign/words/firebreak.md').split(/^## /m).slice(1).map((c) => [c.slice(0, c.indexOf('\n')), c] as const));
    for (const key of ['firebreak.brief', 'firebreak.objective.burn']) {
      expect(cards.get(key), key).toMatch(/heat/);
      expect(cards.get(key), key).toContain(label);
    }
  });

  it('is Act 3, after Redcut, on Brightmesa, as Firestorm: six neutral blocks, each a start object and one later copy at the same point', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'firebreak', number: '3.4', act: 3, after: ['redcut'], map: { core: 'brightmesa' } });
    expect(d.players[0]).toMatchObject({ slot: 1, faction: 'kiln', general: 'firestorm', start: 1 });
    const objs = (d.objects ?? []) as Placed[];
    expect(objs).toHaveLength(12);
    for (let n = 1; n <= 6; n++) {
      const mine = objs.filter((o) => o.team === `block${n}`);
      expect(mine).toHaveLength(2);
      expect(mine.every((o) => o.owner === 0 && o.template === 'u2050.garrison.CivWarehouse')).toBe(true);
      expect(mine.map((o) => o.later === true)).toEqual([false, true]);
      expect(mine[1]!.at).toEqual(mine[0]!.at);
    }
  });

  it('runs a shown "online" clock of 16:00 Easy, 15:00 Normal, 14:00 Hard, which is the mission\'s loss, and wins on four blocks down at once', () => {
    const d = doc();
    for (const [diff, secs] of [['easy', 960], ['normal', 900], ['hard', 840]] as const) {
      const c = compileMission(d, diff);
      const start = c.triggers.find((t) => t.do.some((a) => a.type === 'startTimer' && a.timer === 'online'))!;
      expect(start.do).toContainEqual({ type: 'startTimer', timer: 'online', seconds: secs });
    }
    expect(d.timers).toContainEqual({ id: 'online', shown: true });
    const lose = d.triggers.find((t) => t.id === 'farmOnline')!;
    expect(lose.when).toEqual([{ type: 'timerDone', timer: 'online' }]);
    const won = d.triggers.find((t) => t.id === 'won')!;
    expect(won.when).toHaveLength(1);
    expect(won.when[0]).toMatchObject({ type: 'atLeast', count: 4 });
    expect((won.when[0] as unknown as { of: unknown[] }).of).toEqual([1, 2, 3, 4, 5, 6].map((n) => ({ type: 'teamDestroyed', team: `block${n}` })));
  });

  it('sends a crew to a burned block from 7:00 and rebuilds it after 30 s on the ruin, once per block', () => {
    const d = doc();
    for (let n = 1; n <= 6; n++) {
      const crew = d.triggers.find((t) => t.id === `crew${n}`)!;
      expect(crew.when).toEqual([{ type: 'time', atLeast: 420 }, { type: 'teamDestroyed', team: `block${n}` }]);
      expect(crew.do).toContainEqual({ type: 'spawnTeam', team: `crew${n}`, at: 'yard' });
      const rebuild = d.triggers.find((t) => t.id === `rebuild${n}`)!;
      expect(rebuild.when).toEqual([{ type: 'areaHas', area: `ruin${n}`, team: `crew${n}`, count: 1, forSeconds: 30, timer: `rebuild${n}` }]);
      expect(rebuild.do).toContainEqual({ type: 'placeObjects', team: `block${n}` });
      expect(d.timers).toContainEqual({ id: `rebuild${n}`, shown: true });
    }
  });
});
