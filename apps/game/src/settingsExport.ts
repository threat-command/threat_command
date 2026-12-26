// The player's settings and progress as one file (APP_STANDARDS section 2: export, import on a clean install, versioned). Format: docs/formats/settings-export.md.
// Everything here is pure over a Storage, so the round trip is tested without a browser.
//
// Which localStorage keys the game writes (grep of `gen.*`, 2026-12-20), and what the file carries:
//   INCLUDED (the player's settings and progress)
//     gen.settings.*              options (scroll, gamma, retaliation, double-click guard, detail, adaptive quality), per-game mouse model, key bindings (keys.<game>),
//                                 palette and relation colours, tips seen/on, terms acceptance
//     gen.audio.volumes           the three volumes
//     gen.ui.res                  the render size choice
//     gen.2050.firstgame          guided first game state
//     gen.2050.challenges         best results and medals
//     gen.2050.campaign           campaign progress
//     gen.2050.setup.last         the skirmish setup memory
//     gen.2050.ui.scale           interface size
//     gen.<game>.setup.queueLimit build queue size (and the pre-front-door `gen.setup.queueLimit`, which the game moves on its next start)
//     gen.music.prefs.<game>      music preferences
//     gen.frontDoor.game          the game the front door opens
//     gen.editor.ui/1             map editor preferences
//   EXCLUDED (machine or session state, or rebuilt by the game)
//     gen.contextResume.*         graphics-loss marker, history and quality steps of this machine's GPU
//     gen.data.source             whether Zero Hour reads this server's install: a fact about this machine, not a choice to carry
//     gen.zh.data                 the old name of gen.data.source
//     gen.tuning.*                developer tuning stack
//     flight recorder markers     (crash bookkeeping of this browser)
//   Not in localStorage, so not here: saves (.tcsave, one at a time on the Saves screen), mods (the mod app's backup), the converted install (its backup file).

export const SETTINGS_EXPORT_SCHEMA = 'gen.settings-export';
export const SETTINGS_EXPORT_VERSION = 1;
export const SETTINGS_EXPORT_FILE = 'threat-command-settings.json';

const INCLUDED: readonly RegExp[] = [
  /^gen\.settings\./,
  /^gen\.audio\.volumes$/,
  /^gen\.ui\.res$/,
  /^gen\.2050\.(firstgame|challenges|campaign|setup\.last|ui\.scale)$/,
  /^gen\.(setup|[A-Za-z0-9_-]+\.setup)\.queueLimit$/,
  /^gen\.music\.prefs\.[A-Za-z0-9_-]+$/,
  /^gen\.frontDoor\.game$/,
  /^gen\.editor\.ui\/1$/,
];

/** Whether a storage key belongs in the file. */
export const isExportedKey = (key: string): boolean => INCLUDED.some((r) => r.test(key));

export interface SettingsExport {
  schema: string;
  version: number;
  appVersion: string | null;
  exportedAt: string;
  values: Record<string, string>;
}

type ReadStore = Pick<Storage, 'getItem' | 'key' | 'length'>;
type WriteStore = Pick<Storage, 'setItem'>;

/** The file's content: every included key the storage holds, values as stored. */
export function buildSettingsExport(storage: ReadStore, appVersion: string | null, now: Date = new Date()): SettingsExport {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k !== null && isExportedKey(k)) keys.push(k); }
  keys.sort();
  const values: Record<string, string> = {};
  for (const k of keys) { const v = storage.getItem(k); if (v !== null) values[k] = v; }
  return { schema: `${SETTINGS_EXPORT_SCHEMA}/${SETTINGS_EXPORT_VERSION}`, version: SETTINGS_EXPORT_VERSION, appVersion, exportedAt: now.toISOString(), values };
}

export type ParsedSettings = { ok: true; values: Record<string, string>; version: number } | { ok: false; error: string };

/** Older versions are brought to the current one here, one step at a time (`MIGRATIONS[n]` turns version n into n+1). There are none yet: version 1 is the first. */
const MIGRATIONS: Record<number, (values: Record<string, string>) => Record<string, string>> = {};

/** Reads and validates a file's text. A wrong file, a newer version or a key the game does not export is refused whole, so nothing half applies. */
export function parseSettingsExport(text: string): ParsedSettings {
  let doc: unknown;
  try { doc = JSON.parse(text); } catch { return { ok: false, error: 'This is not a settings file (it is not JSON).' }; }
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return { ok: false, error: 'This is not a settings file.' };
  const o = doc as Record<string, unknown>;
  const m = typeof o.schema === 'string' ? /^gen\.settings-export\/(\d+)$/.exec(o.schema) : null;
  if (m === null) return { ok: false, error: 'This is not a Threat Command settings file.' };
  const version = Number(m[1]);
  if (!Number.isSafeInteger(version) || version < 1 || o.version !== version) return { ok: false, error: 'This settings file is damaged (its version is not readable).' };
  if (version > SETTINGS_EXPORT_VERSION) return { ok: false, error: `This settings file is from a newer Threat Command (format ${version}; this one reads up to ${SETTINGS_EXPORT_VERSION}). Update the game, then import it.` };
  const raw = o.values;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: 'This settings file is damaged (no values).' };
  let values: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== 'string') return { ok: false, error: `This settings file is damaged (the value of ${k} is not text).` };
    if (!isExportedKey(k)) return { ok: false, error: `This settings file holds a setting this game does not know (${k}).` };
    values[k] = v;
  }
  for (let v = version; v < SETTINGS_EXPORT_VERSION; v++) {
    const step = MIGRATIONS[v];
    if (step === undefined) return { ok: false, error: `This settings file is too old to read (format ${version}).` };
    values = step(values);
  }
  return { ok: true, values, version };
}

/** Writes the values into the storage (keys not in the file are left alone). Returns how many were written. */
export function applySettingsExport(storage: WriteStore, values: Record<string, string>): number {
  let n = 0;
  for (const [k, v] of Object.entries(values)) { storage.setItem(k, v); n++; }
  return n;
}

/** What "Reset settings" keeps of the exported keys: the player's progress, and that they accepted the terms. */
const KEPT_ON_RESET: readonly RegExp[] = [/^gen\.2050\.(firstgame|challenges|campaign)$/, /^gen\.settings\.terms\./];
/** Not in the file (a fact about this machine), but part of a clean start: what was learned about its graphics after a loss. */
const ALSO_RESET = /^gen\.contextResume\./;

export const isResetKey = (key: string): boolean => ALSO_RESET.test(key) || (isExportedKey(key) && !KEPT_ON_RESET.some((r) => r.test(key)));

/** Removes the settings from the storage: every option goes back to its default at the next start. Saves and replays are not kept in it. Returns how many keys went. */
export function resetSettings(storage: Pick<Storage, 'key' | 'length' | 'removeItem'>): number {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k !== null && isResetKey(k)) keys.push(k); }
  for (const k of keys) storage.removeItem(k);
  return keys.length;
}
