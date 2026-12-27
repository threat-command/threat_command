// Runs the background download (coreDownload.ts) for a player who chose to download everything (downloadChoice.ts), and says how much there is to download. main.ts starts it on the route
// the "Play 2050" card (or a direct link) navigates to, before the App and its menu are built, once that choice was made and the terms accepted; the menu starts it when the choice is made
// there. It shares the downloader the game reads its art with, so a file the menu or a match asks for is never fetched twice.
import type { PackSource } from '@threat-command/packs';
import { bundledRulesFiles } from '../games/native2050';
import { UrlMapPackSource } from '../games/placeholder2050';
import { contentUnreachable, sharedContent2050 } from './content2050';
import { knownGames } from './manifests';
import { onlineOrAfter } from '@threat-command/client/content/online';
import { loadDownloadChoice } from './downloadChoice';
import { neededFiles, totalBytes } from './releaseSize';
import { armyPlanner, BACKOFF_FIRST_MS, BACKOFF_MAX_MS, CORE_OFF, coreFeed, coreFiles, releaseFiles, runCoreDownload } from './coreDownload';
import type { ArtOf, CoreRules } from './coreDownload';

/** Read each time: the menu, another tab or "Delete downloads" may have changed it since. */
const wantsAll = (): boolean => loadDownloadChoice() === 'all';

/** What the game's files weigh, for the question after the terms and the menu's line. */
export interface DownloadFacts {
  /** Bytes of the whole release, and of what this browser does not have yet. */
  total: number;
  missing: number;
}

/** Null when there is nothing to choose: no release here, none reached, or a browser window that cannot keep files. */
export async function downloadFacts(): Promise<DownloadFacts | null> {
  const set = knownGames().get('2050');
  const content = set === undefined ? null : await sharedContent2050(set.layout);
  if (content === null || content.store.kind === 'memory' || !content.store.writable) return null;
  const files = neededFiles(content.downloader.index);
  const total = totalBytes(files);
  // one listing, not a question for each of thousands of files
  for (const e of await content.store.list('content')) files.delete(e.name);
  return { total, missing: totalBytes(files) };
}

type Run = () => Promise<unknown>;
let ready: Promise<Run | null> | null = null;

/** Opens the release and works out what to fetch, once for the page. Null when the player changed their mind while the server could not be reached. */
async function prepare(rulesPack: PackSource): Promise<Run | null> {
  const set = knownGames().get('2050');
  if (set === undefined) return null;
  let content = await sharedContent2050(set.layout);
  // no release reached and none stored (a first visit with the line down): ask again when it is back, or after a growing pause
  for (let n = 0; content === null; n++) {
    if (!wantsAll()) { coreFeed.publish(CORE_OFF); return null; }
    if (contentUnreachable()) coreFeed.publish({ ...CORE_OFF, status: 'running', stalled: true });
    await onlineOrAfter(Math.min(BACKOFF_MAX_MS, BACKOFF_FIRST_MS * 2 ** n));
    content = await sharedContent2050(set.layout);
  }
  if (coreFeed.state.stalled === true) coreFeed.publish(CORE_OFF);
  const { downloader, store } = content;
  const json = async (path: string): Promise<unknown> => JSON.parse(new TextDecoder().decode(await rulesPack.read(path)));
  const [factions, objects, commandSets, commands, bindings, ...more] = await Promise.all(
    ['rules/factions.json', 'rules/objects.json', 'rules/commandSets.json', 'rules/commands.json', 'unit-bindings.json',
      'rules/upgrades.json', 'rules/specialPowers.json', 'rules/objectCreationLists.json', 'rules/weapons.json', 'rules/sciences.json'].map(json));
  const entries = <T>(doc: unknown): T => (doc as { entries: T }).entries;
  const rules: CoreRules = { factions: entries(factions), objects: entries(objects), commandSets: entries(commandSets), commands: entries(commands), more: more.map((m) => entries<{ id: string }[]>(m)) };
  const art = (bindings as { bindings: Record<string, ArtOf> }).bindings;
  const files = coreFiles(downloader, rules, (t) => art[t]?.art);
  const armies = armyPlanner(downloader, rules, (t) => art[t]);
  const options = { downloader, store, files, rest: releaseFiles(downloader, files), armies, wanted: wantsAll };
  // one run at a time: a run under way picks up a new army itself. A finished one (no room for everything, or files the browser has since dropped) is started again,
  // and it checks what is stored file by file, not by the marker of an earlier run
  let running: Promise<unknown> | null = null;
  const run: Run = () => (running ??= runCoreDownload(options).finally(() => { running = null; }));
  coreFeed.onWant(() => { if (wantsAll()) void run().catch((e) => console.warn('the download did not restart', e)); });
  return run;
}

/** Fetches the whole release, for as long as the player wants it. Safe to call again: after a stop it goes on where it was. */
export async function startCoreDownload(rulesPack: PackSource = new UrlMapPackSource(bundledRulesFiles())): Promise<void> {
  ready ??= prepare(rulesPack).then((r) => { if (r === null) ready = null; return r; }, (e: unknown) => { ready = null; throw e; });
  const run = await ready;
  if (run === null) return;
  await removeOlderFiles();
  await run();
}

/** Files of releases no tab is on go, so their room counts for this one, whichever way the player wants the files. Never while a match loads or runs. */
export async function removeOlderFiles(): Promise<void> {
  const set = knownGames().get('2050');
  const content = set === undefined ? null : await sharedContent2050(set.layout);
  if (content === null || coreFeed.held || coreFeed.playing) return;
  await content.downloader.gc().then(
    (r) => { if (r.removedFiles > 0) console.info(`[2050] removed ${r.removedFiles} files of older releases (${Math.round(r.removedBytes / 1e6)} MB)`); },
    (e: unknown) => console.warn('older files were not removed', e),
  );
}
