export interface TarLimits {
    /** Whole archive, bytes. */
    maxBytes: number;
    maxEntries: number;
    /** One member, bytes. */
    maxMember: number;
}
export declare const TCMAP_LIMITS: TarLimits;
/** A member name: no path, no `..`, nothing but these characters. */
export declare const MEMBER_NAME: RegExp;
export declare class TarError extends Error {
    constructor(message: string);
}
export declare function writeTar(files: Readonly<Record<string, Uint8Array>>): Uint8Array;
/** Reads a tar. Refuses links, devices, directories, extended headers, names with a path, an unknown checksum, and any size past the limits, naming what it saw. */
export declare function readTar(bytes: Uint8Array, limits?: TarLimits): Record<string, Uint8Array>;
