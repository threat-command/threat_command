// The look of a challenge medal (docs/plans/challenges.md, slice C): the medal mark (an inline SVG on the theme's 24 x 24 grid, no licensed art), the outline chip that names a
// medal in words, the three-square difficulty pips, and the plain words of a goal and its tiers, made from the definition's own thresholds. The panel (challengePanel.ts) and the
// list cards (challengeList.ts) draw from here, and the score screen's challenge line takes `medalChip`. A medal is never shown by colour alone: the chip and every rung say its
// name, and a rung's state (reached, still in reach, lost) is also in its shape (filled, outline, struck) and in its accessible name.
import { h } from '../dom';
import { MEDALS } from './types';
import type { ChallengeBest, ChallengeDef, ChallengeGoal, ChallengeVerdict, Medal } from './types';
import { challengeWords } from './words';
import './challenges.css';

export const MEDAL_LABEL: Readonly<Record<Medal, string>> = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold' };

/** 0 for none, then bronze 1, silver 2, gold 3. */
export const medalRank = (m: Medal | null | undefined): number => (m === null || m === undefined ? 0 : MEDALS.indexOf(m) + 1);

/** A rung of the ladder: earned, still in reach, or out of reach for this run. */
export type RungState = 'reached' | 'open' | 'lost';

/** Where a tier stands in a run: earned latches; past the best still reachable it is lost; a failed run has nothing left in reach. */
export function rungState(tier: Medal, v: Pick<ChallengeVerdict, 'earned' | 'reachable' | 'failed'>): RungState {
  if (medalRank(tier) <= medalRank(v.earned)) return 'reached';
  if (!v.failed && medalRank(tier) <= medalRank(v.reachable)) return 'open';
  return 'lost';
}

/**
 * The tier the run plays for now, or null (all earned, or failed): the best still in reach for a goal judged once (a win, a time limit), and the next one up for a goal whose
 * tiers are earned one by one as the clock passes them (`survive`).
 */
export function targetTier(v: Pick<ChallengeVerdict, 'earned' | 'reachable' | 'failed'>, kind: ChallengeGoal['kind'] | null = null): Medal | null {
  if (v.failed || v.reachable === null) return null;
  if (medalRank(v.reachable) <= medalRank(v.earned)) return null;
  return kind === 'survive' ? MEDALS[medalRank(v.earned)] ?? null : v.reachable;
}

const NS = 'http://www.w3.org/2000/svg';
/** The ribbon: two straps that cross above the disc, open at the top, so even a small mark reads as a medal on its ribbon. */
const RIBBON = 'M5.4 2.4h4.3l3.5 7.1H8.9z M18.6 2.4h-4.3l-3.5 7.1h4.3z';
/** An octagon of radius r about the disc's centre (12, 15.4), the theme's engineered round (Stop's octagon). */
function octagon(r: number): string {
  const pts: string[] = [];
  for (let k = 0; k < 8; k++) {
    const a = ((22.5 + k * 45) * Math.PI) / 180;
    pts.push(`${(12 + r * Math.cos(a)).toFixed(2)} ${(15.4 + r * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join('L')}z`;
}
/** The outline disc sits inside the struck one's edge, so its stroke keeps the same outer size. */
const DISC = octagon(5.7);
/** A struck medal: the disc, a ring cut into it and its centre, filled even-odd so the ring reads as an engraving. */
const DISC_STRUCK = `${octagon(6.5)} ${octagon(4.5)} ${octagon(3.1)}`;

function path(d: string, attrs: Record<string, string>): SVGPathElement {
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, v);
  return p;
}

/**
 * The medal mark: two crossed straps over an octagonal disc, in the medal's metal (`currentColor`, set by `.ch-mark--<medal>`). Reached is struck in full; in reach keeps its
 * ribbon and draws the disc as an outline; lost is that dimmed with a slash through it; `none` (not tried) is the dim outline. Decorative: the words beside it say the same.
 */
export function medalMark(medal: Medal | null, state: RungState | 'none' = 'reached', size: number | string = 20): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', `ch-mark ch-mark--${medal ?? 'none'}`);
  svg.setAttribute('data-state', state);
  const line = { fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
  svg.append(path(RIBBON, { fill: 'currentColor', class: 'ch-mark__ribbon' }));
  if (state === 'reached') svg.append(path(DISC_STRUCK, { fill: 'currentColor', 'fill-rule': 'evenodd' }));
  else svg.append(path(DISC, line));
  if (state === 'lost') svg.append(path('M4.6 21.4L19.4 6.6', { ...line, class: 'ch-mark__slash' }));
  return svg;
}

/**
 * A medal named in an outline tag (solar.io's status style): the mark and the word in the medal's metal, a thin border of the same. `null` is "Not tried" (or `empty`) in the quiet ink.
 * For the list cards' best medal and the score screen's challenge line. Carries `data-medal`.
 */
export function medalChip(medal: Medal | null, opts: { empty?: string; prefix?: string; size?: 'sm' | 'md' } = {}): HTMLElement {
  const word = medal === null ? opts.empty ?? 'Not tried' : MEDAL_LABEL[medal];
  const el = h('span', { class: `ch-chip ch-chip--${medal ?? 'none'}${opts.size === 'md' ? ' ch-chip--md' : ''}`, 'data-medal': medal ?? 'none' },
    medalMark(medal, medal === null ? 'none' : 'reached', 16),
    opts.prefix === undefined ? null : h('span', { class: 'ch-chip__prefix', text: opts.prefix }),
    h('span', { class: 'ch-chip__word', text: word }));
  return el;
}

/** Difficulty as three squares, `n` of them lit; one image to a screen reader ("Difficulty 2 of 3"). */
export function pips(n: number, max = 3): HTMLElement {
  return h('span', { class: 'ch-pips', role: 'img', 'aria-label': `Difficulty ${n} of ${max}`, 'data-pips': String(n) },
    ...Array.from({ length: max }, (_, i) => h('i', { class: 'ch-pips__pip', 'data-on': i < n ? '1' : '0' })));
}

/** Game time as the HUD writes it: m:ss, or h:mm:ss from an hour. Negative counts as 0. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return hh > 0 ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

/** The words a challenge's card in content/help/u2050/challenges.md gives, when the caller has them; each falls back to the words made here. */
export interface ChallengeWords { brief?: string; goal?: string; tiers?: readonly [string, string, string] }

/** A challenge's card text (`HelpBook.card(id).text`) as the look's words: the brief, the goal and the three tier lines, each only when the card has it. */
export function cardWordsOf(text: string): ChallengeWords {
  const w = challengeWords(text);
  const tiers: [string, string, string] = [w.bronze, w.silver, w.gold];
  return {
    ...(w.brief === '' ? {} : { brief: w.brief }),
    ...(w.goal === '' ? {} : { goal: w.goal }),
    ...(tiers.every((t) => t !== '') ? { tiers } : {}),
  };
}

type MetricKind = Extract<ChallengeGoal, { kind: 'winMetric' }>['metric'];
/** What a win goal counts: the readout's label, and the noun of a tier line ("units lost"). */
const METRIC: Readonly<Record<MetricKind, { label: string; noun: string; one: string }>> = {
  trainedLost: { label: 'Units lost', noun: 'units lost', one: 'unit lost' },
  structuresLost: { label: 'Structures lost', noun: 'structures lost', one: 'structure lost' },
  machinesTaken: { label: 'Machines taken', noun: 'machines taken', one: 'machine taken' },
  brownoutSeconds: { label: 'Time in brown-out', noun: 'in brown-out', one: 'in brown-out' },
};

/** A metric value as words: a count, or a time for the brown-out goal. */
export function metricText(goal: ChallengeGoal, value: number): string {
  if (goal.kind === 'winMetric') return goal.metric === 'brownoutSeconds' ? clock(value) : String(Math.max(0, Math.round(value)));
  return clock(value);
}

/** The readout's label for a win goal's counter ("Units lost"); null for a goal judged on the clock. */
export const metricLabel = (goal: ChallengeGoal): string | null => (goal.kind === 'winMetric' ? METRIC[goal.metric].label : null);

/** The limit (game seconds) or threshold of one tier; null where the tier is the bare goal (a win). */
export function tierValue(goal: ChallengeGoal, tier: Medal): number | null {
  const i = MEDALS.indexOf(tier);
  if (goal.kind === 'winMetric') return goal.tiers[i] ?? null;
  return goal.tiersSeconds[i] ?? null;
}

/** A threshold as a line: short "6 or fewer lost", "3 or more taken", "None", "1:00 or less"; long "6 or fewer units lost", "No brown-out", "1:00 or less in brown-out". */
function thresholdWords(goal: Extract<ChallengeGoal, { kind: 'winMetric' }>, n: number, short: boolean): string {
  const m = METRIC[goal.metric];
  if (goal.metric === 'brownoutSeconds') return n === 0 ? (short ? 'None' : 'No brown-out') : `${clock(n)} or less${short ? '' : ' in brown-out'}`;
  const noun = short ? m.noun.split(' ').pop() ?? m.noun : n === 1 ? m.one : m.noun;
  if (goal.better === 'lower') return n === 0 ? (short ? `None ${noun}` : `No ${m.noun}`) : `${n} or fewer ${noun}`;
  return `${n} or more ${noun}`;
}

/** One tier's line. `short` for the ladder ("6 or fewer lost", "By 11:00"); long for a sentence ("Win with 6 or fewer units lost", "Win by 11:00"). */
export function tierWords(def: ChallengeDef, tier: Medal, short = true): string {
  const g = def.goal;
  const v = tierValue(g, tier);
  switch (g.kind) {
    case 'winMetric': {
      if (v === null) return 'Win';
      const t = thresholdWords(g, v, short);
      return short ? t : `Win with ${t.charAt(0).toLowerCase()}${t.slice(1)}`;
    }
    case 'winBy': return short ? `By ${clock(v ?? 0)}` : `Win by ${clock(v ?? 0)}`;
    case 'survive': return short ? `To ${clock(v ?? 0)}` : `Hold out to ${clock(v ?? 0)}`;
    case 'killHq': return short ? `By ${clock(v ?? 0)}` : `HQ down by ${clock(v ?? 0)}`;
    case 'hold': return short ? `By ${clock(v ?? 0)}` : `Hold complete by ${clock(v ?? 0)}`;
  }
}

/** The goal in one sentence, from its kind (the help card's goal line replaces it when given). */
export function goalSentence(def: ChallengeDef): string {
  const g = def.goal;
  switch (g.kind) {
    case 'winMetric':
      if (g.metric === 'trainedLost') return 'Win, and lose as few trained units as you can.';
      if (g.metric === 'structuresLost') return 'Win, and lose as few structures as you can.';
      if (g.metric === 'machinesTaken') return 'Win, and take as many enemy machines as you can.';
      return 'Win without letting your power brown out.';
    case 'winBy': return 'Win, and the sooner the better.';
    case 'survive': return 'Stay in the game. Each medal is a time on the clock.';
    case 'killHq': return 'Destroy the enemy HQ. Nothing else counts.';
    case 'hold': return `Hold every capturable structure at once for ${clock(g.holdSeconds)}, without a break.`;
  }
}

/** The goal's unit in a readout: the tier "at" words for a counter ("gold at 6 or fewer"), the limit for a clock ("Gold if you win by 11:00"). */
export function targetLine(def: ChallengeDef, tier: Medal): string {
  const g = def.goal;
  const name = MEDAL_LABEL[tier];
  const v = tierValue(g, tier);
  switch (g.kind) {
    case 'winMetric':
      if (v === null) return `Win for ${name.toLowerCase()}`;
      if (g.metric === 'brownoutSeconds') return v === 0 ? `${name} with no brown-out` : `${name} at ${clock(v)} or less`;
      if (g.better === 'lower') return v === 0 ? `${name} with none lost` : `${name} at ${v} or fewer`;
      return `${name} at ${v} or more`;
    case 'winBy': return `${name} if you win by ${clock(v ?? 0)}`;
    case 'survive': return `${name} at ${clock(v ?? 0)}`;
    case 'killHq': return `${name} if their HQ falls by ${clock(v ?? 0)}`;
    case 'hold': return `${name} if the hold is complete by ${clock(v ?? 0)}`;
  }
}

/** Seconds left to the tier's limit (clock goals), else null. */
export function secondsLeft(def: ChallengeDef, tier: Medal, seconds: number): number | null {
  if (def.goal.kind === 'winMetric') return null;
  const v = tierValue(def.goal, tier);
  return v === null ? null : Math.max(0, v - seconds);
}

/** What a modded run says instead of a medal. */
export const MODDED_LINE = 'Mods changed this game, so it earns no medal.';

/** What a finished run did, in one line ("You held out to 18:00.", "Their HQ fell at 11:42.", "6 units lost."). */
export function resultLine(def: ChallengeDef, v: ChallengeVerdict): string {
  const g = def.goal;
  if (v.unranked === true) return MODDED_LINE;
  if (v.failed) {
    if (g.kind === 'survive' || g.kind === 'winMetric') return 'You were defeated.';
    const limit = tierValue(g, 'bronze');
    return limit !== null && v.seconds >= limit ? `The ${clock(limit)} limit has passed.` : 'You were defeated.';
  }
  switch (g.kind) {
    case 'winMetric': {
      const m = METRIC[g.metric];
      if (g.metric === 'brownoutSeconds') return v.metric === 0 ? 'You won with no brown-out.' : `You won with ${clock(v.metric)} in brown-out.`;
      return `You won with ${v.metric} ${v.metric === 1 ? m.one : m.noun}.`;
    }
    case 'winBy': return `You won at ${clock(v.metric)}.`;
    case 'survive': return `You held out to ${clock(v.metric)}.`;
    case 'killHq': return `Their HQ fell at ${clock(v.metric)}.`;
    case 'hold': return `The hold was complete at ${clock(v.metric)}.`;
  }
}

/** A stored or earned result's value as a short note ("6 lost", "11:42"), for a best line. */
export function bestNote(def: ChallengeDef, metric: number): string {
  const g = def.goal;
  if (g.kind !== 'winMetric') return clock(metric);
  if (g.metric === 'brownoutSeconds') return metric === 0 ? 'no brown-out' : `${clock(metric)} in brown-out`;
  return `${metric} ${(metric === 1 ? METRIC[g.metric].one : METRIC[g.metric].noun)}`;
}

/**
 * The score screen's line for a challenge: "Challenge Clean Sweep: [Silver] (14 units lost). Best: [Gold]" (no full stop straight after a chip: it floats off the box). The medal is a chip, so it is named in words as well as colour. The first
 * sentence leads (the score screen styles it), and `v` is null when the run never judged a frame.
 */
export function challengeScoreNote(def: ChallengeDef, v: ChallengeVerdict | null, best: ChallengeBest | null): HTMLElement {
  const earned = v?.earned ?? null;
  const detail = v === null || earned === null ? null : def.goal.kind === 'winMetric' ? bestNote(def, v.metric) : `at ${clock(v.metric)}`;
  return h('span', { class: 'ch-note' },
    h('strong', { class: 'sh-score__notelead' }, `Challenge ${def.name}: `, medalChip(earned, { empty: 'No medal' }), v?.unranked === true ? ` ${MODDED_LINE}` : detail === null ? null : ` (${detail}).`),
    best === null ? null : h('span', { class: 'ch-note__best' }, ' Best: ', medalChip(best.medal)));
}
