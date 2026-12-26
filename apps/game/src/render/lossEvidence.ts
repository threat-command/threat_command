// What a page can learn about why a WebGL context went: the browser's status message, any GL error before it, and which browser this was. The first loss of a desktop player's games has no known
// cause (docs/client/context-loss.md), and the renderer string does not name the browser (Brave answers "Brave"). The GPU process's own reasons are not visible here: the soak reads them
// (the private soak script).

/** The user agent, with " Brave" added when `navigator.brave` exists: Brave's own user agent is Chrome's word for word, so a report could not tell Brave (Shields, farbling) from Chrome. */
export function browserLabel(nav: { userAgent: string; brave?: unknown } = navigator as { userAgent: string; brave?: unknown }): string {
  return nav.brave !== undefined ? `${nav.userAgent} Brave` : nav.userAgent;
}

const NO_ERROR = 0;
const CONTEXT_LOST_WEBGL = 0x9242;

/** The GL errors of one context, as a sample every couple of seconds sees them. */
interface GlReader { getError(): number }

export class LossEvidence {
  private status: string | null = null;
  private errors = 0;
  private lastError: { code: number; atMs: number } | null = null;

  constructor(private readonly now: () => number, private readonly userAgent: string) {}

  /** A `webglcontextlost` event. Every canvas's goes through here, so a replaced canvas is covered too. */
  noteLostEvent(statusMessage: string): void {
    if (statusMessage !== '') this.status = statusMessage;
  }

  /** Drains the GL error flags (one a call each way a context can hold several). The loss itself is not an error worth keeping. */
  sample(gl: GlReader): void {
    for (let i = 0; i < 8; i++) {
      const code = gl.getError();
      if (code === NO_ERROR || code === CONTEXT_LOST_WEBGL) return;
      this.errors++;
      this.lastError = { code, atMs: this.now() };
    }
  }

  /** Read with the `lost` event's facts. */
  facts(): { statusMessage: string | null; glErrors: number; lastGlError: { code: number; agoMs: number } | null; userAgent: string } {
    const last = this.lastError;
    return { statusMessage: this.status, glErrors: this.errors, lastGlError: last === null ? null : { code: last.code, agoMs: Math.round(this.now() - last.atMs) }, userAgent: this.userAgent };
  }
}
