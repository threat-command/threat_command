// What each skirmish mode gives each 2050 faction (solar.io, 2026-12-12: "show in the lobby what Defensive and Aggressive give your faction"), read from what the game ships, never
// written here. Two sources, in order:
//   1. the faction's Field Manual page, when it has a "Modes" section (`- **Defensive:** Lattice Protocol: ...`, generated from docs/skins/2050/<faction>.json `faction.modes`);
//   2. otherwise the shipped rules and strings: a unit whose build needs the mode's upgrade (its name, and its description up to the first colon), and an ability line of the
//      faction's units tagged "(<Mode> mode)" ("Smog (Defensive mode): a field around it ...", on the unit that has it).
// The modes are to be replaced by generals (docs/plans), so this stays a small reader. Pure.
import type { ModeEntry } from '@threat-command/client/content/contentSet';
import { FACTION_KEYS, factionLookOf, firstSentence } from './factions';
import type { FactionKey } from './factions';

/** One thing a mode gives a faction: its name, the unit that carries it (null when the thing is a unit of its own), a short line, and the full line for the tooltip. */
export interface ModeGift { mode: string; name: string; on: string | null; text: string; tip: string }

/** The rules objects as this reader needs them (`rules/objects.json` entries). */
export interface GiftObject { id: string; label?: string | null; faction?: string | null; prerequisites?: readonly { upgrade?: string | null }[] | null }

const MODES_SECTION = /^##\s+Modes\s*$/m;
const upperFirst = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const escape = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "Lattice Protocol: Sentinels within range ..." as a name and its line; a line with no name is all text, named after the mode. */
function split(mode: ModeEntry, rest: string): ModeGift {
  const at = rest.indexOf(': ');
  const name = at > 0 ? rest.slice(0, at).trim() : mode.label;
  const full = upperFirst((at > 0 ? rest.slice(at + 2) : rest).trim());
  // a short line, as the other sources give it (no full stop); the tooltip keeps the sentence
  return { mode: mode.key, name, on: null, text: full.replace(/\.$/, ''), tip: `${name}: ${full}` };
}

/** The gifts a faction page's "Modes" section names, or null when the page has no such section. */
export function giftsFromPage(page: string | undefined, modes: readonly ModeEntry[]): ModeGift[] | null {
  if (page === undefined) return null;
  const m = MODES_SECTION.exec(page);
  if (m === null) return null;
  const body = page.slice(m.index + m[0].length).split(/^##\s/m)[0] ?? '';
  const out: ModeGift[] = [];
  for (const mode of modes) {
    const line = new RegExp(`^-\\s+\\*\\*${escape(mode.label)}:\\*\\*\\s+(.+)$`, 'm').exec(body);
    if (line?.[1] !== undefined) out.push(split(mode, line[1]));
  }
  return out.length === 0 ? null : out;
}

/** The gifts the rules and strings show for one faction: its mode-gated units, then its units' ability lines tagged with a mode. */
export function giftsFromRules(faction: FactionKey, objects: readonly GiftObject[], strings: ReadonlyMap<string, string>, modes: readonly ModeEntry[]): ModeGift[] {
  const mine = objects.filter((o) => factionLookOf(o.faction ?? null) === faction);
  const out: ModeGift[] = [];
  for (const mode of modes) {
    const gated = new Set<string>();
    for (const o of mine) {
      if (!(o.prerequisites ?? []).some((p) => p.upgrade === mode.upgrade)) continue;
      gated.add(o.id);
      const k = o.id.toLowerCase();
      const name = o.label ?? strings.get(`${k}.name`) ?? o.id;
      const desc = firstSentence(strings.get(`${k}.desc`) ?? '');
      const role = (strings.get(`${k}.role`) ?? '').replace(new RegExp(`^${escape(mode.label)} mode:\\s*`, 'i'), '');
      const short = desc.includes(': ') ? desc.slice(0, desc.indexOf(': ')) : desc.replace(/\.$/, '');
      const text = upperFirst(short !== '' ? short : role);
      out.push({ mode: mode.key, name, on: null, text, tip: `${name}: ${desc !== '' ? desc : text}` });
    }
    const tagged = new RegExp(`^(.+?) \\(${escape(mode.label)} mode\\):\\s*(.+)$`, 'i');
    for (const o of mine) {
      if (gated.has(o.id)) continue; // a mode's own unit: its lines are part of it
      const k = o.id.toLowerCase();
      for (let n = 0; n < 16; n++) {
        const line = strings.get(`${k}.ability.${n}`);
        const m = line === undefined ? null : tagged.exec(line);
        if (m === null || m[1] === undefined || m[2] === undefined) continue;
        const on = o.label ?? strings.get(`${k}.name`) ?? o.id;
        out.push({ mode: mode.key, name: m[1].trim(), on, text: upperFirst(m[2].trim()), tip: `${m[1].trim()} (${on}): ${m[2].trim()}` });
      }
    }
  }
  return out;
}

/** Every faction's gifts: the page's "Modes" section where there is one, else what the rules and strings show. A faction with neither has none (the setup then shows the modes' own lines). */
export function modeGifts(input: { objects: readonly GiftObject[]; strings: ReadonlyMap<string, string>; modes: readonly ModeEntry[]; page(f: FactionKey): string | undefined }): Map<FactionKey, ModeGift[]> {
  const out = new Map<FactionKey, ModeGift[]>();
  if (input.modes.length === 0) return out;
  for (const f of FACTION_KEYS) out.set(f, giftsFromPage(input.page(f), input.modes) ?? giftsFromRules(f, input.objects, input.strings, input.modes));
  return out;
}
