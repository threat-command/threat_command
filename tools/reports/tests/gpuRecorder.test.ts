// The desktop GPU recorder (scripts/qa/aeryn-recorder, docs/qa/aeryn-recorder.md): its rolling bounds, its readers of what the system prints, the window extraction and the report-time anchor.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM that runs on the desktop without a build
import { extract, lineTime, localStamp, parseAgx, parseBrowsers, prune, scanCrashes, segmentsFor } from '../../../scripts/qa/aeryn-recorder/recorder.mjs';
// @ts-expect-error plain ESM
import { lossTimeOf, summarize, windowAround } from '../../../scripts/qa/aeryn-recorder/pull.mjs';

let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'gen-recorder-test-')); });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

describe('rolling bounds', () => {
  const MB = 1024 * 1024;
  const f = (name: string, mb: number, ageMin: number) => ({ name, size: mb * MB, mtimeMs: 1_000_000_000_000 - ageMin * 60_000 });
  const now = 1_000_000_000_000;
  it('drops the oldest until the total fits, and never the newest', () => {
    const files = [f('a', 100, 50), f('b', 100, 40), f('c', 100, 30), f('d', 100, 20)];
    expect(prune(files, { maxBytes: 250 * MB, maxAgeMs: 99 * 3600_000 }, now)).toEqual(['a', 'b']);
    expect(prune([f('only', 900, 1)], { maxBytes: 10 * MB, maxAgeMs: 1 }, now)).toEqual([]);
  });
  it('drops what is older than the age limit, small as it is', () => {
    expect(prune([f('old', 1, 3000), f('new', 1, 1)], { maxBytes: 999 * MB, maxAgeMs: 24 * 3600_000 }, now)).toEqual(['old']);
  });
  it('picks the segments that can hold a window', () => {
    const names = ['log-0.log', 'log-300000.log', 'log-600000.log', 'log-900000.log'];
    expect(segmentsFor(names, 310_000, 650_000)).toEqual(['log-300000.log', 'log-600000.log']);
    expect(segmentsFor(names, 950_000, 999_000)).toEqual(['log-900000.log']);
  });
});

describe('readers', () => {
  it('reads the GPU driver statistics, including the recovery count', () => {
    const text = '    | |   "PerformanceStatistics" = {"In use system memory (driver)"=0,"Alloc system memory"=159987924992,"recoveryCount"=3,"lastRecoveryTime"=77,"Device Utilization %"=97,"In use system memory"=8123531264}';
    expect(parseAgx(text)).toEqual({ recoveryCount: 3, lastRecoveryTime: 77, deviceUtilPct: 97, rendererUtilPct: null, inUseMb: 7747, allocMb: 152576 });
    expect(parseAgx('nothing here')).toBeNull();
  });
  it('finds each browser\'s GPU process (with its restart count) and counts renderers', () => {
    const ps = [
      ' 9443 212352 18:33:13 /Applications/Brave Browser.app/Contents/Frameworks/Brave Browser Framework.framework/Versions/156/Helpers/Brave Browser Helper.app/Contents/MacOS/Brave Browser Helper --type=gpu-process --gpu-recent-crash-count=2 --user-data-dir=/x',
      ' 9470 1024 18:33:13 /Applications/Brave Browser.app/Contents/Frameworks/Brave Browser Framework.framework/Versions/156/Helpers/Brave Browser Helper (Renderer).app/Contents/MacOS/Brave Browser Helper (Renderer) --type=renderer',
      ' 5000 2048 01:00 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Helpers/Google Chrome Helper (GPU).app/Contents/MacOS/Google Chrome Helper (GPU) --type=gpu-process',
      ' 1043 69536 05-11:27:21 /Applications/Termius.app/Contents/Frameworks/Termius Helper (Renderer).app/x --type=renderer',
    ].join('\n');
    const b = parseBrowsers(ps);
    expect(b.brave.gpu).toEqual([{ pid: 9443, rssMb: 207, age: '18:33:13', recentCrashes: 2 }]);
    expect(b.brave.renderers).toBe(1);
    expect(b.chrome.gpu[0].pid).toBe(5000);
    expect(Object.keys(b).sort()).toEqual(['brave', 'chrome']);
  });
  it('reads a log line\'s local time back', () => {
    const ms = new Date(2026, 10, 6, 16, 29, 55, 425).getTime();
    expect(localStamp(ms)).toBe('2026-11-06 16:29:55.425');
    expect(lineTime('2026-11-06 16:29:55.425 Df Brave Browser[9437:1] x')).toBe(ms);
    expect(lineTime('Timestamp  Ty Process')).toBeNull();
  });
});

describe('extract', () => {
  it('copies the log lines, samples and crash files of the window and says what the record covers', () => {
    const root = join(tmp, 'rec');
    for (const d of ['log', 'samples', 'crashes']) mkdirSync(join(root, d), { recursive: true });
    const t0 = new Date(2026, 10, 6, 10, 0, 0).getTime();
    const seg = t0 - (t0 % 300_000);
    writeFileSync(join(root, 'log', `log-${seg}.log`), [0, 60, 120, 240].map((s) => `${localStamp(t0 + s * 1000)} Df IOGPU: line at +${s}`).join('\n') + '\n');
    writeFileSync(join(root, 'samples', `samples-${seg}.jsonl`), [0, 60, 120].map((s) => JSON.stringify({ t: new Date(t0 + s * 1000).toISOString(), pressure: 2 })).join('\n') + '\n{"torn');
    writeFileSync(join(root, 'crashes', `${new Date(t0 + 90_000).toISOString().replace(/[:.]/g, '-')}__diag__Brave-GPU.ips`), 'crash');
    writeFileSync(join(root, 'crashes', `${new Date(t0 + 7_200_000).toISOString().replace(/[:.]/g, '-')}__diag__Later.ips`), 'later');
    const out = join(tmp, 'out');
    const cov = extract(root, t0 + 30_000, t0 + 130_000, out);
    expect(readFileSync(join(out, 'system-log.txt'), 'utf8').trim().split('\n').map((l: string) => l.split('line at ')[1])).toEqual(['+60', '+120']);
    expect(readFileSync(join(out, 'samples.jsonl'), 'utf8').trim().split('\n')).toHaveLength(2);
    expect(readdirSync(join(out, 'crashes'))).toEqual([expect.stringContaining('Brave-GPU.ips')]);
    expect(cov.windowCovered).toBe(true);
    expect(cov.logLines).toBe(2);
    expect(extract(root, t0 - 86_400_000, t0 - 86_000_000, join(tmp, 'out2')).windowCovered).toBe(false);
  });
});

describe('crash scan', () => {
  it('copies matching new files once, ignores other apps, and never opens anything but the listed folders', () => {
    const root = join(tmp, 'rec2');
    const diag = join(tmp, 'diag');
    mkdirSync(diag, { recursive: true });
    mkdirSync(root, { recursive: true });
    const recent = new Date(Date.now() - 60_000);
    for (const n of ['Brave Browser Helper (GPU)-2026-11-06.ips', 'Safari-2026-11-06.ips']) { writeFileSync(join(diag, n), 'x'); utimesSync(join(diag, n), recent, recent); }
    const src = [{ kind: 'diag', dir: diag, filter: (n: string) => /Brave|GPU/.test(n) }];
    expect(scanCrashes(root, src)).toHaveLength(1);
    expect(scanCrashes(root, src)).toEqual([]);
    expect(readdirSync(join(root, 'crashes'))[0]).toContain('Brave Browser Helper (GPU)');
  });
});

describe('the report anchor', () => {
  it('uses the first logged loss, else the report time, and widens it into a window', () => {
    const ctx = { createdAt: '2026-11-05T01:16:02.690Z', graphics: { context: { events: [{ at: '2026-11-05T01:15:54.952Z', kind: 'lost' }, { at: '2026-11-05T01:16:00.000Z', kind: 'lost' }] } } };
    expect(lossTimeOf(ctx).at).toBe('2026-11-05T01:15:54.952Z');
    expect(lossTimeOf({ createdAt: '2026-11-05T01:16:02.690Z' }).at).toBe('2026-11-05T01:16:02.690Z');
    expect(windowAround('2026-11-05T01:15:54.952Z', 10, 5)).toEqual({ from: '2026-11-05T01:05:54.952Z', to: '2026-11-05T01:20:54.952Z' });
    expect(() => windowAround('garbage')).toThrow();
  });
  it('summarises a pulled folder: a driver recovery and a GPU process swap are named', () => {
    const dir = join(tmp, 'pulled');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'system-log.txt'), '2026-11-05 01:15:50.000 Df kernel[0:1] IOGPU: GPU Restart reason 5\n');
    writeFileSync(join(dir, 'samples.jsonl'), [
      JSON.stringify({ t: 'a', pressure: 1, freePct: 40, swapUsedMb: 10, agx: { recoveryCount: 0, inUseMb: 5000 } }),
      JSON.stringify({ t: 'b', pressure: 4, freePct: 3, swapUsedMb: 900, agx: { recoveryCount: 1, inUseMb: 9000 } }),
      JSON.stringify({ t: 'b', ev: 'gpu-process-changed', browser: 'brave', from: '1/0', to: '2/1' }),
    ].join('\n') + '\n');
    const text = summarize(dir);
    expect(text).toContain('recoveryCount: 0 -> 1');
    expect(text).toContain('THE DRIVER RECOVERED THE GPU');
    expect(text).toContain('worst 4');
    expect(text).toContain('gpu-process-changed');
    expect(text).toContain('GPU driver/Metal: 1');
  });
});
