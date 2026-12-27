// The gen.mission/0 validator (docs/formats/mission.md): the committed mission validates against the real ruleset, map and words, and each broken variant is refused naming its path.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateMission } from '../src/missionValidate';
import type { MissionContext } from '../src/missionValidate';
import type { MissionDoc } from '../src/mission';
import { cardIds, checkAfter, checkMissionFile, missionFiles, readWords, rulesLookups, templateIds } from '../../../tools/content/lib/missions';

const repo = new URL('../../../', import.meta.url).pathname;
const landfall = (): MissionDoc => JSON.parse(readFileSync(new URL('content/campaign/act1/landfall.json', new URL('../../../', import.meta.url)), 'utf8')) as MissionDoc;

// A stand-in map: 5000 square, four starts, rock at (4400..4500, 4400..4500).
const ctx = (): MissionContext => ({
  templates: templateIds(repo),
  words: readWords(repo, 'landfall').ids,
  map: { bounds: { minX: 0, minY: 0, maxX: 5000, maxY: 5000 }, starts: 4, passable: (x, y) => !(x >= 4400 && x <= 4500 && y >= 4400 && y <= 4500) },
});

const faults = (doc: unknown, c: MissionContext = ctx()): { path: string; message: string }[] => validateMission(doc, c).errors;
/** Applies `edit` to a fresh copy of the mission and returns the faults. */
const broken = (edit: (d: any) => void, c?: MissionContext): { path: string; message: string }[] => { const d = landfall() as any; edit(d); return faults(d, c); };

describe('the committed missions', () => {
  it('landfall.json validates against the stand-in map, the ruleset and its words', () => {
    expect(faults(landfall())).toEqual([]);
  });

  it('the five Act 1 missions are exactly these files, and every committed mission validates against its real map, the ruleset and its words', async () => {
    const files = missionFiles(repo);
    expect(files.filter((f) => f.includes('/content/campaign/act1/')).map((f) => f.slice(repo.length))).toEqual(['content/campaign/act1/dark-harbour.json', 'content/campaign/act1/ford.json', 'content/campaign/act1/landfall.json', 'content/campaign/act1/lift.json', 'content/campaign/act1/pine-recon.json']);
    for (const f of files) expect(await checkMissionFile(repo, f, templateIds(repo)), f).toEqual([]);
  });

  it('every say card of every Act 1 mission names a speaker that people.md describes', () => {
    const people = new Set(cardIds(readFileSync(`${repo}content/campaign/words/people.md`, 'utf8')));
    let says = 0;
    for (const f of missionFiles(repo).filter((g) => g.includes('/content/campaign/act1/'))) {
      const id = (JSON.parse(readFileSync(f, 'utf8')) as MissionDoc).id;
      const text = readFileSync(`${repo}content/campaign/words/${id}.md`, 'utf8');
      for (const m of text.matchAll(/^## (\S+\.say\.\S+)\nkicker: (\S+)$/gm)) { says++; expect(people.has(`person.${m[2]}`), `${m[1]} names ${m[2]}`).toBe(true); }
    }
    expect(says).toBe(58); // 51, Landfall's last-building hint, Dark Harbour's, and The Ford's two later waves and two cannon warnings, and Lift's held boats
  });

  it('the words file has the cards every screen reads, and the people file the speakers', () => {
    const ids = readWords(repo, 'landfall').ids;
    for (const k of ['brief', 'objective.establish', 'objective.mesh', 'objective.cannon', 'objective.factory', 'objective.hold', 'objective.break', 'timer.surge', 'say.intro', 'say.yard', 'say.mesh', 'say.cannon', 'say.factory', 'say.probe', 'say.break', 'say.surge', 'say.dark', 'say.won', 'say.lost', 'debrief.win', 'debrief.lose']) expect(ids.has(`landfall.${k}`), k).toBe(true);
    const people = cardIds(readFileSync(`${repo}content/campaign/words/people.md`, 'utf8'));
    expect(people).toContain('person.halloran');
    expect(people).toContain('person.varga');
  });
});

describe('a broken mission is refused, naming the path', () => {
  it('not an object', () => { expect(faults(null)).toEqual([{ path: '$', message: 'not an object' }]); });
  it('a wrong schema', () => { expect(broken((d) => { d.schema = 'gen.mission/1'; })[0]?.path).toBe('$.schema'); });
  it('a path in place of a slug', () => {
    expect(broken((d) => { d.words = '../../package'; }, {})).toEqual([{ path: '$.words', message: 'needs a plain slug (letters, digits, - and _ only)' }]);
    expect(broken((d) => { d.map.core = '../x'; }, {})[0]?.path).toBe('$.map.core');
    expect(broken((d) => { d.id = 'a/b'; }, {})[0]?.path).toBe('$.id');
  });
  it('an unknown area in a trigger', () => {
    const e = broken((d) => { d.triggers[6].do[0].at = 'nowhere'; });
    expect(e).toEqual([{ path: '$.triggers[6].do[0].at', message: 'unknown area "nowhere"' }]);
  });
  it('an unknown area in a group', () => { expect(broken((d) => { d.units[0].at = 'nowhere'; })[0]?.path).toBe('$.units[0].at'); });
  it('an unknown team', () => {
    expect(broken((d) => { d.triggers[7].when[1].team = 'ghosts'; })).toEqual([{ path: '$.triggers[7].when[1].team', message: 'unknown team "ghosts"' }]);
  });
  it('an unknown unit template', () => {
    expect(broken((d) => { d.teams[0].units[0].template = 'u2050.Nope'; })).toEqual([{ path: '$.teams[0].units[0].template', message: 'unknown unit template "u2050.Nope"' }]);
  });
  it('an unknown template in an owns condition', () => { expect(broken((d) => { d.triggers[2].when[0].template = 'u2050.Nope'; })[0]?.path).toBe('$.triggers[2].when[0].template'); });
  it('an unknown words key', () => {
    expect(broken((d) => { d.triggers[0].do[1].line = 'nothing'; })).toEqual([{ path: '$.triggers[0].do[1].line', message: 'the words have no card "landfall.say.nothing"' }]);
  });
  it('a missing objective card', () => { expect(broken((d) => { d.objectives.push({ id: 'extra', kind: 'optional', start: 'hidden' }); })[0]).toEqual({ path: '$.words', message: 'the words have no card "landfall.objective.extra"' }); });
  it('an unknown objective', () => { expect(broken((d) => { d.triggers[2].do[0].id = 'nope'; })[0]?.path).toBe('$.triggers[2].do[0].id'); });
  it('a duplicate id', () => {
    expect(broken((d) => { d.triggers[1].id = 'intro'; })).toEqual([{ path: '$.triggers[1].id', message: 'trigger "intro" is listed twice' }]);
    expect(broken((d) => { d.areas[1].id = 'landing'; })[0]?.path).toBe('$.areas[1].id');
    expect(broken((d) => { d.objectives[1].id = 'establish'; })[0]?.path).toBe('$.objectives[1].id');
    expect(broken((d) => { d.teams[0].id = 'landingParty'; })[0]?.path).toBe('$.teams[0].id');
  });
  it('no win', () => {
    const e = broken((d) => { d.triggers[10].do.pop(); });
    expect(e).toEqual([{ path: '$.triggers', message: 'no trigger ends the mission with a win ({ "type": "end", "result": "win" })' }]);
  });
  it('no lose', () => {
    const e = broken((d) => { d.triggers[11].do.pop(); });
    expect(e).toEqual([{ path: '$.triggers', message: 'no trigger ends the mission with a loss ({ "type": "end", "result": "lose" })' }]);
  });
  it('an area off the map', () => {
    expect(broken((d) => { d.areas[2].circle = [4900, 4900, 400]; })[0]?.message).toMatch(/reaches outside the playable area/);
  });
  it('an area whose centre is on rock', () => {
    const e = broken((d) => { d.areas[1].circle = [4450, 4450, 20]; });
    expect(e).toHaveLength(1);
    expect(e[0]?.path).toBe('$.areas[1].circle');
    expect(e[0]?.message).toMatch(/cannot be walked on/);
  });
  it('a human not at slot 1', () => {
    expect(broken((d) => { d.players[0].slot = 2; d.players[1].slot = 1; }).some((e) => e.path === '$.players[0].slot' && /slot 1/.test(e.message))).toBe(true);
  });
  it('two humans', () => { expect(broken((d) => { d.players[1].kind = 'human'; delete d.players[1].level; })).toContainEqual({ path: '$.players', message: 'needs exactly one human player, found 2' }); });
  it('a script player with a start', () => {
    expect(broken((d) => { d.players[2].start = 2; })).toEqual([{ path: '$.players[2].start', message: 'a script player has no start' }]);
  });
  it('a script player coloured by a script player', () => { expect(broken((d) => { d.players[2].colorOf = 3; })[0]?.path).toBe('$.players[2].colorOf'); });
  it('an AI start that is not on the map', () => { expect(broken((d) => { d.players[1].start = 5; })[0]?.path).toBe('$.players[1].start'); });
  it('a negative count', () => {
    expect(broken((d) => { d.units[0].units[0].count = -1; })).toEqual([{ path: '$.units[0].units[0].count', message: 'needs a whole number of 0 or more, or { easy, normal, hard }' }]);
    expect(broken((d) => { d.teams[0].units[1].count.hard = -2; })[0]?.path).toBe('$.teams[0].units[1].count.hard');
    expect(broken((d) => { d.units[0].units[0].count = 1.5; })[0]?.path).toBe('$.units[0].units[0].count');
  });
  it('an unknown condition type', () => {
    expect(broken((d) => { d.triggers[0].when[0].type = 'moonrise'; })).toEqual([{ path: '$.triggers[0].when[0].type', message: 'unknown condition type "moonrise"' }]);
    expect(broken((d) => { d.triggers[0].when.push({ type: 'any', of: [{ type: 'time', atLeast: 1 }, { type: 'time', atLeast: 2 }] }); d.triggers[0].when[1].of[1].type = 'moonrise'; })[0]?.path).toBe('$.triggers[0].when[1].of[1].type');
  });
  it('an unknown action type', () => { expect(broken((d) => { d.triggers[0].do[0].type = 'explode'; })[0]?.path).toBe('$.triggers[0].do[0].type'); });
  it('a flag nothing sets', () => {
    expect(broken((d) => { d.triggers[0].when.push({ type: 'flag', name: 'never' }); })).toEqual([{ path: '$.triggers[0].when[1].name', message: 'flag "never" is never set by any action' }]);
  });
  it('a flag some trigger sets is fine', () => {
    expect(broken((d) => { d.triggers[0].when.push({ type: 'flag', name: 'f' }); d.triggers[1].do.push({ type: 'setFlag', name: 'f' }); })).toEqual([]);
  });
  it('a trigger\'s difficulty list: distinct known difficulties only, and an end inside one does not count as the mission\'s win or loss', () => {
    const last = (d: any): any => d.triggers.find((t: any) => t.id === 'lastStanding');
    expect(broken((d) => { last(d).difficulty = []; })).toEqual([{ path: '$.triggers[12].difficulty', message: 'needs a list of distinct difficulties from easy, normal, hard' }]);
    expect(broken((d) => { last(d).difficulty = ['easy', 'easy']; })[0]?.path).toBe('$.triggers[12].difficulty');
    expect(broken((d) => { last(d).difficulty = ['brutal']; })[0]?.path).toBe('$.triggers[12].difficulty');
    expect(broken((d) => { last(d).difficulty = 'easy'; })[0]?.path).toBe('$.triggers[12].difficulty');
    // the only win, kept to Easy, leaves Normal and Hard with no way to win
    expect(broken((d) => { d.triggers[10].difficulty = ['easy']; })).toEqual([{ path: '$.triggers', message: 'no trigger ends the mission with a win ({ "type": "end", "result": "win" })' }]);
  });
  it('standing, noKills and pingStanding name a player, a count of 1 or more and seconds above 0', () => {
    const last = (d: any): any => d.triggers.find((t: any) => t.id === 'lastStanding');
    expect(broken((d) => { last(d).when[1].player = 9; })).toEqual([{ path: '$.triggers[12].when[1].player', message: 'slot 9 is not a player' }]);
    expect(broken((d) => { last(d).when[1].atMost = 0; })).toEqual([{ path: '$.triggers[12].when[1].atMost', message: 'needs a whole number of 1 or more' }]);
    expect(broken((d) => { last(d).when[2].forSeconds = 0; })).toEqual([{ path: '$.triggers[12].when[2].forSeconds', message: 'needs seconds above 0' }]);
    expect(broken((d) => { last(d).when[2].player = 'b'; })[0]?.path).toBe('$.triggers[12].when[2].player');
    expect(broken((d) => { last(d).do[0].player = 0; })).toEqual([{ path: '$.triggers[12].do[0].player', message: 'slot 0 is not a player' }]);
    expect(broken((d) => { last(d).do[1].line = 'nothing'; })).toEqual([{ path: '$.triggers[12].do[1].line', message: 'the words have no card "landfall.say.nothing"' }]);
  });
  it('lists every fault, not just the first', () => {
    expect(broken((d) => { d.units[0].at = 'x'; d.teams[0].owner = 9; d.triggers[1].do[0].id = 'y'; }).map((e) => e.path)).toEqual(['$.units[0].at', '$.teams[0].owner', '$.triggers[1].do[0].id']);
  });
  it('checks nothing it was given no context for', () => {
    expect(broken((d) => { d.teams[0].units[0].template = 'u2050.Nope'; d.areas[2].circle = [9000, 9000, 1]; }, {})).toEqual([]);
  });
});

// ---- the Act 1 additions: timers, objects, routes, areaHas, bare humans, pick, script colours, after
const doc = (id: string): MissionDoc => JSON.parse(readFileSync(`${repo}content/campaign/act1/${id}.json`, 'utf8')) as MissionDoc;
/** A 5000 square map with four starts and rock at (4400..4500, 4400..4500). */
const ctxOf = (id: string, skip?: string): MissionContext => {
  const words = new Set(readWords(repo, id).ids);
  if (skip !== undefined) words.delete(skip);
  return { templates: templateIds(repo), words, map: { bounds: { minX: 0, minY: 0, maxX: 5000, maxY: 5000 }, starts: 4, passable: (x, y) => !(x >= 4400 && x <= 4500 && y >= 4400 && y <= 4500) } };
};
const brokenOf = (id: string, edit: (d: any) => void, skip?: string): { path: string; message: string }[] => { const d = doc(id) as any; edit(d); return faults(d, ctxOf(id, skip)); };
const at = (id: string, trigger: string): number => doc(id).triggers.findIndex((t) => t.id === trigger);

describe('the Act 1 additions are checked', () => {
  it('standing and pingStanding name exactly one of a player or a team, and a known team (Dark Harbour\'s hint names the relay team)', () => {
    const j = at('dark-harbour', 'lastStanding');
    expect(j).toBeGreaterThanOrEqual(0);
    expect(brokenOf('dark-harbour', () => {})).toEqual([]);
    expect(brokenOf('dark-harbour', (d) => { d.triggers[j].when[1].team = 'nope'; })).toEqual([{ path: `$.triggers[${j}].when[1].team`, message: 'unknown team "nope"' }]);
    expect(brokenOf('dark-harbour', (d) => { d.triggers[j].when[1].player = 2; })).toEqual([{ path: `$.triggers[${j}].when[1]`, message: 'needs exactly one of "player" and "team"' }]);
    expect(brokenOf('dark-harbour', (d) => { delete d.triggers[j].when[1].team; })).toEqual([{ path: `$.triggers[${j}].when[1]`, message: 'needs exactly one of "player" and "team"' }]);
    expect(brokenOf('dark-harbour', (d) => { d.triggers[j].do[0].team = 'nope'; })).toEqual([{ path: `$.triggers[${j}].do[0].team`, message: 'unknown team "nope"' }]);
    expect(brokenOf('dark-harbour', (d) => { d.triggers[j].do[0] = { type: 'pingStanding', player: 2, team: 'relay' }; })).toEqual([{ path: `$.triggers[${j}].do[0]`, message: 'needs exactly one of "player" and "team"' }]);
    expect(brokenOf('dark-harbour', (d) => { d.triggers[j].do[0] = { type: 'pingStanding', player: 9 }; })).toEqual([{ path: `$.triggers[${j}].do[0].player`, message: 'slot 9 is not a player' }]);
  });

  it('the unedited missions are clean against the stand-in map', () => {
    for (const id of ['ford', 'pine-recon', 'lift', 'dark-harbour']) expect(faults(doc(id), ctxOf(id)), id).toEqual([]);
  });
  it('an unknown timer in startTimer', () => {
    expect(brokenOf('ford', (d) => { d.triggers[0].do[0].timer = 'nope'; })).toContainEqual({ path: '$.triggers[0].do[0].timer', message: 'unknown timer "nope"' });
  });
  it('a timerDone whose timer nothing starts, and one that names no timer', () => {
    const i = at('ford', 'relief');
    expect(brokenOf('ford', (d) => { d.triggers[0].do.shift(); }).map((e) => e.path)).toEqual([`$.triggers[${i}].when[0].timer`, `$.triggers[${at('ford', 'outpostHeld')}].when[0].timer`]);
    expect(brokenOf('ford', (d) => { d.triggers[i].when[0].timer = 'ghost'; })).toEqual([{ path: `$.triggers[${i}].when[0].timer`, message: 'unknown timer "ghost"' }]);
  });
  it('a timer listed twice, or with no shown flag', () => {
    expect(brokenOf('ford', (d) => { d.timers.push({ id: 'relief', shown: false }); })[0]?.path).toBe('$.timers[4].id');
    expect(brokenOf('ford', (d) => { d.timers[0].shown = 'yes'; })).toEqual([{ path: '$.timers[0].shown', message: 'needs true or false' }]);
  });
  it('a shown timer with no label card, but a hidden one needs none', () => {
    expect(brokenOf('ford', () => {}, 'ford.timer.relief')).toEqual([{ path: '$.timers[0]', message: 'the shown timer "relief" has no label card "ford.timer.relief"' }]);
    expect(brokenOf('dark-harbour', () => {}, 'dark-harbour.timer.w2')).toEqual([]);
  });
  it('seconds that are not a count', () => {
    expect(brokenOf('ford', (d) => { d.triggers[0].do[0].seconds = -5; })[0]?.path).toBe('$.triggers[0].do[0].seconds');
    expect(brokenOf('ford', (d) => { d.triggers[0].do[0].seconds = { easy: 1, normal: 2 }; })[0]?.path).toBe('$.triggers[0].do[0].seconds');
    const j = at('dark-harbour', 'fault');
    expect(brokenOf('dark-harbour', (d) => { d.triggers[j].do[0].seconds = 'long'; })[0]?.path).toBe(`$.triggers[${j}].do[0].seconds`);
  });
  it('a route on guard, or through an unknown area', () => {
    const i = at('ford', 'wave1');
    expect(brokenOf('ford', (d) => { d.triggers[i].do[1].order = 'guard'; })).toEqual([{ path: `$.triggers[${i}].do[1].via`, message: 'a route is only for "move" and "attackMove"' }]);
    expect(brokenOf('ford', (d) => { d.triggers[i].do[1].via[1] = 'moat'; })).toEqual([{ path: `$.triggers[${i}].do[1].via[1]`, message: 'unknown area "moat"' }]);
    expect(brokenOf('ford', (d) => { d.triggers[i].do[1].via = []; })[0]?.path).toBe(`$.triggers[${i}].do[1].via`);
  });
  it('areaHas with both or neither of player and team', () => {
    const i = at('ford', 'bank');
    expect(brokenOf('ford', (d) => { d.triggers[i].when[1].team = 'garrison'; })).toEqual([{ path: `$.triggers[${i}].when[1]`, message: 'needs exactly one of "player" and "team"' }]);
    expect(brokenOf('ford', (d) => { delete d.triggers[i].when[1].player; })).toEqual([{ path: `$.triggers[${i}].when[1]`, message: 'needs exactly one of "player" and "team"' }]);
  });
  it('areaHas with an unknown area, team or player, or a count under 1', () => {
    const i = at('ford', 'bank');
    expect(brokenOf('ford', (d) => { d.triggers[i].when[1].area = 'moat'; })[0]?.path).toBe(`$.triggers[${i}].when[1].area`);
    expect(brokenOf('ford', (d) => { d.triggers[i].when[1].player = 9; })[0]?.path).toBe(`$.triggers[${i}].when[1].player`);
    expect(brokenOf('ford', (d) => { d.triggers[i].when[1].count = 0; })[0]?.path).toBe(`$.triggers[${i}].when[1].count`);
    const j = at('lift', 'AArrive');
    expect(brokenOf('lift', (d) => { d.triggers[j].when[0].team = 'ghosts'; })).toEqual([{ path: `$.triggers[${j}].when[0].team`, message: 'unknown team "ghosts"' }]);
  });
  it('camera and powerCut name real areas and slots', () => {
    const i = at('ford', 'relief');
    expect(brokenOf('ford', (d) => { d.triggers[i].do[2].to = 'moat'; })).toEqual([{ path: `$.triggers[${i}].do[2].to`, message: 'unknown area "moat"' }]);
    const j = at('dark-harbour', 'fault');
    expect(brokenOf('dark-harbour', (d) => { d.triggers[j].do[0].player = 7; })[0]?.path).toBe(`$.triggers[${j}].do[0].player`);
  });
  it('an object off the map or on ground nobody can walk on', () => {
    expect(brokenOf('dark-harbour', (d) => { d.objects[0].at = [9000, 100]; })[0]).toEqual({ path: '$.objects[0].at', message: 'the object at (9000, 100) is outside the playable area (0,0 to 5000,5000)' });
    expect(brokenOf('lift', (d) => { d.objects[0].at = [4450, 4450]; })).toEqual([{ path: '$.objects[0].at', message: 'the object at (4450, 4450) is on ground that cannot be walked on' }]);
  });
  it('an object with an unknown template, owner or place', () => {
    expect(brokenOf('ford', (d) => { d.objects[0].template = 'u2050.Nope'; })[0]?.path).toBe('$.objects[0].template');
    expect(brokenOf('ford', (d) => { d.objects[0].owner = 9; })[0]?.path).toBe('$.objects[0].owner');
    expect(brokenOf('ford', (d) => { d.objects[0].at = [5]; })[0]?.path).toBe('$.objects[0].at');
  });
  it('an object team is a team a condition may name, and may not reuse a group or team id', () => {
    const i = at('ford', 'outpostLost');
    expect(brokenOf('ford', (d) => { d.triggers[i].when[1].team = 'ghost'; })[0]?.path).toBe(`$.triggers[${i}].when[1].team`);
    expect(brokenOf('ford', (d) => { d.objects[0].team = 'garrison'; })[0]?.path).toBe('$.objects[0].team');
  });
  it('a script player with both or neither of colorOf and color', () => {
    expect(brokenOf('pine-recon', (d) => { d.players[1].colorOf = 1; })).toEqual([{ path: '$.players[1]', message: 'a script player has either "colorOf" or "color", not both' }]);
    expect(brokenOf('pine-recon', (d) => { delete d.players[1].color; })[0]?.path).toBe('$.players[1]');
    expect(brokenOf('pine-recon', (d) => { d.players[1].color = 8; })[0]?.path).toBe('$.players[1].color');
    expect(brokenOf('pine-recon', (d) => { d.players[1].color = 0; })).toEqual([]);
  });
  it('"pick" only for the human player', () => {
    expect(brokenOf('ford', (d) => { d.players[1].general = 'pick'; })).toEqual([{ path: '$.players[1].general', message: '"pick" is the person\'s choice, so only the human player can have it' }]);
  });
  it('a bare human with nothing placed, and a base that is not "none"', () => {
    expect(brokenOf('pine-recon', (d) => { d.units = d.units.filter((g: any) => g.owner !== 1); })[0]?.path).toBe('$.players[0].base');
    expect(brokenOf('lift', (d) => { d.units = d.units.filter((g: any) => g.owner !== 1); })[0]?.path).toBe('$.players[0].base');
    expect(brokenOf('pine-recon', (d) => { d.players[0].base = 'some'; })[0]?.path).toBe('$.players[0].base');
    expect(brokenOf('ford', (d) => { d.players[1].base = 'none'; })[0]?.path).toBe('$.players[1].base');
  });
  it('an after that is not a list of ids, or names the mission itself', () => {
    expect(brokenOf('ford', (d) => { d.after = 'landfall'; })).toEqual([{ path: '$.after', message: 'needs a list of mission ids' }]);
    expect(brokenOf('ford', (d) => { d.after = ['../x']; })[0]?.path).toBe('$.after[0]');
    expect(brokenOf('ford', (d) => { d.after = ['ford']; })).toEqual([{ path: '$.after[0]', message: 'a mission cannot come after itself' }]);
  });
});

describe('after names real missions of this act or an earlier one', () => {
  it('the committed ones do', () => {
    for (const f of missionFiles(repo)) expect(checkAfter(repo, f, JSON.parse(readFileSync(f, 'utf8')) as MissionDoc), f).toEqual([]);
  });
  it('an id that is no committed mission is refused', () => {
    expect(checkAfter(repo, 'x.json', { id: 'x', act: 1, after: ['landfall', 'ghost'] } as MissionDoc)).toEqual(['x.json: $.after[1]: "ghost" is not a committed mission']);
  });
  it('a later act is refused', () => {
    expect(checkAfter(repo, 'x.json', { id: 'x', act: 0, after: ['landfall'] } as MissionDoc)).toEqual(['x.json: $.after[0]: "landfall" is in act 1, later than this mission\'s act 0']);
  });
  it('a mission with no after has nothing to check', () => { expect(checkAfter(repo, 'x.json', { id: 'x', act: 1 } as MissionDoc)).toEqual([]); });
});

// ---- the spacing standard (docs/plans/campaign-rework.md 1.1, A3): S1 enemy base, S2 first hostile
const spMap = (width: number, starts: [number, number][]): MissionContext['map'] => ({ bounds: { minX: 0, minY: 0, maxX: width, maxY: width }, starts: starts.length, startPositions: starts.map(([x, y]) => ({ x, y })), passable: () => true });
const redcutStarts: [number, number][] = [[800, 800], [800, 4000], [4000, 4000], [4000, 800]];
const spacing = (id: string, map: MissionContext['map'], edit: (d: any) => void = () => {}, weaponRange?: (t: string) => number): { path: string; message: string }[] => {
  const d = doc(id) as any;
  edit(d);
  return faults(d, { templates: templateIds(repo), words: readWords(repo, id).ids, spacing: true, ...rulesLookups(repo), ...(weaponRange === undefined ? {} : { weaponRange }), map });
};

describe('the spacing standard is checked', () => {
  it('all five Act 1 missions meet it on their real maps', async () => {
    for (const id of ['landfall', 'ford', 'pine-recon', 'lift', 'dark-harbour']) expect(await checkMissionFile(repo, `${repo}content/campaign/act1/${id}.json`, templateIds(repo)), id).toEqual([]);
  });
  it('a campaign mission on a map below 3,200 wide is refused', () => {
    expect(spacing('landfall', spMap(2000, redcutStarts))).toContainEqual({ path: '$.map.core', message: 'the map is 2000 wide; a campaign mission needs a map at least 3,200 wide (spacing standard)' });
  });
  it('S1: a hostile AI start too near the player is refused, naming the start', () => {
    expect(spacing('landfall', spMap(4800, redcutStarts))).toEqual([]);
    const near = spacing('landfall', spMap(4800, [[800, 800], [800, 4000], [4000, 4000], [2800, 800]]));
    expect(near).toEqual([{ path: '$.players[1].start', message: 'the enemy base (start 4) is 2000 from your start; the spacing standard (S1) needs at least 3200 on this 4800-wide map' }]);
  });
  it('S2: a hostile team spawned too near the start is refused, naming the spawn action', () => {
    const e = spacing('landfall', spMap(4800, redcutStarts), (d) => { d.areas[2].circle = [1700, 800, 120]; });
    expect(e).toEqual([{ path: '$.triggers[6].do[0].at', message: 'the spawn of hostile team "probe" at "kilnGate" is 900 from your start; the spacing standard (S2) needs at least 1500 on this 4800-wide map' }]);
  });
  it('S2: twice the longest weapon range counts when it is more than the table', () => {
    const edit = (d: any): void => { d.areas[2].circle = [2400, 800, 120]; }; // 1,600 from the start
    expect(spacing('landfall', spMap(4800, redcutStarts), edit, () => 700)).toEqual([]); // 2 x 700 = 1,400 and the table's 1,500 are both met
    expect(spacing('landfall', spMap(4800, redcutStarts), edit, () => 900)).toEqual([{ path: '$.triggers[6].do[0].at', message: 'the spawn of hostile team "probe" at "kilnGate" is 1600 from your start; the spacing standard (S2) needs at least 1800 on this 4800-wide map' }]);
  });
  it('S2 in a mission with no base: a hostile Pyre 700 from the drop is refused', () => {
    const e = spacing('pine-recon', spMap(3200, [[500, 500], [2700, 2700]]), (d) => { d.objects = [{ team: 'batteryA', owner: 2, template: 'u2050.Pyre', at: [720, 1420] }]; });
    const mine = e.filter((x) => x.path === '$.objects[0].at');
    expect(mine).toHaveLength(1);
    expect(mine[0]!.message).toMatch(/is 700 from your start; the spacing standard \(S2\) needs at least 1200/);
  });
  it('without the spacing flag nothing of it is checked', () => {
    const d = doc('landfall');
    expect(faults(d, { templates: templateIds(repo), words: readWords(repo, 'landfall').ids, map: spMap(2000, redcutStarts) })).not.toContainEqual(expect.objectContaining({ path: '$.map.core' }));
  });
});

describe('marks', () => {
  it('refuses a mark with an unknown objective or area, a point with no radius, or one off the map', () => {
    const paths = broken((d) => {
      d.marks = [{ while: ['nope'], at: 'nowhere' }, { while: ['establish'], at: [100, 100] }, { while: ['establish'], at: [-5000, 100], r: 50 }, { while: [], after: ['gone'], at: 'haulYard' }];
    }).map((f) => f.path);
    expect(paths).toEqual(['$.marks[0].while', '$.marks[0].at', '$.marks[1].r', '$.marks[2].at', '$.marks[3].while', '$.marks[3].after']);
  });
});
