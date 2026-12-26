# GPU recorder on aeryn

Why: solar.io's WebGL context losses happen on aeryn in real play and a page cannot say why (`docs/client/context-loss.md`). The soak (`docs/qa/aeryn-soak.md`) never reproduced one, so something has to be recording on aeryn all the time, and the evidence for a report is then read out after the fact.

A user launchd agent, `com.dev.gen-gpu-recorder`, runs `recorder.mjs` (plain node, no packages; `/opt/homebrew/bin/node`) with `KeepAlive`, `Nice 10`, low-priority IO. It reads macOS's log and crash folders and nothing else: **no browser profile is opened, written or launched**, and how solar.io's browser starts is untouched (it only lists Crashpad's `completed` and `pending` folders, which hold crash dumps, and copies the `.dmp` files).

## Install, check, remove (from hoth)

```bash
scripts/qa/aeryn-recorder/install.sh              # copy the script, write the plist, load it; safe to run again (it also updates a changed script)
scripts/qa/aeryn-recorder/install.sh status       # launchctl state, the record's size and span, the agent's CPU and memory
scripts/qa/aeryn-recorder/install.sh uninstall    # unload and delete the agent and the script, keep the record (--purge deletes it too)
```

On aeryn: `~/Library/LaunchAgents/com.dev.gen-gpu-recorder.plist`, and everything else under `~/Library/Application Support/gen-recorder/`: `recorder.mjs`, `log/`, `samples/`, `crashes/`, `state.json`, `recorder.log` (starts), `recorder.out` and `recorder.err` (launchd's output, empty when well). `GEN_RECORDER_DIR` moves the root.

## What it keeps

| Record | How | Bound |
|---|---|---|
| `log/log-<epoch ms>.log`, a file per 5 minutes | `log stream --style compact --level info` with the predicates in `recorder.mjs` (`PREDICATES`, one stream each): the GPU driver (IOGPU, AGX, "GPU Restart"), `gpuwd`, Metal, WindowServer lines about the GPU, hangs, watchdogs and IOSurface, kernel `memorystatus`/jetsam kills (not the routine idle exits), memory-pressure messages, `launchd` lines about helpers, `ReportCrash`, Crashpad handlers, and Brave and Chrome lines that are errors or use a GPU or memory word | 250 MB and 24 h, oldest files first |
| `samples/samples-<epoch ms>.jsonl`, a line every 15 s | the GPU driver's counters (`recoveryCount`, in-use and allocated memory, utilisation, from `ioreg`), memory pressure level (1 normal, 2 warn, 4 critical), free percent, swap used, and for Brave and Chrome the GPU process (pid, memory, age, **`--gpu-recent-crash-count`**), renderer count and total memory. A changed GPU pid or crash count, a changed `recoveryCount` or pressure level also writes an event line (`gpu-process-changed`, `gpu-recovery-count-changed`, `memory-pressure-changed`) | 50 MB and 72 h |
| `crashes/<time>__<kind>__<name>` | every 30 s, new `.ips`/`.diag`/`.crash`/`.panic` files of Brave, Chrome, any helper, WindowServer, GPU/AGX/Metal, JetsamEvent, kernel in `~/Library/Logs/DiagnosticReports` and `/Library/Logs/DiagnosticReports`; new `.dmp` files in the Crashpad folders of Brave and Chrome (release, Beta, Nightly or Canary). The first scan keeps the last 3 days | 200 MB and 30 days |

Not everything is in the system log: Chrome's own "GPU stall" / "CONTEXT_LOST_WEBGL" lines go to the browser's `chrome_debug.log` only when it is started with `--enable-logging`, which solar.io's browser is not and the recorder will not change. What it does see of a GPU process dying is the pid change and the crash count in the samples, the `launchd` and `ReportCrash` lines, and a crash file if one is written.

Cost, measured on aeryn (Apple M5 Max) 2026-11-06 while solar.io's desktop and a soak were running: about 2.5% of one core in all (three of the six `log stream` processes it starts cost nothing; the kernel one, which has to read every kernel message for a word, is nearly all of it), the node agent under 0.5% and 60 MB, each `log stream` ~5 MB. The streams are separate on purpose: one stream with all the clauses OR-ed was measured at 5 to 10% of a core, because logd then tests every message in the system against every clause. A sample is `ioreg`, `ps`, `sysctl` and `memory_pressure` (~50 ms every 15 s). The log grows a few MB an hour; the caps above are what it can never exceed.

## Pull the evidence for a report (from hoth)

```bash
npm run reports -- gpu <report id or part of it> [--before 10] [--after 5] [--at <ISO time>] [--out <dir>] [--host aeryn]
node scripts/qa/aeryn-recorder/pull.mjs <ISO time | a report's context.json> [--before 10] [--after 5] [--out <dir>]
```

The anchor is the first `lost` event in the report's `graphics.context.events` (the page's own clock, UTC), else the report time; `--at` overrides it. The window is `--before` minutes (10) ahead of it to `--after` (5) past. It reaches the recorder host over ssh, runs `recorder.mjs --extract` there and brings the result back to `.scratch/gpu-evidence/<report id>/` in the repo (ignored by git; solar.io's report folder is never written):

- `summary.txt`: a reading (also printed): lines kept, worst memory-pressure level, lowest free percent, swap, whether the GPU driver's `recoveryCount` moved, the GPU in-use memory range, every GPU-process change, the GPU and memory log lines, the span of the record and whether it covers the window, crash files near it.
- `system-log.txt` (the log lines in the window), `samples.jsonl`, `crashes/` (crash files written from a minute before to 30 minutes after the window), `coverage.json`, `window.json`.

The record keeps 24 hours of log, so pull within a day of the report. An older report's window is reported as not covered rather than empty.

## Proving it works

`node scripts/qa/aeryn-recorder/selftest.mjs --port <QA port>` opens a throwaway Brave (its own profile in `/tmp/gen-recorder-selftest`, closed afterwards), makes a WebGL page, loses its context, crashes the browser's GPU process with the DevTools protocol (`Browser.crashGpuProcess`), pulls the window with the command above and fails unless the record has the browser's lines and samples. 2026-11-06: the page saw the loss, the samples showed the GPU process replaced (`2247/0 -> 5820/0`, then `6141/1`, the browser's own crash count going to 1) and the pull returned them. Unit tests: `tools/reports/tests/gpuRecorder.test.ts` (rolling bounds, the readers, window extraction, the crash scan, the report anchor).

## Reading a result

A context loss with `recoveryCount` moving or "GPU Restart" / IOGPU lines is the driver resetting the GPU (a timeout from a long frame, a bad command buffer). A GPU-process pid change with the crash count up and no driver lines is the browser's GPU process dying. A memory-pressure level of 4, jetsam lines or a high swap figure around the loss points at memory. Nothing in any of them says the loss came from the page, which is the answer to take back to `apps/game`.
