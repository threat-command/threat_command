// Owner: WP-C (Milestone 6b). `ai.hackInternet` (EA `HackInternetAIUpdate`, HackInternetAIUpdate.cpp:62-605): the Hacker's AI. The `hackInternet` command (or `InternetHackContain`, which
// gives it to every rider) makes the unit unpack (`UnpackTime`, varied by `PackUnpackVariationFactor`), then hack: every `CashUpdateDelay` ticks (`CashUpdateDelayFast` while inside a
// building) its player gets the veterancy level's cash amount and the hacker `XpPerCashUpdate` experience, until another order comes. That order is kept while the hacker packs up
// (`PackTime`, nothing when it is inside a building) and carried out afterwards. A hacked hacker earns nothing. Spec: docs/components/hack-internet.md.

import type { AiHackInternetConfig } from '@threat-command/packs/sim';
import type { AiSlot, Component, ComponentFactory, Ctx, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { experienceOf } from '../combat/slots';
import { disabledBit } from '@threat-command/packs/sim';
import { BUSY } from '../specialAbility/busy';
import { buildAi } from './basic';
import { persistClasses } from '../persist/registry';

export type HackRuntimeConfig = Omit<AiHackInternetConfig, 'unpackTimeMs' | 'packTimeMs' | 'cashUpdateDelayMs' | 'cashUpdateDelayFastMs'> & {
  unpackTimeTicks: number; packTimeTicks: number; cashUpdateDelayTicks: number; cashUpdateDelayFastTicks: number;
};

// EA `HackInternetStateMachine` states.
const IDLE = 0;
const UNPACKING = 1;
const HACKING = 2;
const PACKING = 3;

const HACKED_BIT = 1 << disabledBit('hacked');

class HackInternet {
  phase = IDLE;
  private frames = 0;
  /** The order that arrived while hacking or packing (EA `m_pendingCommand`), to run when the packing is done. */
  private pending: (() => void) | null = null;

  constructor(private readonly obj: SimObject, private readonly cfg: HackRuntimeConfig, private readonly world: World, private readonly raw: AiSlot) {}

  isHacking(): boolean {
    return this.phase === HACKING;
  }

  isHackingPackingOrUnpacking(): boolean {
    return this.phase !== IDLE;
  }

  /** EA `hackInternet`: the state machine goes to UNPACKING. */
  start(): void {
    this.pending = null;
    this.raw.run(BUSY, 'ai'); // the unit stands still while it works
    this.setPhase(UNPACKING);
  }

  /** EA `aiDoCommand` intercept: while hacking or packing the command waits for the pack-up. Returns true when the command was taken. */
  intercept(run: () => void): boolean {
    if (this.phase === HACKING || this.phase === PACKING) {
      this.pending = run;
      if (this.phase === HACKING) this.setPhase(PACKING);
      return true;
    }
    if (this.phase === UNPACKING) this.phase = IDLE; // a command during the unpack replaces the state
    this.pending = null;
    return false;
  }

  /** EA `getPackTime`: nothing to pack when the hacker is inside a building. */
  private packTime(): number {
    return this.obj.containedBy !== null ? 0 : this.cfg.packTimeTicks;
  }

  private cashDelay(): number {
    return this.obj.containedBy !== null ? this.cfg.cashUpdateDelayFastTicks : this.cfg.cashUpdateDelayTicks;
  }

  private varied(ticks: number): number {
    const f = this.cfg.packUnpackVariationFactor;
    return Math.trunc(ticks * this.world.rng.real(1 - f, 1 + f));
  }

  private setPhase(p: number): void {
    this.phase = p;
    if (p === UNPACKING) this.frames = this.varied(this.cfg.unpackTimeTicks);
    else if (p === HACKING) this.frames = this.cashDelay();
    else if (p === PACKING) this.frames = this.varied(this.packTime());
  }

  /** The three states' updates (:311, :398, :469). */
  step(): void {
    const { obj, world, cfg } = this;
    switch (this.phase) {
      case UNPACKING:
        if (this.frames > 0) this.frames--;
        else this.setPhase(HACKING);
        break;
      case PACKING:
        if (this.frames > 0) {
          this.frames--;
        } else {
          this.phase = IDLE;
          const next = this.pending;
          this.pending = null;
          if (next !== null) next();
          else this.raw.stop();
        }
        break;
      case HACKING: {
        if ((obj.disabled[0] ?? 0) & HACKED_BIT) break; // "Don't hack while hacked, hehe."
        if (this.frames > 0) {
          this.frames--;
          break;
        }
        const xp = experienceOf(obj);
        const level = xp?.level ?? 'regular';
        // EA: the level's amount; an entry that is missing (0) falls through to the next lower level, and 1 when all are missing
        const table: Record<string, number[]> = {
          heroic: [cfg.heroicCashAmount, cfg.eliteCashAmount, cfg.veteranCashAmount, cfg.regularCashAmount],
          elite: [cfg.eliteCashAmount, cfg.veteranCashAmount, cfg.regularCashAmount],
          veteran: [cfg.veteranCashAmount, cfg.regularCashAmount],
          regular: [cfg.regularCashAmount],
        };
        let amount = 1;
        for (const a of table[level] ?? []) {
          if (a !== 0) {
            amount = a;
            break;
          }
        }
        world.services.economy.deposit(obj.owner, amount, 'hack');
        xp?.addScaled(cfg.xpPerCashUpdate);
        this.frames = this.cashDelay();
        break;
      }
      default:
        break;
    }
  }

  writeHash(h: HashWriter): void {
    h.u8(this.phase);
    h.i32(this.frames);
    h.bool(this.pending !== null);
  }
}

/** The hacking module of an object, or undefined. */
export function hackOf(o: SimObject): HackInternet | undefined {
  return (o.components.find((c) => c.type === 'ai.hackInternet') as (Component & { hack?: HackInternet }) | undefined)?.hack;
}

export const hackInternetFactory: ComponentFactory = {
  type: 'ai.hackInternet',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx): Component {
    const { component } = buildAi('ai.hackInternet', obj, config, ctx.world, false);
    const raw = obj.slots.ai as AiSlot;
    const hack = new HackInternet(obj, config as HackRuntimeConfig, ctx.world, raw);
    const via = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A): void => {
      if (!hack.intercept(() => fn(...a))) fn(...a);
    };
    obj.slots.ai = {
      ...raw,
      moveTo: via(raw.moveTo),
      attackMove: via(raw.attackMove),
      attackObject: via(raw.attackObject),
      attackPosition: via(raw.attackPosition),
      guardPosition: via(raw.guardPosition),
      guardObject: via(raw.guardObject),
      stop: via(raw.stop),
      dock: via(raw.dock),
      enter: via(raw.enter),
      followPath: via(raw.followPath),
      run: via(raw.run),
      isIdle: () => hack.phase === IDLE && raw.isIdle(),
    };
    return {
      ...component,
      hack,
      /** `InternetHackContain::onContaining`: a rider of an Internet Center starts hacking at once. */
      onContained(c: Ctx, container: ObjectId | null): void {
        if (container === null) return;
        const holder = c.world.get(container);
        if (holder !== undefined && holder.components.some((k) => k.type === 'container.internetHack')) hack.start();
      },
      update(c: UpdateContext): Sleep {
        hack.step();
        component.update?.(c);
        return 1; // "must not sleep"
      },
      writeHash(h: HashWriter): void {
        component.writeHash(h);
        hack.writeHash(h);
      },
    } as Component;
  },
};

/** The `hackInternet` command: each named hacker starts hacking where it stands. */
export function registerHackInternet(world: World): void {
  world.registerCommandHandler('hackInternet', (w, command) => {
    if (command.type !== 'hackInternet') return;
    for (const id of command.objects) {
      const o = w.get(id);
      if (o !== undefined) hackOf(o)?.start();
    }
  });
}

export const hackInternetFactories: readonly ComponentFactory[] = [hackInternetFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(HackInternet);
