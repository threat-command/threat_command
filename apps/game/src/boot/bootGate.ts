// The page's boot splash (plain HTML in index.html, painted before any script) and the one rule that hangs on it: nothing plays while the screen is blank.
//   * `progress(text)` updates the splash's status line as the boot moves (engine, library, rules, menu).
//   * `shellVisible()` is called when a real screen is drawn (the wnd shell, the 2050 menu, the front door): the splash goes away and the held music is let go.
//   * `held` is true from the moment the splash exists until then. The music subsystem does not start the shell program while it is held (audio/music.ts).
// Without a splash element (the mod app, unit tests) nothing is held and every call is a no-op, so the rest of the app needs no checks.
let held = false;
let gone = false;

function splash(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.getElementById('boot-splash');
}

export const bootGate = {
  /** Called once by main.ts: if the page has a splash, hold until a screen is shown. */
  begin(): void {
    if (splash() === null) return;
    held = true;
    gone = false;
  },
  get held(): boolean { return held; },
  progress(text: string): void {
    if (gone) return;
    const line = splash()?.querySelector('[data-boot-status]');
    if (line) line.textContent = text;
  },
  /** A real screen is on display: drop the splash and let the music start. Safe to call any number of times. */
  shellVisible(): void {
    if (gone) return;
    held = false;
    gone = true;
    const s = splash();
    if (s !== null) {
      s.classList.add('boot-done');
      // after the fade; the element is removed so it can never catch a click
      setTimeout(() => s.remove(), 250);
    }
  },
  /** Test seam: hold the music as a page with a splash would. */
  holdForTest(on: boolean): void { held = on; gone = !on; },
};
