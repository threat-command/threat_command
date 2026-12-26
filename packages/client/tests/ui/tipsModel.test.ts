// The first-time tips' rules (2050 review step 6, H3): which event earns which card, that a card shows once, and that nothing shows while tips are off.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import { HACK_UPLINK_UPGRADE, TIP_IDS, TipsModel, tipOf } from '../../src/ui/tipsModel';
import type { TipId, TipStore } from '../../src/ui/tipsModel';
import { HelpBook, keyLabelsFrom } from '../../src/ui/helpModel';

const ME = 1;
const OTHER = 2;

const brownout = (player: number, tier: 0 | 1 | 2 | 3): SimEvent => ({ type: 'brownoutTierChanged', tick: 10, player, tier, previous: 0 });
const powerFlag = (player: number, brownOut: boolean): SimEvent => ({ type: 'powerChanged', tick: 10, player, production: 5, consumption: 9, brownOut });
const hack = (target: number, by: number): SimEvent => ({ type: 'hackIncoming', tick: 20, target, by, category: 'power', durationTicks: 300 });
const upgrade = (player: number, id: string): SimEvent => ({ type: 'upgradeCompleted', tick: 30, player, target: null, upgrade: id });
const rank = (player: number, level: number): SimEvent => ({ type: 'rankChanged', tick: 40, player, level });
const ready = (player: number): SimEvent => ({ type: 'specialPowerReady', tick: 50, player, power: 'u2050.Power_X', source: 7 });
const box = (truck: number, stock: number): SimEvent => ({ type: 'boxGained', tick: 60, truck, dock: 3, boxes: 1, stock });

/** A store that keeps what it is told, as the browser's storage does between visits. */
function memoryStore(seen: string[] = [], on = true): TipStore & { seenIds: string[]; on: boolean } {
  const store = {
    seenIds: seen,
    on,
    seen: () => store.seenIds,
    markSeen: (id: TipId) => { store.seenIds = [...store.seenIds, id]; },
    enabled: () => store.on,
  };
  return store;
}

describe('the card an event earns', () => {
  const owner = (o: number): number | undefined => (o === 100 ? ME : o === 200 ? OTHER : undefined);

  it('maps each trigger to its card, for the viewer only', () => {
    expect(tipOf(brownout(ME, 1), ME)).toBe('brownout');
    expect(tipOf(brownout(ME, 0), ME)).toBeNull(); // tier back to none is recovery, not a brown-out
    expect(tipOf(brownout(OTHER, 2), ME)).toBeNull();
    expect(tipOf(powerFlag(ME, true), ME)).toBe('brownout'); // the factions without tiers
    expect(tipOf(powerFlag(ME, false), ME)).toBeNull();
    expect(tipOf(hack(ME, OTHER), ME)).toBe('hack-incoming');
    expect(tipOf(hack(OTHER, ME), ME)).toBeNull(); // a hack you launched is not an incoming one
    expect(tipOf(upgrade(ME, 'u2050.Upgrade_HackUplink'), ME)).toBe('hack-uplink');
    expect(tipOf(upgrade(ME, 'u2050.Upgrade_Firewall1'), ME)).toBeNull();
    expect(tipOf(upgrade(OTHER, 'u2050.Upgrade_HackUplink'), ME)).toBeNull();
    expect(tipOf(rank(ME, 2), ME)).toBe('rank');
    expect(tipOf(rank(ME, 1), ME)).toBeNull();
    expect(tipOf(rank(OTHER, 2), ME)).toBeNull();
    expect(tipOf(ready(ME), ME)).toBe('power-ready');
    expect(tipOf(ready(OTHER), ME)).toBeNull();
    expect(tipOf(box(100, 0), ME, owner)).toBe('dock-dry');
    expect(tipOf(box(100, 4), ME, owner)).toBeNull(); // boxes left
    expect(tipOf(box(200, 0), ME, owner)).toBeNull(); // somebody else's gatherer
    expect(tipOf(box(999, 0), ME, owner)).toBeNull(); // unknown gatherer
  });

  it('names the Hack Uplink upgrade of the shipped rules', () => {
    expect(HACK_UPLINK_UPGRADE).toBe('u2050.Upgrade_HackUplink');
  });

  it('has seven cards', () => {
    expect([...TIP_IDS]).toEqual(['start', 'brownout', 'hack-incoming', 'hack-uplink', 'rank', 'power-ready', 'dock-dry']);
  });
});

describe('the cards a stream of events shows', () => {
  it('shows each card the first time only, in the order the events came', () => {
    const model = new TipsModel(memoryStore());
    const stream = [ready(ME), brownout(ME, 1), hack(ME, OTHER), brownout(ME, 2), ready(ME), hack(ME, OTHER), rank(ME, 2), rank(ME, 3), brownout(OTHER, 1)];
    expect(model.feed(stream, ME)).toEqual(['power-ready', 'brownout', 'hack-incoming', 'rank']);
    expect(model.feed(stream, ME)).toEqual([]); // the same stream again shows nothing
  });

  it('counts a card once even when its events arrive in one batch', () => {
    const model = new TipsModel(memoryStore());
    expect(model.feed([box(100, 0), box(100, 0), box(100, 0)], ME, () => ME)).toEqual(['dock-dry']);
  });

  it('shows the first-game-start card once through offer', () => {
    const model = new TipsModel(memoryStore());
    expect(model.offer('start')).toBe('start');
    expect(model.offer('start')).toBeNull();
  });

  it('remembers across visits: a new model over the same store shows only the cards not seen', () => {
    const store = memoryStore();
    new TipsModel(store).feed([brownout(ME, 1), rank(ME, 2)], ME);
    expect(store.seenIds).toEqual(['brownout', 'rank']);
    const later = new TipsModel(store);
    expect(later.feed([brownout(ME, 1), rank(ME, 2), hack(ME, OTHER)], ME)).toEqual(['hack-incoming']);
  });

  it('shows nothing, and remembers nothing, while tips are off; switching them on brings the cards that were not shown', () => {
    const store = memoryStore([], false);
    const model = new TipsModel(store);
    expect(model.feed([brownout(ME, 1), hack(ME, OTHER)], ME)).toEqual([]);
    expect(model.offer('start')).toBeNull();
    expect(store.seenIds).toEqual([]);
    store.on = true;
    expect(model.feed([brownout(ME, 1)], ME)).toEqual(['brownout']);
  });

  it('brings every card back when the store is reset', () => {
    const store = memoryStore();
    const model = new TipsModel(store);
    model.feed([brownout(ME, 1)], ME);
    store.seenIds = [];
    expect(model.feed([brownout(ME, 1)], ME)).toEqual(['brownout']);
  });
});

describe('a cards file in a help book', () => {
  const ctx = { rules: (): unknown => undefined, keys: keyLabelsFrom({ menu: 'Esc' }) };
  const topics = [{ id: 'power', text: '---\ntitle: Power\n---\nText.' }];

  it('reads a card: kicker, title, topic, and its text with keys and links', () => {
    const cards = '---\nkind: cards\n---\n\n# Cards\n\nIntro.\n\n## brownout\nkicker: Low power\ntitle: Brown-out\ntopic: power\n{{key:menu}} opens the menu,\nsee [Power](help:power).\n\n## mode.x\ntitle: X\nWhat X does.\n';
    const book = new HelpBook([...topics, { id: 'cards', text: cards }], ctx);
    expect(book.problems).toEqual([]);
    const c = book.card('brownout');
    expect(c).toMatchObject({ id: 'brownout', kicker: 'Low power', title: 'Brown-out', topic: 'power', text: 'Esc opens the menu, see Power.' });
    expect(c?.runs.some((r) => r.kind === 'link' && r.topic === 'power')).toBe(true);
    expect(book.card('mode.x')).toMatchObject({ title: 'X', topic: null, text: 'What X does.' });
    expect(book.topic('cards')).toBeUndefined(); // the cards file is not a topic
    expect(book.card('nope')).toBeUndefined();
  });

  it('lists a problem for a card with no title or text, a doubled id, and a topic or link that is not there', () => {
    const cards = '---\nkind: cards\n---\n## a\ntopic: gone\nSee [x](help:missing).\n\n## b\ntitle: B\n\n## c\ntitle: C\nOnce.\n\n## c\ntitle: C\nAgain.\n';
    const problems = new HelpBook([...topics, { id: 'cards', text: cards }], ctx).problems.join('\n');
    expect(problems).toContain('card "a" has no title');
    expect(problems).toContain('cards: a: topic "gone" is not a topic');
    expect(problems).toContain('card "b" has no text');
    expect(problems).toContain('card "c" is listed twice');
    expect(problems).toContain('links to "missing"');
  });
});
