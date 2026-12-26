import { expect, it, vi } from 'vitest';
import { ObjectivePass } from '../../sim/src/aiplayer/doctrine/objectives';
import type { PassContext } from '../../sim/src/aiplayer/doctrine/passes';
import { playOne } from '../cli/balance/factionUse';
import type { Row } from '../cli/balance/factionUse';

// 2026-12-18, Fray v Argent (the alt row of aiPowers.test.ts), sim seed 6, Fray as player 1. At tick 16184 six Partisans were sent to take the Drone Tower #15 (a gun that blasts, so the crew must press
// together). Five stood at their gathering points; the sixth, #1149, never left the War Factory yard: an idle own Razor (#1036) held it, and the Razor, asked to step aside, was sent to the cell it
// already stood on. The mission waited on #1149 until its deadline, so the five stood idle for over a minute (the aiPowers invariant: no reserved unit idle for a minute). A crew that cannot lose a
// member now ends when one of them makes no headway for 5 s, and the five are released.
// B8 and C6 moved the Argent AI's match off the seed-6 incident (hacking-roster merge, 2026-12-19). Measured on the merged tree with the step-aside line of path/queue.ts temporarily removed, Fray as player 1, seeds 2, 4, 6, 8, 10, 12, 14 and 16: only seed 12 ends a crew as stalled (the old wedge), and with the fix in place seed 12 ends none; so seed 12 still witnesses the fix.
// 2026-12-19: the Razor's step-aside goal was its own anchored cell (path/queue.ts moveAwayGoal, even-width body); it now steps to another cell, so #1149 gets out and no crew stalls on this seed.
// 2026-12-21, seed 12 -> 28: seed 12 had stopped guarding the step-aside line (on main 281814e87 no crew stalled there with the line removed either). Letting a unit a hair over a cliff or water cell
// find a route (queue.ts searchFrom, the Jacks on the Marrowdyke plank) freed one Nomad there, and in the match that followed two crews stalled in a crowd at building 14, far from the yard, as
// crews on main do on seed 4. Over the even seeds 2 to 32 (24 and 30 stall on main too), 28 ends none with the line and one without it. The direct test of the line is pathfinder.test.ts, "never sends the ally to the cell it
// is already anchored to"; this one only shows that a whole match goes wrong without it.
interface Observed {
  end(ctx: PassContext, mission: unknown, shun: number, reason?: string): void;
}

const ALT: Row = {
  id: 'alt', why: 'the alt row of aiPowers.test.ts', minutes: 20, matches: [],
  cards: { Argent: ['Card_Standard_R2_Blind', 'Card_Standard_R3_Recall'], Kiln: ['SmokeLine', 'Conscription'], Fray: ['GhostArmy'], NullDirective: ['StalkerFirmware'] },
};

it('with allies stepping off their own cell, no blast crew stalls (Fray v Argent seed 28)', async () => {
  const prototype = ObjectivePass.prototype as unknown as Observed;
  const end = prototype.end;
  const reasons: { player: number; reason: string | undefined }[] = [];
  const spy = vi.spyOn(prototype, 'end').mockImplementation(function (this: Observed, ctx, mission, shun, reason) {
    reasons.push({ player: ctx.ai.player, reason });
    return end.call(this, ctx, mission, shun, reason);
  });
  try {
    const m = await playOne('Argent', ALT, { opponent: 'Fray', seed: 28 }, {}, []);
    const fray = m.sides.find((s) => s.faction === 'Fray')!;
    expect(fray.player).toBe(1);
    expect(reasons.filter((r) => r.player === 1 && r.reason === 'stalled').length, 'no crew waits on a wedged Partisan').toBe(0);
    expect(fray.stranded).toEqual([]);
  } finally {
    spy.mockRestore();
  }
}, 600000);
