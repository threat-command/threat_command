// What the map editor borrows of the App (docs/plans/maps-2050.md MK-10): the scene it draws into, the look host's shared uniforms, the page root, a per-frame hook that replaces the
// game's own while the editor is up, and the test-play start and stop. The App hands this out from `editorSeam()`; the editor never reaches into the App any other way.
import type { WorldLookUniforms } from '@threat-command/client/look/worldLook';
import type { ContentSource } from '../data/contentSource';
import type { GameScene } from '../render/scene';

export interface EditorSeam {
  readonly gs: GameScene;
  readonly worldLook: WorldLookUniforms;
  readonly root: HTMLElement;
  /** While a hook is set, the App's own per-frame work, key handling and HUD are off; null gives them back. */
  setFrameHook(fn: ((dt: number) => void) | null): void;
  /** Starts the fixture skirmish on a map a content source holds (the editor's test-play). */
  beginTestPlay(source: ContentSource, mapId: string, params: URLSearchParams): Promise<void>;
  /** Ends the test game and clears its map; the editor's scene is as it was. */
  endTestPlay(): void;
  /** Pauses or resumes the test game (the test-play menu is up). */
  setTestPlayPaused(paused: boolean): void;
}
