// `ai.chinook`: the supply truck AI plus the Chinook's flight status (EA `ChinookAIUpdate`, ChinookAIUpdate.cpp), docs/components/chinook.md.
//
// Supplying needs nothing special: the Chinook flies its dock legs (the dock behaviour issues direct moves for aircraft) and is
// available for supplying only while nothing is inside it. What this adds on top of the truck:
//  - the flight status flying / landing / landed / takingOff (`CHINOOK_FLYING` ...). An order that arrives while it is landing or
//    taking off is stored and replayed when the unit is idle again; an order that needs the air (move, attack, dock ...) while
//    landed stores itself and takes off first. Idle and the exit-path follow pass straight through, as in EA.
//  - the taxi locomotor set on the ground (`chooseLocomotorSet`). Landing switches to it and descends; taking off switches back.
//  - the supply-lines boost: `upgradedSupplyBoost` money per delivery while the player owns the config's upgrade.
// Contain (WP-C) lands the unit before an evacuation: `landChinook` / `takeOffChinook` below. Not ported: healing at an airfield,
// combat drop and rappelling (M6).

import type { AiBehaviour, AiBehaviourFactory, AiSlot, Component, ComponentFactory, Ctx, DeathInfo, HashWriter, SimObject, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { CONTINUE, FAILURE, SUCCESS } from '../ai/machine';
import type { LocomotionImpl } from '../move/locomotion';
import { groundHeight } from '../construction/queries';
import { buildSupplyAi } from './truck';
import { attachChinookDrop } from '../ai/chinookDrop';
import { persistClasses, recipe, withState } from '../persist/registry';

export type FlightStatus = 'flying' | 'landing' | 'landed' | 'takingOff';

/** Ticks after which a landing or take-off counts as done even if the height did not settle (a locomotor set without a taxi mode). */
export const FLIGHT_TIMEOUT_TICKS = 120;
/** Height above the ground at which the unit counts as landed. */
const LANDED_HEIGHT = 1;
/** Fraction of the cruising height at which a take-off counts as done. */
const AIRBORNE_FRACTION = 0.9;

/** The slot orders a Chinook holds back while it lands or takes off. */
type DeferredOrder = 'moveTo' | 'attackMove' | 'attackObject' | 'attackPosition' | 'guardPosition' | 'guardObject' | 'stop' | 'dock' | 'enter';

class Flight {
  status: FlightStatus = 'flying';
  private since = 0;
  /** An order stored while landing or taking off, or while it had to take off first: the slot method and its arguments (data, so a checkpoint keeps it). */
  private pending: { method: DeferredOrder; args: unknown[] } | null = null;

  constructor(private readonly obj: SimObject, private readonly world: World, private readonly raw: AiSlot, private readonly wake: () => void) {}

  get hasPending(): boolean {
    return this.pending !== null;
  }

  private loco(): LocomotionImpl | undefined {
    return this.obj.slots.locomotion as LocomotionImpl | undefined;
  }

  private height(): number {
    return this.obj.pos.z - groundHeight(this.world, this.obj.pos.x, this.obj.pos.y);
  }

  land(): void {
    if (this.status === 'landed' || this.status === 'landing') return;
    this.status = 'landing';
    this.since = this.world.tick;
    this.wake();
    const loco = this.loco();
    if (loco !== undefined) {
      loco.clearGoal();
      loco.useSet('taxiing');
      loco.setGoal({ pos: { x: this.obj.pos.x, y: this.obj.pos.y }, mode: 'direct', arriveWithin: 1 });
    }
  }

  takeOff(): void {
    if (this.status === 'flying' || this.status === 'takingOff') return;
    this.status = 'takingOff';
    this.since = this.world.tick;
    this.wake();
    const loco = this.loco();
    if (loco !== undefined) {
      loco.clearGoal();
      loco.useSet('normal');
      loco.setGoal({ pos: { x: this.obj.pos.x, y: this.obj.pos.y }, mode: 'direct', arriveWithin: 1 });
    }
  }

  /** Stores the order while landing or taking off; takes off first when landed. Returns true when it was stored instead of run. */
  defer(method: DeferredOrder, args: unknown[], needsAir: boolean): boolean {
    if (this.status === 'landing' || this.status === 'takingOff') {
      this.pending = { method, args };
      this.wake();
      return true;
    }
    if (needsAir && this.status === 'landed') {
      this.pending = { method, args };
      this.takeOff();
      return true;
    }
    this.pending = null;
    return false;
  }

  /** One tick; returns ticks until it needs to run again. */
  update(waitingToEnterOrExit: boolean): number {
    const t = this.world.tick;
    if (this.status === 'landing' && (this.height() <= LANDED_HEIGHT || t - this.since >= FLIGHT_TIMEOUT_TICKS)) {
      this.status = 'landed';
      this.loco()?.clearGoal();
    } else if (this.status === 'takingOff') {
      const cruise = this.loco()?.locomotor.def.preferredHeight ?? 0;
      if (this.height() >= cruise * AIRBORNE_FRACTION || t - this.since >= FLIGHT_TIMEOUT_TICKS) {
        this.status = 'flying';
        this.loco()?.clearGoal();
      }
    }
    if (this.status === 'landing' || this.status === 'takingOff') return 1;
    // idle with nothing in the way: replay a stored order, land for passengers, or take off once they are gone
    if (this.raw.isIdle()) {
      if (this.pending !== null) {
        const { method, args } = this.pending;
        this.pending = null;
        (this.raw[method] as (...a: unknown[]) => void)(...args);
        return 1;
      }
      if (waitingToEnterOrExit && this.status !== 'landed') this.land();
      else if (!waitingToEnterOrExit && this.status === 'landed') this.takeOff();
    }
    return this.status === 'landed' && this.pending === null ? SLEEP_FOREVER : 1;
  }

  writeHash(h: HashWriter): void {
    h.str(this.status);
    h.u32(this.since);
    h.bool(this.pending !== null);
  }
}

// persist: shell - filled by the factory, so a load's rebuilt object registers its own flight
const flights = new WeakMap<SimObject, Flight>();

/** The flight status of a Chinook, or undefined for any other object. */
export function chinookFlight(obj: SimObject): FlightStatus | undefined {
  return flights.get(obj)?.status;
}
/** Contain (WP-C) lands the unit before passengers leave. */
export function landChinook(obj: SimObject): void {
  flights.get(obj)?.land();
}
export function takeOffChinook(obj: SimObject): void {
  flights.get(obj)?.takeOff();
}

/**
 * The `land` behaviour a container asks for before its riders leave (`OpenContainSlot.isFreeToExit`, EA `ChinookAIUpdate::getAiFreeToExit`).
 * It starts the landing and holds the unit down while anybody still waits to enter or leave (`hasObjectsWaiting`); when nobody does it
 * finishes, and the Chinook update (idle and landed with nobody waiting) takes off by itself.
 */
export const landBehaviourFactory: AiBehaviourFactory = recipe('supply.land', (obj: SimObject): AiBehaviour => ({
  name: 'land',
  onEnter() {
    landChinook(obj);
    return CONTINUE;
  },
  update() {
    if (obj.slots.contain?.hasObjectsWaiting() !== true) return SUCCESS;
    const status = chinookFlight(obj);
    if (status === undefined) return FAILURE; // not a Chinook: nothing to land
    if (status === 'flying' || status === 'takingOff') landChinook(obj); // the landing was undone: start it again
    return CONTINUE;
  },
  onExit() {},
  writeHash() {},
}));

export const aiChinookFactory: ComponentFactory = {
  type: 'ai.chinook',
  phase: 'normal',
  status: 'partial',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx): Component {
    const world = ctx.world;
    // The container (WP-C) decides whether the unit is free to supply; with no container component it is empty.
    const available = (): boolean => {
      const c = obj.slots.contain;
      return c === undefined || (c.used() === 0 && !c.hasObjectsWaiting() && !c.isOverlordStyle());
    };
    const st = {
      flight: null as Flight | null,
      built: null as ReturnType<typeof buildSupplyAi> | null,
      drop: null as ReturnType<typeof attachChinookDrop>,
    };
    // Milestone 6b (WP-C): a Chinook whose config has `numRopes` can rappel its riders (`combatDrop`, ai/chinookDrop.ts)
    st.drop = attachChinookDrop(obj, world, config, () => st.built !== null && world.wake(obj, st.built.component));
    const drop = st.drop; // persist: the same object as st.drop (published through the component's $state)
    st.built = buildSupplyAi('ai.chinook', obj, config, world, {
      heli: true, // a helicopter hovers at its place while it has nothing to do
      available,
      // persist: derived - the machine's slot, held by the Flight (published in the component's $state)
      wrap(raw): AiSlot {
        st.flight = new Flight(obj, world, raw, () => st.built !== null && world.wake(obj, st.built.component));
        flights.set(obj, st.flight);
        const f = st.flight;
        const air = <K extends DeferredOrder>(method: K, needsAir = true) => (...a: unknown[]): void => {
          if (!f.defer(method, a, needsAir)) (raw[method] as (...x: unknown[]) => void)(...a);
        };
        return {
          ...raw,
          moveTo: air('moveTo'),
          attackMove: air('attackMove'),
          attackObject: air('attackObject'),
          attackPosition: air('attackPosition'),
          guardPosition: air('guardPosition'),
          guardObject: air('guardObject'),
          // idle passes through unless the unit is busy landing or taking off
          stop: air('stop', false),
          dock: air('dock'),
          enter: air('enter'),
          isIdle: () => !f.hasPending && raw.isIdle(),
        };
      },
      extraUpdate: () => {
        const f = st.flight?.update(obj.slots.contain?.hasObjectsWaiting() ?? false) ?? SLEEP_FOREVER;
        const d = drop === null ? 0 : drop.update();
        return d > 0 ? Math.min(f, d) : f;
      },
      extraHash: (h) => {
        st.flight?.writeHash(h);
        drop?.writeHash(h);
      },
    });
    if (drop === null) return withState(st.built.component, st);
    // a dying combat-drop helicopter lets its riders go (EA `ChinookCombatDropState::onExit` after `isEffectivelyDead`)
    const base = st.built.component;
    return withState({ ...base, onDie: (c: Ctx, info: DeathInfo) => { base.onDie?.(c, info); drop.onDie(); } }, st);
  },
};

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Flight);
