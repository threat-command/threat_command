// Mission 3.3 "The Line" (content/campaign/act3/the-line.json, written by tools/mission/act3/theLine.ts): its compiled hash on each difficulty, pinned, and the shape the headless test and the probe rely on.
// The map, spacing and words checks run in `npm run mission -- validate` and `npm run content -- check`, which read the core map and the words this file cannot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act3/the-line.json', import.meta.url), 'utf8')) as MissionDoc;

describe('the-line (mission 3.3)', () => {
  it('pins its compiled hash on each difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy').hash).toBe(218970370);
    expect(compileMission(d, 'normal').hash).toBe(3778923697);
    expect(compileMission(d, 'hard').hash).toBe(519413331);
  });

  it('is Act 3, after Redcut, on Ashgrove, with no base and the Forge Crawler as the only unit of its team', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'the-line', number: '3.3', act: 3, after: ['redcut'], map: { core: 'ashgrove' } });
    expect(d.players.find((p) => p.kind === 'human')).toMatchObject({ slot: 1, faction: 'kiln', general: 'host', start: 2, base: 'none' });
    const crawler = (d.units ?? []).find((u) => u.team === 'crawler');
    expect(crawler?.units).toEqual([{ template: 'u2050.ForgeCrawler', count: 1 }]);
  });

  it('has six relays of a Reactor and a Sentinel, all `later`, each named by exactly one `placeObjects`, and the last relay of each branch ends the mission lost', () => {
    const d = doc();
    const later = (d.objects ?? []).filter((o) => (o as { later?: boolean }).later === true);
    expect(later).toHaveLength(12);
    const teams = [...new Set(later.map((o) => o.team))];
    expect(teams).toEqual(['relay1', 'relay2', 'relay3a', 'relay4a', 'relay3b', 'relay4b']);
    for (const t of teams) expect(later.filter((o) => o.team === t).map((o) => o.template)).toEqual(['u2050.Reactor', 'u2050.Sentinel']);
    const placed = d.triggers.flatMap((t) => t.do.filter((a) => a.type === 'placeObjects').map((a) => (a as { team: string }).team));
    expect(placed).toEqual(teams);
    for (const last of ['relay4a', 'relay4b']) {
      const tr = d.triggers.find((t) => t.do.some((a) => a.type === 'placeObjects' && a.team === last));
      expect(tr?.do).toContainEqual({ type: 'end', result: 'lose' });
    }
  });

  it('puts a relay up only when its builder lives: a branch relay needs its own Assembler, a shared one either', () => {
    const d = doc();
    const when = (id: string) => d.triggers.find((t) => t.id === id)?.when;
    expect(when('relay3a')).toContainEqual({ type: 'not', of: { type: 'teamDestroyed', team: 'asmA' } });
    expect(when('relay3b')).toContainEqual({ type: 'not', of: { type: 'teamDestroyed', team: 'asmB' } });
    expect(when('relay1')).toContainEqual({ type: 'any', of: [{ type: 'not', of: { type: 'teamDestroyed', team: 'asmA' } }, { type: 'not', of: { type: 'teamDestroyed', team: 'asmB' } }] });
  });

  it('wins when both Assemblers are gone and loses when the Crawler is', () => {
    const d = doc();
    const won = d.triggers.find((t) => t.do.some((a) => a.type === 'end' && a.result === 'win'));
    expect(won?.when).toEqual([{ type: 'teamDestroyed', team: 'asmA' }, { type: 'teamDestroyed', team: 'asmB' }]);
    const lost = d.triggers.find((t) => t.id === 'lostCrawler');
    expect(lost?.when).toEqual([{ type: 'teamDestroyed', team: 'crawler' }]);
  });
});
