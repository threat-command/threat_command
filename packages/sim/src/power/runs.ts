// Owner: 2050 looks (docs/client/power-looks.md "What the client is told"). The timed powers that run now, read off the state, for the snapshot's `PlayerBlock.runs`. A client that
// was not told of a launch (a load, a late join) starts the look from these rows. Read only: nothing here writes state, so the world hash does not change.
//
// Who is sent a row follows what the events already tell a viewer: every timed power's launch is `specialPowerFired`, which is public (ui/events.ts), so its row goes to everyone;
// Lean Draw is drawn for its owner and allies only (`powerShown` in packages/client/src/fx/powerLook.ts), so it is sent to them only. A Final Notice is sent only while the viewer
// sees the object it is on: its row ends when the object dies, and that must not be told of an object out of sight. A Blackout is public (`blackoutStarted`); a hack is sent
// to its victim and its hacker only (`hackIncoming`, `hackEnded`). Both are read off the hack ledger (combat/hackLedger.ts), which keeps their launch tick.

import type { PlayerIndex, PowerRunView, World } from '../contracts';
import { noticeEnds } from '../combat/finalNotice';
import { BLACKOUT_CATEGORY, hacksOf } from '../combat/hackLedger';

/** The running powers of every player, each in a fixed order. A player with none has no entry. */
export function runsByPlayer(world: World): Map<PlayerIndex, PowerRunView[]> {
  const t = world.tick;
  const out = new Map<PlayerIndex, PowerRunView[]>();
  const add = (player: PlayerIndex, run: PowerRunView): void => {
    const list = out.get(player) ?? [];
    list.push(run);
    out.set(player, list);
  };
  for (const p of world.players) {
    const timer = (kind: PowerRunView['kind'], until: number | undefined, off?: number): void => {
      const u = until ?? 0;
      const o = off ?? u;
      if (u > 0 && o > t) add(p.index, { kind, until: u, off: o, target: 0 });
    };
    timer('unbroken', p.unbrokenUntil);
    timer('network', p.totalNetworkUntil);
    timer('standFast', p.standFastUntil);
    timer('mobilise', p.mobiliseUntil);
    timer('surge', p.printSurgeUntil);
    timer('foreclosure', p.foreclosureUntil);
    if (p.powerCards !== undefined) {
      timer('lean', p.powerCards.leanUntil);
      timer('overclock', p.powerCards.overclockUntil, p.powerCards.offlineUntil);
    }
  }
  for (const o of world.objects()) {
    const end = noticeEnds(o);
    if (end > t) add(o.owner, { kind: 'notice', until: end, off: end, target: o.id });
  }
  // a record from a save made before the launch was kept has no `from` (or no power for a hack): no row, as before
  for (const r of hacksOf(world)?.records() ?? []) {
    if (r.until <= t || r.from === undefined) continue;
    if (r.category === BLACKOUT_CATEGORY) add(r.by, { kind: 'blackout', until: r.until, off: r.until, target: 0, from: r.from, victim: r.target });
    else if (r.power !== undefined) add(r.by, { kind: 'hack', until: r.until, off: r.until, target: 0, from: r.from, victim: r.target, category: r.category, power: r.power });
  }
  return out;
}

/** Whether `viewer` is sent a running power of `by`: a Lean Draw is its owner's and allies' only, a Final Notice only while the viewer sees its object, a hack only its two players; every other one is public. */
export function runShownTo(world: World, viewer: PlayerIndex, by: PlayerIndex, run: PowerRunView): boolean {
  if (run.kind === 'notice') {
    const obj = world.get(run.target);
    const sight = obj === undefined ? 'hidden' : world.vision.sightOf(viewer, obj);
    return sight === 'visible' || sight === 'obscured';
  }
  if (run.kind === 'hack') return viewer === by || viewer === run.victim;
  return run.kind !== 'lean' || viewer === by || world.relationship(viewer, by) === 'allies';
}
