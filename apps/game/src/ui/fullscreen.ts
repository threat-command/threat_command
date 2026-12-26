// One full-screen toggle for every page of the game (front door, both games' shells and `.wnd` UI, both games' in-game HUD, the editor, the mod app).
// Alt+Enter is the only key (solar.io, 2026-10-26: one chord everywhere is easier than two). On a Mac Alt is Option. F is NOT bound: in a live Zero Hour match it belongs to the command bar
// (the `&F` letters of Fire Wall, Fire Rocket, ...), and one rule is simpler than a per-screen exception. F11 is the browser's own and cannot be told apart from a click on its menu,
// so it is left alone. Escape leaving full screen is the browser's. The listener sits on the window in the capture phase, installed before any screen exists, so no screen's handler can
// swallow the key after the browser took the page out of full screen (focus is then on the body or the canvas, wherever it was).

/** The slice of a key event the decision reads (the real event satisfies it). */
export interface FullscreenKeyEvent {
  key: string;
  /** The physical key ('Enter' or 'NumpadEnter'); read as well as `key` because Option can change what `key` reports on a Mac layout. */
  code?: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  target: unknown;
}

/** True when a key typed here belongs to a text field: an input, a textarea, a select, a contenteditable or an ARIA textbox (the issue report's notes, a name box, a chat line). */
export function isTypingTarget(t: unknown): boolean {
  if (typeof t !== 'object' || t === null) return false;
  const el = t as { tagName?: string; isContentEditable?: boolean; getAttribute?: (n: string) => string | null };
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable === true) return true;
  return el.getAttribute?.('role') === 'textbox';
}

/** True for Alt+Enter (Option+Enter on a Mac), main or numpad Enter. Held keys (auto-repeat), IME composition, Ctrl/Cmd chords and typing in a text field are nobody's. */
export function isFullscreenKey(e: FullscreenKeyEvent): boolean {
  if (e.repeat === true || e.isComposing === true) return false;
  if (!e.altKey || e.ctrlKey || e.metaKey) return false;
  if (isTypingTarget(e.target)) return false;
  return e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter';
}

/** Enters full screen, or leaves it when the page is in it. Both need a user gesture (a key-down is one); a refusal is not an error. */
export function toggleFullscreen(doc: Document = document): void {
  try {
    const p: unknown = doc.fullscreenElement === null || doc.fullscreenElement === undefined ? doc.documentElement.requestFullscreen() : doc.exitFullscreen();
    if (p instanceof Promise) p.catch(() => { /* not allowed here */ });
  } catch { /* not allowed here */ }
}

export interface FullscreenInstall {
  win?: Window;
}

/** Listens for Alt+Enter on the whole page. Returns the function that stops. Install it right after the issue reporter (which must keep seeing keys first). */
export function installFullscreenKey(o: FullscreenInstall = {}): () => void {
  const win = o.win ?? window;
  const onKey = (e: KeyboardEvent): void => {
    if (!isFullscreenKey(e)) return;
    e.preventDefault();
    // This chord is ours alone: the editor's Enter (commit) and a focused button's click must not also see it
    e.stopImmediatePropagation();
    toggleFullscreen(win.document);
  };
  win.addEventListener('keydown', onKey, { capture: true });
  return () => win.removeEventListener('keydown', onKey, { capture: true });
}
