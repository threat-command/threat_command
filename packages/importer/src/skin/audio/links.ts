// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// `zh-skin/audio/links.json` (gen.audio-links/0): the Voice*, Sound* and UnitSpecificSounds keys of objects, FireSound of weapons, ResearchSound of upgrades and the initiate sounds of powers,
// taken from the INI instead of guessed by naming convention.
//
// Where each sound actually comes from (read in EA's source and the stock INI, for the stand-ins TASKS.md lists):
//   * select, move, attack, guard, create, task complete ...: the object's `Voice*` keys (`VoiceSelect = CrusaderTankVoiceSelect`) and the `UnitSpecificSounds` block (`VoiceCreate`).
//   * building complete: the builder's `VoiceTaskComplete` (the dozer's), not an EVA line.
//   * weapons: `FireSound` of the weapon (`FireSoundLoopTime` in milliseconds becomes ticks); no convention on the unit's name is involved.
//   * death: no `Sound*` key of an object is a death sound; a unit dies to the FX list of its `FXListDie` module (`DeathFX = FX_CarCrush`), whose `Sound` nugget names the audio event
//     (`CarCrush`). The link `die` is that event, from the object's own module, else the module of the object it reskins; an object with several modules gets `die2`, `die3` ...
//   * victory and defeat: not in any object: MultiplayerScripts.scb's `MultiplayerVictory*` / `MultiplayerDefeat*` scripts play `SPEECH_PLAY(Eva<Side>_Victory)` four seconds after the
//     game is decided (the cheer `UI_AllCheerSound` at five, the end screen at six) and set the track `End_<Side>` or `End_<Side>_Failure`; see `music.ts` and the client's `victory.ts`.
import { blocks, decodeIniText, field, parseIni, ZERO_HOUR_INI_SYNTAX } from '@threat-command/formats';
import type { IniBlock, IniDocument, Vfs } from '@threat-command/formats';
import type { AudioLinksV0, AudioLinkV0, AudioObjectLinksV0 } from '@threat-command/packs';
import { loadObjectIndex } from '../../ini/objects';
import type { ObjectIndex, ThingSource } from '../../ini/objects';
import type { SkinBuildContext } from '../docs';

const NS = 'zh.';
const lower = (s: string): string => s.toLowerCase();
const byId = (a: { id: string }, b: { id: string }): number => (lower(a.id) < lower(b.id) ? -1 : lower(a.id) > lower(b.id) ? 1 : 0);
const NO_SOUND = new Set(['', 'nosound', 'none']);
const LOGIC_FPS = 30;

/** `VoiceTaskComplete` to `taskComplete`, `SoundMoveStartDamaged` to `moveStartDamaged`. */
export function linkKey(iniKey: string): string {
  const rest = iniKey.replace(/^(Voice|Sound)/, '');
  return rest.charAt(0).toLowerCase() + rest.slice(1);
}

function readLinks(entries: Iterable<{ key: string; values: readonly string[] }>, prefix: 'Voice' | 'Sound'): AudioLinkV0[] {
  const out: AudioLinkV0[] = [];
  for (const f of entries) {
    if (!f.key.startsWith(prefix) || f.key.length === prefix.length) continue;
    const v = f.values[0];
    if (v === undefined || NO_SOUND.has(lower(v))) continue;
    out.push({ key: linkKey(f.key), event: v });
  }
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** The `Sound` nuggets of every FXList of FXList.ini (default first): list name (lower case) to the audio event names it plays, in order. */
export function fxListSounds(docs: readonly IniDocument[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const d of docs) {
    for (const b of d.blocks) {
      if (b.type.toLowerCase() !== 'fxlist') continue;
      const names = blocks(b, 'Sound').map((s) => field(s, 'Name')?.values[0]).filter((n): n is string => n !== undefined && !NO_SOUND.has(lower(n)));
      out.set(lower(b.args[0] ?? ''), names);
    }
  }
  return out;
}

/** The effective `FXListDie` modules' `DeathFX` of a thing: its own, else its reskin parent's, and so on. */
function deathFx(index: ObjectIndex, t: ThingSource, seen = new Set<ThingSource>()): string[] {
  if (seen.has(t)) return [];
  seen.add(t);
  const own: string[] = [];
  for (const b of blocks(t.block, 'Behavior')) {
    const type = lower(b.args[0] ?? '');
    if (type === 'fxlistdie') {
      const n = field(b, 'DeathFX')?.values[0];
      if (n !== undefined) own.push(n);
    } else if (type === 'slowdeathbehavior' || type === 'instantdeathbehavior') {
      // `FX = INITIAL FX_RebelDie`: the first list the module starts with (INITIAL before MIDPOINT before FINAL)
      const fxs = b.entries.filter((e): e is Extract<typeof e, { kind: 'field' }> => e.kind === 'field' && lower(e.key) === 'fx');
      const pick = fxs.find((f) => lower(f.values[0] ?? '') === 'initial') ?? fxs[0];
      const n = pick?.values[1];
      if (n !== undefined) own.push(n);
    }
  }
  if (own.length > 0) return own;
  if (t.isReskin && t.parent !== undefined) {
    const p = index.get(t.parent);
    if (p !== undefined) return deathFx(index, p, seen);
  }
  return [];
}

function unitSpecific(index: ObjectIndex, t: ThingSource, seen = new Set<ThingSource>()): IniBlock | undefined {
  if (seen.has(t)) return undefined;
  seen.add(t);
  const own = blocks(t.block, 'UnitSpecificSounds')[0];
  if (own !== undefined) return own;
  if (t.isReskin && t.parent !== undefined) {
    const p = index.get(t.parent);
    if (p !== undefined) return unitSpecific(index, p, seen);
  }
  return undefined;
}

export function objectLinks(index: ObjectIndex, fx: ReadonlyMap<string, string[]>): AudioObjectLinksV0[] {
  const out: AudioObjectLinksV0[] = [];
  for (const t of index.things) {
    const fields = [...index.fieldsOf(t).values()];
    const voices = readLinks(fields, 'Voice');
    const sounds = readLinks(fields, 'Sound');
    const us = unitSpecific(index, t);
    const unitSpecificLinks: AudioLinkV0[] = [];
    if (us !== undefined) {
      const fieldsOfUs = us.entries.filter((e) => e.kind === 'field') as { key: string; values: readonly string[] }[];
      for (const l of readLinks(fieldsOfUs, 'Voice')) unitSpecificLinks.push(l);
      // `VoiceEject` and `SoundEject` are both `eject`: the sound keeps its word
      for (const l of readLinks(fieldsOfUs, 'Sound')) unitSpecificLinks.push(unitSpecificLinks.some((x) => x.key === l.key) ? { key: `${l.key}Sound`, event: l.event } : l);
      unitSpecificLinks.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    }
    // the death sound: the Sound nuggets of the FX lists of the FXListDie modules
    let n = 0;
    for (const name of deathFx(index, t)) {
      const events = fx.get(lower(name)) ?? [];
      if (events[0] !== undefined) { n++; sounds.push({ key: n === 1 ? 'die' : `die${n}`, event: events[0] }); }
    }
    if (voices.length === 0 && sounds.length === 0 && unitSpecificLinks.length === 0) continue;
    out.push({ object: `${NS}${t.name}`, voices, sounds, unitSpecific: unitSpecificLinks });
  }
  return out.sort((a, b) => byId({ id: a.object }, { id: b.object }));
}

async function readDocs(vfs: Vfs, paths: readonly string[]): Promise<IniDocument[]> {
  const docs: IniDocument[] = [];
  for (const p of paths) {
    const f = vfs.get(p);
    if (f !== undefined) docs.push(parseIni(decodeIniText(await vfs.read(p)), f.path, ZERO_HOUR_INI_SYNTAX));
  }
  return docs;
}

const first = (b: IniBlock, key: string): string | null => {
  const v = field(b, key)?.values[0];
  return v === undefined || NO_SOUND.has(lower(v)) ? null : v;
};

export function weaponLinks(docs: readonly IniDocument[]): AudioLinksV0['weapons'] {
  const out = new Map<string, AudioLinksV0['weapons'][number]>();
  for (const d of docs) {
    for (const b of d.blocks) {
      if (b.type.toLowerCase() !== 'weapon') continue;
      const name = b.args[0];
      if (name === undefined) continue;
      const sound = first(b, 'FireSound');
      const loop = Number.parseFloat(field(b, 'FireSoundLoopTime')?.values[0] ?? '');
      if (sound === null) continue;
      out.set(lower(name), { weapon: `${NS}${name}`, fireSound: sound, fireSoundLoopTicks: Number.isFinite(loop) && loop > 0 ? Math.round((loop * LOGIC_FPS) / 1000) : null });
    }
  }
  return [...out.values()].sort((a, b) => byId({ id: a.weapon }, { id: b.weapon }));
}

export function upgradeLinks(docs: readonly IniDocument[]): AudioLinksV0['upgrades'] {
  const out = new Map<string, AudioLinksV0['upgrades'][number]>();
  for (const d of docs) {
    for (const b of d.blocks) {
      if (b.type.toLowerCase() !== 'upgrade' || b.args[0] === undefined) continue;
      const s = first(b, 'ResearchSound');
      if (s !== null) out.set(lower(b.args[0]), { upgrade: `${NS}${b.args[0]}`, researchSound: s });
    }
  }
  return [...out.values()].sort((a, b) => byId({ id: a.upgrade }, { id: b.upgrade }));
}

export function powerLinks(docs: readonly IniDocument[]): AudioLinksV0['powers'] {
  const out = new Map<string, AudioLinksV0['powers'][number]>();
  for (const d of docs) {
    for (const b of d.blocks) {
      if (b.type.toLowerCase() !== 'specialpower' || b.args[0] === undefined) continue;
      const a = first(b, 'InitiateSound');
      const c = first(b, 'InitiateAtLocationSound');
      if (a !== null || c !== null) out.set(lower(b.args[0]), { power: `${NS}${b.args[0]}`, initiateSound: a, initiateAtLocationSound: c });
    }
  }
  return [...out.values()].sort((a, b) => byId({ id: a.power }, { id: b.power }));
}

export async function buildAudioLinks(ctx: SkinBuildContext): Promise<AudioLinksV0> {
  const { vfs } = ctx.data;
  const index = await loadObjectIndex(vfs);
  const fx = fxListSounds(await readDocs(vfs, ['data/ini/default/fxlist.ini', 'data/ini/fxlist.ini']));
  return {
    schema: 'gen.audio-links/0',
    objects: objectLinks(index, fx),
    weapons: weaponLinks(await readDocs(vfs, ['data/ini/default/weapon.ini', 'data/ini/weapon.ini'])),
    upgrades: upgradeLinks(await readDocs(vfs, ['data/ini/default/upgrade.ini', 'data/ini/upgrade.ini'])),
    powers: powerLinks(await readDocs(vfs, ['data/ini/default/specialpower.ini', 'data/ini/specialpower.ini'])),
  };
}
