// How the player wants the 2050 game's files, asked once after the terms (ui/theme2050/screens/downloads.ts) and changed any time on the main menu's download line:
//   all    the whole release in the background, and later updates too (coreDownload.ts)
//   play   nothing ahead of time: each match fetches what it draws
//   null   not asked yet, which downloads as little as `play`
// "Delete downloads" sets `play`, so nothing deleted comes back by itself. It is about this browser's disk and line, so the settings file does not carry it (settingsExport.ts lists what it does).
export type DownloadChoice = 'all' | 'play';

export const DOWNLOAD_CHOICE_KEY = 'gen.2050.downloads';

const valid = (v: unknown): v is DownloadChoice => v === 'all' || v === 'play';

/** The choice of a page whose storage is blocked: it lasts as long as the page. */
let here: DownloadChoice | null = null;

/** Read from the storage each time: another tab may have changed it. */
export function loadDownloadChoice(): DownloadChoice | null {
  try { const v = localStorage.getItem(DOWNLOAD_CHOICE_KEY); return valid(v) ? v : null; } catch { return here; }
}

export function saveDownloadChoice(choice: DownloadChoice): void {
  here = choice;
  try { localStorage.setItem(DOWNLOAD_CHOICE_KEY, choice); } catch { /* kept for this page only */ }
}

/** Whether the main menu asks: not on a link that starts something else, not under automated QA (`qa=`, as the terms), and once. */
export function downloadChoiceDue(o: { opensMenu: boolean; params: URLSearchParams; choice: DownloadChoice | null }): boolean {
  return o.opensMenu && !o.params.has('qa') && o.choice === null;
}
