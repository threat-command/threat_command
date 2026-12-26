// A click that survives its target being redrawn. The control bar rebuilds its buttons on every answer of the sim, and while a producer is working the
// answer changes every tick (the percent of the front entry). A browser `click` needs the press and the release on the SAME element, so a human click
// (about 100 ms between them) lost its element to a rebuild in between and never fired: the first unit queued, the second click did nothing.
// This listens on the container instead: remember which key the press landed on, and fire when the release lands on the same key, whichever element
// stands there now.

export interface PressTarget {
  addEventListener(type: 'pointerdown' | 'pointerup', listener: (e: { button: number; target: unknown }) => void): void;
}

/** `keyOf` names what a target stands for (a slot, a queue entry) or null when it is none of them. `fire` gets the key of a completed click. Returns nothing; the listeners live as long as the container. */
export function delegateClick(root: PressTarget, keyOf: (target: unknown) => string | null, fire: (key: string) => void): void {
  let down: string | null = null;
  root.addEventListener('pointerdown', (e) => { down = e.button === 0 ? keyOf(e.target) : null; });
  root.addEventListener('pointerup', (e) => {
    const pressed = down;
    down = null;
    if (e.button !== 0 || pressed === null) return;
    if (keyOf(e.target) === pressed) fire(pressed);
  });
}
