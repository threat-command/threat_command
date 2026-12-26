// Owner: WP-A (A2) (Milestone 6b). `leafletDrop`: EA `LeafletDropBehavior.cpp` (the USA Leaflet Drop: the container is a falling "bomb"). When it dies (it lands, `HeightDie`), or on an
// update at or past its start tick, every enemy infantry and vehicle within `AffectRadius` (3-D bounding spheres) is disabled with the `emp` type for `DisabledDuration`. Docs:
// docs/components/leaflet-drop.md.
//
// The module sleeps until `Delay` has passed and then, as EA's does, `UPDATE_SLEEP_FOREVER` before that: nothing wakes it, so the effect in practice is the one at death (EA's
// own shape; the update branch is kept for an object that is woken by something else, such as a disable edge). The particle effect is presentation.

import type { Component, ComponentFactory, SimObject } from '../../contracts';
import { SLEEP_FOREVER } from '../../contracts';
import { moduleKey } from '../../combat/slots';
import { withState } from '../../persist/registry';

interface LeafletRuntime { disabledDurationTicks: number; delayTicks: number; affectRadius: number }

export const leafletDropFactory: ComponentFactory = {
  type: 'leafletDrop',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as LeafletRuntime;
    const world = ctx.world;
    // the tick the drop goes off is set when the object is made: state, so a load keeps it (save/load stage 2)
    const st = { startTick: ctx.tick + cfg.delayTicks };

    const doDisableAttack = (): void => {
      if (!(cfg.affectRadius > 0)) return;
      for (const v of world.services.partition.inRange(obj.pos, cfg.affectRadius, 'boundingSphere3d')) {
        if (v === obj) continue;
        const kinds = (v as SimObject).template.kinds;
        if (!(kinds.includes('infantry') || kinds.includes('vehicle'))) continue; // "both commuters and pedestrians"
        if (world.relationship(obj.owner, v.owner) !== 'enemies') continue; // only enemies
        world.powers.setDisabledUntil(v, 'emp', world.tick + cfg.disabledDurationTicks);
      }
    };

    return withState({
      type: 'leafletDrop',
      key: moduleKey(obj, ctx, 'leafletDrop'),
      update(u) {
        if (u.tick < st.startTick) return SLEEP_FOREVER;
        doDisableAttack();
        return 1;
      },
      onDie() {
        doDisableAttack();
      },
      writeHash() {},
    }, st);
  },
};

export const leafletDropFactories: readonly ComponentFactory[] = [leafletDropFactory];
