// The first-run terms this browser has accepted (ui/theme2050/screens/terms.ts shows them). Apart from the screen and from settings.ts, so main.ts can ask before any game code is loaded:
// nothing large downloads before the terms are accepted (content/coreWanted.ts).

/** The version a player accepts. Raise it when content/help/u2050/about.md changes in a way every player should read again: each browser then shows it once more. */
export const TERMS_VERSION = '1';

const TERMS_KEY = 'gen.settings.terms.accepted';

/** The version of the about and terms page the player accepted on first run, or null: not yet (or storage blocked, which shows it on every visit rather than never). */
export function loadTermsAccepted(): string | null {
  try { return localStorage.getItem(TERMS_KEY); } catch { return null; }
}
export function saveTermsAccepted(version: string): void {
  try { localStorage.setItem(TERMS_KEY, version); } catch { /* not persisted */ }
}
