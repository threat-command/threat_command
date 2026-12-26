import type { EnginePartsProvider, SimContent } from '@threat-command/sim';
import type { AnalysisHost } from '../src/analyze';
/** The ids of the two sides the host plays: players alternate, odd numbers Argent, even numbers Kiln. */
export declare const U2050_SIDES: readonly ['u2050.FactionArgent', 'u2050.FactionKiln'];
export declare const u2050FactionOf: (player: number) => string;
export declare function readU2050Rules(dir?: string): Record<string, {
    entries: unknown[];
}>;
/** The ruleset's templates, compiled once (no roster: the headless host lets the AI build whatever its plan names). */
export declare function u2050Content(): SimContent;
export declare const u2050Parts: EnginePartsProvider;
export declare function u2050Host(): AnalysisHost;
