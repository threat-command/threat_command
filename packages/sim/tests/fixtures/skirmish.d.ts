import type { MapArea, MapSource, MapWaypoint, Roster, RulesetInput } from '../../src';
export declare function skirmishRuleset(): RulesetInput;
/** The fixture's roster: the objects and upgrades a match with `roster: "fixture"` may build. `fx.Tank` is deliberately outside it. */
export declare const skirmishRoster: {
    readonly objects: readonly ["fx.Airfield", "fx.Barracks", "fx.ChinaAirfield", "fx.ChinaBarracks", "fx.ChinaCommandCenter", "fx.ChinaPowerPlant", "fx.ChinaSupplyCenter", "fx.CommandCenter", "fx.Dozer", "fx.HeavyTank", "fx.Heli", "fx.Jet", "fx.PowerPlant", "fx.Ranger", "fx.RedGuard", "fx.SupplyCenter", "fx.Truck", "fx.WarFactory"];
    readonly upgrades: readonly ["fx.UpgradeControlRods", "fx.UpgradeSupplyLines"];
};
export declare function skirmishRosterSets(): Roster;
/** Start positions of the two bases, world units on the 1,200 x 1,200 map. */
export declare const SKIRMISH_STARTS: readonly [{
    readonly x: 150;
    readonly y: 150;
}, {
    readonly x: 1050;
    readonly y: 1050;
}];
/** Approach paths end at the start they are named for: `Center1` leads to start 1, `Flank2` to start 2 ... three waypoints each, far end first. */
export declare function skirmishWaypoints(): MapWaypoint[];
export declare function skirmishAreas(): MapArea[];
/** The 120 x 120-cell map: flat, with the start waypoints, approach paths and areas above. */
export declare function skirmishMap(): MapSource;
/** The same map as a `gen.sim-map/0` document, for scenario files. */
export declare function skirmishSimMap(): Record<string, unknown>;
