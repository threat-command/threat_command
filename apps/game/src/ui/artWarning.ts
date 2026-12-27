// The line said while some unit art will not load (render/artFailures.ts), with a Reload button for when asking again does not bring it.
import { onArtFailures } from '../render/artFailures';

export const ART_WARNING_TEXT = 'Some art did not load, so plain shapes stand in for it. The game keeps trying; if they stay, save your game and reload the page.';

/** Puts the warning in `parent`; it shows only while art is failing. Returns the remover. */
export function mountArtWarning(parent: HTMLElement, reload: () => void = () => location.reload()): () => void {
  const bar = document.createElement('div');
  bar.className = 'gen-art-warning';
  bar.setAttribute('role', 'alert');
  bar.hidden = true;
  bar.style.cssText = 'position:fixed;left:50%;top:56px;transform:translateX(-50%);z-index:60;display:flex;gap:12px;align-items:center;width:max-content;max-width:min(560px,calc(100vw - 32px));padding:8px 14px;background:#1a1b1e;color:#eceae4;border:1px solid #8a8f98;border-radius:4px;font:500 14px/1.4 system-ui,sans-serif';
  const words = document.createElement('span');
  words.textContent = ART_WARNING_TEXT;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Reload';
  button.title = 'Load the page again. A game that is not saved is lost.';
  button.addEventListener('click', reload);
  bar.append(words, button);
  parent.append(bar);
  const off = onArtFailures((failed) => {
    bar.hidden = !failed;
    bar.style.display = failed ? 'flex' : 'none';
  });
  if (bar.hidden) bar.style.display = 'none';
  return () => { off(); bar.remove(); };
}
