// Owner: WP-D (The original UI and shell). The link from today's HTML screens to the `.wnd` shell (orchestrator-approved seam (c), docs/client/look-seams.md): app.ts keeps
// calling `StartScreen.show`, `SetupScreen.show/busy/hide` and `EndScreen.show/hide` with the data only it has (the map list, previews, load progress, the game's numbers), and
// those views also post it here. In `?ui=html` nothing listens and nothing changes. The link keeps the latest state of each screen, so a `.wnd` UI that attaches late (it loads
// lazily) still sees what is showing.
import type { MinimapImage } from '@threat-command/client/map/minimapBake';
import type { PreviewMarks } from '@threat-command/client/ui/previewMarks';
import type { SkirmishMapChoice } from '@threat-command/client/ui/skirmishChoice';
import type { SetupModel } from '@threat-command/client/ui/skirmishSetup';
import type { Outcome, PlayerStats } from '@threat-command/client/ui/endStats';

export interface StartInfo { note: string; needsData: boolean; onSkirmish(): void; onOpenFolder(): void }
export interface SetupInfo {
  maps: readonly SkirmishMapChoice[];
  /** The maps that are not EA's (the Custom Maps list); `maps` is the official list. */
  customMaps: readonly SkirmishMapChoice[];
  current: string | undefined;
  initial: SetupModel | undefined;
  onStart(model: SetupModel): void;
  preview(mapId: string): Promise<{ image: MinimapImage; starts: { x: number; y: number }[]; marks?: PreviewMarks } | null>;
  onBack(): void;
}
export interface EndRowInfo { player: number; name: string; color: string; stats: PlayerStats; winner: boolean; you: boolean }
export interface EndInfo { outcome: Outcome; tick: number; rows: readonly EndRowInfo[]; onWatch(): void; onSetup(): void }

export type ShellLinkEvent =
  | { kind: 'start'; info: StartInfo | null }
  | { kind: 'setup'; info: SetupInfo | null }
  | { kind: 'busy'; text: string | null }
  | { kind: 'end'; info: EndInfo | null };

class ShellLink {
  start: StartInfo | null = null;
  setup: SetupInfo | null = null;
  busy: string | null = null;
  end: EndInfo | null = null;
  private listener: ((e: ShellLinkEvent) => void) | null = null;
  /** True while a `.wnd` UI draws the shell: the HTML screens stay hidden (CSS `html[data-wnd-shell]`). */
  active = false;

  post(e: ShellLinkEvent): void {
    if (e.kind === 'start') this.start = e.info;
    else if (e.kind === 'setup') this.setup = e.info;
    else if (e.kind === 'busy') this.busy = e.text;
    else this.end = e.info;
    this.listener?.(e);
  }

  listen(fn: ((e: ShellLinkEvent) => void) | null): void { this.listener = fn; }
}

export const shellLink = new ShellLink();
