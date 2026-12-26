// `npm run reports -- list|show <id>` over folders the way the report store writes them (the files come from buildReportFiles, the same function the page uses).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildReportFiles } from '../../../packages/client/src/report/model.ts';
import type { ReportContext } from '../../../packages/client/src/report/model.ts';
import { defaultReportDir, formatList, formatShow, listReports, main, readReport, reportDirOf } from '../reports.ts';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const repo = fileURLToPath(new URL('../../..', import.meta.url));
let dir: string;

function ctx(over: Partial<ReportContext> = {}): ReportContext {
  return {
    schema: 'gen.report/1', createdAt: '2026-10-21T15:30:12.000Z', url: 'http://127.0.0.1:7120/?game=2050', game: '2050', screen: 'game',
    ui: { kind: 'html', mode: 'html', theme: 'u2050', shell: [] }, map: { id: 'core-1', logicHash: 'cafebabe', seed: 5, identity: null },
    sim: { tick: 900, worldHash: '1234abcd', pausedBefore: false, contentHash: 'aa', commandCount: 3, commandsFile: 'commands.json', setup: {} },
    player: { index: 1, faction: 'argent' }, selection: { ids: [4, 5], templates: ['u.sabre', 'u.sabre'] }, camera: { x: 100, y: 200, zoom: 700, yaw: 0 },
    viewport: { width: 1440, height: 900, dpr: 2, screenWidth: 2560, screenHeight: 1440 }, build: { id: 'abc', gitSha: 'abc', dirty: false },
    console: [{ atMs: 10, level: 'error', message: 'TypeError: x is undefined\n at foo' }], fps: { current: 60, mean: 59, min: 40, samples: 300, windowSeconds: 5 }, editor: null,
    capture: { width: 2880, height: 1800, webgl: true, dom: 'ok', domProblem: null }, report: { tags: ['graphics', 'ui'], notes: 'Sabre shadow is detached\nsecond line', annotations: 1 },
    ...over,
  };
}
function write(id: string, c: ReportContext, withNotes = true): void {
  const d = join(dir, id);
  mkdirSync(d, { recursive: true });
  for (const f of buildReportFiles({ screenshot: PNG, annotated: PNG, notes: withNotes ? c.report.notes : '', tags: c.report.tags, context: c, commandLog: c.sim ? [{ tick: 3, command: { type: 'stop' }, source: 'player' }] : null })) writeFileSync(join(d, f.name), f.data);
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'gen-reports-cli-'));
  write('20261021-153012-sabre-shadow', ctx());
  write('20261021-153012-sabre-shadow-2', ctx({ report: { tags: [], notes: 'again', annotations: 0 } }));
  write('20261020-090000-menu-looks-off', ctx({ game: 'zh', screen: 'menu', sim: null, report: { tags: ['ui'], notes: 'Main menu is cut off', annotations: 0 } }));
  mkdirSync(join(dir, '.incoming-1-x'));
  mkdirSync(join(dir, 'not-a-report'));
  writeFileSync(join(dir, 'stray.txt'), 'x');
  mkdirSync(join(dir, '20261019-000000-broken'));
  writeFileSync(join(dir, '20261019-000000-broken', 'context.json'), '{nope');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('npm run reports', () => {
  it('lists real reports newest first and skips partial uploads, strays and broken folders', () => {
    const l = listReports(dir);
    expect(l.map((r) => r.id)).toEqual(['20261021-153012-sabre-shadow-2', '20261021-153012-sabre-shadow', '20261020-090000-menu-looks-off']);
    expect(l[1]).toMatchObject({ game: '2050', tick: 900, tags: ['graphics', 'ui'], title: 'Sabre shadow is detached' });
    expect(l[2]).toMatchObject({ game: 'zh', screen: 'menu', tick: null });
    expect(l[1]).toMatchObject({ window: '1440x900', brave: null }); // no flight record in these fixtures: the browser is unknown
    expect(l[1]?.files).toEqual(['annotated.png', 'commands.json', 'context.json', 'notes.md', 'screenshot.png']);
    expect(listReports(join(dir, 'missing'))).toEqual([]);
  });
  it('prints the list one line per report', () => {
    const text = formatList(listReports(dir), dir);
    expect(text).toContain('3 reports in');
    expect(text).toContain('20261021-153012-sabre-shadow  [graphics,ui]  2050 @900  1440x900  -  Sabre shadow is detached');
    expect(text).toContain('20261020-090000-menu-looks-off  [ui]  zh  1440x900  -  Main menu is cut off');
    expect(formatList([], '/x')).toBe('no reports in /x');
  });
  it('shows the window size and whether the browser was Brave, so an agent session stands out', () => {
    const base = listReports(dir)[1] as NonNullable<ReturnType<typeof listReports>[number]>; // 20261021-153012-sabre-shadow
    const text = formatList([{ ...base, window: '1600x1000', brave: true }, { ...base, id: 'b', window: '2274x1299', brave: false }, { ...base, id: 'c', window: '800x600', brave: null }], '/x');
    expect(text).toContain(`${base.id}  [graphics,ui]  2050 @900  1600x1000  Brave  Sabre shadow is detached`);
    expect(text).toContain('b  [graphics,ui]  2050 @900  2274x1299  not Brave  Sabre shadow is detached');
    expect(text).toContain('c  [graphics,ui]  2050 @900  800x600  -  Sabre shadow is detached');
  });
  it('shows one report by id or by any part of it that names one report', () => {
    const exact = readReport(dir, '20261021-153012-sabre-shadow');
    expect(exact.summary.id).toBe('20261021-153012-sabre-shadow'); // the exact id wins over the longer id that contains it
    expect(readReport(dir, 'menu-looks').summary.id).toBe('20261020-090000-menu-looks-off');
    expect(() => readReport(dir, 'sabre')).toThrow(/matches 2 reports/);
    expect(() => readReport(dir, 'nothing-like-this')).toThrow(/no report matches/);
    expect(() => readReport(dir, '../')).toThrow(/no report matches/);
  });
  it('the text carries what an agent needs: the folder, build, map, tick and hash, selection, console, notes and the file paths', () => {
    const t = formatShow(readReport(dir, '20261021-153012-sabre-shadow'));
    expect(t).toContain(join(dir, '20261021-153012-sabre-shadow'));
    expect(t).toContain('build abc');
    expect(t).toContain('logicHash cafebabe   seed 5');
    expect(t).toContain('tick 900   world hash 1234abcd   3 commands (commands.json)');
    expect(t).toContain('selection 2 (u.sabre)');
    expect(t).toContain('1440 x 900 @2x');
    expect(t).toContain('[error] TypeError: x is undefined');
    expect(t).toContain('Sabre shadow is detached');
    expect(t).toContain(join(dir, '20261021-153012-sabre-shadow', 'screenshot.png'));
  });
  it('main() prints list and show, show --json is the context with dir and notes, and bad input exits 1', () => {
    const out: string[] = [];
    const env = { GEN_REPORT_DIR: dir } as NodeJS.ProcessEnv;
    expect(main(['list'], env, (s) => out.push(s))).toBe(0);
    expect(out[0]).toContain('3 reports');
    expect(main(['show', 'menu-looks', '--json'], env, (s) => out.push(s))).toBe(0);
    const j = JSON.parse(out[1] as string) as { dir: string; notes: string; game: string; files: string[] };
    expect([j.game, j.notes, j.dir]).toEqual(['zh', 'Main menu is cut off', join(dir, '20261020-090000-menu-looks-off')]);
    expect(main(['show'], env, () => undefined)).toBe(1);
    expect(main(['show', 'zzz'], env, () => undefined)).toBe(1);
    expect(main(['frobnicate'], env, () => undefined)).toBe(1);
  });
  it('the folder is GEN_REPORT_DIR, else the one the game service uses', () => {
    expect(reportDirOf({ GEN_REPORT_DIR: '/tmp/x' } as NodeJS.ProcessEnv)).toBe(resolve('/tmp/x'));
    expect(reportDirOf({} as NodeJS.ProcessEnv)).toBe(defaultReportDir());
    expect(defaultReportDir('/home/player')).toBe(join('/home/player', 'Library', 'Application Support', 'generals-engine', 'reports'));
  });
  it('runs as `npm run reports` (tsx) end to end', () => {
    const out = execFileSync('npx', ['tsx', 'tools/reports/reports.ts', 'list'], { shell: process.platform === 'win32', cwd: repo, env: { ...process.env, GEN_REPORT_DIR: dir }, encoding: 'utf8' });
    expect(out).toContain('3 reports in');
    expect(out).toContain('sabre-shadow-2');
  });
});
