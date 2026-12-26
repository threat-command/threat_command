import type { RulesetInput } from '../../src';
/** `ai.jet` config of a runway jet (`runway` true) or a helicopter (false). */
export declare const jetConfig: (runway: boolean, over?: Record<string, unknown>) => {
    autoAcquire: {
        whenIdle: boolean;
        stealthed: boolean;
        notWhileAttacking: boolean;
        attackBuildings: boolean;
    };
    moodCheckRateMs: number;
    forbidPlayerCommands: boolean;
    turretsLinked: boolean;
    turrets: never[];
};
export declare function extendWithB(ruleset: RulesetInput): RulesetInput;
