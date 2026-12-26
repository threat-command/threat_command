// "Change game": a corner control that reloads through the front door. It lives outside the menus' own files (the HTML start screen and the .wnd shell both draw under it), and it
// shows when a main menu does: it watches the start screen's `hidden` attribute, which both UIs toggle. A game with no main menu yet (the 2050 preview) shows it all the time.
// Anything else can ask for the same switch with `window.dispatchEvent(new Event('gen:change-game'))` (the Escape menu's "Exit Game" can use it).
import './frontDoor.css';
import { doorUrl } from './route';

export const CHANGE_GAME_EVENT = 'gen:change-game';

export interface ChangeGameOptions {
  navigate(url: string): void;
  search: string;
  /** Show the control whether or not the start screen is up. */
  always?: boolean;
}

export function installChangeGame(o: ChangeGameOptions): { button: HTMLButtonElement; dispose(): void } {
  const go = (): void => o.navigate(doorUrl(o.search));
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'fd-change-game';
  button.className = 'fd-change';
  button.textContent = 'Change game';
  button.hidden = o.always !== true;
  button.addEventListener('click', go);
  document.body.append(button);
  window.addEventListener(CHANGE_GAME_EVENT, go);

  let observer: MutationObserver | null = null;
  if (o.always !== true) {
    const attach = (): boolean => {
      const start = document.getElementById('start');
      if (start === null) return false;
      const sync = (): void => { button.hidden = start.hasAttribute('hidden'); };
      sync();
      observer?.disconnect();
      observer = new MutationObserver(sync);
      observer.observe(start, { attributes: true, attributeFilter: ['hidden'] });
      return true;
    };
    // the start screen is built by the App constructor, which may run after this
    if (!attach()) {
      observer = new MutationObserver(() => void attach());
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }
  return { button, dispose: () => { observer?.disconnect(); window.removeEventListener(CHANGE_GAME_EVENT, go); button.remove(); } };
}
