// Ruleset ids are `<namespace>.<Name>`: the namespace is the pack's own (letters and digits, in practice lower-case), so two games never share an id. The engine reads ids whole; where a screen
// wants the plain name it strips the namespace here, whatever the game, instead of knowing one game's prefix (docs/plans/two-paths.md, B6 and B9).

const NAMESPACE = /^[A-Za-z][A-Za-z0-9]*\./;

/** The namespace of an id (`pk` for `pk.Tank`), or null for an id without one. */
export function namespaceOf(id: string): string | null {
  const m = NAMESPACE.exec(id);
  return m === null ? null : m[0].slice(0, -1);
}

/** An id without its namespace (`Tank` for `pk.Tank`); an id with none is returned as it is. */
export function localName(id: string): string {
  return id.replace(NAMESPACE, '');
}

/** A name in a namespace: `pk` and `Tank` give `pk.Tank`; a name that already holds a dot is an id and stays as it is. */
export function qualify(namespace: string, name: string): string {
  return name.includes('.') ? name : `${namespace}.${name}`;
}
