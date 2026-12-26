// Save/load stage 2 (docs/plans/save-load.md section 10, decision SL-D9): the classes whose instances a checkpoint may hold.
// A checkpoint names a class instance by its registered name and rebuilds one the fresh world does not already have with
// `Object.create(prototype)` plus its saved fields (the constructor does not run). Every class in the sim source must be
// registered here or listed as stateless in the capture check (tests/persist/captures.test.ts), so a new class cannot be
// forgotten: an unregistered instance in a checkpoint stops the save, naming the class and where it was found.
// persist-file: setup - the checkpoint registries, filled when the modules load

const byName = new Map<string, object>();
const byProto = new Map<object, string>();
/** Per prototype: own fields that are derived caches, kept from the fresh world's object on a load and never saved (each listed with its reason at the call). */
const transient = new Map<object, ReadonlySet<string>>();

type Ctor = abstract new (...args: never[]) => unknown;

/**
 * Registers classes for checkpoints, by their own name (`Class.name`); `names` overrides it for a class whose name is not unique.
 * Registering the same class twice is harmless; two classes under one name is an error.
 */
export function persistClasses(...classes: Ctor[]): void {
  for (const c of classes) persistClassAs(c.name, c);
}

export function persistClassAs(name: string, c: Ctor): void {
  // a bundle that minifies without keeping names gives every class a short or empty name; say so rather than report a clash
  if (name === '') throw new Error('persist: a class has no name (a minified bundle must keep names: keepNames)');
  const proto = c.prototype as object;
  const had = byName.get(name);
  if (had !== undefined && had !== proto) throw new Error(`persist: two classes are registered as "${name}"`);
  byName.set(name, proto);
  byProto.set(proto, name);
}

/**
 * Fields of a registered class that a checkpoint neither saves nor restores: a derived cache the class rebuilds itself, or a value set again before every use.
 * `reset` (optional) runs on every instance a load restores, to empty such a cache (the rebuilt object's cache describes the fresh world, not the saved one).
 * Use only for values that cannot change results.
 */
export function persistTransient<T extends object>(c: abstract new (...args: never[]) => T, fields: readonly string[], reset?: (o: T) => void): void {
  transient.set(c.prototype as object, new Set(fields));
  if (reset !== undefined) resets.set(c.prototype as object, reset as (o: object) => void);
}
const resets = new Map<object, (o: object) => void>();
export const transientResetOf = (proto: object): ((o: object) => void) | undefined => resets.get(proto);

export const classNameOf = (proto: object): string | undefined => byProto.get(proto);
export const classProto = (name: string): object | undefined => byName.get(name);
export const transientOf = (proto: object): ReadonlySet<string> | undefined => transient.get(proto);
/** Every registered name (the capture check compares it with the classes the source declares). */
export const registeredClassNames = (): string[] => [...byName.keys()].sort();

/**
 * Makes a closure's state record reachable (decision SL-D9): `holder` is the object the closures belong to (a component, a slot, a service), `state`
 * the one record they keep their changing values in. The checkpoint saves it as the holder's `$state` field and a load writes the saved values into
 * the rebuilt holder's record, which its closures still hold. Returns `holder`.
 */
export function withState<T extends object>(holder: T, state: object): T {
  // a holder may carry several records (a wrapper adds its own to a component another factory built): `$state`, `$state1`, ... in the order they were added
  let key = '$state';
  for (let i = 1; Object.prototype.hasOwnProperty.call(holder, key); i++) key = `$state${i}`;
  Object.defineProperty(holder, key, { value: state, enumerable: true, writable: true, configurable: true });
  return holder;
}

const recipes = new Map<string, (...args: never[]) => object>();

/**
 * A factory of closure objects made while the game runs (an AI behaviour, a timer handle): registered under `name`, and every object it returns
 * remembers how it was made (`$recipe`: the name and the arguments). A load that finds such an object in a checkpoint, where the rebuilt world has
 * none, calls the factory again with the saved arguments to rebuild its closures, then writes the saved state in (decision SL-D9). The arguments
 * must be what a checkpoint can hold: data, ids, objects of the world.
 */
export function recipe<A extends unknown[], R extends object>(name: string, make: (...args: A) => R): (...args: A) => R {
  if (recipes.has(name)) throw new Error(`persist: two recipes are registered as "${name}"`);
  recipes.set(name, make as unknown as (...args: never[]) => object);
  return (...args: A): R => {
    const made = make(...args);
    // the arguments rebuild the closures only: whatever the object keeps of them that can change (a path it copied, a team's shared target) is in its own
    // record (`withState`), which the load writes in afterwards
    Object.defineProperty(made, '$recipe', { value: [name, ...args], enumerable: true, writable: true, configurable: true });
    return made;
  };
}

export const recipeOf = (name: string): ((...args: unknown[]) => object) | undefined => recipes.get(name) as ((...args: unknown[]) => object) | undefined;

const constants = new Map<string, object>();
const constantNames = new Map<object, string>();

/**
 * A module-level object that state may refer to but that is not state itself (a shared stateless AI behaviour such as `IDLE_AI`): a checkpoint writes
 * it as its name and a load finds the same object of this build. Registering an object that changes is a mistake the conformance check reports.
 */
export function persistConstant<T extends object>(name: string, value: T): T {
  const had = constants.get(name);
  if (had !== undefined && had !== value) throw new Error(`persist: two constants are registered as "${name}"`);
  constants.set(name, value);
  constantNames.set(value, name);
  return value;
}

export const constantNameOf = (v: object): string | undefined => constantNames.get(v);
export const constantOf = (name: string): object | undefined => constants.get(name);
