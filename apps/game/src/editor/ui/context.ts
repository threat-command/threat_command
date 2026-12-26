// What the editor's screens share (MK-9): the session's API, the screens' own state (which section, screen and dialog are up), and the few actions every panel can start.
import type { EditorApi, EditorState } from '../api';
import type { LibraryTab } from './library';
import type { SectionId } from './palette';
import type { ShareRun } from './share';

export type Screen = 'edit' | 'library' | 'generate';
export type Dialog = null | 'save' | 'saveAs' | 'testPlay' | 'shortcuts' | 'share';
export type ThemeName = 'field' | 'paper';

export interface UiState {
  section: SectionId;
  screen: Screen;
  dialog: Dialog;
  libraryTab: LibraryTab;
  theme: ThemeName;
  /** Right panel sections the player folded. */
  folded: string[];
  /** How the open map was opened, so Generate's Cancel can open it again. */
  openedFrom: string;
  /** The view bar's AI toggles (the AI section shows the paths while it is open, whatever these say). */
  aiPaths: boolean;
  aiLanes: boolean;
}

export interface UiContext {
  readonly api: EditorApi;
  readonly root: HTMLElement;
  readonly ui: UiState;
  state(): EditorState;
  setUi(patch: Partial<UiState>): void;
  /** Runs an async action; a failure shows as a message, not a console line. */
  run(p: Promise<unknown>, what: string): void;
  toast(text: string, tone?: 'info' | 'ok' | 'error'): void;
  /** Opens a map from the library (asks first when the open map has unsaved changes). */
  openMap(ref: string): void;
  /** Leaves the editor through the front door (asks first when the map has unsaved changes). */
  changeGame(): void;
  /** WP-4F: leaves the editor for the 2050 game's main menu (asks first when the map has unsaved changes). */
  mainMenu(): void;
  /** Opens the 2050 skirmish setup on the saved map, so it is played with the real factions (saves first when it must). */
  playInSkirmish(): void;
  /** Asks a yes / no question in the editor's own dialog. */
  confirm(o: { title: string; body: string; yes: string; no?: string; danger?: boolean }): Promise<boolean>;
  /**
   * Shows how an import, a restore or a backup went, in the editor's own dialog. Returns a function that shows a newer state of the same run (the dialog is live while maps
   * are checked); `onClose` runs when the player closes it.
   */
  report(run: ShareRun, onClose?: () => void): (run: ShareRun) => void;
}
