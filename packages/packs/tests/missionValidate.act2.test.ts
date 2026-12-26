// The Act 2 refusals of the mission validator (docs/plans/campaign-act2.md section 3): each broken variant is refused with its path, and the valid form of each is clean.
// A broken copy of Act 1's landfall.json is the fixture, so every other part of the mission is known to be clean.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateMission } from '../src/missionValidate';
import type { MissionContext } from '../src/missionValidate';
import { readWords, rulesLookups, templateIds } from '../../../tools/content/lib/missions';

const repo = new URL('../../../', import.meta.url).pathname;
const TPL = 'u2050.Warden';
const landfall = (): any => JSON.parse(readFileSync(`${repo}content/campaign/act1/landfall.json`, 'utf8'));
/** A 5000 square stand-in map with rock at (4400..4500, 4400..4500). */
const ctx = (): MissionContext => ({
  templates: templateIds(repo),
  words: readWords(repo, 'landfall').ids,
  map: { bounds: { minX: 0, minY: 0, maxX: 5000, maxY: 5000 }, starts: 4, passable: (x, y) => !(x >= 4400 && x <= 4500 && y >= 4400 && y <= 4500) },
});
/** Applies `edit` to a fresh landfall and returns what the validator refuses. */
const faults = (edit: (d: any) => void = () => {}): { path: string; message: string }[] => {
  const d = landfall();
  edit(d);
  return validateMission(d, ctx()).errors;
};
/** The 4,800 wide spacing check, with landfall's start 1 at (800, 800). */
const spaced = (edit: (d: any) => void): { path: string; message: string }[] => {
  const d = landfall();
  edit(d);
  const starts = [{ x: 800, y: 800 }, { x: 800, y: 4000 }, { x: 4000, y: 4000 }, { x: 4000, y: 800 }];
  const map = { bounds: { minX: 0, minY: 0, maxX: 4800, maxY: 4800 }, starts: 4, startPositions: starts, passable: () => true };
  return validateMission(d, { templates: templateIds(repo), words: readWords(repo, 'landfall').ids, spacing: true, ...rulesLookups(repo), map }).errors;
};
/** Replaces the conditions of trigger 2 (`established`) with `when`. */
const whenOf = (when: unknown[]) => (d: any): void => { d.triggers[2].when = when; };

describe('a player may deny templates only when it is the human', () => {
  it('a deny entry that is not a unit template is refused, naming the entry', () => {
    expect(faults((d) => { d.players[0].deny = ['u2050.Nope']; })).toContainEqual({ path: '$.players[0].deny[0]', message: '"u2050.Nope" is not a unit template' });
  });
  it('deny on a player who is not human is refused', () => {
    expect(faults((d) => { d.players[1].deny = [TPL]; })).toContainEqual({ path: '$.players[1].deny', message: 'only the human player can have "deny"' });
  });
  it('a deny list of real templates on the human is clean', () => {
    expect(faults((d) => { d.players[0].deny = [TPL]; })).toEqual([]);
  });
});

describe('owns counts a template or a team, not both and not neither', () => {
  it('owns with both template and team is refused at the condition', () => {
    expect(faults(whenOf([{ type: 'owns', player: 1, template: TPL, team: 'landingParty', count: 1 }]))).toContainEqual({ path: '$.triggers[2].when[0]', message: 'needs exactly one of "template" and "team"' });
  });
  it('owns with neither template nor team is refused at the condition', () => {
    expect(faults(whenOf([{ type: 'owns', player: 1, count: 1 }]))).toContainEqual({ path: '$.triggers[2].when[0]', message: 'needs exactly one of "template" and "team"' });
  });
  it('owns with a team that is not a team of the mission is refused, naming the team', () => {
    expect(faults(whenOf([{ type: 'owns', player: 1, team: 'nobody', count: 1 }]))).toContainEqual({ path: '$.triggers[2].when[0].team', message: 'unknown team "nobody"' });
  });
  it('owns with a team the mission has is clean', () => {
    expect(faults(whenOf([{ type: 'owns', player: 1, team: 'landingParty', count: 1 }]))).toEqual([]);
  });
});

describe('atLeast takes a list of untimed conditions and a count in range', () => {
  it('a timed areaHas inside atLeast is refused', () => {
    expect(faults(whenOf([{ type: 'atLeast', count: 1, of: [{ type: 'areaHas', area: 'landing', player: 1, count: 1, forSeconds: 5 }] }]))).toContainEqual({
      path: '$.triggers[2].when[0].of[0].forSeconds',
      message: 'a timed areaHas may only stand directly in a trigger\'s "when", not inside "any", "not" or "atLeast"',
    });
  });
  it('a timed owns inside atLeast is refused', () => {
    expect(faults(whenOf([{ type: 'atLeast', count: 1, of: [{ type: 'owns', player: 1, template: TPL, count: 1, forSeconds: 5 }] }]))).toContainEqual({
      path: '$.triggers[2].when[0].of[0].forSeconds',
      message: 'a timed owns may only stand directly in a trigger\'s "when", not inside "any", "not" or "atLeast"',
    });
  });
  it('a count of 0 is refused', () => {
    expect(faults(whenOf([{ type: 'atLeast', count: 0, of: [{ type: 'owns', player: 1, template: TPL, count: 1 }, { type: 'owns', player: 1, team: 'landingParty', count: 1 }] }]))).toContainEqual({
      path: '$.triggers[2].when[0].count',
      message: 'needs a whole number from 1 to 2, the length of "of"',
    });
  });
  it('a count above the length of the list is refused', () => {
    expect(faults(whenOf([{ type: 'atLeast', count: 3, of: [{ type: 'owns', player: 1, template: TPL, count: 1 }, { type: 'owns', player: 1, team: 'landingParty', count: 1 }] }]))).toContainEqual({
      path: '$.triggers[2].when[0].count',
      message: 'needs a whole number from 1 to 2, the length of "of"',
    });
  });
  it('an empty list is refused', () => {
    expect(faults(whenOf([{ type: 'atLeast', count: 1, of: [] }]))).toContainEqual({ path: '$.triggers[2].when[0].of', message: 'needs a list of conditions' });
  });
  it('an atLeast of untimed conditions, with a count in range, is clean', () => {
    expect(faults(whenOf([{ type: 'atLeast', count: 1, of: [{ type: 'owns', player: 1, template: TPL, count: 1 }, { type: 'owns', player: 1, team: 'landingParty', count: 1 }] }]))).toEqual([]);
  });
});

describe('areaHas takes a team or a template, not both', () => {
  it('areaHas with a team and a template is refused at the template', () => {
    expect(faults(whenOf([{ type: 'areaHas', area: 'landing', team: 'landingParty', template: TPL, count: 1 }]))).toContainEqual({
      path: '$.triggers[2].when[0].template',
      message: 'a team counts all its members, so "template" is only for a player',
    });
  });
  it('areaHas with a player and a template is clean', () => {
    expect(faults(whenOf([{ type: 'areaHas', area: 'landing', player: 1, template: TPL, count: 1 }]))).toEqual([]);
  });
});

describe('an area shown on the ground is marked true, or not at all', () => {
  it('shown: false is refused, naming the area', () => {
    expect(faults((d) => { d.areas[0].shown = false; })).toContainEqual({ path: '$.areas[0].shown', message: 'needs true, or leave it out' });
  });
  it('shown: true is clean', () => {
    expect(faults((d) => { d.areas[0].shown = true; })).toEqual([]);
  });
});

describe('objects: owner 0 is neutral, and skipped by spacing', () => {
  it('an owner that is neither a player nor 0 is refused at the object', () => {
    expect(faults((d) => { d.objects = [{ team: 'props', owner: 7, template: TPL, at: [1000, 900] }]; })).toContainEqual({
      path: '$.objects[0].owner',
      message: 'slot 7 is not a player (0 is neutral)',
    });
  });
  it('a neutral object (owner 0) is accepted', () => {
    expect(faults((d) => { d.objects = [{ team: 'props', owner: 0, template: TPL, at: [1000, 900] }]; })).toEqual([]);
  });
  it('the spacing check skips a neutral object that would be too near the start', () => {
    expect(spaced((d) => { d.objects = [{ team: 'props', owner: 0, template: TPL, at: [900, 800] }]; }).filter((e) => e.path.startsWith('$.objects'))).toEqual([]);
  });
  it('the same object owned by a hostile player is spaced, so the skip is the owner and not the place', () => {
    expect(spaced((d) => { d.objects = [{ team: 'probeWreck', owner: 2, template: TPL, at: [900, 800] }]; })).toContainEqual({
      path: '$.objects[0].at',
      message: 'the hostile u2050.Warden is 100 from your start; the spacing standard (S2) needs at least 1500 on this 4800-wide map',
    });
  });
});

describe('setup.overrideTheft (the theft switch)', () => {
  const JACK = 'u2050.Ability_JackJackOverride';
  it('a power with a list of kinds is clean, and so is a mission without it', () => {
    expect(faults((d) => { d.setup.overrideTheft = { power: JACK, kinds: ['vehicle'] }; })).toEqual([]);
    expect(faults()).toEqual([]);
  });
  it('each broken form is refused with its path', () => {
    expect(faults((d) => { d.setup.overrideTheft = 'yes'; })).toContainEqual({ path: '$.setup.overrideTheft', message: 'needs { power, kinds }' });
    expect(faults((d) => { d.setup.overrideTheft = { kinds: ['vehicle'] }; }).map((e) => e.path)).toContain('$.setup.overrideTheft.power');
    expect(faults((d) => { d.setup.overrideTheft = { power: JACK, kinds: [] }; }).map((e) => e.path)).toContain('$.setup.overrideTheft.kinds');
    expect(faults((d) => { d.setup.overrideTheft = { power: JACK, kinds: ['vehicle', 'vehicle'] }; })).toContainEqual({ path: '$.setup.overrideTheft.kinds', message: 'lists a kind twice' });
    expect(faults((d) => { d.setup.overrideTheft = { power: JACK, kinds: ['vehicle'], extra: 1 }; }).map((e) => e.path)).toContain('$.setup.overrideTheft.extra');
  });
});
