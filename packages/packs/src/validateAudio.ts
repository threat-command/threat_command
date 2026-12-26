// The validator and JSON Schema of `gen.audio/0` (audio.ts, docs/formats/audio.md). Described once as a table in mapSchema.ts' vocabulary, like the
// map and UI documents; tests/audioSchema.test.ts keeps the file on disk equal to the rendering.
import { arr, check, int, lit, num, obj, oneOf, render, str, tuple } from './mapSchema';
import type { T } from './mapSchema';
import type { AudioEventsV0 } from './audio';
import type { ValidationIssue, ValidationResult } from './validate';

export const AUDIO_PRIORITIES = ['lowest', 'low', 'normal', 'high', 'critical'] as const;
export const AUDIO_CONTROLS = ['loop', 'random', 'all', 'postdelay', 'interrupt'] as const;
export const AUDIO_TYPES = ['ui', 'world', 'shrouded', 'global', 'voice', 'player', 'allies', 'enemies', 'everyone'] as const;

const nonEmpty: T = { k: 'str', nonEmpty: true };
const files: T = arr(nonEmpty);

// `skin` is optional: only a skin's own catalogue (the 2050 game's) has it, as an empty marker (audio.ts AudioSkinV0)
export const AUDIO_EVENTS_TYPE: T = { ...(obj({
  schema: lit('gen.audio/0'),
  events: arr(obj({
    id: nonEmpty, kind: oneOf('sound', 'dialog'),
    files, filesMorning: files, filesEvening: files, filesNight: files, attack: files, decay: files,
    volume: num, minVolume: num, volumeShift: num, pitchShift: tuple(num, num), delayMs: tuple(int(0), int(0)), limit: int(0), loopCount: int(0),
    priority: oneOf(...AUDIO_PRIORITIES), control: arr(oneOf(...AUDIO_CONTROLS)), type: arr(oneOf(...AUDIO_TYPES)),
    minRange: num, maxRange: num, lowPassCutoff: num,
  })),
  eva: arr(obj({
    id: nonEmpty, priority: int(0), timeBetweenChecksMs: int(0), expirationTimeMs: int(-1),
    sideSounds: arr(obj({ side: nonEmpty, sounds: files })),
  })),
  misc: arr(obj({ key: nonEmpty, event: str })),
  skin: obj({}),
}) as T & { k: 'obj' }), optional: ['skin'] };

/** Schema file name to the type it renders. */
export const AUDIO_SCHEMA_FILES: Readonly<Record<string, { title: string; type: T }>> = {
  'audio.schema.json': { title: 'gen.audio/0: sound events of the skin pack', type: AUDIO_EVENTS_TYPE },
};

export function renderAudioSchema(file: string): string {
  const entry = AUDIO_SCHEMA_FILES[file];
  if (!entry) throw new Error(`no audio schema named ${file}`);
  return `${JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: entry.title, ...render(entry.type) }, null, 2)}\n`;
}

export function validateAudioEvents(v: unknown): ValidationResult<AudioEventsV0> {
  const errors: ValidationIssue[] = [];
  if (check(v, AUDIO_EVENTS_TYPE, '$', errors)) {
    const d = v as AudioEventsV0;
    for (const [what, list] of [['events', d.events], ['eva', d.eva]] as const) {
      const seen = new Set<string>();
      list.forEach((e, i) => {
        const key = e.id.toLowerCase();
        if (seen.has(key)) errors.push({ path: `$.${what}[${i}].id`, message: `duplicate id "${e.id}" (ids are case-insensitive)` });
        else if (i > 0 && key < list[i - 1]!.id.toLowerCase()) errors.push({ path: `$.${what}[${i}].id`, message: `${what} must be sorted by lowercase id; "${e.id}" is out of order` });
        seen.add(key);
      });
    }
    d.events.forEach((e, i) => {
      if (e.pitchShift[0] > e.pitchShift[1]) errors.push({ path: `$.events[${i}].pitchShift`, message: 'the minimum is above the maximum' });
      if (e.delayMs[0] > e.delayMs[1]) errors.push({ path: `$.events[${i}].delayMs`, message: 'the minimum is above the maximum' });
    });
  }
  return errors.length === 0 ? { ok: true, errors: [], value: v as AudioEventsV0 } : { ok: false, errors };
}
