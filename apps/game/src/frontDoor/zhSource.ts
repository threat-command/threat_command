// The Zero Hour card's "play from this server's install" controls: a button that goes straight in on the server's copy (the dev data endpoint, read-only) and a way back to the
// player's own install. Plain DOM, built from createElement only so a test can drive it. The button exists only where the endpoint answers: a static host or pilot never shows it.
import { setZhDataChoice, zhDataChoice } from './dataSource';

export interface ZhSourceOptions {
  /** True when the server has Zero Hour data (the dev data endpoint's status answers). */
  probe(): Promise<boolean>;
  /** Start Zero Hour: the door's own `choose('zh')`. */
  play(): void;
  storage?: Storage;
}

export interface ZhSourceControls {
  /** "Play from this server's install": hidden until the probe answers. */
  button: HTMLButtonElement;
  /** One line saying which copy is in use, hidden with the button; it holds `back`. */
  note: HTMLElement;
  /** "Use my own install instead": shown while the server's copy is the remembered choice. */
  back: HTMLButtonElement;
  /** Runs the probe and redraws; resolves with whether the server has the data. */
  refresh(): Promise<boolean>;
  /** The player pressed the card's own-install button: remember that where the server has a copy too, so the server's copy stops being used. */
  ownInstallChosen(): void;
}

export const SERVER_BUTTON_LABEL = "Play from this server's install";

export function createZhSource(o: ZhSourceOptions): ZhSourceControls {
  let available = false;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'fd-btn fd-btn-server';
  button.dataset.act = 'server-install';
  button.textContent = SERVER_BUTTON_LABEL;
  button.hidden = true;
  const note = document.createElement('p');
  note.className = 'fd-server-note';
  note.dataset.act = 'server-note';
  note.hidden = true;
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'fd-link fd-server-back';
  back.dataset.act = 'server-back';
  back.textContent = 'Use my own install instead';
  back.hidden = true;
  const line = document.createElement('span');
  note.append(line, back);

  const draw = (): void => {
    const on = zhDataChoice(o.storage) === 'server';
    button.hidden = !available;
    note.hidden = !available;
    back.hidden = !available || !on;
    line.textContent = on ? "Playing from this server's install, read-only." : 'This server has a Zero Hour install you can play without opening a folder.';
    button.classList.toggle('fd-btn-primary', available && on);
  };
  button.addEventListener('click', (e) => { e.stopPropagation(); setZhDataChoice('server', o.storage); draw(); o.play(); });
  back.addEventListener('click', (e) => { e.stopPropagation(); setZhDataChoice('own', o.storage); draw(); });
  draw();

  return {
    button, note, back,
    async refresh() {
      available = await o.probe().catch(() => false);
      draw();
      return available;
    },
    ownInstallChosen() { if (available) { setZhDataChoice('own', o.storage); draw(); } },
  };
}
