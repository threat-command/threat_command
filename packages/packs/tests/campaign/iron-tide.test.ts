// Mission 3.2 "Iron Tide" (content/campaign/act3/iron-tide.json): its compiled hash on each difficulty, pinned, and the shape the headless test and the probe rely on.
// The map, spacing and words checks run in `npm run mission -- validate` and `npm run content -- check`, which read the core map and the words this file cannot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act3/iron-tide.json', import.meta.url), 'utf8')) as MissionDoc;

describe('iron-tide (mission 3.2)', () => {
  it('pins its compiled hash on each difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy').hash).toBe(1210957446);
    expect(compileMission(d, 'normal').hash).toBe(2439508920);
    expect(compileMission(d, 'hard').hash).toBe(3220823381);
  });

  it('is Act 3, after Redcut, on Ironvale, with Kiln at start 1 and Argent at start 4', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'iron-tide', number: '3.2', act: 3, after: ['redcut'], map: { core: 'ironvale' } });
    expect(d.players.find((p) => p.slot === 1)).toMatchObject({ kind: 'human', faction: 'kiln', start: 1 });
    expect(d.players.find((p) => p.slot === 2)).toMatchObject({ kind: 'ai', faction: 'argent', start: 4 });
  });

  it('places the relay and the four Sentinels mid-mission, each team placed by exactly one trigger, and the four guard teams at the start', () => {
    const d = doc();
    const later = (d.objects ?? []).filter((o) => (o as { later?: boolean }).later === true);
    expect(later.map((o) => `${o.team}:${o.template}`).sort()).toEqual(['relay:u2050.Reactor', 'sentC23:u2050.Sentinel', 'sentC34:u2050.Sentinel', 'sentC45:u2050.Sentinel', 'sentC56:u2050.Sentinel'].sort());
    const placed = d.triggers.flatMap((t) => t.do.filter((a) => a.type === 'placeObjects').map((a) => (a as { team: string }).team));
    expect(placed.sort()).toEqual(['relay', 'sentC23', 'sentC34', 'sentC45', 'sentC56']);
    expect(d.units?.map((u) => u.team).filter((t) => t.startsWith('guard')).sort()).toEqual(['guardC23', 'guardC34', 'guardC45', 'guardC56']);
  });

  it('wins on three of the four crossings broken, with the primary objective "break" completed by the win', () => {
    const d = doc();
    const won = d.triggers.find((t) => t.do.some((a) => a.type === 'end' && a.result === 'win'));
    expect(won?.when).toEqual([{ type: 'atLeast', count: 3, of: ['cross23', 'cross56', 'cross34', 'cross45'].map((id) => ({ type: 'objective', id, is: 'complete' })) }]);
    expect(d.objectives.find((o) => o.id === 'break')).toMatchObject({ kind: 'primary' });
    expect(d.objectives.filter((o) => o.kind === 'primary')).toHaveLength(1);
  });

  it('restarts the window on every break (Easy 7:00), and arms the relay on a fixed 2:00 timer that no break touches', () => {
    const d = doc();
    for (const id of ['breakC23', 'breakC56', 'breakC34', 'breakC45']) {
      const t = d.triggers.find((x) => x.id === id);
      expect(t?.do).toContainEqual({ type: 'startTimer', timer: 'window', seconds: { easy: 420, normal: 360, hard: 330 } });
      expect(t?.do.some((a) => a.type === 'startTimer' && a.timer === 'arm')).toBe(false);
    }
    expect(d.timers).toContainEqual({ id: 'window', shown: true });
    expect(d.triggers.find((t) => t.id === 'open')?.do).toContainEqual({ type: 'startTimer', timer: 'arm', seconds: 120 });
    expect(d.triggers.find((t) => t.id === 'relay')?.when).toEqual([{ type: 'timerDone', timer: 'arm' }]);
    for (const id of ['armC23', 'armC56', 'armC34', 'armC45']) expect(d.triggers.find((t) => t.id === id)?.when[0]).toEqual({ type: 'timerDone', timer: 'arm' });
  });
});
