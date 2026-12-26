// Save and load (docs/plans/save-load.md): the start descriptor a start path leaves on the App, and the viewer's state a save carries.
import type { SaveClientV1 } from '@threat-command/client/save/format';

/**
 * How a game started, so a load can start it again: `kind` names the launcher (`setup.skirmish`: the Zero Hour setup screen's model and the request drawn from it; `2050.skirmish`: the
 * 2050 setup with its resolved slots and map pick; `fixture.skirmish`: the URL parameters of `?fixture=skirmish`). `map` is what the save screens show and, when the start path
 * knows it, the map's `logicHash` the launcher checks. The rest belongs to the launcher.
 */
export type SaveStart = { kind: string; map: { id: string; label: string; logicHash: string | null } } & Record<string, unknown>;

/** The viewer's part of a save, as the App gives it and takes it back. */
export type SaveView = Omit<SaveClientV1, 'speed'>;
