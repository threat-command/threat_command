// The phase 0 demo controller of `fixture:skirmish`: a scripted computer player that exercises every part of the controller contract the kernel
// provides, so the P0 scenarios and tests run the full path (step 0, `issue`, source tagging, the log, the controller hash, command-replay
// equivalence) before WP-A's real player AI exists. It is test scaffolding, not a stand-in for the skirmish AI:
//   - at tick 2 it asks for EA's skirmish money (`ai.giveMoney` 2,200);
//   - every 60 ticks from tick 60 it trains infantry in its first finished barracks, 1 or 2 at a time (a draw from `ctx.rng`),
//     but only when `queries.canMakeUnit` says the same thing the control bar would, so the roster filter applies to it too;
//   - it emits `aiCounter` / `aiTeamQueued` events for what it did.
// WP-A's controller answers factions that have a `skirmishAi` plan; the demo answers the rest (`fx.FactionTest`), so scenarios built on it keep their hashes.

import type { Controller, ControllerFactory, ObjectView, PlayerIndex } from '../../src';
import { withState } from '../../src/persist/registry';

const BARRACKS = new Set(['fx.Barracks', 'fx.ChinaBarracks']);
const INFANTRY: Readonly<Record<string, string>> = { 'fx.Barracks': 'fx.Ranger', 'fx.ChinaBarracks': 'fx.RedGuard' };

export function demoController(player: PlayerIndex): Controller {
  const st = {
    gifted: false,
    queued: 0,
  };
  return withState({
    player,
    update(ctx) {
      const w = ctx.world;
      if (ctx.tick === 2 && !st.gifted) {
        st.gifted = true;
        ctx.issue({ type: 'ai.giveMoney', player, amount: 2200 });
        ctx.emit({ type: 'aiCounter', player, name: '_GIFT', value: 2200 });
        return;
      }
      if (ctx.tick < 60 || ctx.tick % 60 !== 0) return;
      const barracks: ObjectView | undefined = w.objects().find((o) => o.owner === player && BARRACKS.has(o.template.id) && o.constructionPercent === -1);
      if (barracks === undefined) return;
      const template = w.content.template(INFANTRY[barracks.template.id] as string);
      if (template === undefined || w.queries.canMakeUnit(barracks, template) !== null) return;
      const count = ctx.rng.int(1, 2);
      if (!w.queries.canAfford(player, count * w.queries.calcCostToBuild(player, template))) return; // the verdict above prices one unit; the command charges `count`
      ctx.issue({ type: 'train', player, objects: [barracks.id], template: template.id, count });
      st.queued++;
      ctx.emit({ type: 'aiTeamQueued', player, team: 'demo infantry', instance: st.queued });
      ctx.emit({ type: 'aiCounter', player, name: '_QUEUED', value: st.queued });
    },
    writeHash(h) {
      h.bool(st.gifted);
      h.u32(st.queued);
    },
  }, st);
}

/** The demo controller for every computer player; chain it after the real factory so a real one wins where it answers. */
export const demoControllers: ControllerFactory = (player) => demoController(player);
