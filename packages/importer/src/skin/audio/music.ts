// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// `zh-skin/audio/music.json` (gen.music/0): the `MusicTrack`s of Music.ini and the compiled skirmish and shell music programs. Music files stay in the
// install and are played as they are (decision L-D9); `readMusicFile` serves one to the browser worker as `audio/music/<file>`.
//
// Where EA's music logic lives (ScriptEngine, read for this importer):
//   * SkirmishScripts.scb, the civilian player's list: groups `USA Music`, `China Music`, `GLA Music` (the track cycles) and their `... Music Events` groups (super weapon built, key building
//     lost), `Observer Music`, plus four scripts outside any group: `Set America|China|GLA Faction` (`SKIRMISH_PLAYER_FACTION` sets the counter `Music - Faction` to 0, 1 or 2) and
//     `Start Music Timer` (`CONDITION_TRUE` starts the timer `MUSIC_TIMER` at 10). Every group script uses 9 kinds only: COUNTER, TIMER_EXPIRED, MUSIC_TRACK_HAS_COMPLETED,
//     PLAYER_LOST_OBJECT_TYPE, PLAYER_HAS_OBJECT_COMPARISON, SKIRMISH_PLAYER_FACTION; MUSIC_SET_TRACK, SET_COUNTER, SET_MILLISECOND_TIMER. Any other kind is an error here.
//   * `SET_MILLISECOND_TIMER(timer, value)` takes SECONDS despite its name (`ScriptEngine::setTimer`: `ConvertDurationFromMsecsToFrames(value * 1000)`), so `milliseconds` below is value * 1000.
//     Timers count down one per logic frame (30 per second) to -1 and `TIMER_EXPIRED` is `value < 1` (the answer to plan question 3).
//   * The shell: the shell map named by GameData `ShellMapName` (ZH: ShellMapMD) has `Set Music and Sound` scripts reacting to the UI hooks (`FLAG(ShellSkirmishOpened, 1)` ...; a hook is
//     signalled for one script pass, `ScriptEngine::signalUIInteract`, so it is an `event`). Only its music is compiled: MUSIC_SET_TRACK, MUSIC_SET_VOLUME and SET_COUNTER actions of
//     scripts that have one; the rest (sound volumes, battle chatter, subroutines) is counted in `droppedShellActions` of the build report, not compiled.
//   * Victory and defeat are not in the skirmish scripts: they are MultiplayerScripts.scb's `MultiplayerVictory*` and `MultiplayerDefeat*` scripts (see links.ts).
import { ZERO_HOUR_INI_SYNTAX, decodeIniText, field, parseIni, parseMapScriptLists, parseScb, SCB_COMPARISONS } from '@threat-command/formats';
import type { IniDocument, ScbCall, ScbScript, ScbScriptList, Vfs } from '@threat-command/formats';
import type { MusicActionV0, MusicConditionV0, MusicGroupV0, MusicProgramV0, MusicScriptV0, MusicTrackV0, MusicV0 } from '@threat-command/packs';
import type { SkinBuildContext } from '../docs';

export const SKIRMISH_SCRIPTS_PATH = 'Data/Scripts/SkirmishScripts.scb';
const TRACK_DIR = 'data/audio/tracks/';
const lower = (s: string): string => s.toLowerCase();

// ---- Music.ini

/** The tracks of one Music.ini text: `MusicTrack Name / Filename = x.mp3 / Volume = 60 / End`. A later definition of a name replaces an earlier one. */
export function parseMusicTracks(docs: readonly IniDocument[]): Map<string, { name: string; filename: string | null; volume: number }> {
  const out = new Map<string, { name: string; filename: string | null; volume: number }>();
  for (const d of docs) {
    for (const b of d.blocks) {
      if (b.type.toLowerCase() !== 'musictrack') continue;
      const name = b.args[0] ?? '';
      // `DefaultMusicTrack` is the template the others start from, not a track
      if (name === '' || /^default/i.test(name)) continue;
      const fn = field(b, 'Filename')?.values[0];
      const vol = Number.parseFloat(field(b, 'Volume')?.values[0] ?? '');
      out.set(lower(name), { name, filename: fn === undefined || fn === '' ? null : fn, volume: Number.isFinite(vol) ? vol : 100 });
    }
  }
  return out;
}

async function readMusicIni(vfs: Vfs): Promise<IniDocument[]> {
  const docs: IniDocument[] = [];
  for (const path of ['data/ini/default/music.ini', 'data/ini/music.ini']) {
    const f = vfs.get(path);
    if (f !== undefined) docs.push(parseIni(decodeIniText(await vfs.read(path)), f.path, ZERO_HOUR_INI_SYNTAX));
  }
  return docs;
}

/** The track documents with their files resolved against the VFS (`Data/Audio/Tracks/<Filename>`), sorted by lowercase id. */
export function resolveTracks(parsed: ReadonlyMap<string, { name: string; filename: string | null; volume: number }>, vfs: Pick<Vfs, 'get'>): MusicTrackV0[] {
  const tracks: MusicTrackV0[] = [];
  for (const t of parsed.values()) {
    if (t.filename === null) { tracks.push({ id: t.name, file: null, volume: t.volume, missing: false }); continue; }
    const hit = vfs.get(`${TRACK_DIR}${lower(t.filename)}`);
    tracks.push({ id: t.name, file: hit?.path ?? `Data/Audio/Tracks/${t.filename}`, volume: t.volume, missing: hit === undefined });
  }
  return tracks.sort((a, b) => (lower(a.id) < lower(b.id) ? -1 : lower(a.id) > lower(b.id) ? 1 : 0));
}

// ---- script compilation

export class MusicCompileError extends Error {}

const num = (c: ScbCall, i: number): number => c.params[i]?.int ?? 0;
const str = (c: ScbCall, i: number): string => c.params[i]?.string ?? '';

export interface CompileReport {
  /** Kinds seen and how often (all scripts compiled). */
  kinds: Record<string, number>;
  /** Shell mode only: actions and conditions left out, by kind. */
  droppedShellActions: Record<string, number>;
  skippedShellScripts: string[];
}

/** A condition call to its engine form; `null` for `CONDITION_TRUE` (it adds nothing to an AND list). */
export function compileCondition(c: ScbCall): MusicConditionV0 | null {
  switch (c.kind) {
    case 'COUNTER': return { kind: 'counter', counter: str(c, 0), comparison: SCB_COMPARISONS[num(c, 1)] ?? 'eq', value: num(c, 2) };
    case 'TIMER_EXPIRED': return { kind: 'timerExpired', timer: str(c, 0) };
    case 'MUSIC_TRACK_HAS_COMPLETED':
      if (num(c, 1) !== 1) throw new MusicCompileError(`MUSIC_TRACK_HAS_COMPLETED(${str(c, 0)}, ${num(c, 1)}): only "completed once" is supported`);
      return { kind: 'trackHasCompleted', track: str(c, 0) };
    case 'PLAYER_LOST_OBJECT_TYPE': return { kind: 'playerLostObjectType', objectType: str(c, 1) };
    case 'PLAYER_HAS_OBJECT_COMPARISON': return { kind: 'playerHasObjectComparison', comparison: SCB_COMPARISONS[num(c, 1)] ?? 'eq', count: num(c, 2), objectType: str(c, 3) };
    case 'SKIRMISH_PLAYER_FACTION': return { kind: 'skirmishPlayerFaction', faction: str(c, 1) };
    case 'FLAG': return { kind: 'event', name: str(c, 0) };
    case 'CONDITION_TRUE': return null;
    default: throw new MusicCompileError(`unknown music condition kind ${c.kind}`);
  }
}

export function compileAction(c: ScbCall): MusicActionV0 {
  switch (c.kind) {
    case 'MUSIC_SET_TRACK': return { kind: 'setTrack', track: str(c, 0), fadeOut: num(c, 1) !== 0, fadeIn: num(c, 2) !== 0 };
    case 'SET_COUNTER': return { kind: 'setCounter', counter: str(c, 0), value: num(c, 1) };
    // value is in seconds (see the file header)
    case 'SET_MILLISECOND_TIMER': return { kind: 'setTimer', timer: str(c, 0), milliseconds: Math.round((c.params[1]?.real ?? 0) * 1000) };
    case 'MUSIC_SET_VOLUME': return { kind: 'setVolume', volume: num(c, 0) };
    default: throw new MusicCompileError(`unknown music action kind ${c.kind}`);
  }
}

function countKinds(s: ScbScript, into: Record<string, number>): void {
  for (const c of [...s.conditions.flat(), ...s.actions, ...s.actionsFalse]) into[c.kind] = (into[c.kind] ?? 0) + 1;
}

/** One script, strictly: any kind outside the music set is an error (skirmish programs). */
export function compileScript(s: ScbScript, report?: CompileReport): MusicScriptV0 {
  if (report !== undefined) countKinds(s, report.kinds);
  const ands = s.conditions.map((and) => and.map(compileCondition).filter((x): x is MusicConditionV0 => x !== null));
  // an AND list with nothing in it (CONDITION_TRUE alone) is always true, which makes the whole OR true: no conditions
  const conditions = ands.some((a) => a.length === 0) ? [] : ands;
  return { name: s.name, active: s.active, oneShot: s.oneShot, conditions, actions: s.actions.map(compileAction), actionsIfFalse: s.actionsFalse.map(compileAction) };
}

const MUSIC_ACTIONS = new Set(['MUSIC_SET_TRACK', 'MUSIC_SET_VOLUME', 'SET_COUNTER', 'SET_MILLISECOND_TIMER']);
const MUSIC_CONDITIONS = new Set(['FLAG', 'COUNTER', 'CONDITION_TRUE', 'TIMER_EXPIRED', 'MUSIC_TRACK_HAS_COMPLETED']);

/** A shell map script, music only: scripts with no music action are left out, other actions are dropped and counted, a script whose conditions are not music's is skipped. */
export function compileShellScript(s: ScbScript, report: CompileReport): MusicScriptV0 | null {
  const hasMusic = [...s.actions, ...s.actionsFalse].some((a) => a.kind === 'MUSIC_SET_TRACK' || a.kind === 'MUSIC_SET_VOLUME');
  if (!hasMusic) return null;
  const badCondition = s.conditions.flat().find((c) => !MUSIC_CONDITIONS.has(c.kind));
  if (badCondition !== undefined) { report.skippedShellScripts.push(`${s.name}: ${badCondition.kind}`); return null; }
  const keep = (list: ScbCall[]): ScbCall[] => list.filter((a) => {
    if (MUSIC_ACTIONS.has(a.kind)) return true;
    report.droppedShellActions[a.kind] = (report.droppedShellActions[a.kind] ?? 0) + 1;
    return false;
  });
  return compileScript({ ...s, actions: keep(s.actions), actionsFalse: keep(s.actionsFalse) }, report);
}

const FACTION_GROUPS: { id: string; side: RegExp }[] = [
  { id: 'skirmish.usa', side: /^USA Music( Events)?$/i }, { id: 'skirmish.china', side: /^China Music( Events)?$/i },
  { id: 'skirmish.gla', side: /^GLA Music( Events)?$/i }, { id: 'skirmish.observer', side: /^Observer Music$/i },
];

/** The scripts outside any group that belong to the music (they set `Music - Faction` and start `MUSIC_TIMER`), by the program they join (`*` is all of them). */
function looseMusicScripts(list: ScbScriptList): { program: string; script: ScbScript }[] {
  const out: { program: string; script: ScbScript }[] = [];
  for (const s of list.scripts) {
    const calls = [...s.conditions.flat(), ...s.actions, ...s.actionsFalse];
    const touches = calls.some((c) => (c.kind === 'SET_COUNTER' && str(c, 0) === 'Music - Faction') || (c.kind === 'SET_MILLISECOND_TIMER' && str(c, 0) === 'MUSIC_TIMER'));
    if (!touches) continue;
    const m = /^Set (America|China|GLA) Faction$/i.exec(s.name);
    out.push({ program: m === null ? '*' : m[1]!.toLowerCase() === 'america' ? 'skirmish.usa' : `skirmish.${m[1]!.toLowerCase()}`, script: s });
  }
  return out;
}

/** The four skirmish programs (usa, china, gla, observer) from the script lists of SkirmishScripts.scb, and the number of music scripts in the groups. */
export function compileSkirmishPrograms(lists: readonly ScbScriptList[], report: CompileReport): { programs: MusicProgramV0[]; groupScripts: number } {
  const programs = new Map<string, MusicGroupV0[]>(FACTION_GROUPS.map((f) => [f.id, []]));
  let groupScripts = 0;
  const shared: MusicScriptV0[] = [];
  const setups = new Map<string, MusicScriptV0[]>();
  for (const list of lists) {
    for (const { program, script } of looseMusicScripts(list)) {
      const compiled = compileScript(script, report);
      if (program === '*') shared.push(compiled);
      else setups.set(program, [...(setups.get(program) ?? []), compiled]);
    }
    for (const g of list.groups) {
      if (!/music/i.test(g.name)) continue;
      const target = FACTION_GROUPS.find((f) => f.side.test(g.name));
      if (target === undefined) throw new MusicCompileError(`music group "${g.name}" belongs to no skirmish program`);
      const scripts = g.scripts.map((s) => compileScript(s, report));
      groupScripts += scripts.length;
      programs.get(target.id)!.push({ name: g.name, active: g.active, scripts });
    }
  }
  const usa = programs.get('skirmish.usa')!;
  const out: MusicProgramV0[] = [];
  for (const f of FACTION_GROUPS) {
    const own = programs.get(f.id)!;
    // the observer's script only sets the USA counter, so its program also runs the USA cycle
    const groups: MusicGroupV0[] = [
      { name: 'Setup', active: true, scripts: [...(setups.get(f.id) ?? []), ...shared] },
      ...own, ...(f.id === 'skirmish.observer' ? usa : []),
    ];
    out.push({ id: f.id, groups });
  }
  return { programs: out.sort((a, b) => (a.id < b.id ? -1 : 1)), groupScripts };
}

/** The shell program from a shell map's script lists: every music script, in one group per script group (loose scripts form `Loose`). */
export function compileShellProgram(lists: readonly ScbScriptList[], report: CompileReport): MusicProgramV0 {
  const groups: MusicGroupV0[] = [];
  for (const list of lists) {
    const loose = list.scripts.map((s) => compileShellScript(s, report)).filter((x): x is MusicScriptV0 => x !== null);
    if (loose.length > 0) groups.push({ name: 'Loose', active: true, scripts: loose });
    for (const g of list.groups) {
      const scripts = g.scripts.map((s) => compileShellScript(s, report)).filter((x): x is MusicScriptV0 => x !== null);
      if (scripts.length > 0) groups.push({ name: g.name === '' ? 'Group' : g.name, active: g.active, scripts });
    }
  }
  return { id: 'shell', groups };
}

// ---- the build

/** The shell map the install names (`ShellMapName` of GameData.ini), as a VFS key. */
async function shellMapPath(vfs: Vfs): Promise<string | null> {
  const f = vfs.get('data/ini/gamedata.ini');
  if (f !== undefined) {
    const doc = parseIni(decodeIniText(await vfs.read('data/ini/gamedata.ini')), f.path, ZERO_HOUR_INI_SYNTAX);
    const v = doc.blocks.find((b) => b.type.toLowerCase() === 'gamedata');
    const name = v === undefined ? undefined : field(v, 'ShellMapName')?.values[0];
    if (name !== undefined) {
      const key = lower(name).replace(/\\/g, '/');
      if (vfs.get(key) !== undefined) return key;
    }
  }
  return vfs.get('maps/shellmap1/shellmap1.map') !== undefined ? 'maps/shellmap1/shellmap1.map' : null;
}

/** LoadScreenMusic and ScoreScreenMusic of each side of PlayerTemplate.ini. */
async function screensOf(vfs: Vfs): Promise<MusicV0['screens']> {
  const f = vfs.get('data/ini/playertemplate.ini');
  if (f === undefined) return [];
  const doc = parseIni(decodeIniText(await vfs.read('data/ini/playertemplate.ini')), f.path, ZERO_HOUR_INI_SYNTAX);
  const bySide = new Map<string, { side: string; loadTrack: string | null; scoreTrack: string | null }>();
  for (const b of doc.blocks) {
    if (b.type.toLowerCase() !== 'playertemplate') continue;
    const side = field(b, 'Side')?.values[0];
    if (side === undefined || side === '') continue;
    const cur = bySide.get(lower(side)) ?? { side, loadTrack: null, scoreTrack: null };
    cur.loadTrack ??= field(b, 'LoadScreenMusic')?.values[0] ?? null;
    cur.scoreTrack ??= field(b, 'ScoreScreenMusic')?.values[0] ?? null;
    bySide.set(lower(side), cur);
  }
  return [...bySide.values()].sort((a, b) => (lower(a.side) < lower(b.side) ? -1 : 1));
}

export interface MusicBuild { doc: MusicV0; report: CompileReport; skirmishScripts: number; unresolvedTracks: string[] }

export async function buildMusicDoc(ctx: SkinBuildContext): Promise<MusicBuild> {
  const { vfs } = ctx.data;
  const tracks = resolveTracks(parseMusicTracks(await readMusicIni(vfs)), vfs);
  const report: CompileReport = { kinds: {}, droppedShellActions: {}, skippedShellScripts: [] };
  const programs: MusicProgramV0[] = [];
  let skirmishScripts = 0;
  const bytes = (await ctx.data.readLoose?.(SKIRMISH_SCRIPTS_PATH)) ?? null;
  if (bytes !== null) {
    const scb = await parseScb(bytes);
    const c = compileSkirmishPrograms(scb.lists, report);
    programs.push(...c.programs);
    skirmishScripts = c.groupScripts;
  }
  const shell = await shellMapPath(vfs);
  if (shell !== null) {
    const lists = await parseMapScriptLists(await vfs.read(shell));
    const program = compileShellProgram(lists, report);
    if (program.groups.length > 0) programs.push(program);
  }
  programs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const known = new Set(tracks.map((t) => lower(t.id)));
  const unresolved = new Set<string>();
  for (const p of programs) for (const g of p.groups) for (const s of g.scripts) for (const a of [...s.actions, ...s.actionsIfFalse]) if (a.kind === 'setTrack' && !known.has(lower(a.track))) unresolved.add(a.track);
  // a track a script names that Music.ini lacks is not playable: the action is dropped (the validator requires every track to exist)
  const prune = (a: MusicActionV0[]): MusicActionV0[] => a.filter((x) => x.kind !== 'setTrack' || known.has(lower(x.track)));
  for (const p of programs) for (const g of p.groups) for (const s of g.scripts) { s.actions = prune(s.actions); s.actionsIfFalse = prune(s.actionsIfFalse); }
  const doc: MusicV0 = { schema: 'gen.music/0', tracks, programs, screens: await screensOf(vfs) };
  return { doc, report, skirmishScripts, unresolvedTracks: [...unresolved].sort() };
}

export async function buildMusic(ctx: SkinBuildContext): Promise<MusicV0> {
  return (await buildMusicDoc(ctx)).doc;
}

/** One music file of the install by its pack path (`audio/music/usa_01.mp3`), or null. The bytes are the MP3 as the install has it. */
export async function readMusicFile(ctx: SkinBuildContext, path: string): Promise<Uint8Array | null> {
  const m = /^audio\/music\/([a-z0-9_.-]+\.(?:mp3|wav))$/.exec(path);
  if (m === null) return null;
  const f = ctx.data.vfs.get(`${TRACK_DIR}${m[1]}`);
  return f === undefined ? null : ctx.data.vfs.read(f.key);
}
