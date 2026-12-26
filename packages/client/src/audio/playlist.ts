// The order a screen's music plays when its catalogue event names several files (the 2050 pack's `MusicGame`): every track once in a shuffled order, then a fresh shuffle, and the
// track that ended a round never opens the next one, so no track plays twice in a row. Pure; the randomness is passed in (a test pins it).

/** A shuffled round-robin over `count` tracks. */
export class Playlist {
  private order: number[] = [];
  private last = -1;

  constructor(private readonly count: number, private readonly rand: () => number = Math.random) {
    if (!Number.isInteger(count) || count < 1) throw new Error(`a playlist needs at least one track (got ${count})`);
  }

  /** The index of the track to play next. */
  next(): number {
    if (this.order.length === 0) {
      this.order = this.shuffled();
      // a new round never opens with the track that closed the last one (Fisher-Yates may put it first)
      if (this.count > 1 && this.order[0] === this.last) {
        const swap = 1 + Math.floor(this.rand() * (this.count - 1));
        [this.order[0], this.order[swap]] = [this.order[swap] as number, this.order[0] as number];
      }
    }
    this.last = this.order.shift() as number;
    return this.last;
  }

  private shuffled(): number[] {
    const a = Array.from({ length: this.count }, (_, i) => i);
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.min(i, Math.floor(this.rand() * (i + 1)));
      [a[i], a[j]] = [a[j] as number, a[i] as number];
    }
    return a;
  }
}
