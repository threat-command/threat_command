/** The three packs a game's data lives in, by directory name: the ruleset, the maps and the skin (models, textures, sounds, UI documents). */
export interface PackLayout {
    readonly rules: string;
    readonly maps: string;
    readonly skin: string;
}
/** An entry of an explicit side list: the key the page and the URL know it by (default: the faction id) and the ruleset faction. Label and family come from the ruleset. */
export interface SideEntry {
    readonly key?: string;
    readonly faction: string;
}
/** `'ruleset'` offers every playable faction of the ruleset in its order; a list offers exactly those factions in that order. */
export type SideSpec = 'ruleset' | readonly SideEntry[];
/** A skirmish mode the game offers per player (`setup.modes`): the setup's key, the label, and the player upgrade the sim grants at the start. */
export interface ModeEntry {
    readonly key: string;
    readonly label: string;
    readonly upgrade: string;
}
/** The mode table the sim is given (`SkirmishSetup.modeUpgrades`): each mode key to the player upgrade it grants. */
export declare const modeUpgradeTable: (modes: readonly ModeEntry[]) => Record<string, string>;
/** A general a faction offers (`setup.generals`): the setup's key, the ruleset faction that may take it, the label, and the player upgrade the sim grants at the start. Standard is no entry; `random` is reserved. */
export interface GeneralEntry {
    readonly key: string;
    readonly faction: string;
    readonly label: string;
    readonly upgrade: string;
}
/** The general table the sim is given (`SkirmishSetup.generalUpgrades`): each general key to the player upgrade it grants. */
export declare const generalUpgradeTable: (generals: readonly GeneralEntry[]) => Record<string, string>;
export type UiKind = 'wnd' | 'html';
export interface ContentSet {
    /** The game's id (`zh`, `test-native`). */
    readonly id: string;
    readonly label: string;
    /** The namespace of the game's ruleset ids (`zh` for `zh.AmericaTankCrusader`). */
    readonly namespace: string;
    readonly layout: PackLayout;
    /** The roster file stem (`content/rosters/<roster>.json`) a match plays, or null for no roster filter. */
    readonly roster: string | null;
    /** `?roster=<alias>` to a roster file stem. */
    readonly rosterAliases: Readonly<Record<string, string>>;
    /** The map the setup screens select first: a full map id, or null for the first the map list offers. */
    readonly defaultMap: string | null;
    readonly sides: SideSpec;
    /** The skirmish modes a player picks from, in the order the setup lists them; empty for a game without modes. The first is the default. */
    readonly modes: readonly ModeEntry[];
    /** The generals a faction offers (Standard is no entry); empty for a game without generals. A faction with entries here takes a general and no mode. */
    readonly generals: readonly GeneralEntry[];
    /** The UI the game starts in: `wnd` is a game that brings EA-style `.wnd` layouts; everything else uses the HTML UI. `?ui=` overrides it. */
    readonly ui: {
        readonly kind: UiKind;
        readonly fallback: 'html';
    };
    /** How the front door offers the game: a `card`, or `none` (reachable by neither card nor `?game=`: a game the page cannot boot yet, such as the headless test game). */
    readonly frontDoor: 'card' | 'none';
    /** The camera's height limits above the ground, or null for each to keep Zero Hour's (`MinCameraHeight` 120, `MaxCameraHeight` 310). */
    readonly camera: {
        readonly minHeight: number | null;
        readonly maxHeight: number | null;
    };
}
/** Reads the fields of a `gen.game/0` manifest the page uses. Throws a message that names the manifest and the field. */
export declare function contentSetOf(manifest: unknown): ContentSet;
/** A map id as the URL gives it: a bare slug is a map of this game's namespace, an id with a dot is taken as it is. */
export declare function mapIdOf(content: ContentSet, raw: string): string;
/** The content set the page is playing. Set once, when the page decides which game it is (the front door, or the default). */
export declare function setActiveContentSet(c: ContentSet | null): void;
export declare function activeContentSet(): ContentSet;
/** Whether a content set is active (code that can run before the game is chosen asks first). */
export declare function hasActiveContentSet(): boolean;
