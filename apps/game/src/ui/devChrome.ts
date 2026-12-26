// The development bar (Vanilla chip, Pause, Step, speed, paths/ranges/grid, the scenario list, Open Zero Hour folder, Diagnostics) is hidden in every build. A person playing never sees it;
// a developer asks for it with `?dev=1` (or `?dev`) or the backquote key, both of which set `data-dev` on the root element, and styles.css / theme2050/hud.css show it again only then.
// Pure, so the rule is tested: `devRequested` reads the URL, `nextDev` is the key's toggle.

/** True for `?dev`, `?dev=1`, `?dev=true`, `?dev=on`; false for an absent parameter and for `0`, `false`, `off`, `no`. */
export function devRequested(search: string): boolean {
  const v = new URLSearchParams(search).get('dev');
  if (v === null) return false;
  return !['0', 'false', 'off', 'no'].includes(v.trim().toLowerCase());
}

/** The `data-dev` value after the backquote key: on becomes off and off becomes on. */
export const nextDev = (on: boolean): boolean => !on;

let keyInstalled = false;

/** Marks the page as a developer's when the URL asks, and installs the backquote toggle (once). */
export function installDevChrome(search: string, doc: Document = document, win: Window = window): void {
  const root = doc.documentElement;
  if (devRequested(search)) root.dataset.dev = '1';
  if (keyInstalled) return;
  keyInstalled = true;
  win.addEventListener('keydown', (e) => {
    if (e.key !== '`') return;
    if (nextDev(root.dataset.dev === '1')) root.dataset.dev = '1'; else delete root.dataset.dev;
  });
}
