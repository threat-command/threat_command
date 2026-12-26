// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C: resolves a cue from the `gen.audio-links/0` links (object Voice* and Sound* keys,
// weapon FireSound, upgrade ResearchSound, power InitiateSound); the naming convention of `realCatalog.ts` stays the fallback; mutation C-6.
//
// The document comes from the importer (`skin/audio/links.ts`): per object `voices` (VoiceSelect -> `select`), `sounds` (SoundMoveStart -> `moveStart`, and the death sounds of its FX lists as `die`,
// `die2` ...) and `unitSpecific` (VoiceCreate -> `create`); per weapon the `FireSound`; per upgrade the `ResearchSound`; per power the initiate sounds. Ids are ruleset ids (`zh.AmericaTankCrusader`);
// a lookup takes them with or without the `zh.` word, in any case.
import type { AudioLinksV0, AudioObjectLinksV0 } from '@threat-command/packs';

export interface AudioLinkLookup {
  /** The audio event id for a cue of an object (`select`, `move`, `attack`, `die`, `taskComplete`, `create` ...), or null when the links name none. */
  objectCue(template: string, cue: string): string | null;
  weaponFire(weapon: string): string | null;
  upgradeResearch(upgrade: string): string | null;
  powerInitiate(power: string): string | null;
}

const NONE: AudioLinkLookup = { objectCue: () => null, weaponFire: () => null, upgradeResearch: () => null, powerInitiate: () => null };

/** `zh.AmericaTankCrusader` and `AmericaTankCrusader` are one key. */
const keyOf = (id: string): string => id.replace(/^[a-z]+\./i, '').toLowerCase();

/** The lookup over a links document; with none, nothing is named and every cue falls back to the convention. */
export function audioLinkLookup(links: AudioLinksV0 | null): AudioLinkLookup {
  if (links === null) return NONE;
  const objects = new Map<string, AudioObjectLinksV0>(links.objects.map((o) => [keyOf(o.object), o]));
  const weapons = new Map(links.weapons.map((w) => [keyOf(w.weapon), w.fireSound]));
  const upgrades = new Map(links.upgrades.map((u) => [keyOf(u.upgrade), u.researchSound]));
  const powers = new Map(links.powers.map((p) => [keyOf(p.power), p]));
  return {
    objectCue(template, cue) {
      const o = objects.get(keyOf(template));
      if (o === undefined) return null;
      const find = (list: readonly { key: string; event: string }[]): string | null => list.find((l) => l.key === cue)?.event ?? null;
      return find(o.voices) ?? find(o.sounds) ?? find(o.unitSpecific);
    },
    weaponFire: (weapon) => weapons.get(keyOf(weapon)) ?? null,
    upgradeResearch: (upgrade) => upgrades.get(keyOf(upgrade)) ?? null,
    powerInitiate: (power) => {
      const p = powers.get(keyOf(power));
      return p === undefined ? null : (p.initiateSound ?? p.initiateAtLocationSound);
    },
  };
}

let active: AudioLinkLookup = NONE;
/** The links the game's catalogue consults (`realCatalog.ts`); set when the install's links document has been read, null drops them. */
export function setActiveAudioLinks(links: AudioLinksV0 | null): void { active = audioLinkLookup(links); }
export const activeAudioLinks = (): AudioLinkLookup => active;
