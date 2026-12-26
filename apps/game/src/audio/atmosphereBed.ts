import type { AtmosId } from '@threat-command/client/look/atmosphere';

// The library has two cleared, soft industrial loops, not outdoor field recordings.
// Let the lighter one recede at daybreak and slow it down under cloud.
const beds = {
  clear:  { file: 'loop_ambient_01', rate: 1, level: 0.11 },
  golden: { file: 'ambient', rate: 1, level: 0.18 },
  haze:   { file: 'loop_ambient_01', rate: 0.75, level: 0.19 },
} as const;

/** One non-spatial source on the sound slider, outside the positional loop bank. */
export class AtmosphereBed {
  private current: { id: AtmosId; volume: number; source?: AudioBufferSourceNode; gain?: GainNode } | null = null;

  constructor(private readonly decode: (file: string) => Promise<AudioBuffer | null>) {}

  stop(): void {
    this.current?.source?.stop();
    this.current?.source?.disconnect();
    this.current?.gain?.disconnect();
    this.current = null;
  }

  update(id: AtmosId | null, volume: number, master: GainNode | null): void {
    if (!id || !master || volume === 0) { this.stop(); return; }
    const bed = beds[id];
    if (this.current?.id === id) {
      if (this.current.volume !== volume) {
        this.current.volume = volume;
        this.current.gain?.gain.setTargetAtTime(volume * bed.level, master.context.currentTime, 0.05);
      }
      return;
    }
    this.stop();
    // Reserve the slot before decoding. Never retry a missing file every frame or let a late load restart a previous match.
    this.current = { id, volume };
    const slot = this.current;
    void this.decode(`pack:u2050-audio/audio/ambience/${bed.file}.ogg`).then(buffer => {
      if (!buffer || this.current !== slot) return;
      const ctx = master.context;
      const source = slot.source = ctx.createBufferSource();
      const gain = slot.gain = ctx.createGain();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = bed.rate;
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(slot.volume * bed.level, ctx.currentTime, 0.4);
      source.connect(gain);
      gain.connect(master);
      source.start();
    });
  }
}
