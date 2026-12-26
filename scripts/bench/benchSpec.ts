// The spec of the tick-time benchmark's own save (docs/tools/bench-tick.md): a late six-player 2050 game, made by `npm run bench:make-save` into .scratch/bench/ (gitignored, not a test save).
// Same machinery as the committed test saves (scripts/testSaves/lib.ts); the spec lives here, apart from `SPECS`, so the committed saves, their index and their hashes stay as they are.
import type { TestSaveSpec } from '../testSaves/specs';

/** The 20:00 save (the bench's default): all six seats developed as far as the AI takes them (about 3 Mesh pylons per Argent seat). */
export const BENCH_SPEC_20: TestSaveSpec = {
  id: 'bench-3v3-hard-late-6p',
  title: 'Bench: six players (Argent x3, Kiln, Fray, Null Directive), 3v3 Hard, Late 20:00, extra-large map',
  minutes: 20,
  seed: 601,
  form: { layout: 'auto', seed: 6001, players: 6, size: 'XL', symmetry: 'auto', water: 'none', roads: 'some', expansions: 2 },
  // Team 1: Argent (the seat the person would take, played by the opening's controller), Kiln, Null Directive. Team 2: Argent, Fray, Argent. Three Argent seats so the Mesh is well represented.
  slots: [
    { mode: 'human', side: 'argent', team: 1 },
    { mode: 'hard', side: 'argent', team: 2 },
    { mode: 'hard', side: 'kiln', team: 1 },
    { mode: 'hard', side: 'fray', team: 2 },
    { mode: 'hard', side: 'null-directive', team: 1 },
    { mode: 'hard', side: 'argent', team: 2 },
  ],
  quiet: true,
  focus: 'Benchmark only: every seat developed (no AI attacks before 20:00), so the tick-time measurement starts from a full late-game world.',
};

/** The same game played to 30:00 (same map, seats and seeds). The AIs have stopped growing by 20:00 (the same objects per player at both saves, only more cash), so this is a cross-check, not a bigger field. */
export const BENCH_SPEC_30: TestSaveSpec = {
  ...BENCH_SPEC_20,
  id: 'bench-3v3-hard-late-6p-30m',
  title: 'Bench: six players (Argent x3, Kiln, Fray, Null Directive), 3v3 Hard, Late 30:00, extra-large map',
  minutes: 30,
};

export const BENCH_SPECS: readonly TestSaveSpec[] = [BENCH_SPEC_20, BENCH_SPEC_30];
