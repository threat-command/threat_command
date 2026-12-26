// The editor's way in (docs/plans/maps-2050.md 5.1): `?game=2050&editor=<ref>`, a mode of the game app. `main.ts` hands the booted App here when the URL has `editor`.
//   editor=new            a map generated from `&seed=<n>` (default 1) and `&mapsize=S|M|L|XL`, untitled and unsaved
//   editor=seed:<n>       the same, with the seed in the value
//   editor=core:<slug>    a core map, opened as a copy of the player's own (the core map is never changed)
//   editor=mine:<id>      one of the player's saved maps
//   editor=draft:<uuid>   an autosave
// Zero Hour maps are not editable (MAP-Q7): the editor reads `gen.map-src/0` only, and a session makes no request for Zero Hour data.
import type { EditorSeam } from './seam';
import type { EditorSession } from './session';
import { reportSources } from '../report/facts';

export function editorRef(params: URLSearchParams): string | null {
  const v = params.get('editor');
  return v === null ? null : v === '' ? 'new' : v;
}

/** What the App gives the editor. */
export interface EditorHost { editorSeam(): EditorSeam }

export async function startEditor(app: EditorHost, params: URLSearchParams): Promise<EditorSession> {
  const ref = editorRef(params);
  if (ref === null) throw new Error('startEditor needs ?editor=');
  if (params.get('game') !== '2050') throw new Error('the map editor is part of the 2050 game: add game=2050 (Zero Hour maps cannot be edited)');
  const seam = app.editorSeam();
  // WP-4F: the editor is part of the 2050 game and wears its theme (ui/theme2050/theme.css sets the editor's own custom properties)
  await import('../ui/theme2050/theme.css');
  document.documentElement.dataset.gameTheme = 'u2050';
  const { EditorSession } = await import('./session');
  const session = await EditorSession.start(seam, params, ref);
  const { mountEditorUi } = await import('./ui/index');
  mountEditorUi(seam.root, session, { openedFrom: ref, ...(params.get('edscreen') === 'library' ? { screen: 'library' as const } : {}) });
  // browser QA drives the session from the console (dev server only)
  if (import.meta.env.DEV) (window as unknown as { __editor: EditorSession }).__editor = session;
  // the issue reporter's summary of the open document
  reportSources.editor = () => { const s = session.state(); return { mapId: s.mapId, title: s.title, generated: s.generated, persisted: s.persisted, dirty: s.dirty, logicHash: s.logicHash, revision: s.revision, tool: s.tool, status: s.status, selection: s.selectionText, players: s.players, errors: s.validation?.errors.length ?? null, testPlay: s.testPlay }; };
  return session;
}
