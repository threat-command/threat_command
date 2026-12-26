// Campaign act 4, E1 (docs/plans/campaign-act4.md section 3): the `brownout` condition. A player is browned out while its `brownOut` flag is set; a timed one (`forSeconds`)
// is A2's hold, kept by the director. Read through what the page sees: the player's flag, the says, the shown timer.
import { describe, expect, it } from 'vitest';
import type { MissionDoc } from '@threat-command/packs/sim';
import { missionDoc, missionWorld } from './missionWorld';
import type { MissionWorld } from './missionWorld';

type Trigger = MissionDoc['triggers'][number];
const POWER = 'u2050.Power_Blackout';
const says = (g: MissionWorld): string[] => g.ofType('missionSay').map((e) => e.line);
const timerIds = (g: MissionWorld): string[] => (g.world.mission?.()?.timers ?? []).map((t) => t.id);
const doc = (triggers: Trigger[]): MissionDoc => missionDoc({ timers: [{ id: 'grid', shown: true }], triggers });
/** A powerCut on `player` at `at` seconds, for `secs` seconds. */
const cut = (id: string, player: number, at: number, secs: number): Trigger => ({ id, when: [{ type: 'time', atLeast: at }], do: [{ type: 'powerCut', player, seconds: secs }] });
/** Says `id` when `player` has been browned out for `secs` seconds (the shown timer `grid` runs meanwhile). */
const held = (id: string, player: number, secs: number, before: MissionDoc['triggers'][number]['when'] = []): Trigger => ({
  id, when: [...before, { type: 'brownout', player, forSeconds: secs, timer: 'grid' }], do: [{ type: 'say', line: id }],
});

/** Runs `n` ticks one at a time. Per tick: whether the player's flag is set as the tick starts (what the director reads), and whether a line was said during it. */
function trace(g: MissionWorld, player: number, n: number): { dark: boolean; said: boolean }[] {
  const out: { dark: boolean; said: boolean }[] = [];
  for (let i = 0; i < n; i++) {
    const dark = g.world.players[player]!.brownOut;
    const before = says(g).length;
    g.run(1);
    out.push({ dark, said: says(g).length > before });
  }
  return out;
}

describe('a brownout condition', () => {
  it('is true from the tick the power is cut, and a trigger on it fires on that same tick', () => {
    const g = missionWorld(doc([cut('cut', 2, 1, 3), { id: 'dark', when: [{ type: 'brownout', player: 2 }], do: [{ type: 'say', line: 'dark' }] }]));
    const t = trace(g, 2, 120);
    const dark = t.findIndex((x) => x.dark);
    expect(dark).toBeGreaterThan(0); // the cut really browned the player out
    expect(t.findIndex((x) => x.said)).toBe(dark);
    expect(says(g)).toEqual(['dark']);
  });

  it('is true from the launch tick of a Blackout on the player, and a trigger on it fires that tick', () => {
    const g = missionWorld(doc([{ id: 'dark', when: [{ type: 'brownout', player: 2 }], do: [{ type: 'say', line: 'dark' }] }]));
    const bo = g.make('u2050.Blackout', 1, 300, 300);
    g.run(4600); // the Blackout is ready after 4500 ticks
    expect(says(g)).toEqual([]);
    g.world.enqueue({ type: 'specialPower', player: 1, objects: [bo.id], power: POWER });
    const t = trace(g, 2, 3);
    expect(g.ofType('blackoutStarted')).toHaveLength(1); // the Blackout landed on the enemy
    const dark = t.findIndex((x) => x.dark);
    expect(dark).toBeGreaterThanOrEqual(0);
    expect(t.findIndex((x) => x.said)).toBe(dark);
  });

  it('fires a held brownout on the tick its hold reaches its seconds: 60 s after the first dark tick, and the shown timer runs meanwhile', () => {
    const g = missionWorld(doc([cut('cut', 1, 0, 70), held('held', 1, 60)]));
    const t = trace(g, 1, 2000);
    const dark = t.findIndex((x) => x.dark);
    expect(dark).toBeGreaterThanOrEqual(0);
    expect(t.findIndex((x) => x.said) - dark).toBe(60 * 30);
    expect(says(g)).toEqual(['held']);
  });

  it('resets when supply returns before its seconds: a hold that breaks does not count, and the next outage starts it again', () => {
    const g = missionWorld(doc([cut('c1', 1, 0, 1), cut('c2', 1, 3, 3), held('held', 1, 2)]));
    const t = trace(g, 1, 300);
    const second = t.findIndex((x, i) => i >= 60 && x.dark); // the second outage: the first one ended at 1 s, and the hold must not have kept its start
    expect(second).toBeGreaterThanOrEqual(60);
    expect(t.findIndex((x) => x.said)).toBe(second + 60);
    expect(says(g)).toEqual(['held']);
  });

  it('keeps its hold and its shown timer while a condition listed before it is false', () => {
    const g = missionWorld(doc([cut('c1', 1, 0, 1), cut('c2', 1, 3, 3), held('held', 1, 2, [{ type: 'flag', name: 'never' }])]));
    g.run(15);
    expect(timerIds(g)).toEqual(['grid']); // the first outage: the hold has begun and shows its timer
    g.run(30);
    expect(timerIds(g)).toEqual([]); // the supply came back at 1 s: the break cleared the timer
    g.run(55);
    expect(timerIds(g)).toEqual(['grid']); // the second outage begins at 3 s and starts the hold again
    g.run(60);
    expect(says(g)).toEqual([]); // the flag never holds, so nothing fires
  });
});
