// Validators and JSON Schemas of gen.music/0 and gen.audio-links/0 (music.ts, docs/formats/music.md).
// Described once as tables in mapSchema.ts' vocabulary; tests/lookSchemas.test.ts keeps the files on disk equal to the rendering.
import { arr, bool, check, int, lit, nstr, num, obj, oneOf, render, nullable } from './mapSchema';
import type { T } from './mapSchema';
import type { AudioLinksV0, MusicActionV0, MusicV0 } from './music';
import { checkSortedUnique } from './validateFx';
import type { ValidationIssue, ValidationResult } from './validate';

export const MUSIC_COMPARISONS = ['lt', 'le', 'eq', 'ge', 'gt', 'ne'] as const;
export const MUSIC_CONDITION_KINDS = ['counter', 'timerExpired', 'trackHasCompleted', 'playerLostObjectType', 'playerHasObjectComparison', 'skirmishPlayerFaction', 'event'] as const;
export const MUSIC_ACTION_KINDS = ['setTrack', 'setVolume', 'setCounter', 'setTimer'] as const;

const nonEmpty: T = { k: 'str', nonEmpty: true };
const variant = (...alts: T[]): T => ({ k: 'or', of: alts });
const comparison = oneOf(...MUSIC_COMPARISONS);
const condition: T = variant(
  obj({ kind: lit('counter'), counter: nonEmpty, comparison, value: int() }),
  obj({ kind: lit('timerExpired'), timer: nonEmpty }),
  obj({ kind: lit('trackHasCompleted'), track: nonEmpty }),
  obj({ kind: lit('playerLostObjectType'), objectType: nonEmpty }),
  obj({ kind: lit('playerHasObjectComparison'), comparison, count: int(0), objectType: nonEmpty }),
  obj({ kind: lit('skirmishPlayerFaction'), faction: nonEmpty }),
  obj({ kind: lit('event'), name: nonEmpty }),
);
const action: T = variant(
  obj({ kind: lit('setTrack'), track: nonEmpty, fadeOut: bool, fadeIn: bool }),
  obj({ kind: lit('setVolume'), volume: num }),
  obj({ kind: lit('setCounter'), counter: nonEmpty, value: int() }),
  obj({ kind: lit('setTimer'), timer: nonEmpty, milliseconds: num }),
);

export const MUSIC_TYPE: T = obj({
  schema: lit('gen.music/0'),
  tracks: arr(obj({ id: nonEmpty, file: nstr, volume: num, missing: bool })),
  programs: arr(obj({
    id: nonEmpty,
    groups: arr(obj({
      name: nonEmpty, active: bool,
      scripts: arr(obj({ name: nonEmpty, active: bool, oneShot: bool, conditions: arr(arr(condition)), actions: arr(action), actionsIfFalse: arr(action) })),
    })),
  })),
  screens: arr(obj({ side: nonEmpty, loadTrack: nstr, scoreTrack: nstr })),
});

const link = obj({ key: nonEmpty, event: nonEmpty });
export const AUDIO_LINKS_TYPE: T = obj({
  schema: lit('gen.audio-links/0'),
  objects: arr(obj({ object: nonEmpty, voices: arr(link), sounds: arr(link), unitSpecific: arr(link) })),
  weapons: arr(obj({ weapon: nonEmpty, fireSound: nstr, fireSoundLoopTicks: nullable(int(0)) })),
  upgrades: arr(obj({ upgrade: nonEmpty, researchSound: nstr })),
  powers: arr(obj({ power: nonEmpty, initiateSound: nstr, initiateAtLocationSound: nstr })),
});

export const MUSIC_SCHEMA_FILES: Readonly<Record<string, { title: string; type: T }>> = {
  'music.schema.json': { title: 'gen.music/0: music tracks and the compiled music programs of the skin pack', type: MUSIC_TYPE },
  'audio-links.schema.json': { title: 'gen.audio-links/0: which audio event each object, weapon, upgrade and power plays', type: AUDIO_LINKS_TYPE },
};

export function renderMusicSchema(file: string): string {
  const entry = MUSIC_SCHEMA_FILES[file];
  if (!entry) throw new Error(`no music schema named ${file}`);
  return `${JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: entry.title, ...render(entry.type) }, null, 2)}\n`;
}

function run<V>(type: T, v: unknown, extra: (doc: any, out: ValidationIssue[]) => void): ValidationResult<V> {
  const errors: ValidationIssue[] = [];
  if (check(v, type, '$', errors)) extra(v, errors);
  return errors.length === 0 ? { ok: true, errors: [], value: v as V } : { ok: false, errors };
}

export function validateMusic(v: unknown): ValidationResult<MusicV0> {
  return run<MusicV0>(MUSIC_TYPE, v, (d: MusicV0, out) => {
    checkSortedUnique('$.tracks', d.tracks.map((t) => t.id), out);
    checkSortedUnique('$.programs', d.programs.map((p) => p.id), out);
    const tracks = new Set(d.tracks.map((t) => t.id.toLowerCase()));
    const known = (at: string, track: string | null, out2: ValidationIssue[]): void => {
      if (track !== null && !tracks.has(track.toLowerCase())) out2.push({ path: at, message: `"${track}" is not a track of this document` });
    };
    d.tracks.forEach((t, i) => {
      if (t.file === null && t.missing) out.push({ path: `$.tracks[${i}].missing`, message: 'a track with no file is not "missing"' });
      if (t.volume < 0) out.push({ path: `$.tracks[${i}].volume`, message: 'must not be negative' });
    });
    d.programs.forEach((p, i) => p.groups.forEach((g, j) => g.scripts.forEach((s, k) => {
      const at = `$.programs[${i}].groups[${j}].scripts[${k}]`;
      const acts: MusicActionV0[] = [...s.actions, ...s.actionsIfFalse];
      acts.forEach((a, n) => { if (a.kind === 'setTrack') known(`${at}.actions[${n}].track`, a.track, out); });
      s.conditions.forEach((set, n) => set.forEach((c, m) => { if (c.kind === 'trackHasCompleted') known(`${at}.conditions[${n}][${m}].track`, c.track, out); }));
    })));
    d.screens.forEach((s, i) => { known(`$.screens[${i}].loadTrack`, s.loadTrack, out); known(`$.screens[${i}].scoreTrack`, s.scoreTrack, out); });
  });
}

export function validateAudioLinks(v: unknown): ValidationResult<AudioLinksV0> {
  return run<AudioLinksV0>(AUDIO_LINKS_TYPE, v, (d: AudioLinksV0, out) => {
    checkSortedUnique('$.objects', d.objects.map((o) => o.object), out);
    checkSortedUnique('$.weapons', d.weapons.map((o) => o.weapon), out);
    checkSortedUnique('$.upgrades', d.upgrades.map((o) => o.upgrade), out);
    checkSortedUnique('$.powers', d.powers.map((o) => o.power), out);
    d.objects.forEach((o, i) => {
      for (const list of ['voices', 'sounds', 'unitSpecific'] as const) {
        const seen = new Set<string>();
        o[list].forEach((l, j) => {
          if (seen.has(l.key)) out.push({ path: `$.objects[${i}].${list}[${j}].key`, message: `duplicate key "${l.key}"` });
          seen.add(l.key);
        });
      }
    });
  });
}
