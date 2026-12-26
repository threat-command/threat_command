// The issue reporter's pure parts: the shortcut, the zip, the model, the annotations, the console tap and frame meter, and the pause gate.
// Each assertion names the mechanism it guards; the mutation list is in LAST_CHAT.md.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AnnotationStack, ANNOTATION_COLOR, HALO_COLOR, arrowHead, drawShapes } from '../../src/report/annotate';
import type { Draw2D } from '../../src/report/annotate';
import { ALLOWED_FILES, buildReportFiles, commandsByTick, isPng, isReportId, notesMarkdown, reportStamp, slugOf, summarizeLarge } from '../../src/report/model';
import type { ReportContext } from '../../src/report/model';
import { PauseGate } from '../../src/report/pauseGate';
import type { PauseHost, SimReportState } from '../../src/report/pauseGate';
import { isMacPlatform, isReportShortcut, shortcutLabel } from '../../src/report/shortcut';
import type { KeyLike } from '../../src/report/shortcut';
import { ConsoleTap, FrameMeter } from '../../src/report/telemetry';
import { crc32, makeZip, readStoredZip } from '../../src/report/zip';

const key = (over: Partial<KeyLike> = {}): KeyLike => ({ key: 'b', code: 'KeyB', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...over });

describe('the shortcut', () => {
  it('on macOS it is Cmd+Ctrl+B, and nothing else opens it', () => {
    expect(isReportShortcut(key({ metaKey: true, ctrlKey: true }), true)).toBe(true);
    for (const wrong of [key(), key({ metaKey: true }), key({ ctrlKey: true }), key({ ctrlKey: true, altKey: true }), key({ metaKey: true, ctrlKey: true, shiftKey: true }), key({ metaKey: true, ctrlKey: true, altKey: true }), key({ metaKey: true, ctrlKey: true, code: 'KeyV', key: 'v' })]) {
      expect(isReportShortcut(wrong, true)).toBe(false);
    }
  });
  it('elsewhere it is Ctrl+Alt+B, and Cmd+Ctrl+B does not open it', () => {
    expect(isReportShortcut(key({ ctrlKey: true, altKey: true }), false)).toBe(true);
    expect(isReportShortcut(key({ metaKey: true, ctrlKey: true }), false)).toBe(false);
    expect(isReportShortcut(key({ ctrlKey: true, altKey: true, metaKey: true }), false)).toBe(false);
    expect(isReportShortcut(key({ ctrlKey: true, altKey: true, shiftKey: true }), false)).toBe(false);
  });
  it('matches the physical key, so Option+B typing another character still opens it, and falls back to `key` without a code', () => {
    expect(isReportShortcut(key({ metaKey: true, ctrlKey: true, key: 'ß' }), true)).toBe(true);
    expect(isReportShortcut({ key: 'B', ctrlKey: true, altKey: true, metaKey: false, shiftKey: false }, false)).toBe(true);
  });
  it('knows macOS from the platform string and names the combination', () => {
    expect(isMacPlatform('MacIntel')).toBe(true);
    expect(isMacPlatform('macOS')).toBe(true);
    expect(isMacPlatform('Win32')).toBe(false);
    expect(isMacPlatform('Linux x86_64')).toBe(false);
    expect(isMacPlatform(undefined)).toBe(false);
    expect(shortcutLabel(true)).toBe('Cmd+Ctrl+B');
    expect(shortcutLabel(false)).toBe('Ctrl+Alt+B');
  });
});

describe('the zip writer (the download fallback and the store upload)', () => {
  const files = [
    { name: 'a.txt', data: new TextEncoder().encode('hello') },
    { name: 'dir-less-ünï.json', data: new TextEncoder().encode('{"x":1}') },
    { name: 'empty', data: new Uint8Array(0) },
    { name: 'big.bin', data: Uint8Array.from({ length: 70_000 }, (_, i) => (i * 31) & 255) },
  ];
  it('crc32 matches the known value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('reads back what it wrote, byte for byte', () => {
    const back = readStoredZip(makeZip(files));
    expect(back.map((e) => e.name)).toEqual(files.map((f) => f.name));
    back.forEach((e, i) => expect([...e.data]).toEqual([...(files[i] as { data: Uint8Array }).data]));
  });
  it('is a zip that an independent reader (unzip -t) accepts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gen-zip-'));
    try {
      const f = join(dir, 'r.zip');
      writeFileSync(f, makeZip(files));
      let out = '';
      try { out = execFileSync('unzip', ['-t', f], { encoding: 'utf8' }); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return; throw e; }
      expect(out).toMatch(/No errors detected/);
      expect(out).toContain('testing: a.txt');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('refuses a corrupted entry, a truncated file and junk', () => {
    const z = makeZip(files);
    const bad = z.slice();
    bad[30 + 'a.txt'.length] = (bad[30 + 'a.txt'.length] as number) ^ 0xff; // first byte of a.txt's data
    expect(() => readStoredZip(bad)).toThrow(/bad CRC for "a.txt"/);
    expect(() => readStoredZip(z.slice(0, 40))).toThrow();
    expect(() => readStoredZip(new TextEncoder().encode('not a zip at all, just text, long enough to look'))).toThrow(/not a zip/);
  });
});

describe('the report model', () => {
  it('names a folder by local time and a slug of the first words', () => {
    expect(reportStamp(new Date(2026, 9, 21, 7, 5, 9))).toBe('20261021-070509');
    expect(slugOf('Barracks icon is missing!  It was there before.')).toBe('barracks-icon-is-missing-it-was');
    expect(slugOf('')).toBe('report');
    expect(slugOf('', ['graphics', 'ui'])).toBe('graphics-ui');
    expect(slugOf('!!!')).toBe('report');
    expect(slugOf('x'.repeat(100)).length).toBe(40);
    expect(isReportId('20261021-070509-barracks-icon')).toBe(true);
    expect(isReportId('20261021-070509-barracks-icon-2')).toBe(true);
    expect(isReportId('../../etc')).toBe(false);
  });
  it('writes the notes with their tags and the screenshots untouched', () => {
    expect(notesMarkdown('  it hangs  ', ['crash', 'ai'])).toBe('Tags: crash, ai\n\nit hangs\n');
    expect(notesMarkdown('', [])).toBe('Tags: (none)\n\n(no notes)\n');
  });
  const ctx = (sim: boolean): ReportContext => ({ schema: 'gen.report/1', createdAt: '2026-10-21T12:00:00.000Z', sim: sim ? { tick: 7, worldHash: 'abcd0123', pausedBefore: false, contentHash: null, commandCount: 1, commandsFile: 'commands.json', setup: null } : null } as unknown as ReportContext);
  it('stores commands.json exactly when a sim ran', () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    const withSim = buildReportFiles({ screenshot: png, annotated: png, notes: 'n', tags: ['ui'], context: ctx(true), commandLog: [{ tick: 3, command: { type: 'stop' }, source: 'player' }] });
    expect(withSim.map((f) => f.name).sort()).toEqual([...ALLOWED_FILES].sort());
    const noSim = buildReportFiles({ screenshot: png, annotated: png, notes: 'n', tags: [], context: ctx(false), commandLog: null });
    expect(noSim.map((f) => f.name)).not.toContain('commands.json');
    const commands = JSON.parse(new TextDecoder().decode(withSim.find((f) => f.name === 'commands.json')?.data)) as { tick: number; commands: unknown[] };
    expect(commands.tick).toBe(7);
    expect(commands.commands).toHaveLength(1);
    expect(isPng(png)).toBe(true);
    expect(isPng(new Uint8Array(20))).toBe(false);
  });
  it('replaces bulky setup payloads by their sizes and keeps what identifies the game', () => {
    const out = summarizeLarge({ kind: 'rules', seed: 42, files: { objects: { entries: new Array(5000).fill({}) } }, map: { heights: new Uint8Array(1_000_000), id: 'm' }, text: 'x'.repeat(5000), spawns: [{ template: 't', x: 1 }] }) as Record<string, unknown>;
    expect(out['seed']).toBe(42);
    expect(out['kind']).toBe('rules');
    expect(out['spawns']).toEqual([{ template: 't', x: 1 }]);
    expect(out['text']).toEqual({ omitted: 'string', length: 5000 });
    expect((out['map'] as Record<string, unknown>)['heights']).toEqual({ omitted: 'bytes', length: 1_000_000 });
    expect(((out['files'] as Record<string, unknown>)['objects'] as Record<string, unknown>)['entries']).toEqual({ omitted: 'array', length: 5000 });
  });
  it('groups a command log by the tick each command ran on', () => {
    const m = commandsByTick([{ tick: 2, command: 'a', source: 'player' }, { tick: 5, command: 'b', source: 'ai' }, { tick: 2, command: 'c', source: 'player' }]);
    expect([...m.keys()]).toEqual([2, 5]);
    expect(m.get(2)?.map((c) => c.command)).toEqual(['a', 'c']);
  });
});

describe('annotations', () => {
  it('keeps shapes in order, undoes the last, ignores a click and clears', () => {
    const s = new AnnotationStack();
    expect(s.canUndo).toBe(false);
    expect(s.add({ tool: 'rect', x0: 0, y0: 0, x1: 50, y1: 40 })).toBe(true);
    expect(s.add({ tool: 'arrow', x0: 10, y0: 10, x1: 80, y1: 90 })).toBe(true);
    expect(s.add({ tool: 'rect', x0: 5, y0: 5, x1: 7, y1: 6 })).toBe(false); // a click, not a mark
    expect(s.count).toBe(2);
    expect(s.undo()?.tool).toBe('arrow');
    expect(s.shapes.map((x) => x.tool)).toEqual(['rect']);
    s.undo();
    expect(s.canUndo).toBe(false);
    expect(s.undo()).toBeUndefined();
    s.add({ tool: 'rect', x0: 0, y0: 0, x1: 50, y1: 40 });
    s.clear();
    expect(s.count).toBe(0);
  });
  it('puts the arrow head on the end point, both barbs behind it', () => {
    const [a, b] = arrowHead(0, 0, 100, 0, 20);
    expect(a.x).toBeLessThan(100);
    expect(b.x).toBeLessThan(100);
    expect(a.y).toBeCloseTo(-b.y, 6);
    expect(Math.hypot(a.x - 100, a.y)).toBeCloseTo(20, 6);
  });
  it('draws a dark halo first and the bright colour over it, a rectangle from any drag direction', () => {
    const calls: string[] = [];
    const ctx: Draw2D = {
      strokeStyle: '', lineWidth: 0, lineJoin: 'miter', lineCap: 'butt',
      beginPath: () => calls.push('begin'), moveTo: () => calls.push('move'), lineTo: () => calls.push('line'), closePath: () => undefined,
      stroke() { calls.push(`stroke:${String(this.strokeStyle)}:${this.lineWidth}`); },
      rect: (x, y, w, h) => calls.push(`rect:${x},${y},${w},${h}`),
    };
    drawShapes(ctx, [{ tool: 'rect', x0: 50, y0: 40, x1: 10, y1: 5 }], 2);
    expect(calls.filter((c) => c.startsWith('rect'))).toEqual(['rect:10,5,40,35', 'rect:10,5,40,35']);
    const strokes = calls.filter((c) => c.startsWith('stroke'));
    expect(strokes).toHaveLength(2);
    expect(strokes[0]).toContain(HALO_COLOR);
    expect(strokes[1]).toContain(ANNOTATION_COLOR);
    expect(Number(strokes[0]?.split(':').pop())).toBeGreaterThan(Number(strokes[1]?.split(':').pop()));
    const arrow: string[] = [];
    drawShapes({ ...ctx, beginPath: () => arrow.push('begin'), moveTo: () => arrow.push('move'), lineTo: () => arrow.push('line'), stroke: () => arrow.push('stroke'), rect: () => arrow.push('rect') }, [{ tool: 'arrow', x0: 0, y0: 0, x1: 90, y1: 0 }]);
    expect(arrow.filter((c) => c === 'line')).toHaveLength(6); // shaft and two barbs, twice (halo and colour)
  });
});

describe('what the reporter remembers', () => {
  it('records console errors and warnings (the originals still run), uncaught errors and rejections, and keeps the last N', () => {
    const seen: string[] = [];
    const con = { error: (...a: unknown[]) => seen.push(`orig-error:${a.join(' ')}`), warn: (...a: unknown[]) => seen.push(`orig-warn:${a.join(' ')}`) };
    const listeners = new Map<string, (e: never) => void>();
    const events = { addEventListener: (t: string, l: (e: never) => void) => listeners.set(t, l), removeEventListener: (t: string) => listeners.delete(t) };
    let t = 0;
    const tap = new ConsoleTap(3, () => ++t);
    tap.install(con, events);
    tap.install(con, events); // idempotent
    con.error('boom', 42);
    con.warn(new Error('careful'));
    expect(seen[0]).toBe('orig-error:boom 42');
    (listeners.get('error') as (e: unknown) => void)({ message: 'ReferenceError: x', filename: 'http://h/assets/app.js', lineno: 9 });
    (listeners.get('unhandledrejection') as (e: unknown) => void)({ reason: new Error('late') });
    const e = tap.entries;
    expect(e).toHaveLength(3); // the first entry fell out of the ring of 3
    expect(e.map((x) => x.level)).toEqual(['warn', 'error', 'error']);
    expect(e[0]?.message).toContain('Error: careful');
    expect(e[1]?.message).toBe('Uncaught ReferenceError: x (app.js:9)');
    expect(e[2]?.message).toContain('Unhandled rejection: Error: late');
    tap.uninstall();
    expect(listeners.size).toBe(0);
    con.error('after');
    expect(tap.entries).toHaveLength(3);
  });
  it('measures frame rate over a window, the slowest frame included, and starts over after a stall', () => {
    const m = new FrameMeter();
    expect(m.summary(0)).toBeNull();
    let now = 0;
    for (let i = 0; i < 120; i++) { m.frame(now); now += 1000 / 60; }
    now += 200; // one slow frame (a stutter)
    m.frame(now);
    for (let i = 0; i < 30; i++) { now += 1000 / 60; m.frame(now); }
    const s = m.summary(now, 5);
    expect(s).not.toBeNull();
    expect(s?.mean).toBeGreaterThan(40);
    expect(s?.mean).toBeLessThan(60);
    expect(s?.min).toBeLessThan(6); // 1000 / ~217 ms
    expect(s?.current).toBeGreaterThan(40);
    m.frame(now + 5000); // a hidden tab: the series restarts
    expect(m.summary(now + 5000)).toBeNull();
  });
});

describe('pausing for the dialog', () => {
  const state = (wasPaused: boolean): SimReportState => ({ tick: 12, hash: '0badf00d', wasPaused, contentHash: null, commandLog: [] });
  const host = (sim: SimReportState | null | 'never'): { h: PauseHost; resumes: () => number } => {
    let n = 0;
    return { h: { freeze: () => (sim === 'never' ? new Promise<null>(() => undefined) : Promise.resolve(sim)), resume: () => { n++; } }, resumes: () => n };
  };
  it('resumes a game it paused when the dialog closes', async () => {
    const { h, resumes } = host(state(false));
    const g = new PauseGate(h);
    expect((await g.begin())?.tick).toBe(12);
    expect(g.isOpen).toBe(true);
    expect(g.end()).toBe('resumed');
    expect(resumes()).toBe(1);
    expect(g.isOpen).toBe(false);
  });
  it('leaves a game that was already paused paused', async () => {
    const { h, resumes } = host(state(true));
    const g = new PauseGate(h);
    await g.begin();
    expect(g.end()).toBe('left-paused');
    expect(resumes()).toBe(0);
  });
  it('has nothing to resume where no sim runs, and refuses to open twice', async () => {
    const { h, resumes } = host(null);
    const g = new PauseGate(h);
    expect(await g.begin()).toBeNull();
    await expect(g.begin()).rejects.toThrow(/already open/);
    expect(g.end()).toBe('no-sim');
    expect(resumes()).toBe(0);
  });
  it('a sim that answers only after the timeout is still resumed when the gate has closed', async () => {
    let answer: (s: SimReportState) => void = () => undefined;
    let resumed = 0;
    const g = new PauseGate({ freeze: () => new Promise<SimReportState | null>((r) => { answer = r; }), resume: () => { resumed++; } }, 10);
    expect(await g.begin()).toBeNull(); // timed out
    expect(g.end()).toBe('no-sim');
    answer(state(false));
    await new Promise((r) => setTimeout(r, 5));
    expect(resumed).toBe(1);
  });
});
