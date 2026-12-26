// Mission 4.5 "Hold the Load" (content/campaign/act4/hold-the-load.json): its compiled hash on each difficulty, pinned, and the shape the headless test and the probe rely on.
// The map, spacing and words checks run in `npm run mission -- validate` and `npm run content -- check`, which read the core map and the words this file cannot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act4/hold-the-load.json', import.meta.url), 'utf8')) as MissionDoc;
type Placed = { team: string; owner: number; template: string; at: [number, number] };

describe('hold-the-load (mission 4.5)', () => {
  it('pins its compiled hash on each difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy').hash).toBe(4163940406);
    expect(compileMission(d, 'normal').hash).toBe(2611454730);
    expect(compileMission(d, 'hard').hash).toBe(744356745);
  });

  it('is Act 4, on Hollowmere, the player\'s pick of Null Directive general against one Argent AI and three team-2 script players, with six Reactor nodes of the player on six greens', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'hold-the-load', number: '4.5', act: 4, map: { core: 'hollowmere' }, setup: { superweapons: 'none' } });
    expect(d.players[0]).toMatchObject({ slot: 1, kind: 'human', faction: 'null-directive', general: 'pick', start: 1 });
    expect(d.players[1]).toMatchObject({ slot: 2, kind: 'ai', faction: 'argent', start: 4, team: 2 });
    expect(d.players.slice(2).map((p) => [p.slot, p.kind, p.faction, p.team])).toEqual([[3, 'script', 'kiln', 2], [4, 'script', 'fray', 2], [5, 'script', 'argent', 2]]);
    expect(d.setup.noRushMinutes).toEqual({ easy: 8, normal: 6, hard: 6 });
    const nodes = ((d.objects ?? []) as Placed[]).filter((o) => o.team === 'grid');
    expect(nodes).toHaveLength(6);
    expect(nodes.every((o) => o.owner === 1 && o.template === 'u2050.Reactor')).toBe(true);
  });

  it('wins on the bell timer (shown, 20:00 Easy, 21:00 Normal, 22:00 Hard) and loses when fewer than three nodes are the player\'s, or the player is defeated', () => {
    const d = doc();
    expect(d.timers).toContainEqual({ id: 'bell', shown: true });
    const start = d.triggers.find((t) => t.do.some((x) => x.type === 'startTimer' && x.timer === 'bell'))!;
    expect(start.do).toContainEqual({ type: 'startTimer', timer: 'bell', seconds: { easy: 1200, normal: 1260, hard: 1320 } });
    const won = d.triggers.find((t) => t.id === 'won')!;
    expect(won.when).toEqual([{ type: 'timerDone', timer: 'bell' }]);
    expect(won.do).toContainEqual({ type: 'end', result: 'win' });
    const lost = d.triggers.find((t) => t.id === 'lostNodes')!;
    expect(lost.when).toContainEqual({ type: 'not', of: { type: 'owns', player: 1, team: 'grid', count: 3 } });
    expect(lost.do).toContainEqual({ type: 'end', result: 'lose' });
    expect(d.triggers.find((t) => t.id === 'lost')!.when).toEqual([{ type: 'playerDefeated', player: 1 }]);
  });

  it('names every strike before it lands: four alternating Kiln and Fray strikes each warned 45 s ahead with its green marked on the radar, then one joint strike of all three sides warned 60 s ahead', () => {
    const d = doc();
    const strikes: [string, number, string][] = [['strike1', 3, 'sedge'], ['strike2', 4, 'cairn'], ['strike3', 3, 'pike'], ['strike4', 4, 'hob']];
    strikes.forEach(([team, owner, node], i) => {
      const n = i + 1;
      expect(d.teams!.find((t) => t.id === team)!.owner).toBe(owner);
      expect(d.areas.find((a) => a.id === node)).toMatchObject({ shown: true });
      const warn = d.triggers.find((t) => t.id === `warn${n}`)!;
      // only while its green's node still stands, and the column launches only if it was warned
      expect(warn.when).toEqual([{ type: 'timerDone', timer: `warn${n}` }, { type: 'areaHas', area: node, team: 'grid', count: 1 }]);
      expect(warn.do).toContainEqual({ type: 'setFlag', name: `warned${n}` });
      expect(warn.do).toContainEqual({ type: 'ping', to: node });
      expect(warn.do).toContainEqual({ type: 'say', line: `warn${n}` });
      const go = d.triggers.find((t) => t.id === `go${n}`)!;
      expect(go.do).toContainEqual({ type: 'orderTeam', team, order: 'attackMove', to: node });
      expect(go.when).toContainEqual({ type: 'flag', name: `warned${n}` });
    });
    const start = d.triggers.find((t) => t.id === 'open')!.do as { type: string; timer: string; seconds: { easy: number; normal: number; hard: number } }[];
    const secs = (id: string) => start.find((a) => a.timer === id)!.seconds;
    for (const diff of ['easy', 'normal', 'hard'] as const) {
      for (let n = 1; n <= 4; n++) expect(secs(`go${n}`)[diff] - secs(`warn${n}`)[diff]).toBe(45);
      expect(secs('goJoint')[diff] - secs('warnJoint')[diff]).toBe(60);
      expect(secs('go1')[diff]).toBe({ easy: 360, normal: 330, hard: 300 }[diff]);
      expect(secs('go2')[diff] - secs('go1')[diff]).toBe(120);
      expect(secs('goJoint')[diff]).toBe({ easy: 840, normal: 780, hard: 720 }[diff]);
    }
    const joint = d.triggers.find((t) => t.id === 'goJoint')!;
    for (const team of ['jointKiln', 'jointFray', 'jointArgent']) {
      expect(joint.do).toContainEqual({ type: 'spawnTeam', team, at: { jointKiln: 'kilnGate', jointFray: 'frayGate', jointArgent: 'argentGate' }[team] });
      expect(joint.do).toContainEqual({ type: 'orderTeam', team, order: 'attackMove', to: 'tarn' });
    }
    expect(joint.do).toContainEqual({ type: 'say', line: 'answer' });
    expect(joint.when).toEqual([{ type: 'timerDone', timer: 'goJoint' }]); // the joint strike always comes
  });

  it('writes a name on each of the six greens, and every warning and loss line says the name of its own green', () => {
    const d = doc();
    const words = readFileSync(new URL('../../../../content/campaign/words/hold-the-load.md', import.meta.url), 'utf8');
    const card = (line: string): string => words.split(`## hold-the-load.say.${line}\n`)[1]!.split('\n## ')[0]!;
    const NAMES = { wren: 'Wren Green', tarn: 'Tarn Green', sedge: 'Sedge Green', cairn: 'Cairn Green', pike: 'Pike Green', hob: 'Hob Green' };
    expect(Object.fromEntries(d.areas.filter((a) => a.shown === true).map((a) => [a.id, a.name]))).toEqual(NAMES);
    for (const [node, name] of Object.entries(NAMES)) {
      expect(card(`down_${node}`)).toContain(name);
      expect(card(`fatal_${node}`)).toContain(name);
    }
    ['Sedge Green', 'Cairn Green', 'Pike Green', 'Hob Green'].forEach((name, i) => expect(card(`warn${i + 1}`)).toContain(name));
    for (const line of ['warnJoint', 'warnJointDark', 'goJoint', 'goJointDark']) expect(card(line)).toContain('Tarn Green');
  });
});
