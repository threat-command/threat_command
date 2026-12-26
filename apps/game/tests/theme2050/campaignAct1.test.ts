// Act 1's screens (docs/plans/campaign-act1.md section 5, unit T3) on stub missions shaped like 1.2 to 1.5 (their real files are their own unit's, and the sim's side is another's):
// the board's stages and card states from `after` and the progress store, the any-order group and the act's finale; the briefing's General pick reaching the start, the setup
// and the slots; a mission with only you; the `&general=` link; the objectives panel's countdowns (`data-timers`); the camera pan; "Act 1 complete" on the result card.
// The shell reads the stubs through the campaign content module, so the committed Landfall leads them.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileMission } from '@threat-command/packs';
import { readFileSync } from 'node:fs';
import type { MissionDoc, MissionStart } from '@threat-command/packs';
import type { MissionView, SimEvent } from '@threat-command/sim';
import { setActiveContentSet } from '@threat-command/client/content/contentSet';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { chooseContentSet } from '../../src/content/games';
import { helpBook } from '../../src/help/helpBook';
import { Shell2050 } from '../../src/ui/theme2050/shell';
import { slotsForGame } from '../../src/ui/theme2050/setupModel';
import { MISSIONS, campaignWords, missionOf } from '../../src/ui/theme2050/campaign/content';
import type { CampaignWords } from '../../src/ui/theme2050/campaign/content';
import {
  asMissionStart, briefingGeneral, cardStates, finaleOf, generalChoices, isBare, listWords, missionLinkOf, missionSetup, missionSlots, picksGeneral, stagesOf, timerRows, timersMarker,
} from '../../src/ui/theme2050/campaign/model';
import { emptyCampaign, withWin } from '../../src/ui/theme2050/campaign/store';
import type { CampaignStore } from '../../src/ui/theme2050/campaign/store';
import { MissionPanel, countdown, timerSpoken } from '../../src/ui/theme2050/campaign/panel';
import type { MissionPanelState, MissionPanelView, MissionResultState } from '../../src/ui/theme2050/campaign/panel';
import { MissionRun } from '../../src/ui/theme2050/campaign/run';
import { BriefingScreen, CampaignScreen } from '../../src/ui/theme2050/campaign/screens';
import type { Briefing, MissionCard } from '../../src/ui/theme2050/campaign/screens';
import { FakeElement, installFakeDom } from './fakeDom';

// 1.2 The Ford (after 1.1, a shown and a hidden timer), 1.3 Pine Recon (after 1.1, only you and no base), 1.4 Lift (after 1.1), 1.5 Dark Harbour (after all three, your general
// picked at the briefing, a shown timer). Each is Landfall's file with those fields changed; their words are their own (none here), so each is named by its id.
const stubs = vi.hoisted(() => (landfall: MissionDoc): MissionDoc[] => {
  const of = (id: string, number: string, after: string[], over: Partial<MissionDoc> = {}): MissionDoc => ({ ...landfall, id, number, words: `stub-${id}`, after, ...over });
  const human = landfall.players.filter((p) => p.kind === 'human');
  return [
    of('ford', '1.2', ['landfall'], { timers: [{ id: 'relief', shown: true }, { id: 'quiet', shown: false }] }),
    of('pine-recon', '1.3', ['landfall'], { players: human.map((p) => ({ ...p, general: 'netrunner', base: 'none' as const })) }),
    of('lift', '1.4', ['landfall']),
    of('dark-harbour', '1.5', ['ford', 'pine-recon', 'lift'], { players: landfall.players.map((p) => (p.kind === 'human' ? { ...p, general: 'pick' } : p)), timers: [{ id: 'fault', shown: true }] }),
  ];
});
vi.mock('../../src/ui/theme2050/campaign/content', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/ui/theme2050/campaign/content')>();
  const landfall = real.missionOf('landfall') as MissionDoc;
  const list = [landfall, ...stubs(landfall)];
  return { ...real, MISSIONS: list, missionOf: (id: string, l: readonly MissionDoc[] = list) => real.missionOf(id, l), actsOf: (l: readonly MissionDoc[] = list) => real.actsOf(l) };
});

let words: CampaignWords;
beforeAll(async () => { await helpBook(); words = await campaignWords(); }, 30000);

const doc = (id: string): MissionDoc => { const d = missionOf(id); if (d === undefined) throw new Error(`no stub ${id}`); return d; };
const won = (...ids: string[]): CampaignStore => ids.reduce((s, id, i) => withWin(s, id, 'easy', 600 + i, i), emptyCampaign());
const statesWith = (store: CampaignStore): Record<string, string> =>
  Object.fromEntries([...cardStates(MISSIONS, store)].map(([id, s]) => [id, s.lock === null ? s.state : `${s.state}: ${s.lock}`]));
const at = (root: FakeElement, act: string): FakeElement => { const b = root.querySelector(`[data-act="${act}"]`); if (b === null) throw new Error(`no ${act}`); return b; };

describe('the board: stages and card states from `after` and the progress store', () => {
  it('stages the act as 1.1, then 1.2 to 1.4 together, then 1.5', () => {
    expect(stagesOf(MISSIONS).map((s) => s.map((m) => m.number))).toEqual([['1.1'], ['1.2', '1.3', '1.4'], ['1.5']]);
  });

  it('nothing won: 1.1 is next and the rest are locked, each saying what to win first', () => {
    expect(statesWith(emptyCampaign())).toEqual({
      landfall: 'next', ford: 'locked: Win 1.1 first', 'pine-recon': 'locked: Win 1.1 first', lift: 'locked: Win 1.1 first', 'dark-harbour': 'locked: Win 1.2, 1.3 and 1.4 first',
    });
  });

  it('1.1 won opens 1.2, 1.3 and 1.4 at once; the first is next', () => {
    expect(statesWith(won('landfall'))).toEqual({ landfall: 'done', ford: 'next', 'pine-recon': 'open', lift: 'open', 'dark-harbour': 'locked: Win 1.2, 1.3 and 1.4 first' });
  });

  it('the three in any order: 1.3 won before 1.2 leaves 1.2 next, and 1.5 waits on the two still to win', () => {
    expect(statesWith(won('landfall', 'pine-recon'))).toEqual({ landfall: 'done', ford: 'next', 'pine-recon': 'done', lift: 'open', 'dark-harbour': 'locked: Win 1.2 and 1.4 first' });
    expect(statesWith(won('landfall', 'lift', 'ford'))['dark-harbour']).toBe('locked: Win 1.3 first');
  });

  it('all three won opens 1.5 as next; all five won leaves nothing next', () => {
    expect(statesWith(won('landfall', 'ford', 'pine-recon', 'lift'))['dark-harbour']).toBe('next');
    expect(Object.values(statesWith(won('landfall', 'ford', 'pine-recon', 'lift', 'dark-harbour')))).toEqual(['done', 'done', 'done', 'done', 'done']);
  });

  it('an `after` that names no mission in the list does not lock; a list reads as words', () => {
    const odd = { ...doc('lift'), id: 'odd', after: ['landfall', 'not-a-mission'] };
    expect(cardStates([doc('landfall'), odd], won('landfall')).get('odd')).toEqual({ state: 'next', lock: null });
    expect([listWords(['1.1']), listWords(['1.2', '1.4']), listWords(['1.2', '1.3', '1.4'])]).toEqual(['1.1', '1.2 and 1.4', '1.2, 1.3 and 1.4']);
  });

  it('the finale is the mission after every other of its act: 1.5 here, none while only 1.1 is in', () => {
    expect(finaleOf(MISSIONS)?.id).toBe('dark-harbour');
    expect(finaleOf([doc('landfall')])).toBeNull();
    expect(finaleOf([doc('landfall'), doc('ford'), doc('lift')])).toBeNull();
  });
});

describe('the board on screen', () => {
  let dom: ReturnType<typeof installFakeDom>;
  beforeEach(() => { dom = installFakeDom(); Object.assign(document, { createTextNode: (text: string) => Object.assign(new FakeElement('#text'), { textContent: text }) }); });
  afterEach(() => { dom.restore(); });

  const cardOf = (store: CampaignStore, states: ReturnType<typeof cardStates>) => (d: MissionDoc): MissionCard => {
    const s = states.get(d.id) ?? { state: 'open' as const, lock: null };
    return { doc: d, name: d.id, teaser: `${d.id} teaser.`, mapTitle: 'Redcut Quarry', faction: 'argent', sides: 'Argent against Kiln', progress: store.missions[d.id] ?? null, state: s.state, lock: s.lock };
  };
  const show = (screen: CampaignScreen, store: CampaignStore, closed = true): FakeElement => {
    const states = cardStates(MISSIONS, store);
    screen.show([{ act: 1, name: 'Clear Skies', faction: 'argent', closed, stages: stagesOf(MISSIONS).map((s) => s.map(cardOf(store, states))) }]);
    return screen.el as unknown as FakeElement;
  };

  it('1.2 to 1.4 sit in one any-order group with its count; a locked card has no Briefing, its tag and foot say what to win first; a won card drops its teaser', () => {
    const open = vi.fn();
    let focused: FakeElement | null = null;
    const focus = vi.spyOn(FakeElement.prototype, 'focus').mockImplementation(function (this: FakeElement) { focused = this; });
    const el = show(new CampaignScreen({ open, back: vi.fn() }), won('landfall', 'pine-recon'));
    focus.mockRestore();
    expect(el.querySelector('.cp-count')?.textContent).toBe('2 of 5 missions done');
    const group = el.querySelector('.cp-anyorder') as FakeElement;
    expect(group.getAttribute('data-stage')).toBe('ford,pine-recon,lift');
    expect(group.querySelector('.cp-anyorder__label')?.textContent).toBe('Play these three in any order');
    expect(group.querySelector('.cp-anyorder__count')?.textContent).toBe('1 of 3 done');
    expect(group.querySelectorAll('.cp-card').map((c) => c.getAttribute('data-mission'))).toEqual(['ford', 'pine-recon', 'lift']);
    expect(el.querySelectorAll('.cp-card').map((c) => `${c.getAttribute('data-mission')}:${c.getAttribute('data-state')}`)).toEqual(['landfall:done', 'ford:next', 'pine-recon:done', 'lift:open', 'dark-harbour:locked']);
    expect(el.querySelectorAll('.cp-tag').map((t) => t.textContent)).toEqual(['Done', 'Next', 'Done', 'Open', 'Locked']);
    const finale = el.querySelector('[data-mission="dark-harbour"]') as FakeElement;
    expect(finale.querySelector('[data-act="campaign-open"]')).toBeNull();
    expect(finale.querySelector('.cp-card__lock')?.textContent).toBe('Win 1.2 and 1.4 first');
    expect(finale.getAttribute('data-faction')).toBeNull();
    expect(finale.getAttribute('title')).toBe('Mission 1.5, dark-harbour, is locked. Win 1.2 and 1.4 first');
    // an open card suggests its difficulty, a won one gives its best, and only the cards still to play keep their teaser
    expect((el.querySelector('[data-mission="lift"]') as FakeElement).querySelector('.cp-card__best')?.textContent).toBe('SuggestedEasy');
    expect((el.querySelector('[data-mission="pine-recon"]') as FakeElement).querySelector('.cp-card__best')?.textContent).toBe('BestEasy · 10:01');
    expect(el.querySelectorAll('.cp-card__teaser').map((t) => t.textContent)).toEqual(['ford teaser.', 'lift teaser.', 'dark-harbour teaser.']);
    // the act's last mission is in, so it no longer says it continues; it is not complete yet
    expect(el.querySelector('.cp-act__more')).toBeNull();
    expect(el.querySelector('.cp-act__done')).toBeNull();
    // the focus goes to the next mission's Briefing
    expect(focused).toBe(at(el.querySelector('[data-mission="ford"]') as FakeElement, 'campaign-open'));
    at(el.querySelector('[data-mission="lift"]') as FakeElement, 'campaign-open').fire('click');
    expect(open).toHaveBeenCalledWith('lift');
  });

  it('every mission won: the act says Complete; an act whose last mission is not in yet still says it continues', () => {
    const screen = new CampaignScreen({ open: vi.fn(), back: vi.fn() });
    const el = show(screen, won('landfall', 'ford', 'pine-recon', 'lift', 'dark-harbour'));
    expect(el.querySelector('.cp-act__done')?.textContent).toBe('Complete');
    expect(el.querySelector('.cp-act')?.getAttribute('data-complete')).toBe('1');
    show(screen, won('landfall'), false);
    expect(el.querySelector('.cp-act__more')?.textContent).toBe('Act 1 continues in a later update.');
  });
});

describe('the General pick', () => {
  const generals = [
    { key: 'skyward', faction: 'u2050.FactionArgent', label: 'Skyward' }, { key: 'hardlight', faction: 'u2050.FactionArgent', label: 'Hardlight' },
    { key: 'netrunner', faction: 'u2050.FactionArgent', label: 'Netrunner' }, { key: 'kiln-1', faction: 'u2050.FactionKiln', label: 'Other' },
  ];
  const lines: Record<string, string> = { 'general.skyward.name': 'Skyward', 'general.skyward.tagline': 'Air first.', 'general.hardlight.tagline': 'Shields first.' };
  const argent = { id: 'u2050.FactionArgent', label: 'Argent' };

  it('only a mission whose human general is "pick" offers it: Standard first, then the faction\'s own generals with their lines', () => {
    expect([picksGeneral(doc('dark-harbour')), picksGeneral(doc('ford')), picksGeneral(doc('landfall'))]).toEqual([true, false, false]);
    expect(generalChoices(doc('dark-harbour'), argent, generals, (k) => lines[k])).toEqual([
      { key: 'standard', name: 'Standard', line: 'The full Argent roster, no tilt.' },
      { key: 'skyward', name: 'Skyward', line: 'Air first.' }, { key: 'hardlight', name: 'Hardlight', line: 'Shields first.' }, { key: 'netrunner', name: 'Netrunner', line: '' },
    ]);
    expect(generalChoices(doc('ford'), argent, generals, (k) => lines[k])).toEqual([]);
  });

  it('the briefing opens on the link\'s general when it is a choice, else Standard; none for a mission with no choice', () => {
    const choices = generalChoices(doc('dark-harbour'), argent, generals, (k) => lines[k]);
    expect([briefingGeneral(choices, 'hardlight'), briefingGeneral(choices, 'kiln-1'), briefingGeneral(choices, null), briefingGeneral([], 'skyward')]).toEqual(['hardlight', 'standard', 'standard', null]);
  });

  it('`&general=` is read lower-cased beside the mission and its difficulty; empty is none', () => {
    expect(missionLinkOf(new URLSearchParams('game=2050&mission=dark-harbour&difficulty=hard&general=Skyward'))).toEqual({ id: 'dark-harbour', difficulty: 'hard', general: 'skyward' });
    expect(missionLinkOf(new URLSearchParams('mission=dark-harbour&general='))).toEqual({ id: 'dark-harbour', difficulty: null, general: null });
  });

  it('the setup and the MissionStart compile with the same pick: your slot plays it; a save keeps it', () => {
    const compiled = compileMission(doc('dark-harbour'), 'easy', 'skyward');
    expect(missionSetup(compiled, 2).generals[0]).toBe('skyward');
    // a pick the compile was never given plays Standard
    expect(missionSetup(compileMission(doc('dark-harbour'), 'easy'), 2).generals[0]).toBe('standard');
    const start: MissionStart = { id: 'dark-harbour', difficulty: 'easy', mission: compiled, general: 'skyward' };
    expect(asMissionStart(start)).toBe(start);
  });

  describe('in the briefing', () => {
    let dom: ReturnType<typeof installFakeDom>;
    beforeEach(() => { dom = installFakeDom(); Object.assign(document, { createTextNode: (text: string) => Object.assign(new FakeElement('#text'), { textContent: text }) }); });
    afterEach(() => { dom.restore(); });
    const briefing = (d: MissionDoc, over: Partial<Briefing> = {}): Briefing => ({
      doc: d, name: 'Dark Harbour', actName: 'Clear Skies', mapTitle: 'Marrowdyke', faction: 'argent', sides: 'You play Argent against Kiln', briefer: null, brief: [], objectives: [], more: true,
      progress: null, difficulty: 'easy', difficultyLine: () => 'Kiln plays as an Easy AI.', ...over,
    });

    it('shows General beside Difficulty, opens on the one given, and Start mission carries the one picked', () => {
      const start = vi.fn();
      const b = new BriefingScreen({ start, back: vi.fn(), manual: vi.fn() });
      const el = b.el as unknown as FakeElement;
      const choices = generalChoices(doc('dark-harbour'), argent, generals, (k) => lines[k]);
      b.show(briefing(doc('dark-harbour'), { generals: choices, general: 'skyward' }));
      expect(b.general).toBe('skyward');
      expect(el.dataset['general']).toBe('skyward');
      const gen = el.querySelector('.cp-gen') as FakeElement;
      expect(gen.querySelector('.sh-section-title')?.textContent).toBe('General');
      expect(gen.querySelectorAll('.ed-seg__item').map((x) => `${x.getAttribute('data-value')}:${x.getAttribute('aria-checked')}`)).toEqual(['standard:false', 'skyward:true', 'hardlight:false', 'netrunner:false']);
      expect(gen.querySelector('.cp-gen__line')?.textContent).toBe('Air first.');
      expect(at(el, 'briefing-start').getAttribute('title')).toBe('Start mission 1.5, Dark Harbour, on Easy, as Skyward');
      // General comes before Difficulty
      expect(el.querySelectorAll('.cp-diff').map((s) => s.querySelector('.sh-section-title')?.textContent)).toEqual(['General', 'Difficulty']);
      (gen.querySelector('[data-value="hardlight"]') as FakeElement).fire('click');
      expect(gen.querySelector('.cp-gen__line')?.textContent).toBe('Shields first.');
      (el.querySelector('[data-value="normal"]') as FakeElement).fire('click');
      at(el, 'briefing-start').fire('click');
      expect(start).toHaveBeenCalledWith('dark-harbour', 'normal', 'hardlight');
      // a general that is not a choice opens on the first, Standard
      b.show(briefing(doc('dark-harbour'), { generals: choices, general: 'kiln-1' }));
      expect(b.general).toBe('standard');
    });

    it('a mission with no base says so under the brief', () => {
      const b = new BriefingScreen({ start: vi.fn(), back: vi.fn(), manual: vi.fn() });
      const el = b.el as unknown as FakeElement;
      expect([isBare(doc('pine-recon')), isBare(doc('ford'))]).toEqual([true, false]);
      // 4.1 Boot gives one builder to raise a base with, so the line would be wrong there; 3.3 The Line gives an army and no yard
      const file = (path: string): MissionDoc => JSON.parse(readFileSync(new URL(`../../../../content/campaign/${path}.json`, import.meta.url), 'utf8')) as MissionDoc;
      expect([isBare(file('act4/boot')), isBare(file('act3/the-line'))]).toEqual([false, true]);
      b.show(briefing(doc('pine-recon'), { bare: isBare(doc('pine-recon')) }));
      expect(el.querySelector('.cp-brief__bare')?.textContent).toBe('No base: you command only the units you are given.');
      expect(el.querySelector('.cp-gen')).toBeNull();
      expect(b.general).toBeNull();
    });
  });
});

describe('a mission with only you', () => {
  it('its setup has your slot and the rest closed, and its slots are yours alone, general pinned (the skirmish rules would want an opponent)', () => {
    const content = chooseContentSet(new URLSearchParams('game=2050'));
    configureSides([['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }], ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }]]);
    const s = missionSetup(compileMission(doc('pine-recon'), 'easy'), 2);
    expect(s.model.slots.map((x) => x.mode)).toEqual(['human', 'closed']);
    expect(s.generals[0]).toBe('netrunner');
    expect(missionSlots(s, content.modes, content.generals)).toEqual([{ kind: 'human', difficulty: null, faction: 'u2050.FactionArgent', color: s.model.slots[0]?.color, start: 1, team: 1, general: 'netrunner' }]);
    // a mission with an opponent: the same slots the skirmish path gives
    const landfall = missionSetup(compileMission(doc('landfall'), 'normal'), 2);
    expect(missionSlots(landfall, content.modes, content.generals)).toEqual(slotsForGame(landfall, () => 0, content.modes, content.generals));
  });
});

describe('the objectives panel\'s countdowns', () => {
  const view = (timers: { id: string; end: number }[]): MissionView => ({ id: 'ford', objectives: [], ended: null, timers });

  it('a shown timer counts down from the sim\'s end tick in whole seconds (rounded up); a hidden one, one not started and one at zero are not shown', () => {
    const label = (id: string): string => words.timer(doc('ford'), id);
    expect(timerRows(doc('ford'), view([{ id: 'relief', end: 30 * 470 }, { id: 'quiet', end: 30 * 100 }]), 30 * 8, label)).toEqual([{ id: 'relief', label: 'relief', seconds: 462 }]);
    expect(timerRows(doc('ford'), view([{ id: 'relief', end: 3001 }]), 2971, label)[0]?.seconds).toBe(1);
    expect(timerRows(doc('ford'), view([{ id: 'relief', end: 3000 }]), 3000, label)).toEqual([]);
    expect(timerRows(doc('ford'), view([]), 0, label)).toEqual([]);
    expect(timerRows(doc('ford'), null, 0, label)).toEqual([]);
    expect(timersMarker([{ id: 'relief', seconds: 462 }, { id: 'fault', seconds: 59 }])).toBe('relief:462,fault:59');
    expect([countdown(462), countdown(59), countdown(3725)]).toEqual(['7:42', '0:59', '1:02:05']);
    expect([timerSpoken({ label: 'Relief arrives', seconds: 462 }), timerSpoken({ label: 'Dawn', seconds: 60 }), timerSpoken({ label: 'Dawn', seconds: 1 })])
      .toEqual(['Relief arrives: 7 minutes 42 seconds left', 'Dawn: 1 minute left', 'Dawn: 1 second left']);
  });

  describe('on screen', () => {
    let dom: ReturnType<typeof installFakeDom>;
    beforeEach(() => { dom = installFakeDom(); Object.assign(document, { createTextNode: (text: string) => Object.assign(new FakeElement('#text'), { textContent: text }) }); });
    afterEach(() => { dom.restore(); });
    const state = (timers: MissionPanelState['timers']): MissionPanelState => ({
      id: 'ford', number: '1.2', name: 'The Ford', faction: 'argent', marker: 'establish:active', comms: [], fresh: null, flash: null, timers,
      objectives: [{ id: 'establish', kind: 'primary', state: 'active', title: 'Hold the ford', hint: [] }],
    });

    it('a row under the objectives (label and m:ss, the last minute marked) and `data-timers`; a tick rewrites the clock where it stands; at zero the row leaves', () => {
      const p = new MissionPanel({ onRestart: vi.fn(), onCampaign: vi.fn(), onEnd: vi.fn(), onManual: vi.fn() });
      const el = p.el as unknown as FakeElement;
      p.show(state([{ id: 'relief', label: 'Relief arrives', seconds: 462 }]));
      expect(el.dataset['timers']).toBe('relief:462');
      const row = el.querySelector('.cp-timer') as FakeElement;
      expect(row.getAttribute('data-timer')).toBe('relief');
      expect(row.getAttribute('role')).toBe('timer');
      expect(row.getAttribute('aria-label')).toBe('Relief arrives: 7 minutes 42 seconds left');
      expect(row.querySelector('.cp-timer__label')?.textContent).toBe('Relief arrives');
      expect(row.querySelector('.cp-timer__clock')?.textContent).toBe('7:42');
      expect(row.dataset['low']).toBeUndefined();
      // the timers come after the objectives
      const kids = (el.querySelector('.cp-timers') as FakeElement).parentElement?.children ?? [];
      expect(kids.findIndex((k) => k.classList.contains('cp-timers'))).toBeGreaterThan(kids.findIndex((k) => k.querySelector('.cp-obj') !== null || k.classList.contains('cp-body')));
      p.show(state([{ id: 'relief', label: 'Relief arrives', seconds: 59 }]));
      expect(el.querySelector('.cp-timer')).toBe(row);
      expect(row.querySelector('.cp-timer__clock')?.textContent).toBe('0:59');
      expect(row.dataset['low']).toBe('1');
      expect(el.dataset['timers']).toBe('relief:59');
      // folded: the pill keeps the first clock beside the objective
      at(el, 'mission-hide').fire('click');
      expect(at(el, 'mission-pill').querySelector('.cp-pill__clock')?.textContent).toBe('0:59');
      at(el, 'mission-pill').fire('click');
      p.show(state([]));
      expect(el.querySelector('.cp-timer')).toBeNull();
      expect(el.dataset['timers']).toBeUndefined();
    });

    it('a counted objective\'s new count is painted at once, though nothing else in the panel changed (card and pill)', () => {
      const p = new MissionPanel({ onRestart: vi.fn(), onCampaign: vi.fn(), onEnd: vi.fn(), onManual: vi.fn() });
      const el = p.el as unknown as FakeElement;
      const counted = (done: number): MissionPanelState => ({ ...state([]), objectives: [{ id: 'trains', kind: 'primary', state: 'active', title: `Trains wrecked: ${done} of 4`, hint: [] }] });
      p.show(counted(2));
      expect(el.querySelector('.cp-obj__title')?.textContent).toBe('Trains wrecked: 2 of 4');
      p.show(counted(3));
      expect(el.querySelector('.cp-obj__title')?.textContent).toBe('Trains wrecked: 3 of 4');
      at(el, 'mission-hide').fire('click');
      p.show(counted(4));
      expect(at(el, 'mission-pill').textContent).toContain('Trains wrecked: 4 of 4');
    });
  });
});

describe('the run: timers, the camera and the act\'s close', () => {
  function rig(id: string, finale: { act: number; name: string | null } | null = null) {
    const shown: MissionPanelState[] = [];
    const results: MissionResultState[] = [];
    const camera = vi.fn();
    const v: MissionPanelView = { show: (s) => shown.push(s), result: (s) => results.push(s), hide: () => undefined };
    const run = new MissionRun({ view: v, doc: doc(id), difficulty: 'easy', words, fresh: true, mark: () => undefined, save: () => undefined, camera, finale });
    return { run, shown, results, camera, last: () => shown[shown.length - 1] as MissionPanelState };
  }
  const frame = (id: string, tick: number, timers: { id: string; end: number }[], ended: 'win' | 'lose' | null = null) =>
    ({ mission: { id, objectives: [{ id: 'establish', state: 'active' as const }], ended, timers }, tick, outcome: null });

  it('the sim\'s timers reach the panel as countdowns, a second at a time', () => {
    const r = rig('ford');
    r.run.frame(frame('ford', 30, [{ id: 'relief', end: 30 * 480 }, { id: 'quiet', end: 30 * 480 }]));
    expect(r.last().timers).toEqual([{ id: 'relief', label: 'relief', seconds: 479 }]);
    const painted = r.shown.length;
    r.run.frame(frame('ford', 31, [{ id: 'relief', end: 30 * 480 }]));
    expect(r.shown).toHaveLength(painted);
    r.run.frame(frame('ford', 60, [{ id: 'relief', end: 30 * 480 }]));
    expect(r.last().timers?.[0]?.seconds).toBe(478);
    r.run.frame(frame('ford', 30 * 480, [{ id: 'relief', end: 30 * 480 }]));
    expect(r.last().timers).toEqual([]);
  });

  it('a camera action leaves the view alone (the App marks the radar)', () => {
    const r = rig('ford');
    r.run.event({ type: 'missionCamera', tick: 90, x: 1200, y: 640 } as SimEvent);
    expect(r.camera).not.toHaveBeenCalledWith(1200, 640);
  });

  it('winning the act\'s last mission says the act is complete on the result card; losing it, or winning another, does not', () => {
    const win = rig('dark-harbour', { act: 1, name: 'Clear Skies' });
    win.run.finish('victory', 9000, 'mission');
    expect(win.results.at(-1)?.actComplete).toEqual({ act: 1, name: 'Clear Skies' });
    expect(win.results.at(-1)?.timers).toEqual([]);
    const loss = rig('dark-harbour', { act: 1, name: 'Clear Skies' });
    loss.run.finish('defeat', 9000, 'mission');
    expect(loss.results.at(-1)?.actComplete ?? null).toBeNull();
    const other = rig('ford');
    other.run.finish('victory', 9000, 'mission');
    expect(other.results.at(-1)?.actComplete ?? null).toBeNull();
  });
});

describe('the shell with Act 1', () => {
  const hash = 'a'.repeat(64);
  type Started = { slots: { kind: string; faction: string; difficulty?: string | null; start: number; team?: number; general?: string }[]; mission?: MissionStart };
  let dom: ReturnType<typeof installFakeDom>;
  const store = (): Pick<Storage, 'getItem' | 'setItem'> & { map: Map<string, string> } => {
    const map = new Map<string, string>();
    return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
  };
  beforeEach(() => {
    dom = installFakeDom();
    Object.assign(document, { getElementById: () => null, addEventListener: vi.fn(), removeEventListener: vi.fn(), createTextNode: (text: string) => Object.assign(new FakeElement('#text'), { textContent: text }) });
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), setInterval: () => 0, clearInterval: vi.fn(), matchMedia: () => ({ matches: true }), innerWidth: 1280, innerHeight: 720 });
    vi.stubGlobal('localStorage', store());
    vi.stubGlobal('ResizeObserver', class { observe(): void {} });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });
  afterEach(() => { setActiveContentSet(null); dom.restore(); vi.unstubAllGlobals(); });

  function rig(progress: CampaignStore = emptyCampaign()) {
    localStorage.setItem('gen.2050.campaign', JSON.stringify(progress));
    const content = chooseContentSet(new URLSearchParams('game=2050'));
    setActiveContentSet(content);
    configureSides([['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }], ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }]]);
    const started: Started[] = [];
    const app = {
      content, uiHost: { bridge: { state: () => ({ tick: 0 }) } }, controlBar: { radarCanvasEl: {}, coach: new Set<string>() as ReadonlySet<string> }, pendingStart: null as unknown,
      eventTap: null as ((e: SimEvent, v: number, o: (x: number) => number | undefined) => void) | null, client: { store: { cur: new Map(), prev: new Map() } },
      beginRulesSkirmishOn: vi.fn(async (_s: unknown, _id: unknown, _p: unknown, setup: unknown) => { const { progress: _p2, ...rest } = setup as { progress?: unknown }; started.push(structuredClone(rest) as Started); }),
      setCameraPose: vi.fn(), setCoachMarks: vi.fn(), centerCamera: vi.fn(), hud: { say: vi.fn(), root: new FakeElement('div') },
    };
    const maps = {
      coreSlugs: () => ['redcut'],
      coreMeta: async () => ({ id: 'redcut', title: 'Redcut Quarry', players: 4, sizeClass: 'S' }),
      coreSource: async () => ({ 'map.json': new TextEncoder().encode('{}') }),
      compile: async () => ({ id: 'redcut', files: {}, logicHash: hash, heights: new Uint8Array(4),
        map: { label: 'Redcut Quarry', grid: { samplesX: 2, samplesY: 2, border: 0 }, boundaries: [], startPositions: [[800, 800, 0], [800, 4000, 0], [4000, 4000, 0], [4000, 800, 0]], objects: [], waterAreas: [] } }),
      paletteOf: () => ({ supply: { main: 'u2050.SupplyDock', expansion: 'u2050.SupplyDock' } }),
    };
    const shell = new Shell2050(app as never, {} as never, { maps, skinPack: () => ({}), storage: store() } as never);
    shell.state = 'menu';
    return { shell, app, started };
  }
  const frame = (tick: number, timers: { id: string; end: number }[]) => ({ mission: { id: 'ford', objectives: [{ id: 'establish', state: 'active' as const }], ended: null, timers }, tick, outcome: null });
  async function start(r: ReturnType<typeof rig>, id: string, general: string | null = null): Promise<void> {
    vi.useFakeTimers();
    try { await r.shell.startMission(id, 'easy', general); } finally { vi.useRealTimers(); }
  }

  it('the board: 1.1 won opens the three, 1.5 locked; the act does not say it continues', async () => {
    const r = rig(won('landfall'));
    await r.shell.openCampaign();
    const c = r.shell.campaign.el as unknown as FakeElement;
    expect(c.querySelectorAll('.cp-card').map((x) => `${x.getAttribute('data-mission')}:${x.getAttribute('data-state')}`)).toEqual(['landfall:done', 'ford:next', 'pine-recon:open', 'lift:open', 'dark-harbour:locked']);
    expect(c.querySelector('.cp-anyorder')?.getAttribute('data-stage')).toBe('ford,pine-recon,lift');
    expect((c.querySelector('[data-mission="dark-harbour"]') as FakeElement).querySelector('.cp-card__lock')?.textContent).toBe('Win 1.2, 1.3 and 1.4 first');
    expect(c.querySelector('.cp-act__more')).toBeNull();
  });

  it('a link still opens a locked mission; its briefing offers the generals and opens on the link\'s; Start mission hands the pick to startMission', async () => {
    const r = rig();
    await r.shell.openBriefing('dark-harbour', null, 'skyward');
    const b = r.shell.briefing.el as unknown as FakeElement;
    expect(b.hidden).toBe(false);
    expect(r.shell.briefing.general).toBe('skyward');
    const gen = b.querySelector('.cp-gen') as FakeElement;
    expect(gen.querySelectorAll('.ed-seg__item').map((x) => x.getAttribute('data-value'))).toEqual(['standard', 'skyward', 'hardlight', 'netrunner']);
    const go = vi.spyOn(r.shell, 'startMission').mockResolvedValue();
    (gen.querySelector('[data-value="hardlight"]') as FakeElement).fire('click');
    at(b, 'briefing-start').fire('click');
    expect(go).toHaveBeenCalledWith('dark-harbour', 'easy', 'hardlight');
    // a mission with no choice: no General, and a bare one says so
    await r.shell.openBriefing('pine-recon');
    expect(b.querySelector('.cp-gen')).toBeNull();
    expect(b.querySelector('.cp-brief__bare')).not.toBeNull();
  });

  it('the pick reaches your slot, the MissionStart, the save\'s start and the run', async () => {
    const r = rig();
    await start(r, 'dark-harbour', 'hardlight');
    expect(r.shell.lastError).toBeNull();
    const s = r.started[0] as Started;
    expect(s.slots[0]).toMatchObject({ kind: 'human', faction: 'u2050.FactionArgent', general: 'hardlight' });
    expect(s.mission?.general).toBe('hardlight');
    expect(s.mission?.mission.players.find((p) => p.kind === 'human')?.general).toBe('hardlight');
    expect((r.app.pendingStart as { mission?: MissionStart }).mission?.general).toBe('hardlight');
    expect(r.shell.last?.run).toEqual({ kind: 'mission', id: 'dark-harbour', difficulty: 'easy', general: 'hardlight' });
  });

  it('Restart after a loss plays the same pick again; a mission with no pick carries none', async () => {
    const r = rig();
    await start(r, 'dark-harbour', 'skyward');
    (r.shell as unknown as { showScore(o: string, t: number, x: unknown[], c?: string): void }).showScore('defeat', 9000, [], 'mission');
    vi.useFakeTimers();
    try {
      at(r.shell.missionPanel.el as unknown as FakeElement, 'mission-restart').fire('click');
      await vi.advanceTimersByTimeAsync(1000);
    } finally { vi.useRealTimers(); }
    expect(r.started).toHaveLength(2);
    expect(r.started[1]?.mission?.general).toBe('skyward');
    expect(r.started[1]?.slots[0]?.general).toBe('skyward');
    await start(r, 'ford');
    expect(r.started[2]?.mission?.general).toBeUndefined();
    expect(r.shell.last?.run).toEqual({ kind: 'mission', id: 'ford', difficulty: 'easy' });
  });

  it('a mission with only you starts with your slot alone', async () => {
    const r = rig();
    await start(r, 'pine-recon');
    expect(r.shell.lastError).toBeNull();
    expect(r.started[0]?.slots.map((x) => ({ kind: x.kind, faction: x.faction, start: x.start, team: x.team, general: x.general }))).toEqual([
      { kind: 'human', faction: 'u2050.FactionArgent', start: 1, team: 1, general: 'netrunner' },
    ]);
  });

  it('the sim\'s camera action does not move the App\'s camera; the panel counts the sim\'s timers down', async () => {
    const r = rig();
    await start(r, 'ford');
    r.app.eventTap?.({ type: 'missionCamera', tick: 90, x: 1200, y: 640 } as SimEvent, 1, () => undefined);
    expect(r.app.centerCamera).not.toHaveBeenCalledWith(1200, 640);
    r.shell.mission?.frame(frame(30, [{ id: 'relief', end: 30 * 300 }]));
    expect(r.shell.missionPanel.el.dataset['timers']).toBe('relief:299');
  });

  it('winning 1.5 says Act 1 complete; Campaign opens the board with the act complete', async () => {
    const r = rig(won('landfall', 'ford', 'pine-recon', 'lift'));
    await start(r, 'dark-harbour');
    (r.shell as unknown as { showScore(o: string, t: number, x: unknown[], c?: string): void }).showScore('victory', 9000, [], 'mission');
    const p = r.shell.missionPanel.el as unknown as FakeElement;
    expect(p.dataset['view']).toBe('result');
    expect(p.querySelector('.cp-result')?.getAttribute('data-act-complete')).toBe('1');
    expect(p.querySelector('.cp-result__actkicker')?.textContent).toBe('Act 1 complete');
    expect(p.querySelector('.cp-result__actname')?.textContent).toBe('Clear Skies');
    at(p, 'mission-campaign').fire('click');
    const c = r.shell.campaign.el as unknown as FakeElement;
    await vi.waitFor(() => expect(c.querySelector('.cp-count')?.textContent).toBe('5 of 5 missions done'));
    expect(c.querySelector('.cp-act__done')?.textContent).toBe('Complete');
  });

  it('winning another mission of the act says nothing of the act', async () => {
    const r = rig(won('landfall'));
    await start(r, 'ford');
    (r.shell as unknown as { showScore(o: string, t: number, x: unknown[], c?: string): void }).showScore('victory', 9000, [], 'mission');
    expect((r.shell.missionPanel.el as unknown as FakeElement).querySelector('.cp-result__act')).toBeNull();
  });
});
