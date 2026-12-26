// compileMission (docs/formats/mission.md): difficulty scaling, area resolution, player order, and the hash.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stableJson } from '../src/json';
import { compileMission } from '../src/mission';
import type { MissionDoc } from '../src/mission';

function doc(): MissionDoc {
  return {
    schema: 'gen.mission/0', id: 'sample', version: 3, number: '9.9', act: 9, words: 'sample', map: { core: 'first-light' },
    difficulty: { default: 'normal' },
    setup: { cash: 5000, noRushMinutes: 4 },
    players: [
      { slot: 1, kind: 'human', faction: 'u', general: 'g1', start: 1, team: 1 },
      { slot: 3, kind: 'script', faction: 'x', team: 2, colorOf: 2 },
      { slot: 2, kind: 'ai', faction: 'x', general: 'g2', start: 2, team: 2, level: { easy: 'easy', normal: 'normal', hard: 'hard' } },
      { slot: 4, kind: 'script', faction: 'x', team: 2, colorOf: 2 },
    ],
    areas: [{ id: 'beach', circle: [10, 20, 5] }, { id: 'ridge', circle: [30, 40, 8.5] }],
    units: [{ team: 'start', owner: 1, at: 'beach', units: [{ template: 'rifle', count: 4 }, { template: 'tank', count: { easy: 3, normal: 2, hard: 1 } }] }],
    teams: [{ id: 'raid', owner: 3, units: [{ template: 'grunt', count: { easy: 2, normal: 5, hard: 9 } }] }],
    objectives: [{ id: 'hold', kind: 'primary', start: 'active' }],
    triggers: [{ id: 't1', when: [{ type: 'time', atLeast: 60 }], do: [{ type: 'spawnTeam', team: 'raid', at: 'ridge' }, { type: 'end', result: 'win' }] }],
  };
}

describe('compileMission', () => {
  it('resolves every Scaled count to the chosen difficulty', () => {
    const c = compileMission(doc(), 'hard');
    expect(c.difficulty).toBe('hard');
    expect(c.units[0]!.units).toEqual([{ template: 'rifle', count: 4 }, { template: 'tank', count: 1 }]);
    expect(c.teams[0]!.units).toEqual([{ template: 'grunt', count: 9 }]);
    expect(compileMission(doc(), 'easy').teams[0]!.units[0]!.count).toBe(2);
  });

  it('defaults to the document difficulty', () => {
    const c = compileMission(doc());
    expect(c.difficulty).toBe('normal');
    expect(c.teams[0]!.units[0]!.count).toBe(5);
  });

  it('turns each area into a point and a radius', () => {
    expect(compileMission(doc()).areas).toEqual([{ id: 'beach', x: 10, y: 20, r: 5 }, { id: 'ridge', x: 30, y: 40, r: 8.5 }]);
  });

  it('puts slot players first and script players after, each in file order, with the AI level of the difficulty', () => {
    const c = compileMission(doc(), 'easy');
    expect(c.players.map((p) => `${p.slot}:${p.kind}`)).toEqual(['1:human', '2:ai', '3:script', '4:script']);
    expect(c.players[1]).toMatchObject({ kind: 'ai', level: 'easy' });
    expect(compileMission(doc(), 'hard').players[1]).toMatchObject({ level: 'hard' });
  });

  it('hashes the content: stable, and moved by a difficulty, a count or a trigger change', () => {
    const base = compileMission(doc()).hash;
    expect(compileMission(doc()).hash).toBe(base);
    expect(Number.isInteger(base) && base >= 0 && base <= 0xffffffff).toBe(true);
    expect(compileMission(doc(), 'hard').hash).not.toBe(base);
    const d = doc(); d.units[0]!.units[0]!.count = 5;
    expect(compileMission(d).hash).not.toBe(base);
    const t = doc(); (t.triggers[0]!.do[1] as { result: string }).result = 'lose';
    expect(compileMission(t).hash).not.toBe(base);
  });

  it('pins the hash of a fixed document, so a change to the canonical form is noticed', () => {
    expect(compileMission(doc()).hash).toBe(EXPECTED_HASH);
  });

  it('hashes the UTF-8 bytes of the canonical JSON (checked against Node\'s own encoder, with a non-ASCII id)', () => {
    const d = doc(); d.id = 'café-\u{1F680}';
    const { hash, ...body } = compileMission(d);
    let h = 0x811c9dc5;
    for (const b of Buffer.from(stableJson(body), 'utf8')) h = Math.imul(h ^ b, 0x01000193);
    expect(hash).toBe(h >>> 0);
  });

  it('does not alias the document and leaves it unchanged', () => {
    const d = doc();
    const before = JSON.stringify(d);
    const c = compileMission(d);
    (c.triggers[0]!.do[0] as { at: string }).at = 'changed';
    c.objectives[0]!.start = 'hidden';
    expect(JSON.stringify(d)).toBe(before);
  });

  it('carries the setup and the identity fields', () => {
    const c = compileMission(doc());
    expect(c).toMatchObject({ schema: 'gen.mission/0', id: 'sample', version: 3, number: '9.9', act: 9, words: 'sample', map: { core: 'first-light' }, setup: { cash: 5000, noRushMinutes: 4 } });
  });
});

const EXPECTED_HASH = 3267062448;

describe('compileMission, Act 1 additions', () => {
  const landfall = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../content/campaign/act1/landfall.json', import.meta.url), 'utf8')) as MissionDoc;

  it('pins Landfall\'s compiled hash on each difficulty (re-pinned for the Redcut Quarry version; Easy and Normal again for their last-building hint; all three for its mark timers)', () => {
    expect(compileMission(landfall()).hash).toBe(2721552711);
    expect(compileMission(landfall(), 'easy').hash).toBe(2721552711); // the last-building hint and its repeated marks are Easy and Normal's; Hard only declares the timers
    expect(compileMission(landfall(), 'normal').hash).toBe(759020176);
    expect(compileMission(landfall(), 'hard').hash).toBe(2694398839);
  });

  it('pins every other committed Act 1 mission on each difficulty (Dark Harbour Easy again for its last-structure hint; Pine Recon Normal again for the two Threshers taken out of batteries B and C; Ford for its relief ping and per-cannon warnings, and again for one Levy fewer in each Easy wave)', () => {
    const pins: Record<string, [number, number, number]> = {
      'dark-harbour': [2699248137, 268438428, 3875184545],
      ford: [932498890, 1300155703, 2718201883],
      lift: [2496927727, 3772423177, 2868097060],
      'pine-recon': [484764295, 35551180, 789376821],
    };
    for (const [id, [easy, normal, hard]] of Object.entries(pins)) {
      const d = JSON.parse(readFileSync(new URL(`../../../content/campaign/act1/${id}.json`, import.meta.url), 'utf8')) as MissionDoc;
      expect([id, compileMission(d, 'easy').hash, compileMission(d, 'normal').hash, compileMission(d, 'hard').hash]).toEqual([id, easy, normal, hard]);
    }
  });

  it('keeps a trigger with a difficulty list only at those difficulties, and the list never reaches the compiled form', () => {
    const d = doc();
    const before = [compileMission(d, 'easy').hash, compileMission(d, 'normal').hash, compileMission(d, 'hard').hash];
    d.triggers.push({ id: 'hint', difficulty: ['easy'], when: [{ type: 'standing', player: 2, atMost: 1 }, { type: 'noKills', player: 1, forSeconds: 60 }], do: [{ type: 'pingStanding', player: 2 }] });
    const easy = compileMission(d, 'easy');
    expect(easy.triggers.map((t) => t.id)).toContain('hint');
    expect(easy.triggers.find((t) => t.id === 'hint')).toEqual({ id: 'hint', when: [{ type: 'standing', player: 2, atMost: 1 }, { type: 'noKills', player: 1, forSeconds: 60 }], do: [{ type: 'pingStanding', player: 2 }] });
    expect(easy.hash).not.toBe(before[0]);
    // Normal and Hard compile as if the trigger were not there: same triggers, same hash
    for (const [i, level] of (['normal', 'hard'] as const).entries()) {
      const c = compileMission(d, level);
      expect(c.triggers.map((t) => t.id)).not.toContain('hint');
      expect(c.hash).toBe(before[i + 1]);
    }
    expect(JSON.stringify(easy)).not.toContain('"difficulty":["easy"]');
  });

  it('Landfall\'s last-building hint is an Easy and Normal trigger', () => {
    const ids = (level: 'easy' | 'normal' | 'hard'): string[] => compileMission(landfall(), level).triggers.map((t) => t.id);
    expect(ids('easy')).toContain('lastStanding');
    expect(ids('normal')).toContain('lastStanding');
    expect(ids('hard')).not.toContain('lastStanding');
  });

  it('carries not and a timed areaHas through the compile unchanged, and they move the hash', () => {
    const d = doc(); const base = compileMission(d).hash;
    d.timers = [{ id: 'uplink', shown: true }];
    const mid = compileMission(d).hash;
    d.triggers.push({ id: 'hold', when: [
      { type: 'areaHas', area: d.areas[0]!.id, player: 1, count: 1, forSeconds: 30, timer: 'uplink' },
      { type: 'not', of: { type: 'flag', name: 'x' } },
    ], do: [{ type: 'setFlag', name: 'held' }] });
    const c = compileMission(d);
    expect(c.triggers[c.triggers.length - 1]!.when).toEqual([
      { type: 'areaHas', area: d.areas[0]!.id, player: 1, count: 1, forSeconds: 30, timer: 'uplink' },
      { type: 'not', of: { type: 'flag', name: 'x' } },
    ]);
    expect(c.hash).not.toBe(mid);
    expect(mid).not.toBe(base);
  });

  it('omits every new field a document does not use', () => {
    const d = landfall(); delete d.timers; // Landfall now uses timers (the probe's, the surge)
    const c = compileMission(d);
    for (const k of ['timers', 'objects', 'after']) expect(Object.keys(c), k).not.toContain(k);
    expect(JSON.stringify(c)).not.toMatch(/"(base|color)"/);
  });

  it('compiles timers and objects when present, never compiles after, and moves the hash', () => {
    const d = doc(); const base = compileMission(d).hash;
    d.timers = [{ id: 'relief', shown: true }];
    d.objects = [{ team: 'outpost', owner: 1, template: 'tower', at: [5, 6], yaw: 1.5 }];
    d.after = ['landfall'];
    const c = compileMission(d);
    expect(c.timers).toEqual([{ id: 'relief', shown: true }]);
    expect(c.objects).toEqual([{ team: 'outpost', owner: 1, template: 'tower', at: [5, 6], yaw: 1.5 }]);
    expect(Object.keys(c)).not.toContain('after');
    expect(c.hash).not.toBe(base);
    const withoutAfter = doc(); withoutAfter.timers = d.timers; withoutAfter.objects = d.objects;
    expect(compileMission(withoutAfter).hash).toBe(c.hash);
  });

  it('turns a human general of "pick" into the pick, and leaves other generals alone', () => {
    const d = doc(); d.players[0] = { slot: 1, kind: 'human', faction: 'u', general: 'pick', start: 1, team: 1, base: 'none' };
    expect(compileMission(d, 'normal', 'g7').players[0]).toMatchObject({ general: 'g7', base: 'none' });
    expect(compileMission(doc(), 'normal', 'g7').players[0]).toMatchObject({ general: 'g1' });
  });

  it('passes a script colour and the new conditions and actions through', () => {
    const d = doc();
    d.players[1] = { slot: 3, kind: 'script', faction: 'x', team: 2, color: 4 };
    d.triggers.push({ id: 't2', when: [{ type: 'areaHas', area: 'beach', team: 'raid', count: 2 }, { type: 'timerDone', timer: 'relief' }],
      do: [{ type: 'startTimer', timer: 'relief', seconds: { easy: 9, normal: 8, hard: 7 } }, { type: 'orderTeam', team: 'raid', order: 'move', to: 'ridge', via: ['beach'] }, { type: 'powerCut', player: 1, seconds: 30 }, { type: 'camera', to: 'ridge' }] });
    const c = compileMission(d);
    expect(c.players.find((p) => p.slot === 3)).toEqual({ slot: 3, kind: 'script', faction: 'x', team: 2, color: 4 });
    expect(c.triggers[1]).toEqual(d.triggers[1]);
  });

  it('resolves a Scaled noRushMinutes to the chosen difficulty and leaves a plain number as it was', () => {
    const d = doc();
    expect(compileMission(d, 'hard').setup.noRushMinutes).toBe(4);
    d.setup.noRushMinutes = { easy: 6, normal: 10, hard: 7 };
    expect([compileMission(d, 'easy'), compileMission(d, 'normal'), compileMission(d, 'hard')].map((c) => c.setup.noRushMinutes)).toEqual([6, 10, 7]);
    delete d.setup.noRushMinutes;
    expect('noRushMinutes' in compileMission(d).setup).toBe(false);
  });

  describe('sides (a finale where the person picks their faction)', () => {
    const sided = (): MissionDoc => {
      const d = doc();
      d.sides = ['argent', 'kiln', 'fray'];
      d.players = [
        { slot: 1, kind: 'human', faction: 'pick', general: 'g1', start: 1, team: 1 },
        { slot: 2, kind: 'ai', faction: 'kiln', general: 'g2', start: 2, team: 1, level: { easy: 'easy', normal: 'normal', hard: 'easy' }, side: ['argent'] },
        { slot: 2, kind: 'ai', faction: 'argent', general: 'g2', start: 2, team: 1, level: { easy: 'easy', normal: 'normal', hard: 'easy' }, side: ['kiln', 'fray'] },
        { slot: 3, kind: 'ai', faction: 'fray', general: 'g3', start: 6, team: 1, level: { easy: 'easy', normal: 'normal', hard: 'easy' }, side: ['argent', 'kiln'] },
        { slot: 3, kind: 'ai', faction: 'kiln', general: 'g3', start: 6, team: 1, level: { easy: 'easy', normal: 'normal', hard: 'easy' }, side: ['fray'] },
        { slot: 4, kind: 'script', faction: 'x', team: 2, colorOf: 2 },
      ];
      d.units.push({ team: 'kilnOnly', owner: 1, at: 'beach', units: [{ template: 'k', count: 1 }], side: ['kiln'] });
      d.teams.push({ id: 'frayOnly', owner: 4, units: [{ template: 'f', count: 2 }], side: ['fray'] });
      d.objects = [
        { team: 'a', owner: 1, template: 'argentObj', at: [1, 2], side: ['argent'] },
        { team: 'b', owner: 1, template: 'allObj', at: [3, 4] },
      ];
      d.triggers.push({ id: 'argentOnly', side: ['argent'], when: [{ type: 'time', atLeast: 5 }], do: [{ type: 'setFlag', name: 'a' }] });
      return d;
    };
    const factions = (side: string) => compileMission(sided(), 'normal', undefined, side).players.map((p) => `${p.slot}:${p.faction}`);

    it('compiles each side to its own concrete players: the pick becomes the human faction', () => {
      expect(factions('argent')).toEqual(['1:argent', '2:kiln', '3:fray', '4:x']);
      expect(factions('kiln')).toEqual(['1:kiln', '2:argent', '3:fray', '4:x']);
      expect(factions('fray')).toEqual(['1:fray', '2:argent', '3:kiln', '4:x']);
    });

    it('keeps units, teams, objects and triggers only for the sides they name, and never compiles the lists', () => {
      const k = compileMission(sided(), 'normal', undefined, 'kiln');
      expect(k.units.map((g) => g.team)).toEqual(['start', 'kilnOnly']);
      expect(k.teams.map((t) => t.id)).toEqual(['raid']);
      expect(k.objects).toEqual([{ team: 'b', owner: 1, template: 'allObj', at: [3, 4] }]);
      expect(k.triggers.map((t) => t.id)).toEqual(['t1']);
      const f = compileMission(sided(), 'normal', undefined, 'fray');
      expect(f.teams.map((t) => t.id)).toEqual(['raid', 'frayOnly']);
      const a = compileMission(sided(), 'normal', undefined, 'argent');
      expect(a.objects!.map((o) => o.template)).toEqual(['argentObj', 'allObj']);
      expect(a.triggers.map((t) => t.id)).toEqual(['t1', 'argentOnly']);
      for (const c of [a, k, f]) expect(JSON.stringify(c)).not.toMatch(/"side"|"sides"/);
    });

    it('defaults to the first of sides, and each side has its own hash', () => {
      expect(compileMission(sided(), 'normal')).toEqual(compileMission(sided(), 'normal', undefined, 'argent'));
      const hashes = ['argent', 'kiln', 'fray'].map((s) => compileMission(sided(), 'normal', undefined, s).hash);
      expect(new Set(hashes).size).toBe(3);
    });

    it('a document with no sides compiles the same whatever side is named', () => {
      const base = compileMission(doc(), 'hard');
      expect(compileMission(doc(), 'hard', undefined, 'kiln')).toEqual(base);
      expect(base.hash).toBe(compileMission(doc(), 'hard', undefined, undefined).hash);
    });
  });
});
