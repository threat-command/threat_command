// The scrap-kit rule's choice (doctrine/scrapKits.ts): which kit a unit that takes kits waits for, from the plan's object lists. Expected values are written out; the unit and kit ids are the 2050 ones
// only because the test plays the part of a plan, the rule itself names none.
import { describe, expect, it } from 'vitest';
import type { ObjectView } from '../../src/contracts';
import { kitWishes, wantedKit } from '../../src/aiplayer/doctrine/scrapKits';

const lists = new Map<string, string[]>([
  ['Kit 0 K.He', ['U.Magpie']],
  ['Kit 0 K.Pierce', ['U.Rattler']],
  ['Kit 1 K.Plate', ['U.Magpie', 'U.Rattler']],
  ['Kit 2 K.Patch', ['U.Magpie', 'U.Rattler']],
  ['KitAnswer K.Flak', ['E.Jet', 'E.Heli']],
  ['Defenders', ['U.Magpie']], // an unrelated list is ignored
]);
const wishes = kitWishes(lists);
const cfg = (...kits: string[]) => ({ kits: kits.map((upgrade) => ({ upgrade, scrap: 100 })), fitAt: ['U.Shop'], fitRange: 150 });
const unit = (template: string, has: string[] = []): ObjectView => ({ template: { id: template }, upgrades: new Set(has) }) as unknown as ObjectView;
const never = (): boolean => false;

describe('scrap kit wishes (ai-roster D2)', () => {
  it('reads the ranks in order and the answers from the plan lists', () => {
    expect(wishes.defaults.map((d) => `${d.rank} ${d.kit}`)).toEqual(['0 K.He', '0 K.Pierce', '1 K.Plate', '2 K.Patch']);
    expect([...wishes.answers.keys()]).toEqual(['K.Flak']);
  });

  it('a unit waits for its first default it lacks, then the next, then none', () => {
    const c = cfg('K.He', 'K.Plate', 'K.Patch', 'K.Pierce');
    expect(wantedKit(unit('U.Magpie'), c, wishes, never)).toBe('K.He');
    expect(wantedKit(unit('U.Magpie', ['K.He']), c, wishes, never)).toBe('K.Plate');
    expect(wantedKit(unit('U.Magpie', ['K.He', 'K.Plate']), c, wishes, never)).toBe('K.Patch');
    expect(wantedKit(unit('U.Magpie', ['K.He', 'K.Plate', 'K.Patch']), c, wishes, never)).toBeNull();
  });

  it('a kit the unit does not take is never wanted, whatever the plan lists for other units', () => {
    expect(wantedKit(unit('U.Rattler'), cfg('K.Plate'), wishes, never)).toBe('K.Plate');
    expect(wantedKit(unit('U.Tank'), cfg('K.Plate'), wishes, never)).toBeNull(); // a unit the plan does not list
  });

  it('an answered kit comes before the defaults while the enemy fields a trigger, and only for a unit that takes it', () => {
    const c = cfg('K.Flak', 'K.Plate');
    const enemyHas = (templates: ReadonlySet<string>): boolean => templates.has('E.Jet');
    expect(wantedKit(unit('U.Rattler'), c, wishes, enemyHas)).toBe('K.Flak');
    expect(wantedKit(unit('U.Rattler', ['K.Flak']), c, wishes, enemyHas)).toBe('K.Plate');
    expect(wantedKit(unit('U.Rattler'), c, wishes, never)).toBe('K.Plate'); // no aircraft: the defaults
    expect(wantedKit(unit('U.Rattler'), cfg('K.Plate'), wishes, enemyHas)).toBe('K.Plate'); // takes no anti-air kit
  });
});
