// The Act 4 refusals of the mission validator (docs/plans/campaign-act4.md section 3, E2): the brownout condition, the side pick (`sides`, `faction: "pick"`, `side` lists),
// and the check of every side's projection as a whole mission. A copy of Act 1's landfall.json is the fixture, so every other part of the mission is known to be clean.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateMission } from '../src/missionValidate';
import type { MissionContext } from '../src/missionValidate';
import { checkMissions, readWords, rulesLookups, templateIds } from '../../../tools/content/lib/missions';

const repo = new URL('../../../', import.meta.url).pathname;
const FACTIONS = new Set(['argent', 'kiln', 'fray', 'null-directive']);
const landfall = (): any => JSON.parse(readFileSync(`${repo}content/campaign/act1/landfall.json`, 'utf8'));
const cards = readWords(repo, 'landfall').ids;
const plain = (words: ReadonlySet<string> = cards): MissionContext => ({
  templates: templateIds(repo),
  words,
  factions: FACTIONS,
  map: { bounds: { minX: 0, minY: 0, maxX: 5000, maxY: 5000 }, starts: 6, passable: () => true },
});
/** The six-start 6,000 wide map of the plan (S1 3,800, S2 1,800). */
const spaced = (): MissionContext => ({
  ...plain(),
  spacing: true,
  ...rulesLookups(repo),
  map: {
    bounds: { minX: 0, minY: 0, maxX: 6000, maxY: 6000 },
    starts: 6,
    startPositions: [{ x: 3000, y: 800 }, { x: 1094.7, y: 1900 }, { x: 1094.7, y: 4100 }, { x: 3000, y: 5200 }, { x: 4905.3, y: 4100 }, { x: 4905.3, y: 1900 }],
    passable: () => true,
  },
});
/** Landfall turned into a three-sided pick: the human's faction is picked, and the enemy AI (slot 2) is Kiln for Argent, Argent for the others, at the same start. */
const picked = (): any => {
  const d = landfall();
  d.sides = ['argent', 'kiln', 'fray'];
  d.players[0].faction = 'pick';
  const [me, ai, script] = d.players;
  d.players = [me, { ...ai, faction: 'kiln', side: ['argent'] }, { ...ai, faction: 'argent', side: ['kiln', 'fray'] }, script];
  return d;
};
const faults = (edit: (d: any) => void, ctx: MissionContext = plain(), make: () => any = picked): { path: string; message: string }[] => {
  const d = make();
  edit(d);
  return validateMission(d, ctx).errors;
};
const at = (errs: { path: string }[], path: string) => errs.filter((e) => e.path === path);

describe('the side pick (sides, faction "pick", side lists)', () => {
  it('a three-sided pick whose slot 2 is two entries with disjoint side lists is clean', () => {
    expect(validateMission(picked(), plain()).errors).toEqual([]);
  });
  it('two entries sharing a slot with overlapping side lists are refused, naming the side', () => {
    const e = faults((d) => { d.players[2].side = ['kiln', 'argent']; });
    expect(e.some((x) => x.path === '$.players[2].slot' && /^\[side argent\].*slot 2 is used twice/.test(x.message))).toBe(true);
  });
  it('a shared slot with no side lists is still refused', () => {
    const e = faults((d) => { delete d.players[1].side; delete d.players[2].side; });
    expect(e.some((x) => /slot 2 is used twice/.test(x.message))).toBe(true);
  });
  it('sides with fewer than two entries, a repeat or an unknown faction are refused', () => {
    expect(at(faults((d) => { d.sides = ['argent']; d.players = d.players.filter((p: any) => p.side === undefined); }), '$.sides').length).toBe(1);
    expect(at(faults((d) => { d.sides = ['argent', 'kiln', 'argent']; }), '$.sides[2]').some((x) => /twice/.test(x.message))).toBe(true);
    expect(at(faults((d) => { d.sides = ['argent', 'zorp']; }), '$.sides[1]').length).toBe(1);
    expect(at(faults((d) => { d.sides = 'argent'; }), '$.sides').length).toBe(1);
  });
  it('faction "pick" without sides is refused', () => {
    const e = faults((d) => { delete d.sides; d.players = d.players.filter((p: any) => p.side === undefined); });
    expect(at(e, '$.players[0].faction').length).toBe(1);
  });
  it('faction "pick" on a player that is not the human is refused', () => {
    const e = faults((d) => { d.players[1].faction = 'pick'; });
    expect(at(e, '$.players[1].faction').length).toBe(1);
  });
  it('a side list without sides, naming an unlisted side, empty or repeating, is refused at its own path', () => {
    expect(at(faults((d) => { d.units[0].side = ['argent']; }, plain(), landfall), '$.units[0].side').length).toBe(1);
    expect(at(faults((d) => { d.units[0].side = ['argent', 'zorp']; }), '$.units[0].side[1]').length).toBe(1);
    expect(at(faults((d) => { d.triggers[0].side = []; }), '$.triggers[0].side').length).toBe(1);
    expect(at(faults((d) => { d.teams = [{ id: 'x', owner: 2, units: [], side: ['kiln', 'kiln'] }]; }), '$.teams[0].side[1]').length).toBe(1);
    expect(at(faults((d) => { d.objects = [{ team: 'o', owner: 0, template: 'u2050.Sentinel', at: [100, 100], side: 'kiln' }]; }), '$.objects[0].side').length).toBe(1);
  });
  it('a side list on units and triggers that names listed sides is clean', () => {
    expect(faults((d) => {
      d.units[0].side = ['argent', 'kiln', 'fray'];
      d.triggers.push({ id: 'extra', side: ['fray'], when: [{ type: 'time', atLeast: 9 }], do: [{ type: 'setFlag', name: 'x' }] });
    })).toEqual([]);
  });
});

describe('every side is validated as a whole mission', () => {
  it('a fault in one side only is prefixed with that side and keeps the original path', () => {
    const e = faults((d) => { d.units = [{ ...d.units[0], side: ['argent', 'fray'] }, { ...d.units[0], team: 'kilnParty', owner: 9, side: ['kiln'] }]; });
    expect(e).toEqual([{ path: '$.units[1].owner', message: '[side kiln] slot 9 is not a player' }]);
  });
  it('a fault every side shares is reported once, with no prefix', () => {
    expect(faults((d) => { d.version = 0; })).toEqual([{ path: '$.version', message: 'needs a whole number of 1 or more' }]);
  });
  it('a Kiln-pick projection with a hostile start 2,200 away is refused under S1, for kiln only', () => {
    const d = picked();
    // Kiln's enemy (an Argent AI in slot 2) now sits at start 2, 2,200 from start 1; the other sides keep start 4 (4,400 away)
    d.players[2] = { ...d.players[2], side: ['fray'] };
    d.players.push({ ...d.players[1], faction: 'argent', side: ['kiln'], start: 2 });
    const e = validateMission(d, spaced()).errors.filter((x) => /S1/.test(x.message));
    expect(e.map((x) => x.path)).toEqual(['$.players[4].start']);
    expect(e[0]?.message).toMatch(/^\[side kiln\] the enemy base \(start 2\) is 2200 from your start/);
  });
  it('brief.<side> stands in for brief, and debrief.win.<side> for debrief.win', () => {
    const words = new Set([...cards].filter((k) => k !== 'landfall.brief' && k !== 'landfall.debrief.win'));
    const none = validateMission(picked(), plain(words)).errors.filter((x) => /landfall\.brief"/.test(x.message));
    // all three sides lack it: one fault, unprefixed
    expect(none).toEqual([{ path: '$.words', message: 'the words have no card "landfall.brief"' }]);
    for (const s of ['argent', 'kiln', 'fray']) words.add(`landfall.brief.${s}`);
    words.add('landfall.debrief.win.argent');
    words.add('landfall.debrief.win.kiln');
    const e = validateMission(picked(), plain(words)).errors;
    expect(e).toEqual([{ path: '$.words', message: '[side fray] the words have no card "landfall.debrief.win"' }]);
  });
});

describe('the brownout condition', () => {
  const when = (cond: any) => (d: any): void => { d.timers.push({ id: 'hold', shown: false }); d.triggers[0].when.push(cond); };
  const run = (cond: any) => faults(when(cond), plain(), landfall);
  const P = '$.triggers[0].when[1]';
  it('a brownout on a player is clean: untimed, timed at the top of a trigger with a declared timer, or untimed inside any', () => {
    expect(run({ type: 'brownout', player: 1 })).toEqual([]);
    expect(run({ type: 'brownout', player: 2, forSeconds: 30, timer: 'hold' })).toEqual([]);
    expect(run({ type: 'any', of: [{ type: 'brownout', player: 1 }, { type: 'time', atLeast: 5 }] })).toEqual([]);
  });
  it('naming no slot, or a slot that is not a player, is refused', () => {
    expect(at(run({ type: 'brownout' }), `${P}.player`).length).toBe(1);
    expect(at(run({ type: 'brownout', player: 9 }), `${P}.player`).length).toBe(1);
  });
  it('a timer without forSeconds, an undeclared timer and a bad forSeconds are refused', () => {
    expect(at(run({ type: 'brownout', player: 1, timer: 'hold' }), `${P}.timer`).length).toBe(1);
    expect(at(run({ type: 'brownout', player: 1, forSeconds: 20, timer: 'nope' }), `${P}.timer`).length).toBe(1);
    expect(at(run({ type: 'brownout', player: 1, forSeconds: 0 }), `${P}.forSeconds`).length).toBe(1);
  });
  it('a timed brownout inside any, not or atLeast is refused', () => {
    const timed = { type: 'brownout', player: 1, forSeconds: 20 };
    expect(at(run({ type: 'any', of: [timed] }), `${P}.of[0].forSeconds`).length).toBe(1);
    expect(at(run({ type: 'not', of: timed }), `${P}.of.forSeconds`).length).toBe(1);
    expect(at(run({ type: 'atLeast', count: 1, of: [timed] }), `${P}.of[0].forSeconds`).length).toBe(1);
  });
  it('a timed brownout starts its shown timer, so timerDone on it is clean', () => {
    const e = faults((d) => {
      d.timers.push({ id: 'hold', shown: false });
      d.triggers[0].when.push({ type: 'brownout', player: 1, forSeconds: 10, timer: 'hold' });
      d.triggers[1].when.push({ type: 'timerDone', timer: 'hold' });
    }, plain(), landfall);
    expect(e).toEqual([]);
  });
});

describe('the committed missions', () => {
  it('every committed mission, every side included, is clean', async () => {
    expect(await checkMissions(repo)).toEqual([]);
  });
});
