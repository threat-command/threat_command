// The announcer's pacing: a port of the behaviour of EA's `Eva` (GameClient/Eva.cpp: `playMessage` :456, `processPlayingMessages` :474, `isTimeForCheck` :405) with the values of the
// stock `Eva.ini` (`Priority`, `TimeBetweenChecksMS`, `ExpirationTimeMS`). The rules:
//   - a message that is already waiting or still cooling down is refused (`isTimeForCheck`): "base under attack" cannot be asked for again for 30 s after it was said,
//   - a waiting message that was not said within its expiration is dropped unplayed,
//   - one line at a time: nothing starts while the announcer is speaking, and then the waiting message of the highest priority goes first.
// Time is milliseconds from the caller's clock (the original counts logic frames). Pure.
import type { AudioCue } from './cues';

export interface EvaRule {
  priority: number;
  /** `TimeBetweenChecksMS`: after it was said, how long before it may be asked for again. */
  gapMs: number;
  /** `ExpirationTimeMS`: how long a request waits for the announcer to be free; -1 waits for ever. */
  expireMs: number;
}

/**
 * The announcer lines by cue name. Values of the stock Eva.ini where it has the line (`BaseUnderAttack` 7 / 30 s / 5 s, `LowPower` 2 / 120 s / 5 s, `InsufficientFunds` 3 / 0 / 5 s,
 * `UpgradeComplete` 3 / 0.5 s / 0.5 s, `UnitLost` 1 / 15 s / 5 s). The lines the stock file has no event for take the nearest row: the radar's "unit under attack" the `UnitLost`
 * pacing, a finished building the `InsufficientFunds` one; victory and defeat are said once the game is decided (priority above every other, never expire).
 */
export const EVA_RULES: Readonly<Record<string, EvaRule>> = {
  'eva.baseUnderAttack': { priority: 7, gapMs: 30000, expireMs: 5000 },
  'eva.unitUnderAttack': { priority: 1, gapMs: 15000, expireMs: 5000 },
  'eva.lowPower': { priority: 2, gapMs: 120000, expireMs: 5000 },
  'eva.insufficientFunds': { priority: 3, gapMs: 0, expireMs: 5000 },
  'eva.upgradeComplete': { priority: 3, gapMs: 500, expireMs: 500 },
  'eva.buildingComplete': { priority: 3, gapMs: 0, expireMs: 5000 },
  // hacking (2050 game, 2026-10-27, not in the stock Eva.ini). A hack on you outranks "base under attack" (7): it goes first when both wait for the announcer, and no
  // unrelated line's recent gap suppresses it (gaps are per line name). Another hack line within 3 s of the last one is refused (the sting still plays); it waits up to 8 s
  // for a line in progress to finish, longer than the stock 5 s, so a warning is not lost to a long sentence.
  'eva.hackIncoming': { priority: 8, gapMs: 3000, expireMs: 8000 },
  'eva.hackLaunched': { priority: 2, gapMs: 2000, expireMs: 5000 },
  'eva.systemsRestored': { priority: 4, gapMs: 0, expireMs: 8000 },
  // the Null Directive's Blackout (2026-11-02, not in the stock Eva.ini): a Blackout on you is as urgent as a hack on you (8, ahead of "base under attack"); the restore waits up to 8 s for a
  // line in progress, since the cut is only 5 s long and the line is the one that says it is over
  'eva.blackoutIncoming': { priority: 8, gapMs: 3000, expireMs: 8000 },
  'eva.blackoutLaunched': { priority: 2, gapMs: 2000, expireMs: 5000 },
  'eva.blackoutRestored': { priority: 4, gapMs: 0, expireMs: 8000 },
  // Null Directive brown-out tiers (2026-11-02, not in the stock Eva.ini): a 10 s gap per line so a grid hovering at a tier boundary does not chatter
  'eva.brownoutTier2': { priority: 5, gapMs: 10000, expireMs: 5000 },
  'eva.brownoutTier3': { priority: 6, gapMs: 10000, expireMs: 5000 },
  'eva.brownoutRecovered': { priority: 4, gapMs: 10000, expireMs: 5000 },
  'eva.victory': { priority: 9, gapMs: 0, expireMs: -1 },
  'eva.defeat': { priority: 9, gapMs: 0, expireMs: -1 },
};

/** True for a cue the announcer queue paces (a unit's own "ready" voice is not the announcer). */
export const isEvaMessage = (name: string): boolean => EVA_RULES[name] !== undefined;

interface Check { name: string; rule: EvaRule; cue: AudioCue; triggeredAt: number; nextCheckAt: number; played: boolean }

export class EvaQueue {
  private checks: Check[] = [];
  /** Lines that waited past their expiration and were never said. */
  expired = 0;

  /** Asks for a line. False when the same line is waiting or cooling down (`isTimeForCheck`). */
  request(cue: AudioCue, nowMs: number): boolean {
    this.sweep(nowMs);
    if (this.checks.some((c) => c.name === cue.name)) return false;
    const rule = EVA_RULES[cue.name] ?? { priority: 1, gapMs: 0, expireMs: 5000 };
    this.checks.push({ name: cue.name, rule, cue, triggeredAt: nowMs, nextCheckAt: nowMs + rule.gapMs, played: false });
    return true;
  }

  /** The line to say now, if the announcer is free and one is waiting: the highest priority, the earliest asked of equals. It is marked said and starts its gap. */
  next(nowMs: number, speaking: boolean): AudioCue | null {
    this.sweep(nowMs);
    if (speaking) return null;
    let best: Check | undefined;
    for (const c of this.checks) if (!c.played && (best === undefined || c.rule.priority > best.rule.priority)) best = c;
    if (best === undefined) return null;
    best.played = true;
    best.nextCheckAt = nowMs + best.rule.gapMs;
    return best.cue;
  }

  /** The names waiting or cooling, for QA. */
  state(nowMs: number): { name: string; played: boolean; readyInMs: number }[] {
    this.sweep(nowMs);
    return this.checks.map((c) => ({ name: c.name, played: c.played, readyInMs: Math.max(0, c.nextCheckAt - nowMs) }));
  }

  /** Said lines whose gap is over, and waiting lines that expired, leave the list. */
  private sweep(nowMs: number): void {
    this.checks = this.checks.filter((c) => {
      if (c.played && c.nextCheckAt <= nowMs) return false;
      if (!c.played && c.rule.expireMs >= 0 && c.triggeredAt + c.rule.expireMs <= nowMs) { this.expired++; return false; }
      return true;
    });
  }
}
