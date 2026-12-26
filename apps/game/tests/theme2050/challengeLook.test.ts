// The challenges' look (docs/plans/challenges.md, slice C): the words a goal's tiers and readout are given, where each rung of the ladder stands, and the panel, result card and
// list cards built on the stand-in DOM: the states they mark (`data-medal`, `data-metric`, `data-state`, `data-view`), the buttons they draw (each with a `title`, solar.io
// 2026-11-13) and the callbacks those buttons make.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUTTON_SELECTOR } from '../../src/ui/tooltip';
import { FakeElement, installFakeDom } from './fakeDom';
import { ChallengePanel } from '../../src/ui/theme2050/challenges/challengePanel';
import { medalTally, renderChallengeList } from '../../src/ui/theme2050/challenges/challengeList';
import { challengeScoreNote, clock, goalSentence, medalChip, resultLine, rungState, targetLine, targetTier, tierWords } from '../../src/ui/theme2050/challenges/medalLook';
import type { ChallengeBest, ChallengeDef, ChallengeVerdict } from '../../src/ui/theme2050/challenges/types';

/** The eight of the plan's table (section 2), as slice A defines them. */
const DEFS: ChallengeDef[] = [
  { id: 'argent-clean-sweep', order: 1, faction: 'argent', name: 'Clean Sweep', pips: 1, map: 'calder-ford', card: 'challenge.argent-clean-sweep', goal: { kind: 'winMetric', metric: 'trainedLost', better: 'lower', tiers: [null, 15, 6] } },
  { id: 'argent-overwatch', order: 2, faction: 'argent', name: 'Overwatch', pips: 3, map: 'redcut', card: 'challenge.argent-overwatch', goal: { kind: 'survive', tiersSeconds: [600, 840, 1080] } },
  { id: 'kiln-iron-tide', order: 3, faction: 'kiln', name: 'Iron Tide', pips: 2, map: 's1-first-light', card: 'challenge.kiln-iron-tide', goal: { kind: 'winBy', tiersSeconds: [1200, 900, 660] } },
  { id: 'kiln-three-fronts', order: 4, faction: 'kiln', name: 'Three Fronts', pips: 3, map: 'saltreach', card: 'challenge.kiln-three-fronts', goal: { kind: 'winMetric', metric: 'structuresLost', better: 'lower', tiers: [null, 8, 3] } },
  { id: 'fray-headhunter', order: 5, faction: 'fray', name: 'Headhunter', pips: 2, map: 'hollow-pines', card: 'challenge.fray-headhunter', goal: { kind: 'killHq', tiersSeconds: [1080, 780, 540] } },
  { id: 'fray-five-finger', order: 6, faction: 'fray', name: 'Five-Finger Discount', pips: 2, map: 'marrowdyke', card: 'challenge.fray-five-finger', goal: { kind: 'winMetric', metric: 'machinesTaken', better: 'higher', tiers: [null, 3, 8] } },
  { id: 'null-grid-discipline', order: 7, faction: 'null', name: 'Grid Discipline', pips: 2, map: 'hollowmere', card: 'challenge.null-grid-discipline', goal: { kind: 'winMetric', metric: 'brownoutSeconds', better: 'lower', tiers: [null, 60, 0] } },
  { id: 'null-consensus', order: 8, faction: 'null', name: 'Consensus', pips: 3, map: 'ashgrove', card: 'challenge.null-consensus', goal: { kind: 'hold', holdSeconds: 180, tiersSeconds: [1800, 1320, 960] } },
];
const def = (id: string): ChallengeDef => DEFS.find((d) => d.id === id) as ChallengeDef;
const verdict = (d: ChallengeDef, v: Partial<ChallengeVerdict>): ChallengeVerdict => ({ id: d.id, earned: null, failed: false, final: false, reachable: 'gold', metric: 0, seconds: 0, ...v });

const matchers = BUTTON_SELECTOR.split(',').map((s) => s.trim()).map((sel): ((e: FakeElement) => boolean) => {
  const m = /^([a-z]*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(sel);
  if (m === null) throw new Error(`cannot read the selector part ${sel}`);
  const [, tag, attr, value] = m;
  return (e) => {
    if (tag !== '' && e.tagName.toLowerCase() !== tag) return false;
    if (attr === undefined) return true;
    const v = e.getAttribute(attr) ?? (attr === 'type' ? e.type : null);
    return value === undefined ? v !== null : v === value;
  };
});
/** Every control under `root`, as [data-act, title]. */
function controls(root: FakeElement): [string, string][] {
  const out: [string, string][] = [];
  const walk = (e: FakeElement): void => {
    for (const c of e.children) {
      if (c.tagName !== '#text' && matchers.some((t) => t(c))) out.push([c.getAttribute('data-act') ?? c.className, (c.getAttribute('title') ?? c.title ?? '').trim()]);
      walk(c);
    }
  };
  walk(root);
  return out;
}
const byAct = (root: FakeElement, act: string): FakeElement => {
  const found = root.querySelector(`[data-act="${act}"]`);
  if (found === null) throw new Error(`no control ${act}`);
  return found;
};
const rung = (panel: ChallengePanel, tier: string): FakeElement => (panel.el as unknown as FakeElement).querySelector(`[data-tier="${tier}"]`) as FakeElement;

let dom: ReturnType<typeof installFakeDom>;
beforeEach(() => { dom = installFakeDom(); });
afterEach(() => dom.restore());

describe('challenge words', () => {
  it('writes each goal kind\'s tiers short and long from its thresholds', () => {
    expect(['bronze', 'silver', 'gold'].map((m) => tierWords(def('argent-clean-sweep'), m as 'gold'))).toEqual(['Win', '15 or fewer lost', '6 or fewer lost']);
    expect(tierWords(def('argent-clean-sweep'), 'gold', false)).toBe('Win with 6 or fewer units lost');
    expect(tierWords(def('fray-five-finger'), 'gold')).toBe('8 or more taken');
    expect(tierWords(def('null-grid-discipline'), 'silver')).toBe('1:00 or less');
    expect(tierWords(def('null-grid-discipline'), 'gold')).toBe('None');
    expect(tierWords(def('null-grid-discipline'), 'gold', false)).toBe('Win with no brown-out');
    expect(tierWords(def('kiln-iron-tide'), 'gold', false)).toBe('Win by 11:00');
    expect(tierWords(def('argent-overwatch'), 'silver')).toBe('To 14:00');
    expect(tierWords(def('fray-headhunter'), 'bronze', false)).toBe('HQ down by 18:00');
    expect(goalSentence(def('null-consensus'))).toBe('Hold every capturable structure at once for 3:00, without a break.');
  });

  it('writes the readout\'s target as the plan does', () => {
    expect(targetLine(def('kiln-iron-tide'), 'gold')).toBe('Gold if you win by 11:00');
    expect(targetLine(def('argent-clean-sweep'), 'gold')).toBe('Gold at 6 or fewer');
    expect(targetLine(def('argent-clean-sweep'), 'bronze')).toBe('Win for bronze');
    expect(targetLine(def('null-grid-discipline'), 'gold')).toBe('Gold with no brown-out');
    expect(targetLine(def('argent-overwatch'), 'silver')).toBe('Silver at 14:00');
  });

  it('writes game time as the HUD does', () => {
    expect([clock(0), clock(59.9), clock(192), clock(3725), clock(-4)]).toEqual(['0:00', '0:59', '3:12', '1:02:05', '0:00']);
  });

  it('says what a finished run did', () => {
    const d = def('fray-headhunter');
    expect(resultLine(d, verdict(d, { earned: 'silver', final: true, metric: 702, seconds: 702 }))).toBe('Their HQ fell at 11:42.');
    expect(resultLine(d, verdict(d, { failed: true, final: true, reachable: null, seconds: 1081 }))).toBe('The 18:00 limit has passed.');
    const c = def('argent-clean-sweep');
    expect(resultLine(c, verdict(c, { earned: 'gold', final: true, metric: 1 }))).toBe('You won with 1 unit lost.');
  });
});

describe('the score screen line', () => {
  const d = def('argent-clean-sweep');
  const said = (v: Partial<ChallengeVerdict> | null, best: ChallengeBest | null): string | null => challengeScoreNote(d, v === null ? null : verdict(d, v), best).textContent;
  it('puts no full stop straight after a medal chip, where the box would leave it floating', () => {
    expect(said({}, null)).toBe(`Challenge ${d.name}: No medal`);
    expect(said(null, { medal: 'silver', metric: 10, tick: 1, at: 1 })).toBe(`Challenge ${d.name}: No medal Best: Silver`);
    expect(said({ earned: 'gold', metric: 2 }, null)).toBe(`Challenge ${d.name}: Gold (2 units lost).`);
  });
});

describe('the ladder', () => {
  it('marks each tier earned, in reach or lost, and plays for the best still open', () => {
    const live = { earned: 'bronze' as const, reachable: 'silver' as const, failed: false };
    expect([rungState('bronze', live), rungState('silver', live), rungState('gold', live)]).toEqual(['reached', 'open', 'lost']);
    expect(targetTier(live)).toBe('silver');
    const failed = { earned: null, reachable: 'gold' as const, failed: true };
    expect([rungState('bronze', failed), rungState('gold', failed)]).toEqual(['lost', 'lost']);
    expect(targetTier(failed)).toBeNull();
    expect(targetTier({ earned: 'gold', reachable: 'gold', failed: false })).toBeNull();
    // a survive goal's tiers come one by one: it plays for the next, not the best
    expect(targetTier({ earned: null, reachable: 'gold', failed: false }, 'survive')).toBe('bronze');
    expect(targetTier({ earned: 'silver', reachable: 'gold', failed: false }, 'survive')).toBe('gold');
  });
});

describe('the panel', () => {
  it('shows a live win goal: the counter, the medal it plays for, and the QA marks', () => {
    const d = def('argent-clean-sweep');
    const panel = new ChallengePanel({ onEndChallenge: () => {}, onEnd: () => {} });
    const el = panel.el as unknown as FakeElement;
    expect(el.hidden).toBe(true);
    panel.show(d, verdict(d, { metric: 4, seconds: 192, reachable: 'gold' }));
    expect(el.hidden).toBe(false);
    expect(el.dataset).toMatchObject({ challenge: 'argent-clean-sweep', medal: 'none', reachable: 'gold', metric: '4', state: 'live', view: 'card' });
    expect(el.querySelector('.ch-read__big')?.textContent).toBe('4');
    expect(el.querySelector('.ch-read__label')?.textContent).toBe('Units lost');
    expect(el.querySelector('.ch-read__target')?.textContent).toBe('Gold at 6 or fewer');
    expect(el.querySelector('.ch-read__clock')?.textContent).toBe('Game time 3:12');
    expect(rung(panel, 'gold').dataset).toMatchObject({ state: 'open', target: '1' });
    expect(rung(panel, 'bronze').dataset['target']).toBeUndefined();
    // a ninth loss: gold slips out of reach, the readout plays for silver, and it is said once
    panel.show(d, verdict(d, { metric: 7, seconds: 300, reachable: 'silver' }));
    expect(rung(panel, 'gold').dataset['state']).toBe('lost');
    expect(rung(panel, 'silver').dataset['target']).toBe('1');
    expect(el.querySelector('.ch-read__target')?.textContent).toBe('Silver at 15 or fewer');
    expect(el.querySelector('.ch-sr')?.textContent).toBe('Gold is out of reach.');
    expect(el.dataset['metric']).toBe('7');
  });

  it('counts a clock goal down to the next limit and lights a rung as it is earned', () => {
    const d = def('argent-overwatch');
    const panel = new ChallengePanel({ onEndChallenge: () => {}, onEnd: () => {} });
    const el = panel.el as unknown as FakeElement;
    panel.show(d, verdict(d, { seconds: 450, metric: 450 }));
    expect(el.querySelector('.ch-read__big')?.textContent).toBe('2:30');
    expect(el.querySelector('.ch-read__label')?.textContent).toBe('To bronze');
    panel.show(d, verdict(d, { seconds: 601, metric: 601, earned: 'bronze' }));
    expect(rung(panel, 'bronze').dataset).toMatchObject({ state: 'reached', just: '1' });
    expect(el.querySelector('.ch-read__big')?.textContent).toBe('3:59');
    expect(el.querySelector('.ch-read__target')?.textContent).toBe('Silver at 14:00');
    expect(el.querySelector('.ch-sr')?.textContent).toBe('Bronze earned.');
    expect(el.dataset['medal']).toBe('bronze');
  });

  it('folds to a pill and back, and End challenge stops the run', () => {
    const d = def('kiln-iron-tide');
    let ended = 0;
    const panel = new ChallengePanel({ onEndChallenge: () => { ended++; }, onEnd: () => {} });
    const el = panel.el as unknown as FakeElement;
    panel.show(d, verdict(d, { seconds: 468 }));
    const live = controls(el);
    expect(live.map(([a]) => a)).toEqual(['challenge-hide', 'challenge-end']);
    for (const [act, title] of live) expect(title, act).not.toBe('');
    byAct(el, 'challenge-hide').fire('click');
    expect(el.dataset['view']).toBe('pill');
    expect(el.querySelector('.ch-pill__state')?.textContent).toBe('3:12 left for gold');
    panel.show(d, verdict(d, { seconds: 469 }));
    expect(el.querySelector('.ch-pill__state')?.textContent).toBe('3:11 left for gold');
    const pill = controls(el);
    expect(pill.map(([a]) => a)).toEqual(['challenge-pill']);
    expect(pill[0]?.[1]).not.toBe('');
    byAct(el, 'challenge-pill').fire('click');
    expect(el.dataset['view']).toBe('card');
    byAct(el, 'challenge-end').fire('click');
    expect(ended).toBe(1);
  });

  it('turns into the result card when final, with every button titled, and Keep playing folds it', () => {
    const d = def('fray-headhunter');
    const calls: string[] = [];
    const panel = new ChallengePanel({ onEndChallenge: () => calls.push('endChallenge'), onEnd: () => calls.push('end'), onKeepPlaying: () => calls.push('keep'), onRestart: () => calls.push('restart'), onChallenges: () => calls.push('list') });
    const el = panel.el as unknown as FakeElement;
    panel.show(d, verdict(d, { seconds: 600 }));
    const v = verdict(d, { earned: 'silver', reachable: 'silver', final: true, metric: 702, seconds: 702 });
    panel.result(d, v, { medal: 'silver', metric: 702, tick: 21060, at: 1 });
    expect(el.dataset).toMatchObject({ view: 'result', medal: 'silver', state: 'final', metric: '702' });
    expect(el.querySelector('.ch-result__medal')?.textContent).toBe('Silver');
    expect(el.querySelector('.ch-result__line')?.textContent).toBe('Their HQ fell at 11:42.');
    expect(el.querySelector('.ch-result__bestnote')?.textContent).toBe('11:42 · this run');
    expect([rung(panel, 'bronze').dataset['state'], rung(panel, 'silver').dataset['state'], rung(panel, 'gold').dataset['state']]).toEqual(['reached', 'reached', 'lost']);
    const card = controls(el);
    // after a medal the strong button is Keep playing, at the end of the first row; the ways out follow
    expect(card.map(([a]) => a)).toEqual(['challenge-restart', 'challenge-keep', 'challenge-list', 'challenge-endgame']);
    expect(byAct(el, 'challenge-keep').className).toContain('ed-btn--primary');
    for (const [act, title] of card) expect(title, act).not.toBe('');
    // frames after the result leave the card alone
    panel.show(d, v);
    expect(el.dataset['view']).toBe('result');
    byAct(el, 'challenge-keep').fire('click');
    expect(el.dataset['view']).toBe('pill');
    expect(el.querySelector('.ch-pill__state')?.textContent).toBe('Silver earned');
    byAct(el, 'challenge-pill').fire('click');
    expect(el.dataset['view']).toBe('result');
    for (const act of ['challenge-restart', 'challenge-list', 'challenge-endgame']) byAct(el, act).fire('click');
    expect(calls).toEqual(['keep', 'restart', 'list', 'end']);
  });

  it('shows a failed run as no medal, and leaves out the buttons the shell does not give', () => {
    const d = def('kiln-iron-tide');
    const panel = new ChallengePanel({ onEndChallenge: () => {}, onEnd: () => {} });
    const el = panel.el as unknown as FakeElement;
    panel.result(d, verdict(d, { failed: true, final: true, reachable: null, seconds: 1201, metric: 1201 }), null);
    expect(el.dataset).toMatchObject({ view: 'result', medal: 'none', state: 'failed' });
    expect(el.querySelector('.ch-result__medal')?.textContent).toBe('No medal');
    expect(el.querySelector('.ch-result__line')?.textContent).toBe('The 20:00 limit has passed.');
    expect(controls(el).map(([a]) => a)).toEqual(['challenge-keep', 'challenge-endgame']);
    // with no Restart given, Keep playing stays the one strong button
    expect(byAct(el, 'challenge-keep').className).toContain('ed-btn--primary');
    panel.hide();
    expect(el.hidden).toBe(true);
    expect(el.children.length).toBe(0);
    expect(el.dataset['medal']).toBeUndefined();
  });

  it('takes the help card\'s words over its own', () => {
    const d = def('argent-clean-sweep');
    const panel = new ChallengePanel({ onEndChallenge: () => {}, onEnd: () => {}, words: () => ({ goal: 'Win. Count every unit you trained that dies.', tiers: ['Win', 'Win with 15 or fewer lost', 'Win with 6 or fewer lost'] }) });
    const el = panel.el as unknown as FakeElement;
    panel.show(d, verdict(d, {}));
    expect(el.querySelector('.ch-panel__goal')?.textContent).toBe('Win. Count every unit you trained that dies.');
    expect(rung(panel, 'silver').querySelector('.ch-rung__line')?.textContent).toBe('Win with 15 or fewer lost');
  });
});

describe('the list', () => {
  it('draws a card per challenge in order, with the best medal, and Play picks it', () => {
    const into = new FakeElement('div');
    const picked: string[] = [];
    const shuffled = [...DEFS].reverse();
    const cards = renderChallengeList(into as unknown as HTMLElement, shuffled, { 'kiln-iron-tide': { medal: 'gold', metric: 640, tick: 0, at: 0 }, 'argent-overwatch': { medal: 'bronze', metric: 610, tick: 0, at: 0 } }, {
      onPick: (d) => picked.push(d.id),
      mapTitle: (slug) => ({ 'calder-ford': 'Calder Ford', redcut: 'Redcut Quarry' } as Record<string, string>)[slug] ?? slug,
    });
    expect([...cards.keys()]).toEqual(DEFS.map((d) => d.id));
    const articles = into.querySelectorAll('article');
    expect(articles.map((a) => a.getAttribute('data-medal'))).toEqual(['none', 'bronze', 'gold', 'none', 'none', 'none', 'none', 'none']);
    expect(articles.map((a) => a.getAttribute('data-faction'))).toEqual(['argent', 'argent', 'kiln', 'kiln', 'fray', 'fray', 'null-directive', 'null-directive']);
    for (const a of articles) expect(a.getAttribute('title')).toMatch(/^Play /);
    const buttons = controls(into);
    expect(buttons.length).toBe(8);
    for (const [act, title] of buttons) { expect(act).toBe('challenge-play'); expect(title).not.toBe(''); }
    expect(buttons[1]?.[1]).toBe('Play Overwatch: Argent on Redcut Quarry. Best so far: Bronze');
    const iron = cards.get('kiln-iron-tide') as unknown as FakeElement;
    expect(iron.querySelector('[data-tier="gold"]')?.getAttribute('data-state')).toBe('reached');
    expect(iron.querySelector('.ch-chip__word')?.textContent).toBe('Gold');
    expect((cards.get('argent-clean-sweep') as unknown as FakeElement).querySelector('.ch-chip__word')?.textContent).toBe('Not tried');
    (iron.querySelector('[data-act="challenge-play"]') as FakeElement).fire('click');
    expect(picked).toEqual(['kiln-iron-tide']);
  });

  it('counts the medals for the header', () => {
    const t = medalTally({ 'kiln-iron-tide': { medal: 'gold', metric: 0, tick: 0, at: 0 }, 'argent-overwatch': { medal: 'bronze', metric: 0, tick: 0, at: 0 }, 'fray-headhunter': { medal: 'gold', metric: 0, tick: 0, at: 0 } }, 8) as unknown as FakeElement;
    expect(t.getAttribute('aria-label')).toBe('Gold 2 · Silver 0 · Bronze 1 of 8');
    expect((medalTally({}, 8) as unknown as FakeElement).textContent).toBe('No medals yet · 8 challenges');
  });

  it('names a medal in a chip, or Not tried', () => {
    expect((medalChip('silver') as unknown as FakeElement).textContent).toBe('Silver');
    expect((medalChip('silver') as unknown as FakeElement).getAttribute('data-medal')).toBe('silver');
    expect((medalChip(null) as unknown as FakeElement).textContent).toBe('Not tried');
  });
});
