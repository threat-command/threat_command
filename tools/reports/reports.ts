// `npm run reports:legacy -- <command>`: read the OLD issue reports (`gen.report/1` folders the retired dev store saved; docs/formats/report.md). New reports go to the drop box and are read with the dev service's `reports` CLI.
//
//   list              the reports, newest first: id, tags, game, tick, and the first line of the notes
//   show <id>         one report: its notes, context and file paths (an id, or any part of it that names one report)
//   show <id> --json  the context JSON with `dir` and `notes` added, for tools
//   gpu <id> [--before 10] [--after 5] [--at <ISO>]   the GPU recorder's evidence for the report's loss, pulled from the desktop into .scratch/gpu-evidence/<id>/ (docs/qa/aeryn-recorder.md)
//   save <id> [--until <tick>] --out <file.tcsave>   a save of the report's game that the 2050 load screen imports (scripts/reportToSave.ts)
//
// The folder is GEN_REPORT_DIR, or ~/Library/Application Support/generals-engine/reports (what scripts/game-service.sh sets). Reading only: this never writes a report.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ALLOWED_FILES, FILE_CONTEXT, FILE_NOTES, REPORT_SCHEMA, isReportId } from '../../packages/client/src/report/model.ts';
import type { ReportContext } from '../../packages/client/src/report/model.ts';
import { formatFlight, formatPrevious } from './flightFormat.ts';

export const defaultReportDir = (home: string = homedir()): string => join(home, 'Library', 'Application Support', 'generals-engine', 'reports');
export const reportDirOf = (env: NodeJS.ProcessEnv = process.env): string => resolve(env.GEN_REPORT_DIR && env.GEN_REPORT_DIR !== '' ? env.GEN_REPORT_DIR : defaultReportDir());

export interface ReportSummary {
  id: string;
  dir: string;
  createdAt: string;
  tags: string[];
  /** The first line of the notes. */
  title: string;
  game: string;
  screen: string;
  tick: number | null;
  /** The window's inner size, `1440x900`. */
  window: string;
  /** Whether the browser was Brave, from the flight record's user agent (`browserLabel` appends " Brave"). Null when the report has no flight record. */
  brave: boolean | null;
  files: string[];
}

export interface LoadedReport { summary: ReportSummary; notes: string; context: ReportContext }

const firstLine = (s: string): string => (s.split('\n').map((l) => l.trim()).find((l) => l !== '' && !l.startsWith('Tags:')) ?? '(no notes)').slice(0, 100);

function load(dir: string, id: string): LoadedReport | null {
  const folder = join(dir, id);
  try {
    if (!statSync(folder).isDirectory()) return null;
    const context = JSON.parse(readFileSync(join(folder, FILE_CONTEXT), 'utf8')) as ReportContext;
    if (context.schema !== REPORT_SCHEMA) return null;
    const notes = existsSync(join(folder, FILE_NOTES)) ? readFileSync(join(folder, FILE_NOTES), 'utf8') : '';
    const files = readdirSync(folder).filter((f) => ALLOWED_FILES.includes(f)).sort();
    return {
      notes, context,
      summary: {
        id, dir: folder, createdAt: context.createdAt, tags: context.report?.tags ?? [], title: firstLine(context.report?.notes ?? notes), game: context.game, screen: context.screen, tick: context.sim?.tick ?? null,
        window: `${context.viewport.width}x${context.viewport.height}`, brave: context.graphics?.flight?.userAgent === undefined ? null : context.graphics.flight.userAgent.endsWith(' Brave'), files,
      },
    };
  } catch {
    return null;
  }
}

/** Every report in `dir`, newest first (the folder names start with the time they were made). A missing folder is no reports. */
export function listReports(dir: string): ReportSummary[] {
  let names: string[];
  try { names = readdirSync(dir); } catch { return []; }
  return names.filter(isReportId).sort().reverse().flatMap((id) => { const r = load(dir, id); return r === null ? [] : [r.summary]; });
}

/** The report an id names: the exact id, or the one report whose id contains the text. Throws, listing the candidates, for none or several. */
export function readReport(dir: string, idOrPart: string): LoadedReport {
  const all = listReports(dir);
  const exact = all.find((r) => r.id === idOrPart);
  const hits = exact ? [exact] : all.filter((r) => r.id.includes(idOrPart));
  if (hits.length === 0) throw new Error(`no report matches "${idOrPart}" in ${dir}`);
  if (hits.length > 1) throw new Error(`"${idOrPart}" matches ${hits.length} reports:\n${hits.map((h) => `  ${h.id}`).join('\n')}`);
  const loaded = load(dir, (hits[0] as ReportSummary).id);
  if (loaded === null) throw new Error(`report ${(hits[0] as ReportSummary).id} could not be read`);
  return loaded;
}

export function formatList(list: readonly ReportSummary[], dir: string): string {
  if (list.length === 0) return `no reports in ${dir}`;
  const browser = (r: ReportSummary): string => (r.brave === null ? '-' : r.brave ? 'Brave' : 'not Brave');
  return [`${list.length} report${list.length === 1 ? '' : 's'} in ${dir}`, ...list.map((r) => `${r.id}  [${r.tags.join(',') || '-'}]  ${r.game}${r.tick === null ? '' : ` @${r.tick}`}  ${r.window}  ${browser(r)}  ${r.title}`)].join('\n');
}

export function formatShow(r: LoadedReport): string {
  const c = r.context;
  const lines: string[] = [];
  lines.push(r.summary.id);
  lines.push(`  folder    ${r.summary.dir}`);
  lines.push(`  when      ${c.createdAt}   build ${c.build.id}`);
  const fl = c.graphics?.flight;
  if (c.previousSession !== undefined) lines.push(`  PREVIOUS  an earlier page of this browser ${c.previousSession.ended === 'no-clean-close' ? 'ended without a clean close (a tab crash or a killed browser)' : 'lost its WebGL context and closed before its own report went'}; its record is under "previous page" below`);
  // a page that reloaded after its loss: the loss is in the previous page's record, so say which page each LOSS line is about
  const [prevKind, prevWhy] = c.previousSession === undefined ? [] : formatFlight(c.previousSession.flight);
  const prevLost = prevKind !== undefined && !prevKind.includes('NO LOSS');
  if (prevLost) lines.push(prevKind.replace('LOSS     ', 'LOSS (PREVIOUS PAGE)'), ...(prevWhy === undefined ? [] : [prevWhy]));
  if (fl !== undefined) lines.push(...formatFlight(fl).slice(0, 2).map((l, i) => (i === 0 && prevLost ? l.replace('LOSS     ', 'LOSS (THIS PAGE)') : l)), '  (the rest of the flight record is under "flight recorder" below)');
  else if (c.graphics != null) lines.push('  LOSS      no flight record in this report (it was made before the recorder existed)');
  lines.push(`  url       ${c.url}`);
  lines.push(`  game      ${c.game}   screen ${c.screen}   ${c.ui.kind} UI${c.ui.mode ? ` (${c.ui.mode})` : ''}${c.ui.theme ? `   theme ${c.ui.theme}` : ''}`);
  lines.push(`  map       ${c.map.id ?? '-'}   logicHash ${c.map.logicHash ?? '-'}   seed ${c.map.seed ?? '-'}`);
  if (c.sim !== null) lines.push(`  sim       tick ${c.sim.tick}   world hash ${c.sim.worldHash}   ${c.sim.commandCount} commands (commands.json)   ${c.sim.pausedBefore ? 'was already paused' : 'paused by the report'}`);
  lines.push(`  player    ${c.player.faction ?? '-'}   selection ${c.selection.ids.length === 0 ? 'none' : `${c.selection.ids.length} (${[...new Set(c.selection.templates)].join(', ')})`}`);
  if (c.camera) lines.push(`  camera    x ${Math.round(c.camera.x)}  y ${Math.round(c.camera.y)}  zoom ${Math.round(c.camera.zoom)}  yaw ${c.camera.yaw.toFixed(2)}`);
  lines.push(`  viewport  ${c.viewport.width} x ${c.viewport.height} @${c.viewport.dpr}x   screenshot ${c.capture.width} x ${c.capture.height}${c.capture.dom === 'ok' ? '' : `   (UI layer: ${c.capture.dom})`}`);
  if (c.fps) lines.push(`  fps       now ${c.fps.current}  mean ${c.fps.mean}  min ${c.fps.min}  (${c.fps.windowSeconds}s)`);
  lines.push(`  console   ${c.console.length} error/warning entries${c.console.length > 0 ? ':' : ''}`);
  for (const e of c.console.slice(-5)) lines.push(`    [${e.level}] ${e.message.split('\n')[0]?.slice(0, 160)}`);
  lines.push(`  tags      ${r.summary.tags.join(', ') || '(none)'}   annotations ${c.report.annotations}`);
  if (c.graphics != null) {
    const g = c.graphics;
    lines.push('', 'graphics:', `  gpu       ${g.gpu.renderer} / ${g.gpu.vendor}   render ${g.render.width}x${g.render.height} (scale ${g.render.scale})   estimate ${Math.round(g.memoryMb)} MB   quality ${g.quality.name}`);
    lines.push(`  context   ${g.context.state}: ${g.context.losses} lost, ${g.context.restores} restored, ${g.context.recoveries} recovered, ${g.context.replacements} replaced`);
    for (const e of g.context.events.slice(-8)) lines.push(`    ${e.at}  ${e.kind}${e.note ? `  ${e.note}` : ''}${e.facts ? `  [${['lossKind', 'memoryMb', 'jsHeapMb', 'canvases', 'glContextsMade', 'statusMessage'].filter((k) => e.facts?.[k] != null).map((k) => `${k}=${String(e.facts?.[k])}`).join(' ')}]` : ''}`);
  }
  if (fl !== undefined) lines.push('', 'flight recorder:', ...formatFlight(fl));
  if (c.previousSession !== undefined) lines.push('', 'previous page:', ...formatPrevious(c.previousSession));
  lines.push('', 'notes:', ...r.notes.trimEnd().split('\n').map((l) => `  ${l}`), '', 'files:');
  for (const f of r.summary.files) lines.push(`  ${join(r.summary.dir, f)}`);
  return lines.join('\n');
}

export function main(argv: string[], env: NodeJS.ProcessEnv = process.env, out: (s: string) => void = (s) => console.log(s)): number {
  const [cmd = 'list', ...rest] = argv;
  const dir = reportDirOf(env);
  try {
    if (cmd === 'list') { out(formatList(listReports(dir), dir)); return 0; }
    if (cmd === 'show') {
      const id = rest.find((a) => !a.startsWith('--'));
      if (id === undefined) throw new Error('usage: npm run reports -- show <id> [--json]');
      const r = readReport(dir, id);
      out(rest.includes('--json') ? JSON.stringify({ ...r.context, dir: r.summary.dir, notes: r.context.report.notes, files: r.summary.files }, null, 2) : formatShow(r));
      return 0;
    }
    throw new Error(`unknown command "${cmd}": list | show <id> [--json] | gpu <id> | save <id> [--until <tick>] --out <file>`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'save') {
    // `save <id> [--until <tick>] --out <file.tcsave>` replays the game through the sim, so it lives with the game's scripts (it needs the game's code, which this tool otherwise does not)
    const converter = '../../scripts/reportToSave.ts';
    const { main: saveMain } = (await import(converter)) as { main(argv: string[], dir: string, read: typeof readReport): Promise<number> };
    process.exit(await saveMain(rest, reportDirOf(), readReport));
  } else if (cmd === 'gpu') {
    // the recorder lives on the desktop machine; its pull script ssh's there and writes under .scratch, never into the report folder
    const puller = '../../scripts/qa/aeryn-recorder/pull.mjs';
    const { main: gpuMain } = (await import(puller)) as { main(argv: string[], dir: string, read: typeof readReport): Promise<number> };
    process.exit(await gpuMain(rest, reportDirOf(), readReport));
  } else process.exit(main(process.argv.slice(2)));
}
