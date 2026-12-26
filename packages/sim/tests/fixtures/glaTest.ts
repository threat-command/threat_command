// The stand-in test modules of `fixture:gla` (GLA milestone phase 0). Each stands in for a work package's real module so the phase 0 seams can be exercised end to end:
//   fxg.sneak        a `power.spawn` with `createAtLocation`: registers a power with the kernel; `initiate({ pos, yaw })` creates `startObject` there (specialPowerConstruct, WP-A)
//   fxg.tunnel       a `container.tunnel`: joins the player's tunnel network when built, adds and removes passengers through the tracker, heals the network (WP-B)
//   fxg.infiltrate   an infiltrate module: `attachInfiltrate` with a kind and an effect (`hijack`, `carBomb`, `power` sabotage) (WP-C)
//   fxg.disguise     a disguise: `slots.disguise` shows `asTemplate` of `asPlayer` after `afterTicks` (WP-C)
//   fxg.rider        a rider-change container: creates `rider` inside itself when it is built, `slots.rider` names it (WP-B)
// Config shapes are by hand (these types are not gen.rules/5 types). Everything that changes is hashed.

import type { Component, ComponentFactory, ContainSlot, EnterCollideKind, HashWriter, SimObject, World } from '../../src';
import { attachInfiltrate } from '../../src';
import { enteringTarget } from '../../src/contain/enter';
import { withState } from '../../src/persist/registry';

interface SneakConfig { power: string; startObject: string }

export const fxgSneakFactory: ComponentFactory = {
  type: 'fxg.sneak',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as SneakConfig;
    return {
      type: 'fxg.sneak',
      key: 'fxg.sneak',
      onCreate() {
        ctx.world.powers.register(obj, cfg.power, {
          initiate(target) {
            if (target.pos === undefined) return false;
            const start = ctx.world.create(cfg.startObject, obj.owner, { x: target.pos.x, y: target.pos.y, z: 0 }, target.yaw ?? 0);
            ctx.world.buildComplete(start);
            return true;
          },
        });
      },
      onBuildComplete() {
        ctx.world.powers.onSpecialPowerCreation(obj);
      },
      writeHash() {},
    };
  },
};

interface TunnelConfig { healFrames: number }

export const fxgTunnelFactory: ComponentFactory = {
  type: 'fxg.tunnel',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as TunnelConfig;
    const tracker = (): World['players'][number]['tunnels'] => (ctx.world.players[obj.owner] as World['players'][number]).tunnels;
    const slot: ContainSlot = {
      capacity: () => tracker().capacity(),
      used: () => tracker().used(),
      passengers: () => tracker().contained(),
      canContain: (o) => tracker().isValidContainerFor(o, true),
      add(o: SimObject): boolean {
        if (!tracker().isValidContainerFor(o, true) || !tracker().add(o, ctx.world.tick)) return false;
        o.containedBy = obj.id;
        ctx.world.emit({ type: 'contained', container: obj.id, passenger: o.id });
        return true;
      },
      remove(o: SimObject, exitPos): void {
        tracker().remove(o.id);
        o.containedBy = null;
        o.pos.x = exitPos?.x ?? obj.pos.x + 30;
        o.pos.y = exitPos?.y ?? obj.pos.y;
        ctx.world.emit({ type: 'released', container: obj.id, passenger: o.id });
      },
      evacuate(): void {
        for (const id of [...tracker().contained()]) {
          const o = ctx.world.get(id);
          if (o !== undefined) slot.remove(o);
        }
      },
      isOverlordStyle: () => false,
      hasObjectsWaiting: () => false,
      passengersAllowedToFire: () => false,
    };
    obj.slots.contain = slot;
    // `OpenContainSlot.setWanting`, which the real `enter` behaviour calls
    (slot as unknown as { setWanting: () => void }).setWanting = () => {};
    return {
      type: 'fxg.tunnel',
      key: 'fxg.tunnel',
      onBuildComplete() {
        tracker().onCreated(obj);
      },
      onDie() {
        tracker().onDestroyed(obj);
      },
      // like `OpenContain::onCollide`: a unit whose `enter` order names this tunnel boards when it touches it (the pathfinder stops it at the footprint's edge)
      onCollide(_ctx, other) {
        if (enteringTarget(other) === obj.id) slot.add(other);
      },
      update(): number {
        // once per tracker per tick would be the real module's rate; the stand-in heals from the lowest-id tunnel only
        if (tracker().tunnelIds()[0] === obj.id) tracker().heal(cfg.healFrames);
        return 1;
      },
      writeHash() {},
    };
  },
};

interface InfiltrateConfig { kind: EnterCollideKind; effect: 'hijack' | 'carBomb' | 'power' }

export const fxgInfiltrateFactory: ComponentFactory = {
  type: 'fxg.infiltrate',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as InfiltrateConfig;
    return {
      type: 'fxg.infiltrate',
      key: 'fxg.infiltrate',
      onCreate() {
        attachInfiltrate(obj, {
          kind: cfg.kind,
          validate(target) {
            // a hijack takes a vehicle, a car bomb a vehicle, the power sabotage a `powered`-less structure of the enemy (the plant); the relation was checked by the seam
            if (cfg.effect === 'power') return target.template.kinds.includes('structure') ? null : 'invalidTarget';
            return target.template.kinds.includes('vehicle') ? null : 'invalidTarget';
          },
          execute(target) {
            const w = ctx.world;
            if (cfg.effect === 'hijack') {
              const from = target.owner;
              w.changeOwner(target, obj.owner, 'hijack');
              w.emit({ type: 'hijacked', vehicle: target.id, by: obj.id, from, to: obj.owner });
              w.destroy(obj.id); // the hijacker rides inside; the stand-in just consumes it
            } else if (cfg.effect === 'carBomb') {
              w.emit({ type: 'carBombMade', vehicle: target.id, by: obj.id });
              w.destroy(obj.id);
            } else {
              const until = w.tick + 900; // 30,000 ms
              w.services.economy.sabotagePower(target.owner, until);
              w.emit({ type: 'sabotaged', target: target.id, by: obj.id, building: 'powerPlant', until });
              w.destroy(obj.id);
            }
            return true;
          },
        });
      },
      writeHash() {},
    };
  },
};

interface DisguiseConfig { asTemplate: string; asPlayer: number; afterTicks: number }

export const fxgDisguiseFactory: ComponentFactory = {
  type: 'fxg.disguise',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as DisguiseConfig;
    const st = {
      since: -1, // the tick the object was built; -1 until then
    };
    const template = ctx.world.content.template(cfg.asTemplate);
    obj.slots.disguise = {
      disguised: () => (template !== undefined && st.since >= 0 && ctx.world.tick >= st.since + cfg.afterTicks ? { template, player: cfg.asPlayer } : null),
    };
    return withState({
      type: 'fxg.disguise',
      key: 'fxg.disguise',
      onBuildComplete() {
        st.since = ctx.world.tick;
      },
      writeHash(h: HashWriter) {
        h.f64(st.since);
      },
    }, st);
  },
};

interface RiderConfig { rider: string }

export const fxgRiderFactory: ComponentFactory = {
  type: 'fxg.rider',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as RiderConfig;
    const mem = {
      rider: null as number | null,
    };
    obj.slots.rider = { rider: () => mem.rider };
    return withState({
      type: 'fxg.rider',
      key: 'fxg.rider',
      onBuildComplete() {
        const r = ctx.world.create(cfg.rider, obj.owner, { x: obj.pos.x, y: obj.pos.y, z: 0 }, 0);
        ctx.world.buildComplete(r);
        r.containedBy = obj.id;
        mem.rider = r.id;
        ctx.world.emit({ type: 'riderChanged', id: obj.id, rider: r.id });
      },
      writeHash(h) {
        h.u32(mem.rider ?? 0);
      },
    }, mem);
  },
};

export const glaTestFactories: readonly ComponentFactory[] = [fxgSneakFactory, fxgTunnelFactory, fxgInfiltrateFactory, fxgDisguiseFactory, fxgRiderFactory];
