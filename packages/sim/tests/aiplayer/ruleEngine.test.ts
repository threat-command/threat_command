// The rule engine (docs/components/ai-rule-engine.md): evaluation offsets and periods, one-shot, enable and disable, subroutines, team context, "otherwise" actions, the
// difficulty filter, counters, flags and timers. The AI is driven by hand (harness.ts) with a scripted RNG, so the draws a vector depends on are fixed in the test.
// Mutation evidence is in the merge note: 5 (no random first offset), 6 (difficulty ignored).

import { describe, expect, it } from 'vitest';
import { act, cmpOf, cond, def, harness, script, teamDef } from './harness';

const counter = (h: ReturnType<typeof harness>, name: string): number => h.ai.rules.getCounter(name);
const fires = (h: ReturnType<typeof harness>, name: string): number[] => h.eventsOf('aiScript').filter((e) => e.script === name).map((e) => e.tick);

describe('delay offset and period (ScriptEngine.cpp:6892-6976)', () => {
  it('a delayed script is first evaluated at the random frame the RNG gave, and then every delay ticks exactly', () => {
    const h = harness(def({ scripts: [script('A', { delayTicks: 90, when: [[cond('always')]], then: [act('incrementCounter', 'n', 1)] })] }), { rng: [37] });
    h.tick(400);
    expect(fires(h, 'A')).toEqual([37, 127, 217, 307, 397]);
    expect(counter(h, 'n')).toBe(5);
  });

  it('every scripted delay draws its own offset, in file order', () => {
    const h = harness(def({
      scripts: [
        script('A', { delayTicks: 30, when: [[cond('always')]], then: [act('noOp'), act('incrementCounter', 'a', 1)] }),
        script('B', { delayTicks: 30, when: [[cond('always')]], then: [act('incrementCounter', 'b', 1)] }),
        script('C', { delayTicks: 0, when: [[cond('always')]], then: [act('incrementCounter', 'c', 1)] }),
      ],
    }), { rng: [10, 20] });
    h.tick(61);
    expect(fires(h, 'A')[0]).toBe(10);
    expect(fires(h, 'B')[0]).toBe(20);
    expect(fires(h, 'C')[0]).toBe(1);
    expect(h.rng.queue).toEqual([]); // the script without a delay drew nothing
  });

  it('a script without a delay is evaluated every tick', () => {
    const h = harness(def({ scripts: [script('A', { when: [[cond('always')]], then: [act('incrementCounter', 'n', 1)] })] }));
    h.tick(25);
    expect(counter(h, 'n')).toBe(25);
  });

  it('the offset never leaves [0, 60]: a larger draw is clamped by the RNG range', () => {
    const h = harness(def({ scripts: [script('A', { delayTicks: 60, when: [[cond('always')]], then: [act('incrementCounter', 'n', 1)] })] }), { rng: [500] });
    h.tick(100);
    expect(fires(h, 'A')[0]).toBe(60);
  });
});

describe('derived offsets (FI-6: a 2050 plan with scriptOffsets "derived")', () => {
  const always = (name: string): ReturnType<typeof script> => script(name, { delayTicks: 30, when: [[cond('always')]], then: [act('incrementCounter', name, 1)] });
  const first = (h: ReturnType<typeof harness>, name: string): number => fires(h, name)[0] as number;

  it('draws nothing from the stream, and each offset is in [0, 60]', () => {
    const h = harness(def({ scriptOffsets: 'derived', scripts: [always('A'), always('B'), always('C')] }), { rng: [11, 22, 33] });
    h.tick(70);
    expect(h.rng.queue).toEqual([11, 22, 33]);
    for (const n of ['A', 'B', 'C']) expect(first(h, n)).toBeLessThanOrEqual(60);
  });

  it('a script keeps its first evaluation frame when other scripts are added before it or removed (4 for the name "Build Power", worked out apart from the engine)', () => {
    const alone = harness(def({ scriptOffsets: 'derived', scripts: [always('Build Power')] }));
    alone.tick(70);
    const crowded = harness(def({ scriptOffsets: 'derived', scripts: [always('X'), always('Y'), always('Z'), always('Build Power')] }));
    crowded.tick(70);
    expect(first(alone, 'Build Power')).toBe(first(crowded, 'Build Power'));
    expect(first(alone, 'Build Power')).toBe(4);
  });

  it('two scripts of one name get offsets of their own (by occurrence)', () => {
    const h = harness(def({ scriptOffsets: 'derived', scripts: [always('Dup'), always('Dup'), always('Dup')] }));
    h.tick(1);
    expect(h.ai.rules.scripts.map((r) => r.frameToEvaluate)).toEqual([16, 54, 2]);
  });

  it('a plan without the field (every Zero Hour plan) still draws one offset per delayed script, in file order', () => {
    const h = harness(def({ scripts: [always('A'), always('B')] }), { rng: [5, 9] });
    h.tick(1);
    expect(h.ai.rules.scripts.map((r) => r.frameToEvaluate)).toEqual([5, 9]);
    expect(h.rng.queue).toEqual([]);
  });
});

describe('one-shot, enable and disable', () => {
  it('a one-shot script fires once and is then inactive', () => {
    const h = harness(def({ scripts: [script('A', { oneShot: true, when: [[cond('always')]], then: [act('incrementCounter', 'n', 1)] })] }));
    h.tick(20);
    expect(counter(h, 'n')).toBe(1);
  });

  it('a one-shot script retires after its "otherwise" actions too, when no team is involved (EA ScriptEngine.cpp:7040)', () => {
    const h = harness(def({ scripts: [script('A', { oneShot: true, when: [[cond('flag', 'f', true)]], then: [act('incrementCounter', 'then', 1)], otherwise: [act('incrementCounter', 'else', 1)] })] }));
    h.tick(5);
    h.ai.rules.setFlag('f', true);
    h.tick(5);
    expect(counter(h, 'else')).toBe(1);
    expect(counter(h, 'then')).toBe(0);
  });

  it('an inactive script does nothing until enableScript', () => {
    const h = harness(def({
      scripts: [
        script('Sleeper', { active: false, when: [[cond('always')]], then: [act('incrementCounter', 'n', 1)] }),
        script('Waker', { oneShot: true, delayTicks: 0, when: [[cond('counter', 'go', cmpOf('ge'), 1)]], then: [act('enableScript', 'Sleeper')] }),
      ],
    }));
    h.tick(10);
    expect(counter(h, 'n')).toBe(0);
    h.ai.rules.setCounter('go', 1);
    h.tick(10);
    expect(counter(h, 'n')).toBeGreaterThanOrEqual(9);
  });

  it('disableScript stops a running script', () => {
    const h = harness(def({
      scripts: [
        script('Runner', { when: [[cond('always')]], then: [act('incrementCounter', 'n', 1)] }),
        script('Stopper', { oneShot: true, when: [[cond('counter', 'n', cmpOf('ge'), 5)]], then: [act('disableScript', 'Runner')] }),
      ],
    }));
    h.tick(30);
    expect(counter(h, 'n')).toBeLessThan(8);
  });
});

describe('subroutines', () => {
  const sub = (over = {}) => script('Sub', { subroutine: true, when: [[cond('always')]], then: [act('incrementCounter', 'sub', 1)], ...over });

  it('a subroutine does not run by itself', () => {
    const h = harness(def({ scripts: [sub()] }));
    h.tick(20);
    expect(counter(h, 'sub')).toBe(0);
  });

  it('callSubroutine runs it through executeScript: activity, conditions and difficulty apply', () => {
    const caller = (name = 'Caller') => script(name, { oneShot: true, when: [[cond('always')]], then: [act('callSubroutine', 'Sub')] });
    const ok = harness(def({ scripts: [caller(), sub()] }));
    ok.tick(3);
    expect(counter(ok, 'sub')).toBe(1);
    const inactive = harness(def({ scripts: [caller(), sub({ active: false })] }));
    inactive.tick(3);
    expect(counter(inactive, 'sub')).toBe(0);
    const falseCond = harness(def({ scripts: [caller(), sub({ when: [[cond('flag', 'never', true)]] })] }));
    falseCond.tick(3);
    expect(counter(falseCond, 'sub')).toBe(0);
    const hardOnly = harness(def({ scripts: [caller(), sub({ difficulties: ['hard'] })] }));
    hardOnly.tick(3);
    expect(counter(hardOnly, 'sub')).toBe(0);
  });

  it('calling a script that is not a subroutine does nothing', () => {
    const h = harness(def({ scripts: [script('Plain', { active: false, when: [[cond('always')]], then: [act('incrementCounter', 'p', 1)] }), script('Caller', { oneShot: true, when: [[cond('always')]], then: [act('callSubroutine', 'Plain')] })] }));
    h.tick(5);
    expect(counter(h, 'p')).toBe(0);
  });

  it('a called subroutine keeps its own delay', () => {
    const h = harness(def({
      scripts: [sub({ delayTicks: 100 }), script('Caller', { when: [[cond('always')]], then: [act('callSubroutine', 'Sub')] })],
    }), { rng: [40] });
    h.tick(300);
    // first call at tick >= 40 runs it, then the next one only 100 ticks later
    expect(fires(h, 'Sub')).toEqual([40, 140, 240]);
  });

  it('a subroutine that calls itself stops at a fixed depth', () => {
    const h = harness(def({ scripts: [script('Loop', { subroutine: true, when: [[cond('always')]], then: [act('incrementCounter', 'n', 1), act('callSubroutine', 'Loop')] }), script('Start', { oneShot: true, when: [[cond('always')]], then: [act('callSubroutine', 'Loop')] })] }));
    h.tick(2);
    expect(counter(h, 'n')).toBeGreaterThan(0);
    expect(counter(h, 'n')).toBeLessThan(20);
  });
});

describe('conditions: OR of ANDs, otherwise actions', () => {
  it('the outer list is an OR, the inner an AND', () => {
    const t = (flags: [boolean, boolean, boolean]) => {
      const h = harness(def({
        scripts: [script('A', { oneShot: true, when: [[cond('flag', 'a', true), cond('flag', 'b', true)], [cond('flag', 'c', true)]], then: [act('incrementCounter', 'n', 1)] })],
      }));
      for (const [i, n] of ['a', 'b', 'c'].entries()) h.ai.rules.setFlag(n, flags[i] === true);
      h.tick(3);
      return counter(h, 'n');
    };
    expect(t([true, true, false])).toBe(1);
    expect(t([true, false, false])).toBe(0);
    expect(t([false, false, true])).toBe(1);
    expect(t([false, false, false])).toBe(0);
  });

  it('the otherwise actions run each time the conditions are false', () => {
    const h = harness(def({ scripts: [script('A', { when: [[cond('flag', 'f', true)]], then: [act('incrementCounter', 't', 1)], otherwise: [act('incrementCounter', 'o', 1)] })] }));
    h.tick(4);
    h.ai.rules.setFlag('f', true);
    h.tick(3);
    expect(counter(h, 'o')).toBe(4);
    expect(counter(h, 't')).toBe(3);
  });

  it('an empty AND group is skipped and a script with no condition at all never fires', () => {
    const h = harness(def({ scripts: [script('A', { when: [[]], then: [act('incrementCounter', 'n', 1)] }), script('B', { when: [], then: [act('incrementCounter', 'n', 1)] })] }));
    h.tick(5);
    expect(counter(h, 'n')).toBe(0);
  });
});

describe('difficulty', () => {
  const plan = def({
    scripts: [
      script('Easy', { difficulties: ['easy'], when: [[cond('always')]], then: [act('incrementCounter', 'easy', 1)] }),
      script('Normal', { difficulties: ['normal'], when: [[cond('always')]], then: [act('incrementCounter', 'normal', 1)] }),
      script('Hard', { difficulties: ['hard'], when: [[cond('always')]], then: [act('incrementCounter', 'hard', 1)] }),
      script('NormalHard', { difficulties: ['normal', 'hard'], when: [[cond('always')]], then: [act('incrementCounter', 'nh', 1)] }),
    ],
  });
  it.each([['easy', [1, 0, 0, 0]], ['normal', [0, 1, 0, 1]], ['hard', [0, 0, 1, 1]]] as const)('%s runs only the scripts flagged for it', (difficulty, want) => {
    const h = harness(plan, { difficulty });
    h.tick(1);
    expect(['easy', 'normal', 'hard', 'nh'].map((n) => counter(h, n))).toEqual([...want]);
  });
});

describe('counters, flags and timers (ScriptEngine.cpp:6339-6800)', () => {
  it('counter comparisons read the value on the left: counter cmp n', () => {
    const h = harness(def());
    h.ai.rules.setCounter('c', 5);
    const test = (cmp: 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne', n: number) => h.ai.rules.evaluateCondition(cond('counter', 'c', cmpOf(cmp), n));
    expect([test('lt', 5), test('le', 5), test('eq', 5), test('ge', 5), test('gt', 5), test('ne', 5)]).toEqual([false, true, true, true, false, false]);
    expect([test('lt', 6), test('gt', 4), test('ne', 4)]).toEqual([true, true, true]);
  });

  it('events: a counter or flag that changes says so, one that is set to its own value does not', () => {
    const h = harness(def());
    h.tick(1);
    h.ai.rules.setCounter('c', 3);
    h.ai.rules.setCounter('c', 3);
    h.ai.rules.addCounter('c', 2);
    h.ai.rules.setFlag('f', true);
    h.ai.rules.setFlag('f', true);
    h.ai.rules.setFlag('f', false);
    expect(h.eventsOf('aiCounter').map((e) => [e.name, e.value])).toEqual([['c', 3], ['c', 5]]);
    expect(h.eventsOf('aiFlag').map((e) => [e.name, e.value])).toEqual([['f', true], ['f', false]]);
  });

  it('a timer expires after its frames, counts down to -1 and stays expired; a stopped timer is not expired', () => {
    const h = harness(def({ scripts: [script('Start', { oneShot: true, when: [[cond('always')]], then: [act('setTimer', 't', 10)] })] }));
    h.tick(1); // the script runs in tick 1 and sets 10; the countdown starts next tick
    expect(h.ai.rules.timerExpired('t')).toBe(false);
    h.tick(9);
    expect(h.ai.rules.getCounter('t')).toBe(1);
    expect(h.ai.rules.timerExpired('t')).toBe(false);
    h.tick(1);
    expect(h.ai.rules.timerExpired('t')).toBe(true);
    h.tick(5);
    expect(h.ai.rules.getCounter('t')).toBe(-1);
    expect(h.ai.rules.timerExpired('never started')).toBe(false);
  });

  it('SET_MILLISECOND_TIMER takes seconds and rounds up to frames', () => {
    const h = harness(def({ scripts: [script('S', { oneShot: true, when: [[cond('always')]], then: [act('setMillisecondTimer', 'm', 1.01)] })] }));
    h.tick(1);
    expect(h.ai.rules.getCounter('m')).toBe(31); // ceil(1.01 x 30)
  });

  it('stopTimer pauses a timer and restartTimer resumes it', () => {
    const h = harness(def());
    h.ai.rules.setTimer('t', 20);
    h.tick(5);
    h.ai.rules.stopTimer('t');
    const at = h.ai.rules.getCounter('t');
    h.tick(5);
    expect(h.ai.rules.getCounter('t')).toBe(at);
    h.ai.rules.restartTimer('t');
    h.tick(2);
    expect(h.ai.rules.getCounter('t')).toBe(at - 2);
  });

  it('decrementCounter, setCounter and the timer adjust actions', () => {
    const h = harness(def({
      scripts: [script('S', { oneShot: true, when: [[cond('always')]], then: [act('setCounter', 'c', 10), act('decrementCounter', 'c', 3), act('setTimer', 't', 100), act('addToMsecTimer', 1, 't'), act('subFromMsecTimer', 2, 't')] })],
    }));
    h.tick(1);
    expect(h.ai.rules.getCounter('c')).toBe(7);
    expect(h.ai.rules.getCounter('t')).toBe(100 + 30 - 60);
  });
});

describe('unsupported kinds', () => {
  it('an unknown condition is false and an unknown action a no-op, each reported once', () => {
    const h = harness(def({
      scripts: [
        script('C', { when: [[cond('mystery')]], then: [act('incrementCounter', 'n', 1)] }),
        script('A', { when: [[cond('always')]], then: [act('mystery2'), act('incrementCounter', 'm', 1)] }),
      ],
    }));
    h.tick(10);
    expect(counter(h, 'n')).toBe(0);
    expect(counter(h, 'm')).toBe(10);
    expect(h.eventsOf('aiUnsupported').map((e) => e.kind).sort()).toEqual(['mystery', 'mystery2']);
  });
});

describe('team context', () => {
  const plan = (maxInstances: number) => def({
    teams: [teamDef('Squad', { maxInstances })],
    scripts: [
      // names the team in a condition: iterated per instance
      script('PerInstance', { when: [[cond('teamHasUnits', { team: { named: 'Squad' } }), cond('always')]], then: [act('incrementCounter', 'per', 1)], otherwise: [act('incrementCounter', 'none', 1)] }),
    ],
  });

  it('with several instances the conditions run once per instance, with the instance as the team in the conditions', () => {
    const h = harness(plan(3), { objects: [['fx.Barracks', 2, 1050, 1050]] });
    h.tick(1);
    expect(counter(h, 'none')).toBe(1); // no instance: evaluated once, with no team context
    for (let i = 0; i < 2; i++) {
      const inst = h.ai.teams.createInstance(0, true);
      const u = h.w.create('fx.Ranger', 2, 1000 + i * 30, 1000);
      h.ai.teams.join(inst, u.id);
    }
    h.tick(1);
    expect(counter(h, 'per')).toBe(2);
  });

  it('an instance whose team has no units is skipped by the condition and takes the otherwise branch', () => {
    const h = harness(plan(3));
    h.tick(1);
    h.ai.teams.createInstance(0, true);
    const full = h.ai.teams.createInstance(0, true);
    h.ai.teams.join(full, h.w.create('fx.Ranger', 2, 1000, 1000).id);
    h.tick(1);
    expect(counter(h, 'per')).toBe(1);
    expect(counter(h, 'none')).toBe(2); // the first tick, and the empty instance
  });
});

describe('the first tick', () => {
  it('script offsets are drawn once, at the first update, never again', () => {
    const h = harness(def({ scripts: [script('A', { delayTicks: 30, when: [[cond('always')]], then: [act('noOp')] })] }), { rng: [5, 6, 7] });
    h.tick(100);
    expect(h.rng.queue).toEqual([6, 7]);
  });
});
