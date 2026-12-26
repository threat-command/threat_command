// What the 2050 shell needs of the App (WP-4F), as one narrow interface: the real App satisfies it, and the tests can hand in a recorder. Everything the shell does to the game goes
// through these: the screens' theme hooks, the UI host's bridge (pause, the options ports, exit to the menu), the control bar, and the three calls that put a map on screen.
import type { CameoBook } from '@threat-command/client/ui/cameoBook';
import type { Keymap } from '@threat-command/client/input/keymap';
import type { SimEvent } from '@threat-command/sim';
import type { CameoImages } from '../cameoImages';
import type { DoctrineNumbers } from '@threat-command/client/ui/battlePlanModel';
import type { ContentSet } from '@threat-command/client/content/contentSet';
import type { ContentSource } from '../../data/contentSource';
import type { AltSkins } from '../../games/altSkins';
import type { ControlBar } from '../controlBar';
import type { ThemedEndScreen } from '../endScreen';
import type { ThemedStartScreen } from '../startScreen';
import type { UiHost } from '../host';
import type { CameraPose, RulesSkirmishSetup } from '../../app';
import type { ProfilePort } from '../../profile/port';
import type { ReplayPort } from '../../replay/port';
import type { SaveService } from '../../save/saveService';
import type { SaveStart } from '../../save/types';
import type { DefaultKind } from '../../input/defaultGroups';
import type { Pose } from '../../sim/snapshotStore';
import type { ShownArea } from './campaign/areas';
import '../wnd/ports';

export interface ShellHost {
  altSkins: AltSkins | null;
  readonly content: ContentSet;
  /** A mod changes the game being played (a challenge then keeps no medal). Absent in a host without mods. */
  readonly modded?: boolean;
  readonly uiHost: UiHost;
  readonly controlBar: ControlBar;
  /** The keys the player's keymap answers (K2: a command button's automatic hotkey never takes one of them). */
  boundKeys?(): ReadonlySet<string>;
  readonly startScreen: { themed: ThemedStartScreen | null };
  readonly endScreen: { themed: ThemedEndScreen | null; hide(): void };
  /** `isPaused`: the game is paused by its own Pause (Space), not by a shell screen: the Field Manual leaves such a game paused when it closes. */
  readonly hud: { readonly root: HTMLElement; say(text: string, ms?: number): void; readonly isPaused?: boolean };
  /** The keys in force (`@threat-command/client/input/keymap`): the Field Manual's key and the key labels its pages show. */
  readonly keymap?: Keymap;
  /** The 2050 shell's tap on the game's events (the first-time tips read them): the event, the viewer's player index and who owns an object. */
  eventTap?: ((e: SimEvent, viewer: number, ownerOf: (object: number) => number | undefined) => void) | null;
  beginRulesSkirmishOn(source: ContentSource, mapId: string, params: URLSearchParams, setup?: RulesSkirmishSetup): Promise<void>;
  /** Ways to win: the person gives up the match (the `surrender` command for the local player). Absent in a host that cannot send it; the Escape menu then offers no Surrender. */
  surrender?(): void;
  /** A start that failed after its art began: no match is left for its unit art retries (the App's own setup failure and leaving a match do the same). */
  endArtRetries?(): void;
  showBackdrop(source: ContentSource, mapId: string): Promise<{ width: number; height: number }>;
  setCameraPose(pose: CameraPose | null): void;
  /** Puts the camera over a point of the map (a campaign mission's `camera` action, docs/plans/campaign-act1.md section 1, row 13). Absent in a host that cannot. */
  centerCamera?(x: number, y: number): void;
  /** The shell's cameo book and the ruleset's doctrine numbers, for the power UI the App draws (shortcut bar, promotion button, toasts). */
  setThemedArt?(book: CameoBook, images: CameoImages, doctrines: DoctrineNumbers | null): void;
  /** The control groups (the HUD shows them in the selection plate) and the latest snapshot they are counted against. */
  readonly groups: { members(n: number): readonly number[] };
  readonly client: { readonly store: { readonly cur: ReadonlyMap<number, Pose>; readonly prev?: ReadonlyMap<number, Pose> } };
  /** The guided first game's rings on the map: circles in world units (centre and radius), drawn every frame until set again; an empty list clears them. */
  setCoachMarks?(marks: readonly { x: number; y: number; radius: number }[]): void;
  /** A campaign mission's shown areas (docs/plans/campaign-act2.md R1): rings on the ground and the radar, drawn every frame until set again; an empty list clears them. */
  setMissionAreas?(areas: readonly ShownArea[]): void;
  /** Rings the supply dock nearest the player's headquarters, or takes the ring down (the first tip card). */
  setDockRing?(on: boolean): void;
  /** What the running mission calls templates on screen; empty for none. */
  setMissionNames?(names: Readonly<Record<string, string>>): void;
  recallGroup(n: number): void;
  /** The default kinds (`input/defaultGroups.ts`) the player has a unit of: the tile of a number with no group shows its kind. */
  ownedKinds(): ReadonlySet<DefaultKind>;
  /** Save and load: the save service, and the start descriptor the next game's `beginGame` keeps (docs/plans/save-load.md). */
  readonly saves: SaveService;
  readonly replays?: ReplayPort & ProfilePort;
  pendingStart: SaveStart | null;
  /** The screens' music: the shell tells it which screen is up. */
  readonly audio?: { setScreen(screen: 'menu' | 'setup' | 'loading' | 'game' | 'score' | 'starting', outcome?: 'victory' | 'defeat'): void };
}
