// Owner: render. Names the kind of a WebGL context loss from what the page saw of its contexts (docs/client/context-loss.md, "The flight recorder"). Pure.
//
// The three ways a page loses WebGL look different from inside:
//   - the browser's GPU process went (a crash, a reset, the watchdog): every context the page holds is lost in the same moment;
//   - the browser dropped the OLDEST context because the page made too many (Chrome keeps about 16): one context, the oldest, with the rest untouched, and not always an event;
//   - one context was reset by itself (a shader that ran too long, a driver reset of that context): one, any age, the rest untouched.
// A page with a single context cannot tell the first from the third, so that case has its own name, and a throwaway context made right after the loss (`FlightProbe`) says whether the
// browser is still handing out WebGL at all.
import type { FlightProbe, FlightVerdict, LossKind } from '@threat-command/client/report/model';

export interface ContextFact {
  id: number;
  role: string;
  madeAtMs: number;
  lostAtMs: number | null;
  forced: boolean;
  /** A throwaway context of the recorder's own: never counted. */
  probe: boolean;
}

/** Contexts lost within this long of the first are one burst. */
export const BURST_MS = 1000;
/** Chrome's limit of live WebGL contexts per page (older versions 16; the newest evicts the oldest past it). */
export const CONTEXT_LIMIT = 16;

export function classifyLoss(all: readonly ContextFact[], probes: readonly FlightProbe[] = [], limit = CONTEXT_LIMIT): FlightVerdict {
  const real = all.filter((c) => !c.probe);
  const lostOnes = real.filter((c) => c.lostAtMs !== null).sort((a, b) => (a.lostAtMs as number) - (b.lostAtMs as number));
  if (lostOnes.length === 0) return { kind: 'none', summary: 'No WebGL context was lost.', firstLostAtMs: null, lostCount: 0, contextCount: real.length, liveBefore: real.length, spreadMs: null };
  const first = lostOnes[0]?.lostAtMs as number;
  const burst = lostOnes.filter((c) => (c.lostAtMs as number) - first <= BURST_MS);
  const spreadMs = Math.round((burst.at(-1)?.lostAtMs as number) - first);
  const live = real.filter((c) => c.madeAtMs <= first && (c.lostAtMs === null || c.lostAtMs >= first));
  const liveBefore = Math.max(live.length, burst.length);
  const failedProbes = probes.filter((p) => p.afterLossMs !== null && (p.outcome === 'no-context' || p.outcome === 'lost-at-once'));
  const okProbes = probes.filter((p) => p.afterLossMs !== null && p.outcome === 'ok');
  const refused = failedProbes.length > 0 && okProbes.length === 0;
  const probeNote = refused
    ? ' The browser then refused a new WebGL context (it blocks WebGL after repeated GPU crashes, or the GPU process was still down).'
    : okProbes.length > 0 ? ' A new WebGL context could still be made right after.' : '';

  const mk = (kind: LossKind, summary: string): FlightVerdict => ({ kind, summary: summary + probeNote, firstLostAtMs: Math.round(first), lostCount: burst.length, contextCount: real.length, liveBefore, spreadMs });
  const names = burst.map((c) => `${c.role}#${c.id}`).join(', ');

  if (burst.every((c) => c.forced)) return mk('forced-by-page', `The page itself called loseContext() on ${names} (a QA hook or the recovery replacing a context).`);

  const oldest = [...live].sort((a, b) => a.madeAtMs - b.madeAtMs).slice(0, burst.length);
  const lostAreOldest = burst.every((c) => oldest.some((o) => o.id === c.id));
  if (liveBefore >= limit && lostAreOldest) return mk('evicted', `${burst.length} of ${liveBefore} live WebGL contexts lost, the oldest (${names}): the browser drops the oldest past its limit of about ${limit}.`);

  if (burst.length >= 2 && burst.length >= liveBefore) return mk('gpu-process-lost', `All ${burst.length} WebGL contexts (${names}) were lost within ${spreadMs} ms of each other: the GPU process went, or the browser reset every context at once.`);

  if (burst.length === 1 && liveBefore <= 1) {
    if (refused) return mk('webgl-blocked', `The page's only WebGL context (${names}) was lost, and the browser then would not make another.`);
    return mk('sole-context-lost', `The page's only WebGL context (${names}) was lost. With one context a GPU process loss and a reset of that one context look the same.`);
  }
  if (burst.length === 1) return mk('single-context-lost', `${names} was lost while ${liveBefore - 1} other WebGL context(s) stayed up: that context alone was reset.`);
  return mk('partial-loss', `${burst.length} of ${liveBefore} live WebGL contexts (${names}) were lost within ${spreadMs} ms; the others stayed up.`);
}
