// Owner: WP-B. What every B subsystem does first: attach to the look host (so the unit layer, created by the frozen `app.ts`, reaches the look context), subscribe once to the events B
// reacts to (`weaponFired`: the real muzzle-flash sub-object and the barrel's recoil), and run the once-per-frame work that belongs to none of the five subsystems (the tree sway).
import type { LookBus } from '@threat-command/client/look/bus';
import type { LookFrame } from '@threat-command/client/look/contracts';
import type { LookSceneContext } from '@threat-command/client/look/worldLook';
import { roadWorld } from '@threat-command/client/map/roadWorld';
import { treeSway } from '@threat-command/client/render/sway';
import { lookLink } from './lookLink';

const subscribed = new WeakSet<object>();

/** Called from every B factory. Idempotent per host. */
export function attachLookB(ctx: LookSceneContext): void {
  lookLink.attach(ctx);
  roadWorld.world = ctx.world;
  roadWorld.junctions = ctx.isOn('junctions');
  const bus = (ctx as unknown as { bus?: LookBus }).bus;
  if (bus === undefined || subscribed.has(bus)) return;
  subscribed.add(bus);
  bus.on('weaponFired', (e) => {
    if (!ctx.isOn('muzzle')) return;
    lookLink.units?.fired(e.source, e.slot, e.barrel);
  });
}

/** The work of a frame that no single subsystem owns; the first B subsystem to update in a frame does it (the frame object is shared by all). */
export function frameLookB(ctx: LookSceneContext, frame: LookFrame): boolean {
  if (lookLink.frame === frame) return false;
  lookLink.frame = frame;
  lookLink.attach(ctx);
  // tree sway: on at Medium and High, off on Low (`UseTreeSway`), and off with `?look=-sway`
  const on = ctx.isOn('sway') && frame.lod.useTreeSway && frame.lod.id !== 'low';
  treeSway.step(on, Math.min(5, frame.dt * 30));
  return true;
}

/** Frames since the page started, for the counters. */
export const seen = { frames: 0 };
