// What the game cannot be played without: 3D graphics, and a mouse and keyboard. main.ts asks before it fetches any game code or art, and stopPage.ts says it.

/** Said on the front door (shown there by frontDoor.css on a touch screen or a phone's width) and in place of the game. */
export const NEEDS_MOUSE = 'Threat Command needs a mouse and keyboard and has no touch controls, so open it on a computer to play.';

/** What of Zero Hour can be played, said on the front door's card and on the folder screen, so nobody converts their copy expecting the rest. */
export const ZH_SCOPE = 'Skirmish against the AI only: no campaigns, Generals Challenge or multiplayer.';

/** Narrower than this, no screen of the game fits, whatever points at it. */
export const PHONE_WIDTH = 600;

/** The screen is mainly worked by touch (a phone, a tablet with no mouse attached), or is as narrow as a phone. A laptop with a touch screen has its mouse first. */
export function lacksMouse(w: Pick<Window, 'matchMedia' | 'innerWidth'>): boolean {
  return w.innerWidth <= PHONE_WIDTH || w.matchMedia('(pointer: coarse)').matches;
}

const ANYWAY = 'gen.anyway';
/** The player went on without a mouse: not asked again in this tab. */
export function goOnAnyway(): void { try { sessionStorage.setItem(ANYWAY, '1'); } catch { /* asked again on the next page */ } }
export function wentOnAnyway(): boolean { try { return sessionStorage.getItem(ANYWAY) === '1'; } catch { return false; } }

/** Whether the browser gives this page a WebGL context, which is what the engine draws with (WebGL 2, or 1 where that is missing). */
export function has3d(d: Pick<Document, 'createElement'>): boolean {
  try {
    const c = d.createElement('canvas');
    c.width = 1; c.height = 1;
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return gl !== null;
  } catch { return false; }
}
