import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script, no types
import { classify, unownedFailure } from '../../scripts/test-full.mjs';

const file = (name: string, results: { status: string; failureMessages?: string[]; fullName?: string }[], extra: Record<string, unknown> = {}) => ({
  name: `${process.cwd()}/${name}`,
  status: results.some((r) => r.status === 'failed') ? 'failed' : 'passed',
  assertionResults: results,
  ...extra,
});

describe('test:full sorts failing files into time-limit failures and real failures', () => {
  it('a file whose only failures are timeouts is re-run; a wrong result is real; a passing file is neither', () => {
    const { timeoutOnly, real } = classify({
      testResults: [
        file('a.test.ts', [{ status: 'failed', failureMessages: ['Error: Test timed out in 120000ms.'] }, { status: 'passed' }]),
        file('b.test.ts', [{ status: 'failed', fullName: 'b wrong', failureMessages: ['AssertionError: expected 14 to be 18'] }]),
        file('c.test.ts', [{ status: 'passed' }]),
        file('d.test.ts', [{ status: 'failed', failureMessages: ['Error: Hook timed out in 10000ms.'] }]),
      ],
    });
    expect(timeoutOnly).toEqual(['a.test.ts', 'd.test.ts']);
    expect(real).toEqual([{ file: 'b.test.ts', tests: ['b wrong'] }]);
  });

  it('a timeout beside a wrong result in the same file makes the file real, and a file that fails to load is real', () => {
    const { timeoutOnly, real } = classify({
      testResults: [
        file('mixed.test.ts', [
          { status: 'failed', failureMessages: ['Error: Test timed out in 180000ms.'] },
          { status: 'failed', fullName: 'mixed wrong', failureMessages: ['AssertionError: hash differs'] },
        ]),
        { name: `${process.cwd()}/load.test.ts`, status: 'failed', assertionResults: [], message: "SyntaxError: does not provide an export named 'x'" },
      ],
    });
    expect(timeoutOnly).toEqual([]);
    expect(real.map((r: { file: string }) => r.file)).toEqual(['mixed.test.ts', 'load.test.ts']);
  });

  it('a run vitest failed with no failing test (an unhandled error) fails, a clean run does not', () => {
    const none = { timeoutOnly: [], real: [] };
    expect(unownedFailure({ success: false, testResults: [] }, none)).toBe(true);
    expect(unownedFailure({ success: true, unhandledErrors: [{ message: 'FileHandle closed on GC' }] }, none)).toBe(true);
    expect(unownedFailure({ success: true, testResults: [] }, none)).toBe(false);
    expect(unownedFailure({ success: false }, { timeoutOnly: ['a.test.ts'], real: [] })).toBe(false);
  });
});
