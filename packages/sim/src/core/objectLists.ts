// Lists of the world's objects by owner, by template and by component type, each in ascending id like `World.objects()` (docs/plans A6: a range query or a sweep that only
// concerns one owner, one template or the objects that carry one component type no longer walks the whole table).
//
// Derived state: nothing here is hashed or saved. A list is built from the object table the first time it is asked for, then kept right by the world's own calls (`added` at
// create, `removed` when the destroyed objects leave the table, `ownerChanged` in `changeOwner`). The lists follow one table array and its length; when the world's table is
// another array (a load swaps it) or has another length (something changed it behind these calls), every list is dropped and the next ask rebuilds it from the table.
// A returned list is live: a call that creates, removes or hands over an object changes it, so do not keep one across such a call.

import type { SimObject } from '../contracts';
import { persistClasses } from '../persist/registry';

type Kind = 'owner' | 'template' | 'component';

/** The keys of one kind an object is listed under (a component type once, however many of that type the object has). */
function eachKey(kind: Kind, o: SimObject, f: (key: string | number) => void): void {
  if (kind === 'owner') f(o.owner);
  else if (kind === 'template') f(o.template.id);
  else {
    const cs = o.components;
    for (let i = 0; i < cs.length; i++) {
      const t = (cs[i] as { type: string }).type;
      let seen = false;
      for (let j = 0; j < i; j++) if ((cs[j] as { type: string }).type === t) { seen = true; break; }
      if (!seen) f(t);
    }
  }
}

function hasKey(kind: Kind, o: SimObject, key: string | number): boolean {
  if (kind === 'owner') return o.owner === key;
  if (kind === 'template') return o.template.id === key;
  return o.components.some((c) => c.type === key);
}

/** Index of the first element whose id is at least `id`. */
function lowerBound(list: readonly SimObject[], id: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((list[mid] as SimObject).id < id) lo = mid + 1; else hi = mid;
  }
  return lo;
}

function insertSorted(list: SimObject[], o: SimObject): void {
  if (list.length === 0 || (list[list.length - 1] as SimObject).id < o.id) list.push(o);
  else list.splice(lowerBound(list, o.id), 0, o);
}

function removeSorted(list: SimObject[], o: SimObject): void {
  const i = lowerBound(list, o.id);
  if (list[i] === o) list.splice(i, 1);
}

const EMPTY: readonly SimObject[] = [];

export class ObjectLists {
  /** The table the lists follow, and its length when they last agreed with it. */
  private table: readonly SimObject[] | null = null;
  private size = 0;
  private readonly lists: Record<Kind, Map<string | number, SimObject[]>> = { owner: new Map(), template: new Map(), component: new Map() };

  /** The objects of `table` under `key` of `kind`, ascending id. Built from `table` on first ask. */
  get(table: readonly SimObject[], kind: Kind, key: string | number): readonly SimObject[] {
    this.follow(table);
    const lists = this.lists[kind];
    let list = lists.get(key);
    if (list === undefined) {
      list = [];
      for (const o of table) if (hasKey(kind, o, key)) list.push(o);
      lists.set(key, list);
    }
    return list.length === 0 ? EMPTY : list;
  }

  /** Makes the lists agree with `table`: they are dropped when it is not the table they follow. */
  private follow(table: readonly SimObject[]): void {
    if (table === this.table && table.length === this.size) return;
    this.drop();
    this.table = table;
    this.size = table.length;
  }

  private drop(): void {
    for (const m of Object.values(this.lists)) m.clear();
    this.table = null;
    this.size = 0;
  }

  /** Whether the lists are right for `table` as it was before the change the caller reports (same array, same length). */
  private current(table: readonly SimObject[], length: number): boolean {
    return table === this.table && length === this.size;
  }

  /** `obj` was just appended to `table` (its ids ascend, so it goes last). */
  added(obj: SimObject, table: readonly SimObject[]): void {
    if (this.table === null) return; // nothing was asked for yet, so there is nothing to keep right
    if (!this.current(table, table.length - 1)) { this.drop(); return; }
    this.size = table.length;
    for (const kind of KINDS) {
      const lists = this.lists[kind];
      if (lists.size === 0) continue;
      eachKey(kind, obj, (k) => { const l = lists.get(k); if (l !== undefined) insertSorted(l, obj); });
    }
  }

  /** `gone` left the table: `before` was the table, `after` is the one that replaces it. */
  removed(gone: readonly SimObject[], before: readonly SimObject[], after: readonly SimObject[]): void {
    if (this.table === null) return;
    if (!this.current(before, before.length)) { this.drop(); return; }
    for (const kind of KINDS) {
      const lists = this.lists[kind];
      if (lists.size === 0) continue;
      for (const obj of gone) eachKey(kind, obj, (k) => { const l = lists.get(k); if (l !== undefined) removeSorted(l, obj); });
    }
    this.table = after;
    this.size = after.length;
  }

  /** `obj.owner` was just changed from `from`; `obj` is in `table`. */
  ownerChanged(obj: SimObject, from: number, table: readonly SimObject[]): void {
    if (this.table === null) return;
    if (!this.current(table, table.length)) { this.drop(); return; }
    const lists = this.lists.owner;
    const old = lists.get(from);
    if (old !== undefined) removeSorted(old, obj);
    const now = lists.get(obj.owner);
    if (now !== undefined) insertSorted(now, obj);
  }
}

const KINDS: readonly Kind[] = ['owner', 'template', 'component'];

// Save/load stage 2: the class is registered like every class of the sim; the lists are derived state of the world's closure and are never written into a checkpoint.
persistClasses(ObjectLists);
