// Save/load stage 2 (docs/plans/save-load.md section 10, decisions SL-D8..SL-D10): the generic state codec.
//
// A checkpoint is the world's object graph written as JSON-safe values: every object reachable from the world's roots, by
// reflection, with no per-component field lists. Shared references and cycles are kept (each object is one node), and five
// kinds of reference are written as tokens instead of nodes: live sim objects (`o`), components (`c`), players (`p`), the world
// (`W`) and immutable content (`x`, a path into `World.content` or `World.map`), so a checkpoint never copies the ruleset.
//
// A load does not build objects from nothing. The world is started the way the game was (same setup, same factories), each
// saved object is rebuilt by its factories (the "shell": its closures, slots and methods), and then the saved values are
// written INTO the shell's objects, path by path. That is what lets a component keep its methods as closures: a function is
// written as a marker, and the load requires the shell to have a function with the same source at the same place. What a
// closure keeps in a captured variable is invisible to reflection, so it must not exist: the capture check
// (tests/persist/captures.test.ts) fails on any captured mutable binding, and the checkpoint conformance run
// (scenario `--checkpoint`) proves what remains, hash for hash, against the replay.
//
// Values: null, booleans, strings and finite numbers are themselves; everything else is an array whose first element is a tag:
//   ['u'] undefined, ['n', 'NaN'|'Inf'|'-Inf'|'-0'], ['r', node], ['f', sourceHash] a function, ['g'] an accessor, and the tokens above.
// Nodes (`nodes[i]`): ['A', ...items] array, ['O', class|null, key, value, ...] object (class '-' = null prototype; a key starting
// with '~' is non-enumerable), ['M', k, v, k, v ...] Map, ['S', ...items] Set, ['T', ctor, base64] typed array.
// persist-file: transient - the codec itself: per-call tables and a source-hash cache of functions

import { classNameOf, classProto, recipeOf, transientOf, transientResetOf } from './registry';

export type Encoded = null | boolean | number | string | readonly unknown[];

export interface EncodedGraph {
  nodes: unknown[];
  root: Encoded;
}

/** Where a value in the graph is, for messages: `objects[12](zh.Ranger).components[3](body.active).health`. */
export type PathPart = string | number;

export class PersistError extends Error {
  constructor(message: string, readonly path: string) {
    super(`${message} at ${path}`);
    this.name = 'PersistError';
  }
}

/** The world side of the codec: which objects are written as tokens, and what a token names in the world being restored. */
export interface CodecEnv {
  /** The token for `v` held in `container` (live object, component, player, world, content), or undefined to write it as a node. */
  token(v: object, container: object | null): unknown[] | undefined;
  /** The object a token names in the world being restored. */
  deref(token: readonly unknown[], path: () => string): unknown;
  /** A label for a path step through `v` (a sim object's template, a component's type), or undefined. */
  label?(v: object): string | undefined;
  /** Objects of the world being restored that a load must never write into (its content, its constants, the world itself). */
  fixed?(v: object): boolean;
}

export interface EncodeOptions {
  /** Mutation testing only (the "forgotten field" proof): skip own field `field` of every object for which `match` is true (asked once per object, parents first). */
  omit?: { match(v: object): boolean; field: string };
}

const TYPED: Record<string, new (buffer: ArrayBuffer) => ArrayBufferView> = {
  Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array,
};

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = (() => {
  const t = new Uint8Array(128);
  for (let i = 0; i < ALPHABET.length; i++) t[ALPHABET.charCodeAt(i)] = i;
  return t;
})();

export function bytesToBase64(b: Uint8Array): string {
  let out = '';
  const chunk: string[] = [];
  for (let i = 0; i < b.length; i += 3) {
    const n = ((b[i] ?? 0) << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    chunk.push(ALPHABET[(n >>> 18) & 63] as string, ALPHABET[(n >>> 12) & 63] as string, i + 1 < b.length ? ALPHABET[(n >>> 6) & 63] as string : '=', i + 2 < b.length ? ALPHABET[n & 63] as string : '=');
    if (chunk.length >= 4096) { out += chunk.join(''); chunk.length = 0; }
  }
  return out + chunk.join('');
}

export function base64ToBytes(s: string): Uint8Array {
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((s.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const n = ((LOOKUP[s.charCodeAt(i)] ?? 0) << 18) | ((LOOKUP[s.charCodeAt(i + 1)] ?? 0) << 12) | ((LOOKUP[s.charCodeAt(i + 2)] ?? 0) << 6) | (LOOKUP[s.charCodeAt(i + 3)] ?? 0);
    if (o < out.length) out[o++] = (n >>> 16) & 255;
    if (o < out.length) out[o++] = (n >>> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

/** FNV-1a 32 of a function's source text: the shell's function at the same place must have the same source. */
const sourceHashes = new WeakMap<object, number>();
export function sourceHash(fn: object): number {
  let h = sourceHashes.get(fn);
  if (h !== undefined) return h;
  const s = Function.prototype.toString.call(fn);
  h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h >>>= 0;
  sourceHashes.set(fn, h);
  return h;
}

function numberValue(v: number): Encoded {
  if (Number.isFinite(v)) return Object.is(v, -0) ? ['n', '-0'] : v;
  return ['n', Number.isNaN(v) ? 'NaN' : v > 0 ? 'Inf' : '-Inf'];
}

function numberOf(tag: unknown): number {
  switch (tag) {
    case 'NaN': return Number.NaN;
    case 'Inf': return Number.POSITIVE_INFINITY;
    case '-Inf': return Number.NEGATIVE_INFINITY;
    case '-0': return -0;
    default: throw new Error(`persist: bad number tag ${String(tag)}`);
  }
}

const isPlainProto = (p: object | null): boolean => p === Object.prototype;

/**
 * Writes `roots` (an object the caller builds: world internals, players, objects, services ...). Throws a `PersistError` naming the path for
 * anything a load could not restore: an instance of an unregistered class, a symbol, a WeakMap, a promise.
 */
export function encodeGraph(roots: object, env: CodecEnv, options: EncodeOptions = {}): EncodedGraph {
  const nodes: unknown[] = [];
  const seen = new Map<object, number>();
  const path: PathPart[] = [];
  const pathText = (): string => formatPath(path);
  const omit = options.omit;

  const value = (v: unknown, container: object | null): Encoded => {
    switch (typeof v) {
      case 'number': return numberValue(v);
      case 'string': case 'boolean': return v;
      case 'undefined': return ['u'];
      case 'function': return ['f', sourceHash(v)];
      case 'object': break;
      default: throw new PersistError(`a ${typeof v} cannot be saved`, pathText());
    }
    if (v === null) return null;
    const o = v as object;
    // a token first: an object of the world is written as its token everywhere but in its owner (a sim object in the object list, a component in its
    // object's list), even where its body was written already, so a load can tell whose a registration is
    let token: unknown[] | undefined;
    try {
      token = env.token(o, container);
    } catch (e) {
      if (e instanceof PersistError && e.path === '') throw new PersistError(e.message.replace(/ at $/, ''), pathText());
      throw e;
    }
    if (token !== undefined) return token as Encoded;
    const known = seen.get(o);
    if (known !== undefined) return ['r', known];
    return ['r', node(o)];
  };

  const node = (o: object): number => {
    const index = nodes.length;
    nodes.push(null);
    seen.set(o, index);
    nodes[index] = body(o);
    return index;
  };

  const body = (o: object): unknown[] => {
    if (Array.isArray(o)) {
      const out: unknown[] = ['A'];
      for (let i = 0; i < o.length; i++) {
        path.push(i);
        if (!(i in o)) throw new PersistError('a sparse array cannot be saved', pathText());
        out.push(value(o[i], o));
        path.pop();
      }
      return out;
    }
    if (ArrayBuffer.isView(o)) {
      const ctor = (o as { constructor: { name: string } }).constructor.name;
      if (TYPED[ctor] === undefined) throw new PersistError(`a ${ctor} cannot be saved`, pathText());
      const bytes = new Uint8Array(o.buffer, o.byteOffset, o.byteLength);
      return ['T', ctor, bytesToBase64(bytes)];
    }
    if (o instanceof Map) {
      const out: unknown[] = ['M'];
      let i = 0;
      for (const [k, v] of o) {
        path.push(`<key ${i}>`);
        out.push(value(k, o));
        path.pop();
        path.push(typeof k === 'string' || typeof k === 'number' ? `<${String(k)}>` : `<${i}>`);
        out.push(value(v, o));
        path.pop();
        i++;
      }
      return out;
    }
    if (o instanceof Set) {
      const out: unknown[] = ['S'];
      let i = 0;
      for (const v of o) {
        path.push(`{${i++}}`);
        out.push(value(v, o));
        path.pop();
      }
      return out;
    }
    if (o instanceof WeakMap || o instanceof WeakSet || o instanceof Promise || o instanceof RegExp || o instanceof ArrayBuffer || Object.prototype.toString.call(o) === '[object Date]') {
      throw new PersistError(`a ${(o as { constructor: { name: string } }).constructor.name} cannot be saved`, pathText());
    }
    const proto = Object.getPrototypeOf(o) as object | null;
    let cls: string | null;
    if (proto === null) cls = '-';
    else if (isPlainProto(proto)) cls = null;
    else {
      const name = classNameOf(proto);
      if (name === undefined) {
        const ctorName = (proto as { constructor?: { name?: string } }).constructor?.name ?? '?';
        throw new PersistError(`an instance of the unregistered class ${ctorName} cannot be saved (persistClasses in its file)`, pathText());
      }
      cls = name;
    }
    const skip = proto === null ? undefined : transientOf(proto);
    const out: unknown[] = ['O', cls];
    const label = env.label?.(o);
    const omitHere = omit !== undefined && omit.match(o);
    for (const key of Object.getOwnPropertyNames(o)) {
      if (skip?.has(key) === true) continue;
      if (omitHere && key === (omit as NonNullable<typeof omit>).field) continue;
      const d = Object.getOwnPropertyDescriptor(o, key) as PropertyDescriptor;
      out.push(d.enumerable === true ? key : `~${key}`);
      path.push(label === undefined ? key : `(${label}).${key}`);
      out.push(d.get !== undefined || d.set !== undefined ? ['g'] : value(d.value, o));
      path.pop();
    }
    if (Object.getOwnPropertySymbols(o).length > 0) throw new PersistError('an object with symbol keys cannot be saved', pathText());
    return out;
  };

  path.push('root');
  const root = value(roots, null);
  return { nodes, root };
}

function formatPath(path: readonly PathPart[]): string {
  let s = '';
  for (const p of path) {
    if (typeof p === 'number') s += `[${p}]`;
    else if (p.startsWith('<') || p.startsWith('{')) s += p;
    else s += s === '' ? p : `.${p}`;
  }
  return s;
}

/**
 * Writes a graph back into the shell `roots` (the same root object shape `encodeGraph` was given, built by the fresh world). Objects of the shell are
 * reused, field for field, where the saved graph has an object of the same kind at the same place; anything else is made new. Throws a `PersistError`
 * naming the path when the shell lacks a function or accessor the saved world had there, or has one with a different source.
 */
export function patchGraph(graph: EncodedGraph, roots: object, env: CodecEnv): void {
  const { nodes } = graph;
  const made = new Map<number, unknown>();
  const claimed = new Set<object>();
  const path: PathPart[] = [];
  const pathText = (): string => formatPath(path);

  // Pass 1: which object of the rebuilt world each saved node is. A node is matched at the first place (in the saved graph's own order) where the rebuilt world has a
  // compatible object: the same kind, the same class, and for an object with closures the same functions. So a node first written through a reference (an AI machine
  // that runs a jet's flight behaviour) still finds its rebuilt object where it is owned (the jet controller's own field), and nothing of the world's content, its
  // constants or the world itself is ever written into.
  const candidate = new Map<number, object>();
  const taken = new Set<object>();
  const compatible = (n: readonly unknown[], shell: object): boolean => {
    if (env.fixed?.(shell) === true) return false;
    switch (n[0]) {
      case 'A': return Array.isArray(shell);
      case 'M': return shell instanceof Map;
      case 'S': return shell instanceof Set;
      case 'T': { const C = TYPED[n[1] as string]; return C !== undefined && shell instanceof C; }
      case 'O': {
        const cls = n[1] as string | null;
        const proto = cls === null ? Object.prototype : cls === '-' ? null : classProto(cls);
        if (proto === undefined || Object.getPrototypeOf(shell) !== proto) return false;
        for (let i = 2; i < n.length; i += 2) {
          const enc = n[i + 1];
          if (!Array.isArray(enc)) continue;
          const raw = n[i] as string;
          const key = raw.startsWith('~') ? raw.slice(1) : raw;
          if (enc[0] === 'f') {
            const d = Object.getOwnPropertyDescriptor(shell, key);
            if (d === undefined || typeof d.value !== 'function' || sourceHash(d.value as object) !== enc[1]) return false;
          } else if (enc[0] === 'g') {
            const d = Object.getOwnPropertyDescriptor(shell, key);
            if (d === undefined || (d.get === undefined && d.set === undefined)) return false;
          } else if (enc[0] === 'o' || enc[0] === 'c' || enc[0] === 'p') {
            // a reference to an object of the world (its owner, a component, a player): the rebuilt object must hold the same one, so the
            // registration of one object (a power slot) is never taken for another's with the same code
            // (a field that holds nothing yet, or a value, is a field the game sets later: no evidence either way)
            const d = Object.getOwnPropertyDescriptor(shell, key);
            const held = d?.value as unknown;
            if (typeof held === 'object' && held !== null) {
              let want: unknown;
              try { want = env.deref(enc, () => ''); } catch { return false; }
              if (held !== want) return false;
            }
          }
        }
        return true;
      }
      default: return false;
    }
  };
  const match = (enc: unknown, shell: unknown): void => {
    if (!Array.isArray(enc) || enc[0] !== 'r' || typeof shell !== 'object' || shell === null) return;
    const index = enc[1] as number;
    if (candidate.has(index) || taken.has(shell)) return;
    const n = nodes[index] as readonly unknown[] | undefined;
    if (n === undefined || !compatible(n, shell)) return;
    candidate.set(index, shell);
    taken.add(shell);
    matchChildren(n, shell);
  };
  /** Pass 1 below a matched object; pass 2 runs it again below an object a recipe made, so the recipe's own records are written into, not replaced. */
  const matchChildren = (n: readonly unknown[], shell: object): void => {
    switch (n[0]) {
      case 'A': {
        // by position, else the first compatible element not matched yet (a list the rebuilt world filled in another order)
        const arr = shell as unknown[];
        for (let i = 1; i < n.length; i++) {
          const enc = n[i];
          match(enc, arr[i - 1]);
          if (!Array.isArray(enc) || enc[0] !== 'r' || candidate.has(enc[1] as number)) continue;
          const sub = nodes[enc[1] as number] as readonly unknown[] | undefined;
          if (sub === undefined) continue;
          for (const other of arr) if (typeof other === 'object' && other !== null && !taken.has(other) && compatible(sub, other)) { match(enc, other); break; }
        }
        return;
      }
      case 'M':
        for (let i = 1; i < n.length; i += 2) {
          const k = n[i];
          let key: unknown;
          if (k === null || typeof k !== 'object') key = k;
          else if (Array.isArray(k) && k[0] !== 'r' && k[0] !== 'n' && k[0] !== 'u' && k[0] !== 'f' && k[0] !== 'g') {
            try { key = env.deref(k, () => ''); } catch { continue; }
          } else continue;
          match(n[i + 1], (shell as Map<unknown, unknown>).get(key));
        }
        return;
      case 'O':
        for (let i = 2; i < n.length; i += 2) {
          const raw = n[i] as string;
          const d = Object.getOwnPropertyDescriptor(shell, raw.startsWith('~') ? raw.slice(1) : raw);
          if (d !== undefined && d.get === undefined && d.set === undefined) match(n[i + 1], d.value);
        }
        return;
      default:
    }
  };

  const value = (enc: unknown, shell: unknown): unknown => {
    if (enc === null || typeof enc !== 'object') return enc;
    const a = enc as readonly unknown[];
    switch (a[0]) {
      case 'u': return undefined;
      case 'n': return numberOf(a[1]);
      case 'r': return node(a[1] as number, shell);
      case 'f': {
        if (typeof shell !== 'function') throw new PersistError('the saved world has a function here that the rebuilt world does not', pathText());
        if (sourceHash(shell) !== a[1]) throw new PersistError(`the rebuilt world has a different function here (${(shell as { name?: string }).name ?? 'anonymous'})`, pathText());
        return shell;
      }
      default: return env.deref(a, pathText);
    }
  };

  const node = (index: number, here: unknown): unknown => {
    if (made.has(index)) return made.get(index);
    const n = nodes[index] as readonly unknown[] | undefined;
    if (n === undefined) throw new PersistError(`node ${index} is missing`, pathText());
    // the object pass 1 matched; else nothing (a node pass 1 found no rebuilt object for is made new, or by its recipe)
    const shell = candidate.get(index) ?? (typeof here === 'object' && here !== null && env.fixed?.(here) === true ? undefined : undefined);
    const reuse = (ok: boolean): boolean => ok && shell !== undefined && !claimed.has(shell as object);
    switch (n[0]) {
      case 'A': {
        const target: unknown[] = reuse(Array.isArray(shell)) ? (shell as unknown[]) : [];
        claimed.add(target);
        made.set(index, target);
        const old = target.slice();
        target.length = n.length - 1;
        for (let i = 1; i < n.length; i++) {
          path.push(i - 1);
          target[i - 1] = value(n[i], old[i - 1]);
          path.pop();
        }
        return target;
      }
      case 'T': {
        const Ctor = TYPED[n[1] as string];
        if (Ctor === undefined) throw new PersistError(`unknown typed array ${String(n[1])}`, pathText());
        const bytes = base64ToBytes(n[2] as string);
        const sameKind = shell instanceof Ctor && (shell as ArrayBufferView).byteLength === bytes.byteLength;
        let target: ArrayBufferView;
        if (reuse(sameKind)) {
          target = shell as ArrayBufferView;
          new Uint8Array(target.buffer, target.byteOffset, target.byteLength).set(bytes);
        } else {
          const buf = new ArrayBuffer(bytes.byteLength);
          new Uint8Array(buf).set(bytes);
          target = new Ctor(buf);
        }
        claimed.add(target);
        made.set(index, target);
        return target;
      }
      case 'M': {
        const target: Map<unknown, unknown> = reuse(shell instanceof Map) ? (shell as Map<unknown, unknown>) : new Map();
        claimed.add(target);
        made.set(index, target);
        const old = new Map(target);
        target.clear();
        for (let i = 1, j = 0; i < n.length; i += 2, j++) {
          path.push(`<key ${j}>`);
          const k = value(n[i], undefined);
          path.pop();
          path.push(typeof k === 'string' || typeof k === 'number' ? `<${String(k)}>` : `<${j}>`);
          target.set(k, value(n[i + 1], old.get(k)));
          path.pop();
        }
        return target;
      }
      case 'S': {
        const target: Set<unknown> = reuse(shell instanceof Set) ? (shell as Set<unknown>) : new Set();
        claimed.add(target);
        made.set(index, target);
        target.clear();
        for (let i = 1; i < n.length; i++) {
          path.push(`{${i - 1}}`);
          target.add(value(n[i], undefined));
          path.pop();
        }
        return target;
      }
      case 'O': {
        const cls = n[1] as string | null;
        const proto = cls === null ? Object.prototype : cls === '-' ? null : classProto(cls);
        if (proto === undefined) throw new PersistError(`the class ${String(cls)} is not registered in this build`, pathText());
        const same = typeof shell === 'object' && shell !== null && Object.getPrototypeOf(shell) === proto;
        let fresh: object | null = null;
        if (!reuse(same)) {
          // an object made by a registered recipe while the game ran: the rebuilt world has none here, so make it again from its saved arguments
          const at = n.indexOf('$recipe', 2);
          if (at >= 2 && at % 2 === 0) {
            path.push('$recipe');
            const made = value(n[at + 1], undefined) as unknown[];
            path.pop();
            const make = recipeOf(made[0] as string);
            if (make === undefined) throw new PersistError(`the recipe ${String(made[0])} is not registered in this build`, pathText());
            fresh = make(...made.slice(1));
            matchChildren(n, fresh);
          } else fresh = Object.create(proto) as object;
        }
        const target = (fresh ?? shell) as Record<string, unknown>;
        claimed.add(target);
        made.set(index, target);
        const skip = proto === null ? undefined : transientOf(proto);
        const label = env.label?.(target);
        const keep = new Set<string>();
        for (let i = 2; i < n.length; i += 2) {
          const raw = n[i] as string;
          const enumerable = !raw.startsWith('~');
          const key = enumerable ? raw : raw.slice(1);
          keep.add(key);
          const enc = n[i + 1];
          path.push(label === undefined ? key : `(${label}).${key}`);
          const d = Object.getOwnPropertyDescriptor(target, key);
          if (Array.isArray(enc) && enc[0] === 'g') {
            if (d === undefined || (d.get === undefined && d.set === undefined)) throw new PersistError('the saved world has an accessor here that the rebuilt world does not', pathText());
          } else {
            const old = d !== undefined && d.get === undefined && d.set === undefined ? d.value : undefined;
            const v = value(enc, old);
            if (d !== undefined && d.writable === true && d.enumerable === enumerable) (target as Record<string, unknown>)[key] = v;
            else if (d === undefined || d.configurable === true) Object.defineProperty(target, key, { value: v, writable: true, enumerable, configurable: true });
            else throw new PersistError('a read-only field of the rebuilt world cannot be restored', pathText());
          }
          path.pop();
        }
        for (const key of Object.getOwnPropertyNames(target)) {
          if (keep.has(key) || skip?.has(key) === true) continue;
          const d = Object.getOwnPropertyDescriptor(target, key) as PropertyDescriptor;
          if (d.configurable !== true) { path.push(key); throw new PersistError('the rebuilt world has a field the saved world did not, and it cannot be removed', pathText()); }
          delete target[key];
        }
        if (proto !== null && skip !== undefined) transientResetOf(proto)?.(target);
        return target;
      }
      default:
        throw new PersistError(`unknown node kind ${String(n[0])}`, pathText());
    }
  };

  path.push('root');
  const root = graph.root as readonly unknown[];
  if (!Array.isArray(root) || root[0] !== 'r') throw new PersistError('the root is not an object', 'root');
  match(root, roots);
  node(root[1] as number, roots);
}
