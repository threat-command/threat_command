// Track S: the validator accepts `not` and the timed `areaHas` (forSeconds, timer), and refuses them where they cannot work.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateMission } from '../src/missionValidate';
import type { MissionDoc } from '../src/mission';

const base = (): any => JSON.parse(readFileSync(new URL('content/campaign/act1/landfall.json', new URL('../../../', import.meta.url)), 'utf8')) as MissionDoc;
const area = (d: any): string => d.areas[0].id;
/** The mission with one more trigger whose `when` is `when`, and a declared shown timer "uplink". */
const withWhen = (when: (d: any) => unknown[]): any => {
  const d = base();
  d.timers = [...(d.timers ?? []), { id: 'uplink', shown: true }];
  d.triggers.push({ id: 'extra', when: when(d), do: [{ type: 'objective', id: d.objectives[0].id, state: 'active' }] });
  return d;
};
const faults = (d: unknown): { path: string; message: string }[] => validateMission(d, {}).errors;
const lastWhen = (d: any): string => `$.triggers[${d.triggers.length - 1}].when`;

describe('validateMission: not and the timed areaHas', () => {
  it('the unchanged mission has no faults (the base for the rest)', () => { expect(faults(base())).toEqual([]); });

  it('accepts not, and a timed areaHas with a declared timer at the top of a when', () => {
    const d = withWhen((x) => [{ type: 'not', of: { type: 'areaHas', area: area(x), player: 1, count: 1 } }, { type: 'areaHas', area: area(x), player: 1, count: 1, forSeconds: 30, timer: 'uplink' }]);
    expect(faults(d)).toEqual([]);
  });

  it('refuses a timed areaHas inside any or not, naming forSeconds', () => {
    const a = withWhen((x) => [{ type: 'any', of: [{ type: 'areaHas', area: area(x), player: 1, count: 1, forSeconds: 5 }] }]);
    expect(faults(a).map((f) => f.path)).toEqual([`${lastWhen(a)}[0].of[0].forSeconds`]);
    const n = withWhen((x) => [{ type: 'not', of: { type: 'areaHas', area: area(x), player: 1, count: 1, forSeconds: 5 } }]);
    expect(faults(n).map((f) => f.path)).toEqual([`${lastWhen(n)}[0].of.forSeconds`]);
  });

  it('refuses a bad forSeconds, a timer without forSeconds, an undeclared timer, and a not with nothing in it', () => {
    const zero = withWhen((x) => [{ type: 'areaHas', area: area(x), player: 1, count: 1, forSeconds: 0 }]);
    expect(faults(zero).map((f) => f.path)).toEqual([`${lastWhen(zero)}[0].forSeconds`]);
    const lone = withWhen((x) => [{ type: 'areaHas', area: area(x), player: 1, count: 1, timer: 'uplink' }]);
    expect(faults(lone).map((f) => f.path)).toEqual([`${lastWhen(lone)}[0].timer`]);
    const unknown = withWhen((x) => [{ type: 'areaHas', area: area(x), player: 1, count: 1, forSeconds: 5, timer: 'nope' }]);
    expect(faults(unknown).map((f) => f.path)).toEqual([`${lastWhen(unknown)}[0].timer`]);
    const empty = withWhen(() => [{ type: 'not' }]);
    expect(faults(empty).map((f) => f.path)).toEqual([`${lastWhen(empty)}[0].of`]);
  });

  it('a timerDone on a timer that only a hold starts is accepted', () => {
    const d = withWhen((x) => [{ type: 'areaHas', area: area(x), player: 1, count: 1, forSeconds: 5, timer: 'uplink' }, { type: 'timerDone', timer: 'uplink' }]);
    expect(faults(d)).toEqual([]);
  });
});
