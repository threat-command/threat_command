// Save/load stage 2 (docs/plans/save-load.md section 10, decisions SL-D8..SL-D12): a full-state checkpoint of a world, and its restore into a
// fresh world built from the same setup. The kernel (core/world.ts) hands this module its private state as a `KernelHandle`; nothing
// else in the sim needs to know checkpoints exist, because the codec saves whatever is reachable (codec.ts) and the capture check keeps
// state reachable (tests/persist/captures.test.ts).
// persist-file: transient - the checkpoint code itself: per-call tables and a per-content index cache

import type {
  Component, Controller, LoggedCommand, MissionDirector, MissionWorldState, ObjectId, PlayerIndex, PlayerState, ReadonlyWorldView, Relationship, Rng, Services, SimEvent, SimObject, World,
} from '../contracts';
import type { TickCommandQueue } from '../core/commands';
import type { TickEventBuffer } from '../core/events';
import { createHashWriter } from '../math/hash';
import { encodeGraph, patchGraph, PersistError } from './codec';
import type { CodecEnv, EncodedGraph, EncodeOptions } from './codec';
import { indexExternal, resolveExternal } from './external';
import type { ExternalIndex, ExternalPath } from './external';
import { liveCheckpointOf, restoreLiveCheckpoint } from '../content/live';
import { constantNameOf, constantOf } from './registry';
import type { LiveCheckpoint } from '../content/live';

/** Bumped when the checkpoint layout itself changes (the codec's tags, the root shape). The sim's own version is the caller's `simVersion`. */
export const CHECKPOINT_FORMAT = 1;

/** The kernel's own mutable state (core/world.ts keeps it in one record so it is saved as a whole). */
export interface KernelState {
  tick: number;
  nextId: number;
  objects: SimObject[];
  builtComplete: Set<ObjectId>;
  destroyQueue: SimObject[];
  reportedUnported: Set<string>;
  collideCount: number;
  collideCounted: Set<ObjectId>;
  byName: Map<string, ObjectId[]>;
  controllers: { controller: Controller; rng: Rng }[];
  previousEvents: readonly SimEvent[];
  ext: Map<string, unknown>;
  /** Campaign: the mission director and its own rng stream. Present only in a world with a director, so every other world's checkpoint is what it was. */
  director?: { director: MissionDirector; rng: Rng };
  /** Campaign: the mission's objective states, team members and ending. Present only in a world with a mission. */
  mission?: MissionWorldState;
}

/** The world's services that are built on first use (`undefined` until then). */
export interface MadeServices {
  economy: Services['economy'] | undefined;
  ocl: Services['ocl'] | undefined;
  buildAssistant: Services['buildAssistant'] | undefined;
  resources: Services['resources'] | undefined;
  vision: Services['vision'] | undefined;
  victory: Services['victory'] | undefined;
  powers: Services['powers'] | undefined;
}

/** What core/world.ts lends this module. */
export interface KernelHandle {
  world: World;
  ws: KernelState;
  byId: Map<ObjectId, SimObject>;
  players: PlayerState[];
  relations: Relationship[][];
  rng: Rng;
  queue: TickCommandQueue;
  events: TickEventBuffer;
  made: MadeServices;
  /** The services the setup passed in (fixed for the world's life; absent ones are undefined). */
  given: { terrain: unknown; pathfinder: unknown; combat: unknown; partition: unknown };
  services: Services;
  view: { current: ReadonlyWorldView | null };
  makeView(): ReadonlyWorldView;
  /** A rebuilt object: the object's components from its factories, nothing else (no `onCreate`, no events, no bucketing). */
  createShell(id: ObjectId, template: string, owner: PlayerIndex): SimObject;
  /** `onCreate` of every component of a rebuilt object, in module order. */
  runOnCreate(obj: SimObject): void;
  /** True while a load rebuilds objects (the kernel refuses `create` then). */
  setRestoring(on: boolean): void;
  handlerTypes(): string[];
  behaviourKinds(): string[];
}

export interface WorldCheckpoint {
  format: number;
  tick: number;
  /** `World.hash()` and `World.controllersHash()` at `tick`, 8 hex digits. */
  hash: string;
  controllersHash: string;
  /** Every live object, ascending id: what a load rebuilds before it writes the saved state into them. */
  objects: [ObjectId, string, PlayerIndex][];
  /** The command log is the replay's: when it is left out (`withLog: false`), its length and FNV hash, which the load's log must match. */
  log: { length: number; hash: string } | null;
  /** The command handler types and AI behaviour kinds the world had registered (a load's world must have the same). */
  handlers: string[];
  behaviours: string[];
  /** Milestone 7: the live content (the accepted overlay stack), or null for a world that never applied one. */
  live: LiveCheckpoint | null;
  /** The content and map objects the state holds, by path (token `['x', k]` is `externals[k]`). */
  externals: ExternalPath[];
  graph: EncodedGraph;
}

export interface CheckpointOptions {
  /** Write the command log into the checkpoint (default true). A save leaves it out: the replay half of the save already has it. */
  withLog?: boolean;
  /** Mutation testing only: see `EncodeOptions.omit`. */
  omit?: EncodeOptions['omit'];
}

export interface RestoreOptions {
  /** The command log when the checkpoint left it out (the save's `sim.log`); its length and hash must match. */
  log?: readonly LoggedCommand[];
  /** Skip the final hash comparison (the conformance tool compares itself, to name what differs). */
  skipHashCheck?: boolean;
  /**
   * Drop the commands that were queued for the tick after the checkpoint by a player or a controller (the ones a unit's own AI queued stay). A host that feeds the commands
   * again from the save's log and pending list passes it, so none is applied twice; the hashes do not cover the queue, so they agree either way.
   */
  dropQueuedCommands?: boolean;
}

/** Why a checkpoint was refused: the load falls back to the replay. */
export class CheckpointRefused extends Error {
  constructor(message: string, readonly code: 'format' | 'shape' | 'hash' | 'log' | 'live') {
    super(message);
    this.name = 'CheckpointRefused';
  }
}

const hex8 = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');

export function logHash(log: readonly LoggedCommand[]): string {
  const h = createHashWriter();
  h.u32(log.length);
  for (const c of log) {
    h.u32(c.tick);
    h.str(c.source);
    h.str(JSON.stringify(c.command));
  }
  return hex8(h.digest());
}

const looksLikeSimObject = (v: object): v is SimObject =>
  typeof (v as SimObject).id === 'number' && Array.isArray((v as SimObject).nextCallTick) && Array.isArray((v as SimObject).components) && typeof (v as SimObject).slots === 'object';

/** The external graphs of a world: what `['x', k]` tokens point into. */
const externalRoots = (world: World): Record<string, object> => ({ content: world.content, map: world.map });

const indexCache = new WeakMap<object, ExternalIndex>();
function externalIndexOf(world: World): ExternalIndex {
  // an `overlay.apply` updates definitions in place and may add objects, so a world with a live diff indexes again on every checkpoint
  const live = world.contentState().applies > 0;
  const key = world.content;
  const hit = live ? undefined : indexCache.get(key);
  if (hit !== undefined) return hit;
  const index = indexExternal(externalRoots(world));
  if (!live) indexCache.set(key, index);
  return index;
}

/** The objects the codec walks from, in a fixed order. `encode` and `patch` build the same shape over their own world. */
function rootsOf(k: KernelHandle, serviceKeys: readonly string[], withLog: boolean): Record<string, unknown> {
  const services: Record<string, unknown> = {};
  for (const key of serviceKeys) services[key] = serviceOf(k, key);
  return {
    kernel: k.ws,
    pending: k.queue.queue,
    events: k.events.events,
    ...(withLog ? { log: k.queue.entries } : {}),
    rng: k.rng,
    players: k.players,
    relations: k.relations,
    services,
  };
}

const SERVICE_KEYS = ['terrain', 'pathfinder', 'combat', 'partition', 'economy', 'ocl', 'buildAssistant', 'resources', 'vision', 'victory', 'powers'] as const;

function serviceOf(k: KernelHandle, key: string): unknown {
  switch (key) {
    case 'terrain': case 'pathfinder': case 'combat': case 'partition': return k.given[key];
    default: return k.made[key as keyof MadeServices];
  }
}

/** The services that exist in this world (a lazily built one that was never used is left out, and its restore keeps the fresh one). */
const presentServices = (k: KernelHandle): string[] => SERVICE_KEYS.filter((key) => serviceOf(k, key) !== undefined);

interface EnvState {
  env: CodecEnv;
  externals: ExternalPath[];
  setServicesRoot(o: object): void;
}

function encodeEnv(k: KernelHandle): EnvState {
  const index = externalIndexOf(k.world);
  const externals: ExternalPath[] = [];
  const externalIds = new Map<object, number>();
  const components = new Map<object, [SimObject, number]>();
  for (const o of k.ws.objects) o.components.forEach((c, i) => components.set(c, [o, i]));
  const serviceKeyOf = new Map<object, string>();
  for (const key of SERVICE_KEYS) {
    const v = serviceOf(k, key);
    if (typeof v === 'object' && v !== null) serviceKeyOf.set(v, key);
  }
  let servicesRoot: object | null = null;
  const env: CodecEnv = {
    token(v, container) {
      if (v === k.world) return ['W'];
      if (v === k.view.current) return ['V'];
      const constant = constantNameOf(v);
      if (constant !== undefined) return ['k', constant];
      // a service held by a component (a power slot's kernel, a cached pathfinder) is written as its name: services are saved once, after every object, so
      // what they list (a kernel's slots) is matched to the rebuilt objects that own it
      const service = serviceKeyOf.get(v);
      if (service !== undefined && container !== servicesRoot) return ['s', service];
      const comp = components.get(v);
      if (comp !== undefined) return container === comp[0].components ? undefined : ['c', comp[0].id, comp[1]];
      if (looksLikeSimObject(v)) {
        if (k.byId.get(v.id) !== v) throw new PersistError(`a removed object (id ${v.id}, ${v.template?.id ?? '?'}) is still referenced`, '');
        return container === k.ws.objects ? undefined : ['o', v.id];
      }
      const p = v as PlayerState;
      if (typeof p.index === 'number' && k.players[p.index] === v) return container === k.players ? undefined : ['p', p.index];
      const path = index.pathOf(v);
      if (path !== undefined) {
        let id = externalIds.get(v);
        if (id === undefined) {
          id = externals.length;
          externals.push(path);
          externalIds.set(v, id);
        }
        return ['x', id];
      }
      return undefined;
    },
    deref() { throw new Error('encode env: no deref'); },
    label(v) {
      if (components.has(v)) return (v as Component).type;
      if (looksLikeSimObject(v) && k.byId.get(v.id) === v) return v.template.id;
      return undefined;
    },
  };
  return { env, externals, setServicesRoot: (o: object) => { servicesRoot = o; } };
}

export function checkpointWorld(k: KernelHandle, options: CheckpointOptions = {}): WorldCheckpoint {
  const withLog = options.withLog !== false;
  const keys = presentServices(k);
  const { env, externals, setServicesRoot } = encodeEnv(k);
  const roots = rootsOf(k, keys, withLog);
  setServicesRoot(roots.services as object);
  const graph = encodeGraph(roots, env, options.omit === undefined ? {} : { omit: options.omit });
  const log = k.queue.entries;
  return {
    format: CHECKPOINT_FORMAT,
    tick: k.ws.tick,
    hash: hex8(k.world.hash()),
    controllersHash: hex8(k.world.controllersHash()),
    objects: k.ws.objects.map((o) => [o.id, o.template.id, o.owner]),
    log: withLog ? null : { length: log.length, hash: logHash(log) },
    handlers: k.handlerTypes(),
    behaviours: k.behaviourKinds(),
    live: k.world.live === null ? null : liveCheckpointOf(k.world.live),
    externals,
    graph,
  };
}

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Writes `cp` into this world, which must be fresh from the same setup as the saved one (same seed, content, map, players, controllers). Throws
 * `CheckpointRefused` for a checkpoint this world cannot take (a different format, a shape the rebuilt objects do not have, a hash that differs after
 * the restore); the world is unusable after a refusal and the caller starts again (the load's replay path).
 */
export function restoreWorld(k: KernelHandle, cp: WorldCheckpoint, options: RestoreOptions = {}): void {
  if (cp.format !== CHECKPOINT_FORMAT) throw new CheckpointRefused(`checkpoint format ${cp.format} is not this build's ${CHECKPOINT_FORMAT}`, 'format');
  if (k.ws.tick !== 0) throw new CheckpointRefused(`a checkpoint is restored into a fresh world (this one is at tick ${k.ws.tick})`, 'shape');
  if (!sameList(cp.handlers, k.handlerTypes()) || !sameList(cp.behaviours, k.behaviourKinds())) throw new CheckpointRefused('this world registers different command handlers or AI behaviours than the saved one', 'shape');
  if (cp.log === null && options.log !== undefined) throw new CheckpointRefused('the checkpoint carries its own command log', 'log');
  if (cp.log !== null) {
    if (options.log === undefined) throw new CheckpointRefused('the checkpoint left the command log out and none was given', 'log');
    if (options.log.length !== cp.log.length || logHash(options.log) !== cp.log.hash) throw new CheckpointRefused(`the command log does not match the checkpoint's (${options.log.length} commands, the checkpoint has ${cp.log.length})`, 'log');
  }
  try {
    if (cp.live !== null) {
      if (k.world.live === null) throw new CheckpointRefused('the saved world had live content and this one has none', 'live');
      restoreLiveCheckpoint(k.world, cp.live);
    }
    const roots = externalRoots(k.world);

    // 1. the kernel's clock first: a component that reads `ctx.tick` while it is built sees the saved tick
    k.ws.tick = cp.tick;
    // 2. rebuild every saved object from its factories, in id order (the fresh world's own objects are dropped)
    k.byId.clear();
    k.setRestoring(true);
    const shells: SimObject[] = [];
    try {
      for (const [id, template, owner] of cp.objects) {
        const shell = k.createShell(id, template, owner);
        shells.push(shell);
        k.byId.set(id, shell);
      }
    } finally {
      k.setRestoring(false);
    }
    k.ws.objects = shells;
    // then each object's `onCreate`, as `World.create` runs it: that is where a component wires its closures into another's slot (a container's
    // `moveOutOfTheWay`, a power's hooks). What else it changes is overwritten by the saved state below.
    k.setRestoring(true);
    try {
      for (const shell of shells) k.runOnCreate(shell);
    } finally {
      k.setRestoring(false);
    }
    const components = shells.map((o) => [...o.components]);
    // 3. the services the saved world had (built now if the fresh world has not used one yet)
    const servicesBody = cp.graph.nodes[servicesNode(cp.graph)] as unknown[];
    const keys: string[] = [];
    for (let i = 2; i < servicesBody.length; i += 2) keys.push(servicesBody[i] as string);
    for (const key of keys) void (k.services as unknown as Record<string, unknown>)[key];
    const given = SERVICE_KEYS.map((key) => serviceOf(k, key));

    const env: CodecEnv = {
      token() { return undefined; },
      deref(t, path) {
        switch (t[0]) {
          case 'W': return k.world;
          case 's': {
            const v = serviceOf(k, t[1] as string);
            if (v === undefined) throw new PersistError(`the ${String(t[1])} service does not exist here`, path());
            return v;
          }
          case 'k': {
            const c = constantOf(t[1] as string);
            if (c === undefined) throw new PersistError(`the constant ${String(t[1])} is not in this build`, path());
            return c;
          }
          case 'V': return (k.view.current ??= k.makeView());
          case 'o': {
            const o = k.byId.get(t[1] as number);
            if (o === undefined) throw new PersistError(`object ${String(t[1])} is not in the checkpoint`, path());
            return o;
          }
          case 'c': {
            const c = k.byId.get(t[1] as number)?.components[t[2] as number];
            if (c === undefined) throw new PersistError(`component ${String(t[2])} of object ${String(t[1])} was not rebuilt`, path());
            return c;
          }
          case 'p': {
            const p = k.players[t[1] as number];
            if (p === undefined) throw new PersistError(`player ${String(t[1])} does not exist here`, path());
            return p;
          }
          case 'x': {
            const ext = cp.externals[t[1] as number];
            const v = ext === undefined ? undefined : resolveExternal(roots, ext);
            if (v === undefined) throw new PersistError(`content ${ext?.join('.') ?? String(t[1])} is not in this world's content`, path());
            return v;
          }
          default: throw new PersistError(`unknown token ${JSON.stringify(t)}`, path());
        }
      },
      label(v) {
        if (looksLikeSimObject(v) && k.byId.get(v.id) === v) return v.template.id;
        const type = (v as { type?: unknown }).type;
        return typeof type === 'string' && typeof (v as Component).writeHash === 'function' ? type : undefined;
      },
      // never written into: the world, its view, the registered constants, and the content and map (a component that holds a definition holds the same one again)
      fixed: (v) => v === k.world || v === k.view.current || constantNameOf(v) !== undefined || fixedIndex.pathOf(v) !== undefined,
    };
    const fixedIndex = externalIndexOf(k.world);
    // 4. write the saved state into the rebuilt world
    patchGraph(cp.graph, rootsOf(k, keys, cp.log === null), env);
    // 5. what the patch must not have replaced: the rebuilt objects, their components, the services
    k.ws.objects.forEach((o, i) => {
      if (o !== shells[i]) throw new PersistError(`object ${o.id} was replaced instead of restored`, `root.kernel.objects[${i}]`);
      o.components.forEach((c, j) => { if (c !== components[i]?.[j]) throw new PersistError(`component ${j} (${c.type}) of object ${o.id} was replaced instead of restored`, `root.kernel.objects[${i}].components[${j}]`); });
    });
    SERVICE_KEYS.forEach((key, i) => { if (serviceOf(k, key) !== given[i]) throw new PersistError(`the ${key} service was replaced instead of restored`, `root.services.${key}`); });
    k.byId.clear();
    for (const o of k.ws.objects) k.byId.set(o.id, o);
    if (options.dropQueuedCommands === true) k.queue.queue = k.queue.queue.filter((e) => (e as { silent?: true }).silent === true);
    if (cp.log !== null) {
      k.queue.entries.length = 0;
      for (const c of options.log ?? []) k.queue.entries.push({ tick: c.tick, command: c.command, source: c.source });
    }
  } catch (e) {
    if (e instanceof CheckpointRefused) throw e;
    if (e instanceof PersistError) throw new CheckpointRefused(e.message, 'shape');
    throw e;
  }
  if (options.skipHashCheck === true) return;
  const hash = hex8(k.world.hash());
  const ch = hex8(k.world.controllersHash());
  if (hash !== cp.hash) throw new CheckpointRefused(`the restored world hashes ${hash}, the checkpoint ${cp.hash} (tick ${cp.tick})`, 'hash');
  if (ch !== cp.controllersHash) throw new CheckpointRefused(`the restored controllers hash ${ch}, the checkpoint ${cp.controllersHash} (tick ${cp.tick})`, 'hash');
}

/** The node index of `root.services` (the roots object is node 0; its `services` entry is a reference). */
function servicesNode(graph: EncodedGraph): number {
  const root = graph.nodes[0] as unknown[];
  for (let i = 2; i < root.length; i += 2) if (root[i] === 'services') return ((root[i + 1] as unknown[])[1] as number);
  throw new CheckpointRefused('the checkpoint has no services', 'shape');
}
