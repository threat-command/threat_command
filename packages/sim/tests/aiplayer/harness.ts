// A harness that drives one `AiPlayer` by hand against a real world: the test steps the world, calls `update` with a context it builds (a scripted RNG, issued commands and
// events captured), and may apply the commands itself. It isolates the AI's decisions from the kernel's controller step, so a vector can fix the random draws it depends on.

import type { AiEventInput, AiScriptDef, AiTeamDef, Command, ControllerCtx, Difficulty, HashWriter, PlayerSetup, Rng, SimEvent, SkirmishAiDef, World } from '../../src';
import { createReadonlyView } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import type { AiWorld, AiWorldOptions } from './helpers';
import { aiWorld } from './helpers';

/** An RNG that answers `int` from a queue (clamped to the asked range), then with the lower bound. Not hashed by anything. */
export function scriptedRng(values: number[] = []): Rng & { queue: number[] } {
  const queue = [...values];
  const state: [number, number, number, number] = [1, 2, 3, 4];
  return {
    queue,
    next32: () => queue.shift() ?? 0,
    int: (lo, hi) => {
      const v = queue.shift();
      return v === undefined ? lo : Math.max(lo, Math.min(hi, v));
    },
    real: (lo) => lo,
    getState: () => state,
    setState: () => {},
    writeHash: (h: HashWriter) => h.u32(0),
  };
}

export const EMPTY_AI: SkirmishAiDef = {
  faction: 'fx.AiChina',
  sideInfo: { gatherers: { easy: 1, normal: 2, hard: 2 }, baseDefense: null, skillSets: [] },
  buildList: [],
  teams: [],
  scripts: [],
  objectLists: [],
  attackPrioritySets: [],
  unsupported: [],
};

export const def = (over: Partial<SkirmishAiDef> = {}): SkirmishAiDef => ({ ...EMPTY_AI, ...over });

/** A compiled script with defaults: active, repeating, all difficulties, evaluated every tick. */
export function script(name: string, over: Partial<AiScriptDef> & Pick<AiScriptDef, 'when' | 'then'>): AiScriptDef {
  return { name, active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: false, delayTicks: 0, otherwise: [], ...over };
}

export const act = (kind: string, ...args: unknown[]) => ({ kind, args }) as AiScriptDef['then'][number];
export const cond = (kind: string, ...args: unknown[]) => ({ kind, args }) as NonNullable<AiScriptDef['when'][number]>[number];
export const cmpOf = (c: 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne') => ({ cmp: c });

export function teamDef(name: string, over: Partial<AiTeamDef> = {}): AiTeamDef {
  return {
    name, units: [{ template: 'fx.Ranger', min: 1, max: 1 }], priority: 5, successIncrease: 1, failureDecrease: 1, maxInstances: 1, productionCondition: null, onCreate: null,
    genericHooks: [], initialIdleTicks: 0, autoReinforce: false, recruitable: true, executeActionsOnCreate: false, aggressiveness: 0,
    onDestroyed: null, onIdle: null, enemySighted: null, allClear: null, onUnitDestroyed: null, attackCommonTarget: false, destroyedThreshold: 0, singleton: false, ...over,
  };
}

export interface Harness {
  w: AiWorld;
  world: World;
  /** Events the next update sees as the previous step's (with `passEvents`). */
  ctxEvents: SimEvent[];
  ai: AiPlayer;
  rng: ReturnType<typeof scriptedRng>;
  issued: { tick: number; command: Command }[];
  events: (AiEventInput & { tick: number })[];
  /** One tick: step the world, then update the AI. Commands the AI issued are applied by the next step (as `enqueue`). */
  tick(n?: number): void;
  eventsOf<T extends AiEventInput['type']>(type: T): (Extract<AiEventInput, { type: T }> & { tick: number })[];
  commandsOf<T extends Command['type']>(type: T): Extract<Command, { type: T }>[];
}

export interface HarnessOptions {
  players?: readonly PlayerSetup[];
  difficulty?: Difficulty;
  rng?: number[];
  /** Apply the AI's commands to the world (default true). */
  apply?: boolean;
  seed?: number;
  roster?: { objects: readonly string[]; upgrades: readonly string[] };
  /** Replaces `compileContent`'s input (a test plan), as `aiWorld`'s `patch`. */
  patch?: AiWorldOptions['patch'];
  /** Hand the AI the events in `Harness.ctxEvents` as the previous step's (the list is emptied after each update). Off: the context carries none, as before. */
  passEvents?: boolean;
  /** Objects to create before the first tick: [template, owner, x, y]. */
  objects?: readonly (readonly [string, number, number, number])[];
}

/** An AI of player 2 with a hand-written plan over a world of the AI fixture without a controller. */
export function harness(plan: SkirmishAiDef, opts: HarnessOptions = {}): Harness {
  const w = aiWorld({ controllers: false, ...(opts.players === undefined ? {} : { players: opts.players }), ...(opts.roster === undefined ? {} : { roster: opts.roster }), ...(opts.seed === undefined ? {} : { seed: opts.seed }), ...(opts.patch === undefined ? {} : { patch: opts.patch }) });
  for (const [t, owner, x, y] of opts.objects ?? []) w.create(t, owner, x, y);
  const rng = scriptedRng(opts.rng ?? []);
  const ai = new AiPlayer(2, opts.difficulty ?? 'normal', plan);
  const issued: { tick: number; command: Command }[] = [];
  const events: (AiEventInput & { tick: number })[] = [];
  const view = createReadonlyView(w.world);
  const apply = opts.apply !== false;
  const ctxEvents: SimEvent[] = [];
  const makeCtx = (): ControllerCtx => ({
    tick: w.world.tick, world: view, rng, ...(opts.passEvents === true ? { events: ctxEvents } : {}),
    issue: (command) => {
      issued.push({ tick: w.world.tick, command });
      if (apply) w.world.enqueue(command, 'ai');
    },
    emit: (event) => events.push({ ...event, tick: w.world.tick }),
  });
  // a context for calls made before the first update (a test setting a flag, say)
  ai.ctx = makeCtx();
  ai.w = view;
  return {
    w, world: w.world, ctxEvents, ai, rng, issued, events,
    tick(n = 1) {
      for (let i = 0; i < n; i++) {
        w.step();
        ai.update(makeCtx());
        ctxEvents.length = 0;
      }
    },
    eventsOf: (type) => events.filter((e): e is Extract<AiEventInput, { type: typeof type }> & { tick: number } => e.type === type),
    commandsOf: (type) => issued.map((i) => i.command).filter((c): c is Extract<Command, { type: typeof type }> => c.type === type),
  };
}

export type { SimEvent };
