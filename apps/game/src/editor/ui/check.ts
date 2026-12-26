// The live check panel's model (MK-9, docs/plans/maps-2050.md 4.5 and 5.3 "Validation report"): one plain sentence that says whether the map plays, the findings with where to go,
// and the fairness numbers per start with their spread against the analyser's own tolerances. Pure, so Node tests pin the sentences and the thresholds.
import type { EditorState, FindingView, ValidationView } from '../api';

export type Tone = 'ok' | 'warn' | 'error' | 'pending' | 'none';

export interface FindingRow { key: string; severity: 'error' | 'warning'; message: string; pos: [number, number] | null }

export interface SpreadRow {
  label: string;
  /** Per start, in start order (null when the check did not measure it). */
  values: (number | null)[];
  /** max / min - 1, as a percentage; null with fewer than two measured starts. */
  spread: number | null;
  tone: Tone;
  /** The analyser's tolerance, for the tooltip: "warning above 5 %, error above 10 %". */
  rule: string;
}

export interface CheckModel {
  tone: Tone;
  headline: string;
  detail: string;
  findings: FindingRow[];
  fairness: { headline: string; tone: Tone; rows: SpreadRow[] } | null;
  /** What the live check leaves out, as a sentence ('' when nothing). */
  skipped: string;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The spread of a set of distances: how much further the furthest is than the nearest, in percent. */
export function spreadOf(values: readonly (number | null)[]): number | null {
  const v = values.filter((x): x is number => x !== null && Number.isFinite(x) && x > 0);
  if (v.length < 2) return null;
  return (Math.max(...v) / Math.min(...v) - 1) * 100;
}

/** Tolerances of the analyser (docs/plans/maps-2050.md 4.5): start to enemy warns above 5 % and fails above 10 %; resources warn above 5 % and fail above 15 %. */
export const TOLERANCE = { enemy: { warn: 5, error: 10 }, supply: { warn: 5, error: 15 } } as const;

const toneOf = (spread: number | null, t: { warn: number; error: number }): Tone => (spread === null ? 'none' : spread > t.error ? 'error' : spread > t.warn ? 'warn' : 'ok');

export function fairnessRows(v: ValidationView, starts: number): SpreadRow[] {
  const per = (f: (p: ValidationView['perStart'][number]) => number | null): (number | null)[] =>
    Array.from({ length: starts }, (_, i) => { const p = v.perStart.find((x) => x.start === i + 1); return p === undefined ? null : f(p); });
  const enemy = per((p) => (p.enemyDistance.length === 0 ? null : Math.min(...p.enemyDistance)));
  const supply1 = per((p) => p.supplyDistances[0] ?? null);
  const supply2 = per((p) => p.supplyDistances[1] ?? null);
  const base = per((p) => (p.baseArea > 0 ? p.baseArea : null));
  const row = (label: string, values: (number | null)[], t: { warn: number; error: number } | null): SpreadRow => {
    const spread = spreadOf(values);
    return { label, values, spread, tone: t === null ? 'none' : toneOf(spread, t), rule: t === null ? '' : `Warning above ${t.warn} %, problem above ${t.error} %` };
  };
  const rows = [row('Nearest enemy', enemy, TOLERANCE.enemy), row('First supply', supply1, TOLERANCE.supply), row('Second supply', supply2, TOLERANCE.supply)];
  if (base.some((b) => b !== null)) rows.push(row('Base area', base, null));
  return rows;
}

function worst(tones: Tone[]): Tone {
  return tones.includes('error') ? 'error' : tones.includes('warn') ? 'warn' : tones.includes('ok') ? 'ok' : 'none';
}

export function checkModel(s: Pick<EditorState, 'validation' | 'validating' | 'players'>): CheckModel {
  const v = s.validation;
  if (v === null) {
    return { tone: s.validating ? 'pending' : 'none', headline: s.validating ? 'Checking the map…' : 'Not checked yet', detail: '', findings: [], fairness: null, skipped: '' };
  }
  const findings: FindingRow[] = [...v.errors, ...v.warnings].map((f: FindingView, i) => ({ key: `${f.severity}:${f.code}:${i}`, severity: f.severity, message: f.message, pos: f.pos }));
  const e = v.errors.length;
  const w = v.warnings.length;
  const tone: Tone = e > 0 ? 'error' : w > 0 ? 'warn' : 'ok';
  const headline = e > 0 ? `${plural(e, 'problem stops', 'problems stop')} play` : w > 0 ? `Playable, with ${plural(w, 'warning', 'warnings')}` : 'Ready to test-play';
  const kind = v.mode === 'full' ? 'Full check' : 'Live check';
  const detail = v.stale ? (s.validating ? 'The map changed: checking again…' : 'The map changed since this check.') : `${kind}, ${Math.round(v.ms)} ms.`;
  const rows = fairnessRows(v, s.players.length);
  const ft = worst(rows.map((r) => r.tone));
  const enemy = rows[0];
  const fairHead = enemy === undefined || enemy.spread === null
    ? 'Fairness is measured once two starts can reach each other.'
    : ft === 'ok' ? `Fair: every start is within ${Math.max(1, Math.ceil(Math.max(...rows.map((r) => r.spread ?? 0))))} % of the others.`
      : `Uneven: ${rows.filter((r) => r.tone === 'error' || r.tone === 'warn').map((r) => r.label.toLowerCase()).join(' and ')} differ${rows.filter((r) => r.tone === 'error' || r.tone === 'warn').length === 1 ? 's' : ''} between starts.`;
  return {
    tone, headline, detail, findings,
    fairness: s.players.length < 2 ? null : { headline: fairHead, tone: ft, rows },
    skipped: v.skipped.length === 0 ? '' : `The live check leaves out ${v.skipped.join(', ')}. The full check runs them, and test-play runs it first.`,
  };
}

/** A distance for the fairness table: world units, rounded, with thousands separated. */
export const distance = (v: number | null): string => (v === null ? '' : Math.round(v).toLocaleString('en-US'));
