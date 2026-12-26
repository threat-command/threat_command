// The page shown in place of the game when it cannot be played here (needs.ts): one plain sentence, what to do about it, and the way back. It wears the front door's style and loads
// none of the game.
import '../frontDoor/frontDoor.css';
import { NEEDS_MOUSE } from './needs';

export interface StopActions { back(): void; reload(): void }

interface Words { title: string; lines: string[]; back: string; other: string }
export const STOP_WORDS: Readonly<Record<'graphics' | 'mouse', Words>> = {
  graphics: {
    title: 'No 3D graphics here',
    lines: [
      'Threat Command needs 3D graphics (WebGL), and this browser has them turned off or does not support them.',
      'Turn on hardware acceleration, called graphics acceleration in some browsers, in the browser\'s settings and restart it. Or open this page in an up-to-date Chrome, Edge, Firefox or Safari.',
    ],
    back: 'Back to the start page', other: 'Try again',
  },
  mouse: { title: 'Made for a computer', lines: [NEEDS_MOUSE], back: 'Back to the start page', other: 'Continue anyway' },
};

/** Covers the page. Resolves when the player chooses to continue without a mouse; without 3D graphics there is only trying again. */
export function showStop(parent: HTMLElement, why: 'graphics' | 'mouse', act: StopActions): Promise<void> {
  const w = STOP_WORDS[why];
  const make = (tag: string, cls: string, text = ''): HTMLElement => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
  return new Promise((resolve) => {
    const page = make('main', 'fd fd-stop');
    page.id = 'stop-page';
    page.dataset.why = why;
    page.setAttribute('aria-labelledby', 'stop-title');
    const title = make('h1', 'fd-stop-title', w.title);
    title.id = 'stop-title';
    const press = (cls: string, text: string, tip: string, go: () => void): HTMLElement => {
      const b = make('button', cls, text) as HTMLButtonElement;
      b.type = 'button';
      b.title = tip;
      b.addEventListener('click', go);
      return b;
    };
    const back = (): HTMLElement => press(why === 'mouse' ? 'fd-btn fd-btn-primary' : 'fd-btn', w.back, 'Go back to the choice of game', () => act.back());
    const buttons = why === 'mouse'
      ? [back(), press('fd-btn', w.other, 'Open the game without a mouse. Most of it cannot be worked by touch.', () => { page.remove(); resolve(); })]
      : [press('fd-btn fd-btn-primary', w.other, 'Load this page again', () => act.reload()), back()];
    const row = make('div', 'fd-actions');
    row.append(...buttons);
    const box = make('div', 'fd-stop-box');
    box.append(title, ...w.lines.map((l) => make('p', 'fd-stop-line', l)), row);
    page.append(box);
    parent.append(page);
    (buttons[0] as HTMLElement).focus({ preventScroll: true });
  });
}
