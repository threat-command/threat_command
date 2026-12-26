// Owner: P0 (Look milestone phase 0), frozen after it; WP-D fills the view it mounts. `UiHost` (docs/plans/milestone-look.md 5.7 and 9 item 6): the seam between the game and the
// original `.wnd` UI, so the game can swap `?ui=html` (today's DOM bars, created by app.ts) and `?ui=wnd` (WP-D's renderer) without editing app.ts again.
//
//   * `app.ts` creates one `UiHost` with a bridge and calls `uiHost.frame(nowMs, dt)` once per render frame;
//   * `bridge.state()` is everything the UI shows, built on demand (nothing is computed in `html` mode), and `bridge.actions` is everything a click can do: the same handlers the HTML views
//     are given;
//   * the shell raises named events through `uiHost.shellEvent(name)` (`ShellSkirmishOpened`, `ShellOptionsOpened` ...); WP-C's music director consumes them (mutation D-4, probe P15).
import type { PlayerBlock } from '@threat-command/sim';
import type { CameoBook } from '@threat-command/client/ui/cameoBook';
import type { BarCell, ButtonClick } from '@threat-command/client/ui/controlBarModel';
import type { SetupModel } from '@threat-command/client/ui/skirmishSetup';
import type { UiMode } from '@threat-command/client/look/params';
import type { UiState } from '../sim/protocol';
import type { CameoImages } from './cameoImages';
import type { SelectionFacts } from './controlBar';
import type { Minimap } from './minimap';
import { shellBus } from './shellBus';
import { mountWndUi } from './wnd/renderer';
import type { WndView } from './wnd/renderer';

export type { UiMode };

/** Everything a click can do. Each is the handler the matching HTML view is given today, so a view built on the `.wnd` layout reaches exactly the same behaviour. */
export interface UiActions {
  /** A command button of the grid (build, train, upgrade, sell, power, fire weapon ...). */
  button(cell: BarCell): void;
  cancelQueue(producer: number, entry: number): void;
  /** A general's power shortcut button, and a purchase on the promotion panel. */
  shortcut(click: Extract<ButtonClick, { kind: 'power' }>, command: string): void;
  purchaseScience(science: string): void;
  tunnelExit(passenger: number): void;
  tunnelEvacuate(): void;
  /** A click on the radar: move the camera there, or order the selection there. */
  radarLook(x: number, y: number): void;
  radarOrder(x: number, y: number): void;
  hud: { pause(paused: boolean): void; step(): void; speed(speed: number): void; tuning(): void };
  /** The shell: start the skirmish a setup describes, go back, show the setup or the start screen, leave the end screen. */
  startSkirmish(model: SetupModel): void;
  showSetup(): void;
  showStart(): void;
  openFolder(): void;
  endScreen: { watch(): void; backToSetup(): void };
}

/** What the UI shows, one frame. References, not copies: treat it as read only. */
export interface UiFrameState {
  tick: number;
  /** The match's clock is stopped, by whatever stopped it (Space, the Escape menu, the manual, a load). */
  paused: boolean;
  fps: number;
  /** The status line the HUD shows (tick, objects, fps, hash). */
  status: string;
  /** A skirmish on a stock map is running: the bar, the readouts and the context orders are live. */
  skirmishLive: boolean;
  selected: ReadonlySet<number>;
  /** The sim's answers for the selection, and the facts line built from them; null before the first answer. */
  selection: UiState | null;
  facts: SelectionFacts | null;
  /** The local player's block (money, power, radar, rank, sciences); undefined before a game. */
  player: PlayerBlock | undefined;
  /** False for a side without an energy object (GLA): no power meter. */
  usesPower: boolean | undefined;
  /** The power UI's state (shortcuts, promotion, timers, the targeting ring) and the GLA UI's (tunnel panel, hole labels, cursor badge). */
  power: unknown;
  gla: unknown;
  art: { book: CameoBook | null; images: CameoImages | null; nameOf(ref: string): string };
  outcome: 'victory' | 'defeat' | null;
  /** The setup the last game started from, for "back to setup". */
  setup: SetupModel | null;
}

export interface UiBridge {
  readonly actions: UiActions;
  state(): UiFrameState;
  /** The canvas the minimap draws into today (the radar window of the original bar draws into its own, through `minimap.setCanvas` when WP-D adds it). */
  readonly minimap: Minimap;
  /** The root every HTML view hangs under; the `.wnd` view mounts beside it. */
  readonly root: HTMLElement;
}

export interface UiView {
  /** Called once per render frame while the view is mounted. */
  frame(state: UiFrameState, dt: number): void;
  dispose(): void;
}

export interface UiHostOptions { mode: UiMode; scale: 'fit' | 'stretch'; bridge: UiBridge }

export class UiHost {
  readonly mode: UiMode;
  readonly scale: 'fit' | 'stretch';
  readonly bridge: UiBridge;
  /** The shell events raised so far, newest last (QA reads them; the music director subscribes). */
  readonly shellEvents: string[] = [];
  private readonly handlers = new Set<(name: string) => void>();
  private view: UiView | null = null;
  private wnd: WndView | null = null;
  private frames = 0;

  constructor(opts: UiHostOptions) {
    this.mode = opts.mode;
    this.scale = opts.scale;
    this.bridge = opts.bridge;
    if (this.mode === 'wnd') this.mountStub();
  }

  /** The stub view: an empty `.wnd` container and a label, so `?ui=wnd` runs without errors. WP-D replaces this with the real renderer (`ui/wnd/renderer.ts`). */
  private mountStub(): void {
    this.view = mountWndUi(this);
  }

  /** Called once per render frame by app.ts. Cheap in `html` mode. */
  frame(_nowMs: number, dt: number): void {
    this.frames++;
    if (this.view !== null) this.view.frame(this.bridge.state(), dt);
  }

  /** The shell opened a screen or did something music reacts to (`ShellSkirmishOpened`). */
  shellEvent(name: string): void {
    this.shellEvents.push(name);
    if (this.shellEvents.length > 64) this.shellEvents.shift();
    for (const h of this.handlers) h(name);
    shellBus.emit({ kind: 'hook', name });
  }

  /** The loading or score screen came up: the music plays that side's track (`side` is the skirmish choice: usa, china, gla). */
  shellScreen(screen: 'loading' | 'score', side: string): void {
    shellBus.emit({ kind: 'screen', screen, side });
  }

  onShellEvent(handler: (name: string) => void): () => void {
    this.handlers.add(handler);
    return () => { this.handlers.delete(handler); };
  }

  /** WP-D mounts its view here, replacing the stub. */
  setView(view: UiView | null): void {
    this.view?.dispose();
    this.view = view;
  }

  report(): { mode: UiMode; scale: string; frames: number; shellEvents: string[]; view: boolean } {
    return { mode: this.mode, scale: this.scale, frames: this.frames, shellEvents: [...this.shellEvents], view: this.view !== null };
  }

  dispose(): void { this.setView(null); }
}
