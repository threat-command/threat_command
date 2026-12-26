import type { RulesetInput } from '../../src';
export declare const C6_ARMOR = "fx.zC6.Armor";
/** The exit path of the C6 barracks, object-local: out of the door at (30, 0) and on to (60, 0). */
export declare const C6_EXIT: {
    start: {
        x: number;
        y: number;
        z: number;
    };
    end: {
        x: number;
        y: number;
        z: number;
    };
};
export declare function extendWithC(ruleset: RulesetInput): RulesetInput;
