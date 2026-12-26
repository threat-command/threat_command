import type { EnginePartsProvider, PlayerSetup, RulesetInput } from '@threat-command/sim';
import type { AnalysisHost } from '../analyze';
export interface EngineKit {
    ruleset(): RulesetInput;
    parts: EnginePartsProvider;
    /** The two sides the analysis world is made with (the AI plans are read from the ruleset, the sides only need to exist). */
    players: readonly PlayerSetup[];
}
export declare function analysisHostFromKit(kit: EngineKit): AnalysisHost;
