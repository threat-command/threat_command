// One sound at a time. A single <audio> element plays (the browser decodes lazily, only what is asked for); a second one
// preloads the next item in the list so keyboard triage does not wait on the network.

export const audioUrl = (path: string): string => `/__audio/lib/${path.split('/').map(encodeURIComponent).join('/')}`;

export class Player {
  private readonly el = new Audio();
  private readonly pre = new Audio();
  private raf = 0;
  private pendingFrac: number | null = null;
  id: string | null = null;
  playing = false;
  /** called when the playing item or state changes */
  onState: (() => void) | null = null;
  /** called every frame while playing */
  onProgress: ((id: string, frac: number, time: number) => void) | null = null;
  onError: ((id: string, url: string, message: string) => void) | null = null;

  constructor() {
    this.el.preload = 'auto';
    this.pre.preload = 'auto';
    this.el.addEventListener('playing', () => { this.playing = true; this.onState?.(); this.tick(); });
    this.el.addEventListener('pause', () => { this.playing = false; cancelAnimationFrame(this.raf); this.onState?.(); });
    this.el.addEventListener('ended', () => {
      this.playing = false;
      cancelAnimationFrame(this.raf);
      if (this.id) this.onProgress?.(this.id, 0, 0);
      this.onState?.();
    });
    this.el.addEventListener('loadedmetadata', () => {
      if (this.pendingFrac !== null && Number.isFinite(this.el.duration)) this.el.currentTime = this.pendingFrac * this.el.duration;
      this.pendingFrac = null;
    });
    this.el.addEventListener('error', () => {
      if (!this.id) return;
      const id = this.id;
      this.playing = false;
      this.onState?.();
      this.onError?.(id, this.el.currentSrc || this.el.src, this.el.error?.message || 'the file could not be played');
    });
  }

  private tick(): void {
    cancelAnimationFrame(this.raf);
    const step = (): void => {
      if (!this.playing || !this.id) return;
      const d = this.el.duration;
      if (Number.isFinite(d) && d > 0) this.onProgress?.(this.id, Math.min(1, this.el.currentTime / d), this.el.currentTime);
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  /** Plays `id` from the start, or from `frac` (0..1) of its length. */
  play(id: string, url: string, frac?: number): void {
    if (this.id !== id) {
      this.el.pause();
      this.id = id;
      this.el.src = url;
      this.pendingFrac = frac ?? null;
      this.onState?.();
    } else if (frac !== undefined) {
      if (Number.isFinite(this.el.duration)) this.el.currentTime = frac * this.el.duration;
      else this.pendingFrac = frac;
    } else {
      this.el.currentTime = 0;
    }
    this.el.play().catch((e: unknown) => {
      const name = e instanceof DOMException ? e.name : '';
      if (name === 'AbortError') return; // a newer play() replaced this one
      if (name === 'NotAllowedError') { this.onError?.(id, url, 'the browser blocked playback until you click or press a key on the page'); return; }
      // decode and network errors also arrive as the element's 'error' event
    });
  }

  toggle(id: string, url: string): void {
    if (this.id === id && this.playing) this.stop();
    else this.play(id, url);
  }

  stop(): void {
    this.el.pause();
    if (this.id) this.onProgress?.(this.id, 0, 0);
  }

  setVolume(v: number): void { this.el.volume = Math.max(0, Math.min(1, v)); }

  preload(url: string): void {
    if (this.pre.src.endsWith(url)) return;
    this.pre.src = url;
    this.pre.load();
  }

  get currentTime(): number { return this.el.currentTime; }
  get duration(): number { return this.el.duration; }
}
