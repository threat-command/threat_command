// What the options screen's "Your data" and "Help" rows do (self-support): the log to copy or save, and the two resets. The screen asks twice before either reset; this only
// does the work. Saves and replays are in the content store under their own folders, which neither reset touches. Nothing is sent anywhere.
import type { ConsoleEntry } from '@threat-command/client/report/model';
import { openOpfsStore } from '@threat-command/client/store/handleStore';
import { haltContent } from '../../content/content2050';
import { removeDownloadedFiles } from '../../content/coreDownload';
import { saveDownloadChoice } from '../../content/downloadChoice';
import { appLog } from '../../report/reporter';
import { offerDownload } from '../../save/download';
import { resetSettings } from '../../settingsExport';

export const LOG_FILE = 'threat-command-log.txt';

export interface SupportPort {
  log(): string;
  copy(text: string): Promise<void>;
  download(text: string): void;
  resetSettings(): number;
  removeDownloads(): Promise<void>;
  reload(): void;
}

/** The log as text: the build and browser, then each kept error and warning with its time since the page started. */
export function logText(entries: readonly ConsoleEntry[], build: string, agent: string, now: Date): string {
  const lines = entries.map((e) => `+${(e.atMs / 1000).toFixed(1)}s ${e.level.toUpperCase()} ${e.message}`);
  return [`Threat Command log, ${now.toISOString()}`, `Build: ${build}`, `Browser: ${agent}`, '', ...(lines.length === 0 ? ['No errors or warnings since the page started.'] : lines), ''].join('\n');
}

export const browserSupport: SupportPort = {
  log: () => logText(appLog(), typeof __GEN_BUILD__ === 'undefined' ? 'unknown' : __GEN_BUILD__.id, navigator.userAgent, new Date()),
  copy: (text) => navigator.clipboard.writeText(text),
  download: (text) => offerDownload(LOG_FILE, new TextEncoder().encode(text), 'text/plain'),
  resetSettings: () => resetSettings(localStorage),
  async removeDownloads(): Promise<void> {
    // what is deleted stays deleted: nothing is fetched ahead of a match again until the player asks for it on the main menu, here or in another tab, and nothing on its way lands behind it
    saveDownloadChoice('play');
    const goOn = haltContent();
    // the store the downloader writes (the player's folder when it is in use), and the browser's own storage, where it falls back to
    const { openContentStore } = await import('../../intake/library');
    try {
      for (const store of [await openContentStore(), await openOpfsStore()]) if (store !== null) await removeDownloadedFiles(store);
    } catch (e) { goOn(); throw e; }
  },
  reload: () => location.reload(),
};
