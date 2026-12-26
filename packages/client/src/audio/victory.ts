// Owner: WP-C (World look, UI importer, music and audio links). The sound of victory and defeat (pure): where EA plays them and when.
//
// They are in no object and no EvaEvent: MultiplayerScripts.scb (the global player's list) plays them. On `MULTIPLAYER_ALLIED_VICTORY` the faction's script sets the track `End_<Side>` and
// starts three timers (`SET_MILLISECOND_TIMER` takes seconds): 4 s for `SPEECH_PLAY(Eva<Side>_Victory)`, 5 s for `SPEECH_PLAY(UI_AllCheerSound)`, 6 s for `VICTORY()` (the end screen).
// `MULTIPLAYER_ALLIED_DEFEAT` and `MULTIPLAYER_PLAYER_DEFEAT` (the local player is out while the game goes on) set `End_<Side>_Failure` and play `Eva<Side>_Defeat` at 5 s, then declare
// at 6 s. The side word of the track is USA, Chi or GLA; of the dialog USA, China or GLA; a general plays his base side's.
export type EndKind = 'victory' | 'defeat';
export interface EndStep { atMs: number; kind: 'music' | 'event' | 'declare'; id: string }

const TRACK_WORD: Record<string, string> = { America: 'USA', China: 'Chi', GLA: 'GLA' };
const DIALOG_WORD: Record<string, string> = { America: 'USA', China: 'China', GLA: 'GLA' };

/** The base side of a faction name (`AmericaLaserGeneral` is America, `usa` is America); America for an unknown one, as the scripts have three sides only. */
export function baseSide(faction: string | null): 'America' | 'China' | 'GLA' {
  const f = (faction ?? '').toLowerCase();
  if (f.startsWith('china') || f.startsWith('chi')) return 'China';
  if (f.startsWith('gla')) return 'GLA';
  return 'America';
}

/** The steps of one ending, in time order. */
export function endSequence(kind: EndKind, faction: string | null): EndStep[] {
  const side = baseSide(faction);
  const track = TRACK_WORD[side]!;
  const word = DIALOG_WORD[side]!;
  if (kind === 'victory') {
    return [
      { atMs: 0, kind: 'music', id: `End_${track}` },
      { atMs: 4000, kind: 'event', id: `Eva${word}_Victory` },
      { atMs: 5000, kind: 'event', id: 'UI_AllCheerSound' },
      { atMs: 6000, kind: 'declare', id: 'victory' },
    ];
  }
  return [
    { atMs: 0, kind: 'music', id: `End_${track}_Failure` },
    { atMs: 5000, kind: 'event', id: `Eva${word}_Defeat` },
    { atMs: 6000, kind: 'declare', id: 'defeat' },
  ];
}

/** Runs one ending against a clock the caller advances: `poll` returns the steps that have come due since the last call. An ending runs once. */
export class EndSequencer {
  private steps: EndStep[] = [];
  private started = 0;
  private next = 0;
  private kind: EndKind | null = null;

  get active(): boolean { return this.kind !== null; }
  get running(): EndKind | null { return this.kind; }

  /** Starts an ending; false (and nothing changes) when one is already running, so a defeat does not follow a victory or repeat. */
  start(kind: EndKind, faction: string | null, nowMs: number): boolean {
    if (this.kind !== null) return false;
    this.kind = kind;
    this.steps = endSequence(kind, faction);
    this.started = nowMs;
    this.next = 0;
    return true;
  }

  poll(nowMs: number): EndStep[] {
    const due: EndStep[] = [];
    while (this.next < this.steps.length && nowMs - this.started >= this.steps[this.next]!.atMs) due.push(this.steps[this.next++]!);
    return due;
  }

  reset(): void {
    this.steps = [];
    this.next = 0;
    this.kind = null;
  }
}
