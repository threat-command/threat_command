import type { RulesetInput } from '../../src';
/** The team's own wave script of each difficulty: set the wave flag at an escalation level, launch it every period, clear the launch flag a second later. */
export declare const AI_PLAN: {
    /** Escalation: +1 every `periodSeconds`. */
    readonly escalationSeconds: {
        readonly easy: 20;
        readonly normal: 10;
        readonly hard: 10;
    };
    /** The wave flag rises when the escalation counter reaches this. */
    readonly waveAt: {
        readonly easy: 5;
        readonly normal: 3;
        readonly hard: 1;
    };
    /** The launch flag is raised this often once the wave flag is up. */
    readonly launchSeconds: {
        readonly easy: 21;
        readonly normal: 9;
        readonly hard: 3;
    };
    readonly gift: 2200;
};
/** Adds the templates this work package's tests need. Applied by skirmishEngine.ts after `fixture:skirmish`; it only adds. */
export declare function extendWithA(ruleset: RulesetInput): RulesetInput;
