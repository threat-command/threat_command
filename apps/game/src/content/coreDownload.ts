// The 2050 game's files (docs/decisions.md UI-D4, UI-D5): for a player who chose to download everything (downloadChoice.ts), fetched into the content store in the background until every
// file the release needs is there. Files only: nothing is decoded or uploaded to the GPU until a match asks for it.
//
//   order    every faction's starting building and builder and the map objects most maps place; then the whole armies in play (`coreFeed.want`: setup's picks, a match's slots and
//            map), soonest to appear first; then the rest of the core set (what builders and start buildings make, cheapest first, `CORE_TIER_BYTES`); then the rest of the release
//            (`releaseFiles`): sounds, map props, every other unit
//   yields   it asks for nothing new while anything more urgent is queued or in flight (the menu's own files, a match's). In the menus it asks for `MENU_SLOTS` files at once. While a
//            match loads (`hold`) or runs (`play`) only until the armies in play are stored: `ARMY_SLOTS` at once; after them nothing during a load and one at a time in a match
//   failure  a failed file goes to the back (an army's in play: behind the other army files, `SOON_TRIES` times); a file the store refuses is written again, and after
//            `STORE_TRIES` refusals the store counts as full; after `BACKOFF_AFTER` in a row, one try at a time with a growing wait, for as long as the page is open; the wait ends when the browser is back online
//   stops    as soon as the player no longer wants it (`wanted`): the files on their way arrive, no other is asked for
//   never    with a store that cannot keep files, or too little room. Not room for everything: the core set and as many whole armies as fit, the armies
//            in play first (other armies' files are removed to make room for them)
import { PRIORITY, BACKGROUND_SLOTS } from '@threat-command/client/content/download';
import type { ContentDownloader } from '@threat-command/client/content/download';
import type { ContentStore } from '@threat-command/client/store/contentStore';
import { requestPersistence, persistState } from '@threat-command/client/store/persist';
import type { StorageManagerLike } from '@threat-command/client/store/persist';
import { preloadPlan } from './preload';
import { onOnline } from './online';
import type { PreloadInput } from './preload';
import { bySoonest, RulesGraph } from './armies';
import { sizeText } from './releaseSize';
import type { Row, Soon } from './armies';

export const CORE_TIER_BYTES = 385_000_000;
/** The map objects most generated 2050 maps place (content/maps/palettes/u2050.json: supply and the standard objectives). */
export const CORE_MAP_TEMPLATES: readonly string[] = ['u2050.SupplyDock', 'u2050.obj.MisfireCannon', 'u2050.obj.DroneTower', 'u2050.obj.WarFactory', 'u2050.obj.SolarTower'];
/** Room left free beyond the files themselves before the download is started. */
export const CORE_SPARE_BYTES = 200_000_000;
/** Written once every core file is stored: after it, missing core files are an update. */
export const CORE_MARKER = 'content/core.json';
/** Written once every file of the release is stored: after it, missing files are an update. */
export const FULL_MARKER = 'content/full.json';
/** What the downloader and this run keep under `content/`. Nothing else is ever removed, there or outside it. */
const DOWNLOADED = /^([0-9a-f]{64}|state\.json|core\.json|full\.json|indexes)$/;

/** "Delete downloaded files": the game's downloaded art and sounds leave the store; saves, replays, maps, mods and an imported install are elsewhere and stay. Returns how many entries went. */
export async function removeDownloadedFiles(store: ContentStore): Promise<number> {
  if (!store.writable) return 0;
  let n = 0;
  // again until a pass finds nothing: a file whose write was under way as the first pass listed the folder goes too
  for (let found = true; found;) {
    found = false;
    for (const e of await store.list('content')) {
      if (!DOWNLOADED.test(e.name)) continue;
      await store.remove(`content/${e.name}`);
      found = true;
      n++;
    }
  }
  return n;
}
/** Files that fail one after another before the background slows down. */
const BACKOFF_AFTER = 3;
export const BACKOFF_FIRST_MS = 5_000;
export const BACKOFF_MAX_MS = 300_000;
/** Failures of one army file after which it stops going ahead of the rest of the release. */
const SOON_TRIES = 3;
/** Refused writes of one file before the store counts as full, and the pause that grows with each. */
const STORE_TRIES = 3;
export const STORE_RETRY_MS = 500;
/** The file arrived and the store would not write it. */
const REFUSED = new Error('the store did not take the file');
/**
 * Background requests at once while no match runs. Measured 2026-12-22 with 20 ms of latency, whole release: at 300 Mbit, two took 150 s and six 108 s (the line alone: 97 s); at
 * 100 Mbit six took 302 s (290 s). The downloader's eight leave two for anything urgent.
 */
export const MENU_SLOTS = 6;
/** Requests at once while a match loads or runs and files of its own armies are still missing: a player who presses Start at once must not meet a unit that is not there yet. */
export const ARMY_SLOTS = 3;
/**
 * The quota Brave reports whatever the disk holds. It does not enforce it: a throwaway profile (Brave on Chromium 156, 2026-12-22) reported this and then stored 4.5 GB. So
 * in Brave this figure says nothing about room; a disk that really is full still refuses the write, which ends the run with its reason.
 */
export const BRAVE_REPORTED_QUOTA = 2 ** 31;
const WAIT_MS = 250;

export const PLAY_WORDS = 'Game files download as you play';
export const CORE_WORDS = "Downloading the game's core files, one time";
export const CORE_UPDATE_WORDS = "Updating the game's core files";
export const STALLED_WORDS = 'Cannot reach the game server. Check your internet connection; the download retries by itself.';
export const MATCH_WORDS = "Downloading this game's armies first, then the rest";
export const ROOM_WORDS = 'Downloading the armies there is room for, one time';
export const ROOM_UPDATE_WORDS = 'Updating the armies there is room for';
export const GAME_WORDS = 'Downloading the whole game, one time';
export const GAME_UPDATE_WORDS = "Updating the game's files";
export const CORE_NOT_PERSISTED = 'Your browser may clear them if space runs short or you stay away a long while.';
export const CORE_FULL_WORDS = "Not enough room to keep the game's files. They will download as you play.";

/** The line's words when nothing is being fetched ahead: the player chose that, or has not chosen. `missing` is what the whole release still needs. */
export function idleLine(facts: { total: number; missing: number }): { text: string; detail: string; note: string } {
  const have = facts.total - facts.missing;
  return { text: PLAY_WORDS, detail: have > 0 ? `${sizeText(have)} of ${sizeText(facts.total)} here` : '', note: '' };
}

export type CoreRules = Pick<PreloadInput, 'objects' | 'commandSets' | 'commands'> & {
  factions: readonly (PreloadInput['factions'][number] & { playable?: boolean })[];
  /** The other tables an army is read through (armies.ts): upgrades, powers, creation lists, weapons, sciences. */
  more?: readonly (readonly Row[])[];
};

/** What the next or current match is known to play: every army (the player's first) and the map's objects. */
export interface Wanted { factions: readonly string[]; mapTemplates: readonly string[] }

/** The files of the armies, for a download that knows what a match plays. */
export interface ArmyPlan {
  /** Every faction's start and the common map objects: ahead of everything. */
  first: readonly CoreFile[];
  /** The wanted armies and map together, soonest to appear first. */
  order: readonly CoreFile[];
  /** Each wanted army (then the wanted map), whole; and each army not wanted, whole. What fits is kept by these units. */
  wanted: readonly (readonly CoreFile[])[];
  others: readonly (readonly CoreFile[])[];
}

/** What a template draws: the art unit it wears and its wreck's (`unit-bindings.json`). */
export interface ArtOf { art?: string; wreck?: string }

/** The art groups a template needs: its unit's and its wreck's; a map prop is its own unit, and its wreck is `<name>Wreck`. */
function groupsOfTemplate(downloader: ContentDownloader, t: string, artOf: (t: string) => ArtOf | undefined): string[] {
  const a = artOf(t);
  const ids = [a?.art ?? t, a?.wreck, `${t}Wreck`];
  return [...new Set(ids.flatMap((id) => { const u = id === undefined ? undefined : downloader.view.unit(id); return u === undefined ? [] : [u.group]; }))];
}

/** The files of some templates, each once, in the order given, the sounds following the starts. */
export function templateFiles(downloader: ContentDownloader, list: readonly Soon[], artOf: (t: string) => ArtOf | undefined, sounds = true): CoreFile[] {
  const out = new Map<string, number>();
  const add = (g: string): void => { for (const f of downloader.view.group(g)) out.set(f.file.hash, f.file.size); };
  let heard = !sounds;
  const audio = (): void => { if (!heard) { heard = true; for (const g of downloader.view.groupsOfKind('audio')) add(g); } };
  for (const s of list) {
    if (s.depth > 0) audio();
    for (const g of groupsOfTemplate(downloader, s.template, artOf)) add(g);
  }
  audio();
  return [...out].map(([hash, size]) => ({ hash, size }));
}

/** The planner of the armies for one release: `wanted` in, files out. */
export function armyPlanner(downloader: ContentDownloader, rules: CoreRules, artOf: (t: string) => ArtOf | undefined): (w: Wanted) => ArmyPlan {
  const graph = new RulesGraph({ factions: rules.factions, objects: rules.objects, tables: [rules.commandSets, rules.commands, ...(rules.more ?? [])] });
  const armies = new Map(graph.factions.map((f) => [f, graph.army(f)]));
  const whole = new Map([...armies].map(([f, a]) => [f, templateFiles(downloader, a, artOf)]));
  const first = coreFiles(downloader, rules, (t) => artOf(t)?.art, 0);
  return (w) => {
    const ids = [...new Set(w.factions)].filter((f) => armies.has(f));
    const map = w.mapTemplates.length === 0 ? [] : graph.map(w.mapTemplates);
    // by depth and cost across the armies; the player's army leads a tie (the sort is stable)
    const merged = [...ids.flatMap((f) => armies.get(f) as Soon[]), ...map].sort((a, b) => a.depth - b.depth || a.cost - b.cost);
    return {
      first,
      order: ids.length === 0 && map.length === 0 ? [] : templateFiles(downloader, merged, artOf, ids.length > 0),
      wanted: [...ids.map((f) => whole.get(f) as CoreFile[]), ...(map.length === 0 ? [] : [templateFiles(downloader, map.sort(bySoonest), artOf, false)])],
      others: [...whole].filter(([f]) => !ids.includes(f)).map(([, files]) => files),
    };
  };
}

export interface CoreFile { hash: string; size: number }

/** The templates of the core set in download order. Pure. */
export function coreTemplates(rules: CoreRules, bytesOf: (t: string) => number, groupOf: (t: string) => string, budget = CORE_TIER_BYTES): string[] {
  return preloadPlan({ ...rules, slotFactions: rules.factions.filter((f) => f.playable !== false).map((f) => f.id), mapTemplates: CORE_MAP_TEMPLATES, bytesOf, groupOf, budget }).templates;
}

/** The files of the core set, each once, in download order: the unit art groups of `coreTemplates`. `alias` maps a template to the unit id whose art it wears. */
export function coreFiles(downloader: ContentDownloader, rules: CoreRules, alias: (template: string) => string | undefined, budget?: number): CoreFile[] {
  const view = downloader.view;
  const groupId = (t: string): string | undefined => { const u = alias(t); return u === undefined ? undefined : view.unit(u)?.group; };
  const bytesOf = (t: string): number => { const g = groupId(t); return g === undefined ? 0 : view.index.groups[g]?.bytes ?? 0; };
  const out = new Map<string, number>();
  for (const t of coreTemplates(rules, bytesOf, (x) => groupId(x) ?? x, budget)) {
    const g = groupId(t);
    if (g === undefined) continue;
    for (const f of view.group(g)) out.set(f.file.hash, f.file.size);
  }
  return [...out].map(([hash, size]) => ({ hash, size }));
}

/**
 * Every file a release needs, each once, `first` leading: then the index's own core files, the sounds, the map props and every other unit. Not the close-up groups (DS-B3: the
 * game plays the far build and never asks for them), nor files no group names (nothing refers to them).
 */
export function releaseFiles(downloader: ContentDownloader, first: readonly CoreFile[]): CoreFile[] {
  const out = new Map<string, number>(first.map((f) => [f.hash, f.size]));
  const groups = Object.entries(downloader.index.groups).filter(([, g]) => g.kind !== 'closeup');
  const rank = ([id, g]: (typeof groups)[number]): number => (g.kind === 'core' ? 0 : g.kind === 'audio' ? 1 : id.startsWith('prop:') ? 2 : 3);
  for (const [id] of groups.sort((a, b) => rank(a) - rank(b))) for (const f of downloader.view.group(id)) out.set(f.file.hash, f.file.size);
  return [...out].map(([hash, size]) => ({ hash, size }));
}

/** Bytes a second over the last ten seconds of samples of a running byte count; the line's measured speed. Pure. */
export class RateMeter {
  private samples: { at: number; bytes: number }[] = [];
  sample(bytes: number, at: number): void {
    this.samples.push({ at, bytes });
    while (this.samples.length > 2 && at - (this.samples[1] as { at: number }).at >= 10_000) this.samples.shift();
  }
  /** Null until three seconds have been watched and something has arrived. */
  rate(): number | null {
    const a = this.samples[0];
    const b = this.samples[this.samples.length - 1];
    if (a === undefined || b === undefined || b.at - a.at < 3000 || b.bytes <= a.bytes) return null;
    return (1000 * (b.bytes - a.bytes)) / (b.at - a.at);
  }
}

export function timeLeftText(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '';
  if (seconds < 60) return `about ${Math.max(5, Math.ceil(seconds / 5) * 5)} s left`;
  return `about ${Math.ceil(seconds / 60)} min left`;
}

export const mbText = (done: number, total: number): string => `${Math.floor(done / 1e6)} of ${Math.ceil(total / 1e6)} MB`;

export interface CoreState {
  /** `running`: files are missing and are being fetched (or waiting their turn). `full`: the store would not take a file. `off`: nothing to show (not started, all held, or not allowed). */
  status: 'off' | 'running' | 'full';
  done: number;
  total: number;
  secondsLeft: number | null;
  update: boolean;
  persisted: boolean;
  /** True when every file of the release is being fetched; false when there is no room for that. */
  whole: boolean;
  /** `match`: a match's armies are the next files. `room`: there is room for some armies beyond the core set, not for everything. */
  first?: 'match' | 'room';
  /** The downloads keep failing (the line or the server is down): say so, rather than a line that does not move. */
  stalled?: boolean;
}

export const CORE_OFF: CoreState = { status: 'off', done: 0, total: 0, secondsLeft: null, update: false, persisted: false, whole: false };

export function coreWords(s: CoreState): string {
  if (s.stalled === true) return STALLED_WORDS;
  if (s.first === 'match') return MATCH_WORDS;
  if (s.first === 'room') return s.update ? ROOM_UPDATE_WORDS : ROOM_WORDS;
  if (s.whole) return s.update ? GAME_UPDATE_WORDS : GAME_WORDS;
  return s.update ? CORE_UPDATE_WORDS : CORE_WORDS;
}

/** The line's words for a state, or null when there is nothing to say. Pure. */
export function coreLine(s: CoreState): { text: string; detail: string; note: string } | null {
  if (s.status === 'off') return null;
  if (s.status === 'full') return { text: CORE_FULL_WORDS, detail: '', note: '' };
  return {
    text: coreWords(s),
    detail: s.total === 0 ? '' : [mbText(s.done, s.total), timeLeftText(s.secondsLeft)].filter((x) => x !== '').join(' · '),
    note: s.persisted || s.stalled === true ? '' : CORE_NOT_PERSISTED,
  };
}

/** What the screens read and the shell holds: one for the page, whether or not a download has started. */
export class CoreFeed {
  private current: CoreState = CORE_OFF;
  private readonly listeners = new Set<(s: CoreState) => void>();
  /** True while a match loads: no new background file is asked for but its armies'. */
  held = false;
  /** True while a match runs: one file at a time once its armies are stored. */
  playing = false;
  /** The armies and map of the next or current match; `version` counts its changes. */
  wanted: Wanted = { factions: [], mapTemplates: [] };
  version = 0;
  private readonly wanting = new Set<() => void>();

  get state(): CoreState { return this.current; }
  publish(s: CoreState): void { this.current = s; for (const f of this.listeners) f(s); }
  subscribe(f: (s: CoreState) => void): () => void { this.listeners.add(f); f(this.current); return () => this.listeners.delete(f); }
  hold(held: boolean): void { this.held = held; }
  play(playing: boolean): void { this.playing = playing; }
  /** The match to come plays these (a Random slot is left out until it is drawn); they are fetched next. Without `mapTemplates` the map last named stays. */
  want(factions: readonly string[], mapTemplates: readonly string[] = this.wanted.mapTemplates): void {
    const next: Wanted = { factions: [...new Set(factions)], mapTemplates: [...new Set(mapTemplates)].sort() };
    if (JSON.stringify(next) === JSON.stringify(this.wanted)) return;
    this.wanted = next;
    this.version++;
    for (const f of this.wanting) f();
  }
  onWant(f: () => void): () => void { this.wanting.add(f); return () => this.wanting.delete(f); }
}

export const coreFeed = new CoreFeed();

/** What the shell's state means for the download: a loading match, and a running one or a replay, leave it its armies' files, then nothing and a single request at a time. */
export function paceCore(state: string, feed: CoreFeed = coreFeed): void {
  feed.hold(state === 'loading');
  feed.play(state === 'game' || state === 'replay');
}

export interface CoreRunOptions {
  downloader: ContentDownloader;
  store: ContentStore;
  /** The core set, in order. */
  files: readonly CoreFile[];
  /** What follows it: the rest of the release (`releaseFiles` may be given whole; a file is only asked for once). */
  rest?: readonly CoreFile[];
  /** The armies (`armyPlanner`): with it, `feed.wanted` is fetched ahead, and too little room keeps whole armies. */
  armies?: (w: Wanted) => ArmyPlan;
  feed?: CoreFeed;
  /** Whether the player still wants the whole release, asked again before every file; false ends the run. Always, by default. */
  wanted?: () => boolean;
  storage?: StorageManagerLike;
  /** The page runs in Brave (`navigator.brave`). */
  brave?: boolean;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
}

/** Fetches what is missing: the wanted armies ahead of `files`, ahead of `rest`. Resolves when it has all it has room for, or the player stopped it. */
export async function runCoreDownload(o: CoreRunOptions): Promise<'done' | 'skipped' | 'full' | 'stopped'> {
  const { downloader, store } = o;
  const feed = o.feed ?? coreFeed;
  const now = o.now ?? (() => Date.now());
  const wait = o.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  // a memory store forgets on reload ("one time" would be false), a read-only one takes nothing. A page opened offline still runs: its fetches wait for the network
  if (store.kind === 'memory' || !store.writable) return 'skipped';
  const wanted = o.wanted ?? (() => true);
  const unique = (list: readonly CoreFile[]): CoreFile[] => [...new Map(list.map((f) => [f.hash, f])).values()];
  const core = unique(o.files);
  const everything = unique([...core, ...(o.rest ?? [])]);
  const absent = new Set<string>();
  for (const f of everything) if (!(await downloader.has(f.hash))) absent.add(f.hash);
  const sum = (list: readonly CoreFile[]): number => list.reduce((a, f) => a + f.size, 0);
  const lacking = (list: readonly CoreFile[]): CoreFile[] => list.filter((f) => absent.has(f.hash));
  const stored = async (path: string): Promise<boolean> => (await store.size(path).catch(() => null)) !== null;
  const write = async (path: string): Promise<void> => { try { if (!(await stored(path))) await store.write(path, new TextEncoder().encode(JSON.stringify({ version: downloader.index.version }))); } catch { /* the words only */ } };
  const mark = async (): Promise<void> => {
    if (lacking(core).length === 0) await write(CORE_MARKER);
    if (lacking(everything).length === 0 && everything.length > core.length) await write(FULL_MARKER);
  };
  // a library folder the player chose is not the browser's own storage: it needs no permission and has no quota to read
  let persisted = store.kind === 'folder';
  const room = async (): Promise<number> => {
    if (store.kind !== 'opfs') return Infinity;
    const s = await persistState(o.storage);
    persisted ||= s.persisted;
    const brave = o.brave ?? (typeof navigator !== 'undefined' && 'brave' in navigator);
    if (brave && s.quota === BRAVE_REPORTED_QUOTA) return Infinity;
    return s.quota === null || s.usage === null ? Infinity : s.quota - s.usage - CORE_SPARE_BYTES;
  };

  /** What to fetch, in order, for what is wanted now and the room there is. Null: nothing fits. */
  const plan = async (): Promise<{ queue: CoreFile[]; all: CoreFile[]; whole: boolean; first?: 'match' | 'room' } | null> => {
    const armies = o.armies?.(feed.wanted);
    const ordered = unique([...(armies?.first ?? []), ...(armies?.order ?? []), ...core, ...everything]);
    const match = lacking(armies?.order ?? []).length > 0 ? 'match' as const : undefined;
    let free = await room();
    if (sum(lacking(ordered)) <= free) return { queue: lacking(ordered), all: ordered, whole: ordered.length > core.length, ...(match === undefined ? {} : { first: match }) };
    // not everything: the starts, the wanted armies, the core set, then other armies, each only whole
    const keep = new Set<string>();
    let some = false;
    const take = (list: readonly CoreFile[]): boolean => {
      const more = list.filter((f) => !keep.has(f.hash));
      const cost = sum(lacking(more));
      if (cost > free) return false;
      free -= cost;
      for (const f of more) keep.add(f.hash);
      return true;
    };
    if (armies !== undefined) {
      // room for the match's armies is made from armies it does not play
      const needed = new Set([...armies.first, ...armies.wanted.flat()].map((f) => f.hash));
      let short = sum(lacking(unique([...armies.first, ...armies.wanted.flat()]))) - free;
      if (short > 0 && armies.wanted.length > 0) {
        const spare = unique([...everything].reverse()).filter((f) => !needed.has(f.hash) && !absent.has(f.hash) && !core.some((c) => c.hash === f.hash));
        // only the armies that fit once the spare files are gone are made room for: nothing is removed for one that cannot fit anyway
        let reach = free + sum(spare);
        let cost = 0;
        const fit = new Set<string>();
        for (const list of [armies.first, ...armies.wanted]) {
          const more = list.filter((f) => !fit.has(f.hash));
          const bytes = sum(lacking(more));
          if (bytes > reach) continue;
          reach -= bytes;
          cost += bytes;
          for (const f of more) fit.add(f.hash);
        }
        short = cost === 0 ? 0 : cost - free;
        for (const f of spare) {
          if (short <= 0) break;
          try { await store.remove(`content/${f.hash}`); } catch { continue; }
          absent.add(f.hash);
          short -= f.size;
          free += f.size;
        }
      }
      take(armies.first);
      for (const a of armies.wanted) some = take(a) || some;
    }
    const hasCore = take(core);
    for (const a of armies?.others ?? []) some = take(a) || some;
    if (!hasCore && !some) return null;
    const kept = ordered.filter((f) => keep.has(f.hash));
    return { queue: lacking(kept), all: kept, whole: false, ...(some ? { first: 'room' as const } : {}) };
  };

  /** The files the match in play needs first: the starts and its armies. */
  const armyFiles = (): Set<string> => {
    const a = feed.wanted.factions.length === 0 ? undefined : o.armies?.(feed.wanted);
    return new Set([...(a?.first ?? []), ...(a?.order ?? [])].map((f) => f.hash));
  };
  let armyHashes = armyFiles();
  let seen = feed.version;
  let current = await plan();
  if (current === null) return 'skipped';
  if (current.queue.length === 0) { await mark(); return current.all.length >= everything.length ? 'done' : 'skipped'; }
  const marked = await stored(current.whole ? FULL_MARKER : CORE_MARKER);
  // an update counts what changed; a first download counts the whole of what the player will have
  let total = 0;
  let done = 0;
  const count = (): void => { total = sum(marked ? (current as NonNullable<typeof current>).queue : (current as NonNullable<typeof current>).all); done = total - sum((current as NonNullable<typeof current>).queue); };
  count();
  let queue = [...current.queue];
  let failures = 0;
  let retryAt = 0;
  const strikes = new Map<string, number>();
  const refusals = new Map<string, number>();
  let full = false;
  let stopped = false;
  /** A failed file is asked for again: an army's in play soon, behind the army files still waiting (not the whole release). */
  const requeue = (f: CoreFile): void => {
    const n = strikes.get(f.hash) ?? 0;
    // while everything fails it is the line, not the file: that is not held against it
    if (failures < BACKOFF_AFTER) strikes.set(f.hash, n + 1);
    if (!armyHashes.has(f.hash) || n >= SOON_TRIES) { queue.push(f); return; }
    const at = queue.findIndex((x) => !armyHashes.has(x.hash));
    queue.splice(at < 0 ? queue.length : at, 0, f);
  };
  const meter = new RateMeter();
  let over = false;
  const publish = (): void => {
    // a file still on its way when the run ends must not put the line back
    if (over || current === null) return;
    meter.sample(downloader.stats.bytesFetched, now());
    const rate = failures >= BACKOFF_AFTER ? null : meter.rate();
    feed.publish({ status: 'running', done, total, secondsLeft: rate === null ? null : (total - done) / rate, update: marked, persisted, whole: current.whole, ...(current.first === undefined ? {} : { first: current.first }), ...(failures >= BACKOFF_AFTER ? { stalled: true } : {}) });
  };
  publish();
  // not awaited: Firefox asks the player, and the download must not wait for the answer
  if (store.kind === 'opfs' && !persisted) void requestPersistence(o.storage).then((s) => { persisted = s.persisted; }, () => {});
  const live = new Map<string, Promise<void>>();
  const ticker = setInterval(publish, 1000);
  // the connection is back: the growing wait was for the outage, so it ends now
  const off = onOnline(() => { failures = 0; retryAt = 0; strikes.clear(); });
  try {
    while (!full) {
      if (!wanted()) { stopped = true; break; }
      if (seen !== feed.version) {
        seen = feed.version;
        armyHashes = armyFiles();
        current = await plan();
        if (current === null) break;
        queue = current.queue.filter((f) => !live.has(f.hash));
        total = sum(marked ? current.queue : current.all);
        done = total - sum(current.queue);
        publish();
      }
      if (queue.length === 0 && live.size === 0) break;
      const next = queue[0];
      const army = next !== undefined && armyHashes.has(next.hash);
      const slots = !feed.held && !feed.playing ? MENU_SLOTS : army ? ARMY_SLOTS : feed.held ? 0 : 1;
      downloader.backgroundSlots = Math.max(BACKGROUND_SLOTS, slots);
      const backing = failures >= BACKOFF_AFTER;
      while (!downloader.foregroundActive() && now() >= retryAt && live.size < (backing ? Math.min(1, slots) : slots) && queue.length > 0) {
        const f = queue.shift() as CoreFile;
        const p: Promise<void> = downloader.ensureStored(f.hash, f.size, PRIORITY.background)
          .then(async () => { if (!(await downloader.persist(f.hash))) throw REFUSED; })
          // during a match the line is out of sight: the ticker is enough
          .then(() => {
            failures = 0; retryAt = 0; absent.delete(f.hash);
            if (current?.all.some((x) => x.hash === f.hash) === true) done += f.size;
            if (!feed.playing) publish();
          }, (e: unknown) => {
            if (e === REFUSED) {
              // one refusal may be a passing error; the same file again and again is a full disk
              const n = (refusals.get(f.hash) ?? 0) + 1;
              refusals.set(f.hash, n);
              if (n >= STORE_TRIES) full = true;
              queue.unshift(f);
              retryAt = now() + STORE_RETRY_MS * n;
              return;
            }
            failures++;
            requeue(f);
            if (failures === BACKOFF_AFTER) { console.warn(`[2050] the downloads keep failing: ${e instanceof Error ? e.message : String(e)}`); publish(); }
            if (failures >= BACKOFF_AFTER) retryAt = now() + Math.min(BACKOFF_MAX_MS, BACKOFF_FIRST_MS * 2 ** (failures - BACKOFF_AFTER));
          })
          .finally(() => { live.delete(f.hash); });
        live.set(f.hash, p);
      }
      // the poll notices a hold lifted, the foreground going quiet, a new army wanted or a wait ending
      await Promise.race([...live.values(), wait(WAIT_MS)]);
    }
  } finally {
    over = true;
    off();
    clearInterval(ticker);
    downloader.backgroundSlots = BACKGROUND_SLOTS;
  }
  if (full) { feed.publish({ ...CORE_OFF, status: 'full' }); return 'full'; }
  if (stopped) { feed.publish(CORE_OFF); return 'stopped'; }
  feed.publish(CORE_OFF);
  await mark();
  return 'done';
}
