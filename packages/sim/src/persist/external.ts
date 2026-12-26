// Save/load stage 2: the immutable graphs a checkpoint refers to instead of copying (decision SL-D10). `World.content` (the
// compiled ruleset: templates, weapon, armour and locomotor definitions, component configs ...) and `World.map` are the same
// in the fresh world a load builds, so an object of theirs that a component holds is written as its path (`templates[12]
// .components[3].config`) and found again by that path.
// persist-file: transient - the content index of one checkpoint

export type ExternalPath = readonly (string | number)[];

export interface ExternalIndex {
  pathOf(o: object): ExternalPath | undefined;
}

/** A path step through a Map: the marker, then the key. */
const MAP_KEY = '\u0001';

interface Link { parent: object | null; key: string | number; viaMap: boolean }

/** Walks `roots` breadth first and records the first path to every object (arrays, plain and class objects, Map values). */
export function indexExternal(roots: Readonly<Record<string, object>>): ExternalIndex {
  const links = new Map<object, Link>();
  const queue: object[] = [];
  const add = (v: unknown, parent: object | null, key: string | number, viaMap = false): void => {
    if (typeof v !== 'object' || v === null || links.has(v)) return;
    links.set(v, { parent, key, viaMap });
    queue.push(v);
  };
  for (const [name, o] of Object.entries(roots)) add(o, null, name);
  for (let qi = 0; qi < queue.length; qi++) {
    const o = queue[qi] as object;
    if (ArrayBuffer.isView(o) || o instanceof Set) continue; // a Set member has no stable path; content keeps none that components hold
    if (o instanceof Map) {
      for (const [k, v] of o) if (typeof k === 'string' || typeof k === 'number') add(v, o, k, true);
      continue;
    }
    if (Array.isArray(o)) {
      for (let i = 0; i < o.length; i++) add(o[i], o, i);
      continue;
    }
    for (const key of Object.keys(o)) {
      const d = Object.getOwnPropertyDescriptor(o, key);
      if (d !== undefined && d.get === undefined) add(d.value, o, key);
    }
  }
  return {
    pathOf(o: object): ExternalPath | undefined {
      let link = links.get(o);
      if (link === undefined) return undefined;
      const out: (string | number)[] = [];
      while (link !== undefined) {
        out.push(link.key);
        if (link.viaMap) out.push(MAP_KEY);
        link = link.parent === null ? undefined : links.get(link.parent);
      }
      return out.reverse();
    },
  };
}

/** The object at `path` under `roots`, or undefined. */
export function resolveExternal(roots: Readonly<Record<string, object>>, path: ExternalPath): unknown {
  let cur: unknown = roots[path[0] as string];
  for (let i = 1; i < path.length && cur !== undefined && cur !== null; i++) {
    const step = path[i] as string | number;
    if (step === MAP_KEY) {
      cur = (cur as Map<unknown, unknown>).get(path[++i]);
      continue;
    }
    cur = (cur as Record<string | number, unknown>)[step];
  }
  return cur;
}
