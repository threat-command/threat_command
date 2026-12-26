// The Act 3 refusals of the mission validator (docs/plans/campaign-act3.md section 3, A5): `later` objects and the `placeObjects` action.
// A copy of Act 1's landfall.json is the fixture, so every other part of the mission is known to be clean.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateMission } from '../src/missionValidate';
import type { MissionContext } from '../src/missionValidate';
import { readWords, rulesLookups, templateIds } from '../../../tools/content/lib/missions';

const repo = new URL('../../../', import.meta.url).pathname;
const SENTINEL = 'u2050.Sentinel';
const landfall = (): any => JSON.parse(readFileSync(`${repo}content/campaign/act1/landfall.json`, 'utf8'));
const plain = (): MissionContext => ({
  templates: templateIds(repo),
  words: readWords(repo, 'landfall').ids,
  map: { bounds: { minX: 0, minY: 0, maxX: 5000, maxY: 5000 }, starts: 4, passable: () => true },
});
/** The 4,800 wide spacing check (S1 3200, S2 1500), with landfall's start 1 at (800, 800). */
const spacedCtx = (): MissionContext => {
  const startPositions = [{ x: 800, y: 800 }, { x: 800, y: 4000 }, { x: 4000, y: 4000 }, { x: 4000, y: 800 }];
  return { ...plain(), spacing: true, ...rulesLookups(repo), map: { bounds: { minX: 0, minY: 0, maxX: 4800, maxY: 4800 }, starts: 4, startPositions, passable: () => true } };
};
/** Adds one later Sentinel under team "sentinels" and a placeObjects for it at the end of trigger 0. Returns the index of the object. */
const withLater = (d: any, at: [number, number] = [2500, 2500], owner = 2): number => {
  d.objects = [...(d.objects ?? []), { team: 'sentinels', owner, template: SENTINEL, at, later: true }];
  d.triggers[0].do.push({ type: 'placeObjects', team: 'sentinels' });
  return d.objects.length - 1;
};
const faults = (edit: (d: any) => void, ctx: MissionContext = plain()): { path: string; message: string }[] => {
  const d = landfall();
  edit(d);
  return validateMission(d, ctx).errors;
};
const place = (team: string) => ({ type: 'placeObjects', team });
const base = landfall();
const nObjects: number = base.objects?.length ?? 0;
const nDo0: number = base.triggers[0].do.length;
const nDo1: number = base.triggers[1].do.length;

describe('later objects and placeObjects (A5)', () => {
  it('a later object placed by exactly one placeObjects is clean, with or without spacing', () => {
    expect(faults((d) => withLater(d))).toEqual([]);
    expect(faults((d) => withLater(d), spacedCtx())).toEqual([]);
  });
  it('a team mixing start and later objects is clean', () => {
    expect(faults((d) => {
      withLater(d);
      d.objects.push({ team: 'sentinels', owner: 2, template: SENTINEL, at: [2600, 2500] });
    })).toEqual([]);
  });
  it('a later that is not true is refused', () => {
    const f = faults((d) => { d.objects = [{ team: 'sentinels', owner: 2, template: SENTINEL, at: [2500, 2500], later: 'yes' }]; });
    expect(f).toContainEqual({ path: '$.objects[0].later', message: 'needs true, got "yes"' });
  });
  it('a placeObjects whose team has no later object is refused', () => {
    const f = faults((d) => {
      d.objects = [...(d.objects ?? []), { team: 'props', owner: 0, template: SENTINEL, at: [2500, 2500] }];
      d.triggers[0].do.push(place('props'));
    });
    expect(f).toContainEqual({ path: `$.triggers[0].do[${nDo0}].team`, message: 'team "props" has no "later" object to place' });
  });
  it('a team with later objects that no placeObjects names is refused', () => {
    const f = faults((d) => { withLater(d); d.triggers[0].do.pop(); });
    expect(f).toContainEqual({ path: `$.objects[${nObjects}].team`, message: 'team "sentinels" has "later" objects that no placeObjects names' });
  });
  it('two placeObjects naming one team are refused at the second', () => {
    const f = faults((d) => { withLater(d); d.triggers[1].do.push(place('sentinels')); });
    expect(f).toContainEqual({ path: `$.triggers[1].do[${nDo1}].team`, message: 'team "sentinels" is placed by more than one placeObjects' });
  });
  it('a placeObjects naming an unknown team is refused', () => {
    const f = faults((d) => d.triggers[0].do.push(place('ghosts')));
    expect(f).toContainEqual({ path: `$.triggers[0].do[${nDo0}].team`, message: 'unknown team "ghosts"' });
  });
  it('a hostile later Sentinel 1,000 from a base start is refused under S2, not S1', () => {
    const f = faults((d) => withLater(d, [1800, 800]), spacedCtx());
    expect(f).toContainEqual({ path: `$.objects[${nObjects}].at`, message: 'the hostile u2050.Sentinel is 1000 from your start; the spacing standard (S2) needs at least 1500 on this 4800-wide map' });
  });
  it('a hostile later Sentinel past S2 but short of S1 is clean; the same one placed at the start is refused under S1', () => {
    expect(faults((d) => withLater(d, [2800, 800]), spacedCtx())).toEqual([]);
    const f = faults((d) => { const i = withLater(d, [2800, 800]); delete d.objects[i].later; d.triggers[0].do.pop(); }, spacedCtx());
    expect(f.map((e) => e.message)).toContainEqual(expect.stringContaining('(S1)'));
  });
  it('a neutral later object is exempt from spacing', () => {
    expect(faults((d) => withLater(d, [900, 800], 0), spacedCtx())).toEqual([]);
  });
});
