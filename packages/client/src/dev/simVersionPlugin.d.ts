import type { Plugin } from 'vite';
export declare const SIM_VERSION_ID = "virtual:gen-sim-version";
/** The sim, the pack schemas and compile it reads, and the worker host (its own part of a checkpoint). Tests do not count. */
export declare const SIM_VERSION_DIRS: readonly string[];
export declare const SIM_VERSION_FILES: readonly string[];
/** Content hash of the sim build, 16 hex digits. */
export declare function simVersionHash(repoRoot: string): string;
export declare function simVersionPlugin(repoRoot: string): Plugin;
