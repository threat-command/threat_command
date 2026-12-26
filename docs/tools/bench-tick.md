# Tick-time benchmark

A headless benchmark of the 2050 sim's tick time on a late six-player game, so a sim optimisation has a before number, a ranked list of what is slow, and a hash to prove it changed nothing. Measurement only: nothing in `packages/sim` is touched.

## Commands

```
npm run bench:make-save [-- <spec id> [<out>]]    # makes the six-player save into .scratch/bench/ (default: the 20:00 one)
npm run bench:tick -- [save.tcsave] [options]     # plays the save forward and times every World.step
npm run bench:profile-report -- <file.cpuprofile> [--top N]
```

`bench:tick` options: `--ticks N` (default 1800 = one game-minute), `--nodes-x M` (M times the Mesh nodes, see below), `--profile out.cpuprofile` (V8 CPU profile of the timed ticks only), `--json out.json`, `--no-cache`, `--sweep-iters N`.
With no save path it plays `.scratch/bench/bench-3v3-hard-late-6p.tcsave` (run `bench:make-save` first; about 7 minutes on a loaded machine). The committed late saves run the same way: `npm run bench:tick -- content/test-saves/argent-2v2-hard-late.tcsave`.

## The save

`scripts/bench/benchSpec.ts` holds the spec (the same `TestSaveSpec` the committed test saves use, made by the same `makeSave` in `scripts/testSaves/lib.ts`): six seats on an extra-large generated map, three Argent, one Kiln, one Fray, one Null Directive, 3v3, Hard, a quiet opening (no AI attacks before the handover) so every seat is developed at the save. Two specs: `bench-3v3-hard-late-6p` (20:00, the default) and `bench-3v3-hard-late-6p-30m` (30:00; the AIs stop growing by 20:00, so it holds the same objects per player and only more cash). The save goes to `.scratch/bench/` (gitignored); it is not a test save and `content/test-saves`, its index and its hashes are untouched. The maker is deterministic, so anyone gets the same save.

## What the bench does

- Loads the save with the game's own loader (the opening is replayed; about 5 minutes on a loaded machine). The first load writes `.scratch/bench/<save file name>.bench-cache.json` (a full-state checkpoint at the save tick, keyed by the save file and the sim build; never written next to the save), and later loads restore it in about a second. The cached and the replayed world play the same game (same final hash). `--no-cache` always replays.
- Keeps every seat AI-driven. The save is a "start in progress" save: seat 1 was played by the opening's controller and handed to a person at the save tick. The bench keeps that controller on (the handover tick moves out of reach; the quiet opening's no-rush window stays as it was), so all six seats play. A save with no opening (a person's own save) leaves seat 1 idle.
- Times each `World.step` with `performance.now()` (hashing every 30th tick as the game does; the table gives all ticks, the non-hash ticks and the hash ticks apart), and prints the object count and the count per player at the start and end, the aura nodes by key and owner, and the time of one `sweepAura` call alone for each key.
- Prints the sim's real state hash at the last tick (`World.hash()`, with the controllers' hash) and a trace hash over the hashes of every 30th tick on the way, which catches a divergence that heals before the end. A run is deterministic: two runs print the same three values.
- `--nodes-x M` spawns `M-1` copies of every node of the most numerous aura key (the Mesh) next to the original, for its owner, through the sim's own `debug.spawn`, and plays one tick to apply them before timing. That run's hash is its own (the world is different).

## Reading a profile

`bench:profile-report` (`--callers <function>` adds who calls one function) ranks the functions of a profile by self time and by inclusive time (each function once per sample, however deep the recursion), names the immediate callers of the top self-time functions, lists the self time by file, and flags every function whose own body calls `.objects()` (`walks objects() xN`) with its inclusive time. Source lines are mapped back through esbuild's source map as `tsx` compiles (`minifyWhitespace`, `keepNames`); `~` marks a line found by name instead. It needs `esbuild` and `@jridgewell/trace-mapping`, which `npm ci` installs under `tsx` and `vitest`.

## Timing on a loaded machine

Wall times are inflated and noisy when other jobs run. Print `uptime` next to every timing, repeat each at least three times and give the spread. The profile's shares are the load-independent part.
