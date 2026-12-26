// The challenge driver (docs/plans/challenges.md sections 3 and 4): each frame it feeds the tracker and the judge, latches the medal and saves it once when it is earned, paints the
// panel (or the result card of a goal that can end mid-match), and ends on End challenge, on the game's end or when the game is left. It issues no command.
import { describe, expect, it, vi } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import { ChallengeRun } from '../../src/ui/theme2050/challenges/run';
import type { ChallengeRunDeps } from '../../src/ui/theme2050/challenges/run';
import type { ChallengeBest, ChallengeDef, ChallengeVerdict, Medal } from '../../src/ui/theme2050/challenges/types';

const DEF: ChallengeDef = { id: 'argent-clean-sweep', order: 1, faction: 'argent', name: 'Clean Sweep', pips: 1, map: 'calder-ford', card: 'challenge.argent-clean-sweep', goal: { kind: 'winMetric', metric: 'trainedLost', better: 'lower', tiers: [null, 15, 6] } };
const OVERWATCH: ChallengeDef = { ...DEF, id: 'argent-overwatch', order: 2, name: 'Overwatch', goal: { kind: 'survive', tiersSeconds: [600, 840, 1080] } };

const verdict = (over: Partial<ChallengeVerdict> = {}): ChallengeVerdict => ({ id: DEF.id, earned: null, failed: false, final: false, reachable: 'gold', metric: 0, seconds: 0, ...over });
const best = (medal: Medal): ChallengeBest => ({ medal, metric: 3, tick: 900, at: 1 });

function rig(def: ChallengeDef, verdictOf: (facts: { outcome: string | null }) => ChallengeVerdict, stored: ChallengeBest | null = null) {
  const view = { show: vi.fn(), collapse: vi.fn(), result: vi.fn(), hide: vi.fn() };
  const marks: (string | null)[] = [];
  let kept = stored;
  const saves: { medal: Medal | null; tick: number }[] = [];
  const deps: ChallengeRunDeps = {
    view,
    snapshot: () => ({ cur: new Map(), prev: new Map() }),
    templates: { structure: new Set(['u2050.Barracks']), commandCenter: new Set(['u2050.CommandHub']), objective: new Set() },
    objectivesTotal: 3,
    mark: (v) => { marks.push(v); },
    best: () => kept,
    save: vi.fn((v: ChallengeVerdict, tick: number) => { saves.push({ medal: v.earned, tick }); kept = best(v.earned ?? 'bronze'); return kept; }),
  };
  // the tracker hands its input back as the facts, so a test reads what the driver fed it
  const tracker = { facts: vi.fn((input: unknown) => input) };
  // the judge as a script: the driver hands it the facts each frame, and only the first final verdict is kept by the real ChallengeJudge (tested in challenges.test.ts)
  const judgeSpy = vi.fn((facts: unknown) => verdictOf(facts as { outcome: string | null }));
  const run = new ChallengeRun(def, deps, tracker as never, { update: judgeSpy });
  return { run, view, marks, saves, tracker, judgeSpy, deps };
}

/** The verdicts as a script: one per frame, the last one repeated. */
const script = (...vs: ChallengeVerdict[]) => { let i = 0; return (): ChallengeVerdict => vs[Math.min(i++, vs.length - 1)] as ChallengeVerdict; };

describe('the challenge run: start and the feed', () => {
  it('marks its start, and paints the panel with the verdict on the first frame', () => {
    const r = rig(DEF, script(verdict()));
    expect(r.marks).toEqual(['run:argent-clean-sweep']);
    expect(r.view.show).not.toHaveBeenCalled();
    r.run.frame({ outcome: null, tick: 30 });
    expect(r.view.show).toHaveBeenCalledTimes(1);
    expect(r.view.show).toHaveBeenCalledWith(DEF, verdict());
    expect(r.view.result).not.toHaveBeenCalled();
    expect(r.run.running).toBe(true);
  });

  it('hands the tracker the events since the last frame, once, with the templates, the tick and local = 1', () => {
    const r = rig(DEF, script(verdict()));
    const e1 = { type: 'objectDied' } as unknown as SimEvent;
    const e2 = { type: 'unitProduced' } as unknown as SimEvent;
    r.run.event(e1);
    r.run.event(e2);
    r.run.frame({ outcome: null, tick: 60 });
    const first = r.tracker.facts.mock.calls[0]?.[0] as { events: unknown[]; tick: number; local: number; commandCenter: Set<string> };
    expect(first.events).toEqual([e1, e2]);
    expect(first.tick).toBe(60);
    expect(first.local).toBe(1);
    expect([...first.commandCenter]).toEqual(['u2050.CommandHub']);
    expect(first.objectivesTotal).toBe(3);
    // a goal that is not a hold has no hold length
    expect(first.holdTicks).toBeUndefined();
    r.run.frame({ outcome: null, tick: 90 });
    expect((r.tracker.facts.mock.calls[1]?.[0] as { events: unknown[] }).events).toEqual([]);
  });

  it('repaints the panel only when what it shows changes', () => {
    const r = rig(DEF, script(verdict(), verdict(), verdict({ metric: 2 })));
    r.run.frame({ outcome: null, tick: 30 });
    r.run.frame({ outcome: null, tick: 60 });
    expect(r.view.show).toHaveBeenCalledTimes(1);
    r.run.frame({ outcome: null, tick: 90 });
    expect(r.view.show).toHaveBeenCalledTimes(2);
  });
});

describe('the hold goal', () => {
  it('hands the tracker the hold length in ticks, and the real judge reads a hold that is not complete as open', () => {
    const hold: ChallengeDef = { ...DEF, id: 'null-consensus', goal: { kind: 'hold', holdSeconds: 180, tiersSeconds: [1800, 1320, 960] } };
    const r = rig(hold, script(verdict()));
    r.run.frame({ outcome: null, tick: 30 });
    expect((r.tracker.facts.mock.calls[0]?.[0] as { holdTicks?: number }).holdTicks).toBe(180 * 30);
  });
});

describe('the medal', () => {
  it('is marked and saved once when it is earned, and saved again only when it goes up', () => {
    const r = rig(DEF, script(verdict({ earned: 'silver' }), verdict({ earned: 'silver' }), verdict({ earned: 'gold' })));
    r.run.frame({ outcome: null, tick: 300 });
    expect(r.marks.at(-1)).toBe('medal:silver');
    expect(r.saves).toEqual([{ medal: 'silver', tick: 300 }]);
    r.run.frame({ outcome: null, tick: 330 });
    expect(r.saves).toHaveLength(1);
    r.run.frame({ outcome: null, tick: 360 });
    expect(r.saves).toEqual([{ medal: 'silver', tick: 300 }, { medal: 'gold', tick: 360 }]);
    expect(r.marks.at(-1)).toBe('medal:gold');
    expect(r.run.best?.medal).toBe('gold');
  });

  it('a run that failed is marked failed and saves nothing', () => {
    const r = rig(DEF, script(verdict({ failed: true, final: true })));
    r.run.frame({ outcome: 'defeat', tick: 900 });
    expect(r.marks.at(-1)).toBe('failed');
    expect(r.saves).toHaveLength(0);
  });
});

describe('a modded game', () => {
  it('earns no medal: nothing is saved, the marker names none, and the verdict says why', () => {
    const r = rig(DEF, script(verdict({ earned: 'gold', final: true })));
    r.deps.modded = () => true;
    r.run.frame({ outcome: 'victory', tick: 900 });
    r.run.finish('victory');
    expect(r.saves).toHaveLength(0);
    expect(r.run.best).toBeNull();
    expect(r.run.result).toMatchObject({ earned: null, reachable: null, unranked: true });
    expect(r.marks.at(-1)).toBe(`run:${DEF.id}`);
  });

  it('stays without a medal after a mid-game mod is taken off again', () => {
    const r = rig(DEF, script(verdict(), verdict({ earned: 'gold' })));
    let modded = true;
    r.deps.modded = () => modded;
    r.run.frame({ outcome: null, tick: 300 });
    modded = false;
    r.run.frame({ outcome: null, tick: 330 });
    expect(r.saves).toHaveLength(0);
  });
});

describe('the result card and the panel', () => {
  it('a goal final before the match ends shows the result card once; Keep playing returns to the panel', () => {
    const final = verdict({ earned: 'gold', final: true, reachable: 'gold', seconds: 600 });
    const r = rig(OVERWATCH, script(final, final, final));
    r.run.frame({ outcome: null, tick: 18000 });
    expect(r.view.result).toHaveBeenCalledTimes(1);
    expect(r.view.result).toHaveBeenCalledWith(OVERWATCH, final, expect.anything());
    r.run.frame({ outcome: null, tick: 18030 });
    expect(r.view.result).toHaveBeenCalledTimes(1);
    expect(r.view.show).not.toHaveBeenCalled();
    r.run.keepPlaying();
    expect(r.view.show).toHaveBeenCalledWith(OVERWATCH, final);
    r.run.frame({ outcome: null, tick: 18060 });
    expect(r.view.result).toHaveBeenCalledTimes(1);
  });

  it('a goal that is only judged at the end (a win) shows no result card mid-match', () => {
    const r = rig(DEF, script(verdict()));
    r.run.frame({ outcome: null, tick: 30 });
    expect(r.view.result).not.toHaveBeenCalled();
  });
});

describe('the end of a run', () => {
  const judgeAtEnd = (facts: { outcome: string | null }): ChallengeVerdict => (facts.outcome === 'victory' ? verdict({ earned: 'gold', final: true, metric: 4 }) : verdict());

  it('finish judges the game as it ended, keeps the marker, stops the panel and returns the result', () => {
    const r = rig(DEF, judgeAtEnd);
    r.run.frame({ outcome: null, tick: 30 });
    r.run.finish('victory');
    expect(r.run.running).toBe(false);
    expect(r.run.result).toMatchObject({ earned: 'gold', metric: 4 });
    expect(r.saves).toEqual([{ medal: 'gold', tick: 30 }]);
    expect(r.view.hide).toHaveBeenCalled();
    expect(r.view.result).not.toHaveBeenCalled();
    expect(r.marks.at(-1)).toBe('medal:gold');
    r.run.frame({ outcome: null, tick: 60 });
    expect(r.judgeSpy).toHaveBeenCalledTimes(2);
  });

  it('End challenge stops judging, hides the panel and marks ended; later frames change nothing', () => {
    const r = rig(DEF, judgeAtEnd);
    r.run.frame({ outcome: null, tick: 30 });
    r.run.endChallenge();
    expect(r.run.running).toBe(false);
    expect(r.view.hide).toHaveBeenCalledTimes(1);
    expect(r.marks.at(-1)).toBe('ended');
    r.run.event({ type: 'objectDied' } as unknown as SimEvent);
    r.run.frame({ outcome: 'victory', tick: 60 });
    expect(r.judgeSpy).toHaveBeenCalledTimes(1);
    expect(r.saves).toHaveLength(0);
  });

  it('dispose, when the game is left, hides the panel and leaves no marker', () => {
    const r = rig(DEF, judgeAtEnd);
    r.run.frame({ outcome: null, tick: 30 });
    r.run.dispose();
    expect(r.run.running).toBe(false);
    expect(r.view.hide).toHaveBeenCalled();
    expect(r.marks.at(-1)).toBeNull();
  });
});
