// The challenge judge (docs/plans/challenges.md section 3): the facts of a run become a verdict. `judge` is pure and reads one `ChallengeFacts`; `ChallengeJudge` keeps the medal latched
// across frames. Time is game time (ticks over `TICKS_PER_SECOND`), so pause and game speed change nothing. Bronze is always the base goal.
import { TICKS_PER_SECOND } from '@threat-command/sim';
import type { ChallengeFacts } from './facts';
import { MEDALS } from './types';
import type { ChallengeDef, ChallengeVerdict, Medal } from './types';

const rank = (m: Medal | null): number => (m === null ? -1 : MEDALS.indexOf(m));
export const betterMedal = (a: Medal | null, b: Medal | null): Medal | null => (rank(a) >= rank(b) ? a : b);

/** The best medal whose limit `seconds` still meets, for time goals (`tiers` are bronze, silver, gold limits, falling). */
function byTime(tiers: readonly [number, number, number], seconds: number): Medal | null {
  if (seconds <= tiers[2]) return 'gold';
  if (seconds <= tiers[1]) return 'silver';
  if (seconds <= tiers[0]) return 'bronze';
  return null;
}

function counter(def: Extract<ChallengeDef['goal'], { kind: 'winMetric' }>, f: ChallengeFacts): number {
  switch (def.metric) {
    case 'trainedLost': return f.trainedLost;
    case 'structuresLost': return f.structuresLost;
    case 'machinesTaken': return f.machinesTaken;
    case 'brownoutSeconds': return f.brownoutTicks / TICKS_PER_SECOND;
  }
}

export function judge(def: ChallengeDef, f: ChallengeFacts): ChallengeVerdict {
  const base = { id: def.id, seconds: f.seconds };
  const g = def.goal;
  const over = f.outcome !== null;
  const done = (earned: Medal | null, metric: number): ChallengeVerdict => ({ ...base, earned, failed: earned === null, final: true, reachable: null, metric });
  const open = (earned: Medal | null, reachable: Medal | null, metric: number): ChallengeVerdict => ({ ...base, earned, failed: false, final: false, reachable, metric });
  const failed = (earned: Medal | null, metric: number): ChallengeVerdict => ({ ...base, earned, failed: earned === null, final: true, reachable: null, metric });

  switch (g.kind) {
    case 'winMetric': {
      const m = counter(g, f);
      const meets = (limit: number | null): boolean => limit === null || (g.better === 'lower' ? m <= limit : m >= limit);
      const tier = (): Medal | null => (!meets(g.tiers[0]) ? null : meets(g.tiers[2]) ? 'gold' : meets(g.tiers[1]) ? 'silver' : 'bronze');
      if (f.outcome === 'victory') return done(tier(), m);
      if (over) return failed(null, m);
      // a count that can still rise keeps gold in reach; one that only grows loses tiers as it passes them
      return open(null, g.better === 'higher' ? 'gold' : tier(), m);
    }
    case 'winBy': {
      if (f.outcome === 'victory') { const t = (f.endedAt ?? f.tick) / TICKS_PER_SECOND; return done(byTime(g.tiersSeconds, t), t); }
      if (over || f.seconds > g.tiersSeconds[0]) return failed(null, f.seconds);
      return open(null, byTime(g.tiersSeconds, f.seconds), f.seconds);
    }
    case 'survive': {
      const t = f.endedAt === null ? f.seconds : f.endedAt / TICKS_PER_SECOND;
      // a win is having survived all of it
      const earned = f.outcome === 'victory' ? 'gold' : MEDALS.reduce<Medal | null>((best, medal, k) => (t >= (g.tiersSeconds[k] as number) ? medal : best), null);
      if (over || earned === 'gold') return failed(earned, t);
      return open(earned, 'gold', f.seconds);
    }
    case 'killHq':
    case 'hold': {
      const at = g.kind === 'killHq' ? f.hqKilledAt : f.holdCompletedAt;
      if (at !== null) { const t = at / TICKS_PER_SECOND; return done(byTime(g.tiersSeconds, t), t); }
      if (over || f.seconds > g.tiersSeconds[0]) return failed(null, f.seconds);
      // a hold cannot complete before its length has run from now, or from the start of the hold in progress
      const earliest = g.kind === 'hold' ? (f.holdStartedAt === null ? f.seconds : f.holdStartedAt / TICKS_PER_SECOND) + g.holdSeconds : f.seconds;
      return open(null, byTime(g.tiersSeconds, earliest), f.seconds);
    }
  }
}

/** The judge of one run: the verdict of each frame, with the earned medal only ever going up and the first final verdict kept. */
export class ChallengeJudge {
  private last: ChallengeVerdict | null = null;
  constructor(private readonly def: ChallengeDef) {}

  update(f: ChallengeFacts): ChallengeVerdict {
    if (this.last?.final === true) return this.last;
    const v = judge(this.def, f);
    const earned = betterMedal(this.last?.earned ?? null, v.earned);
    const verdict = { ...v, earned, failed: v.failed && earned === null };
    this.last = verdict;
    return verdict;
  }

  get verdict(): ChallengeVerdict | null { return this.last; }
}
