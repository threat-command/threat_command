// The Save and Save as dialog's model (MK-9, docs/plans/maps-2050.md 5.3 "Save / Save as"): the name rule, the identity shown, where the map goes, and the warnings, in plain
// sentences. Pure, so Node tests pin when saving is refused and what it warns about.
import type { EditorState } from '../api';

export type SaveMode = 'save' | 'saveAs';

export interface SaveModel {
  heading: string;
  /** The name as typed, and why it cannot be used (null when it can). */
  titleError: string | null;
  /** The map's identity: the short `logicHash` the compiler gives it. */
  identity: string;
  identityNote: string;
  /** The id the map is stored under. */
  idLine: string;
  where: string;
  warnings: string[];
  /** A reason saving is impossible here, or null. */
  blocker: string | null;
  canSave: boolean;
  action: string;
}

export const TITLE_MAX = 60;

export function titleError(title: string): string | null {
  const t = title.trim();
  if (t === '') return 'A map needs a name.';
  if (t.length > TITLE_MAX) return `Keep the name under ${TITLE_MAX} characters.`;
  return null;
}

export function saveModel(s: Pick<EditorState, 'title' | 'mapId' | 'logicHash' | 'persisted' | 'storeLabel' | 'storeWritable' | 'validation' | 'dirty'>, mode: SaveMode, title: string): SaveModel {
  const err = titleError(title);
  const errors = s.validation?.errors.length ?? 0;
  const warnings: string[] = [];
  if (errors > 0) warnings.push(`This map has ${errors} ${errors === 1 ? 'problem' : 'problems'} and cannot be played until ${errors === 1 ? 'it is' : 'they are'} fixed. You can still save it.`);
  if (s.validation?.stale === true) warnings.push('The map changed since the last check. Saving checks it again.');
  if (mode === 'save' && !s.persisted) warnings.push('This map has not been saved before: it is saved as a new map.');
  const blocker = s.storeWritable ? null : `${s.storeLabel} cannot be written to, so maps cannot be saved here.`;
  return {
    heading: mode === 'save' ? 'Save map' : 'Save as a new map',
    titleError: err,
    identity: s.logicHash === null ? 'not computed yet' : s.logicHash.slice(0, 12),
    identityNote: 'The identity changes whenever the ground, the starts or the objects change. A test game and a replay name the map by it.',
    idLine: mode === 'save' && s.persisted ? s.mapId : 'A new id is made from the name.',
    where: `Saved to ${s.storeLabel}.`,
    warnings,
    blocker,
    canSave: err === null && blocker === null,
    action: mode === 'save' ? 'Save' : 'Save as new map',
  };
}
