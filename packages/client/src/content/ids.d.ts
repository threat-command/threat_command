/** The namespace of an id (`pk` for `pk.Tank`), or null for an id without one. */
export declare function namespaceOf(id: string): string | null;
/** An id without its namespace (`Tank` for `pk.Tank`); an id with none is returned as it is. */
export declare function localName(id: string): string;
/** A name in a namespace: `pk` and `Tank` give `pk.Tank`; a name that already holds a dot is an id and stays as it is. */
export declare function qualify(namespace: string, name: string): string;
