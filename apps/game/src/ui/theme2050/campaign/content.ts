// The campaign's content as the client reads it (docs/plans/campaign.md section 1 item 6 and section 4): the committed missions (content/campaign/act<n>/<id>.json, `gen.mission/0`)
// and their words (content/campaign/words/*.md, `kind: cards`). The words are read by their own glob into a book of their own, with the help topics beside them only so a card's
// `topic:` and `help:` links resolve; they are never added to the Field Manual. Everything players read about a mission is in those files; this module only finds it.
import { HelpBook } from '@threat-command/client/ui/helpModel';
import type { HelpCardText, HelpRun, KeyLabels } from '@threat-command/client/ui/helpModel';
import type { MissionDoc } from '@threat-command/packs';
import { defaultKeyLabels, helpSources, rulesLookup, withVictoryRules } from '../../../help/helpBook';
import { factionLookOf } from '../factions';
import type { FactionKey } from '../factions';

const missionFiles = import.meta.glob('../../../../../../content/campaign/act*/*.json', { import: 'default', eager: true }) as Record<string, MissionDoc>;
const wordFiles = import.meta.glob('../../../../../../content/campaign/words/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const rulesFiles = import.meta.glob('../../../../../../content/packs/u2050-rules/rules/*.json', { import: 'default' }) as Record<string, () => Promise<{ entries: { id: string }[] }>>;

/** The committed missions in play order: by act, then by number ("1.1" before "1.2" before "1.10"). */
export const MISSIONS: readonly MissionDoc[] = Object.values(missionFiles)
  .filter((d) => d !== null && typeof d === 'object' && d.schema === 'gen.mission/0')
  .sort((a, b) => a.act - b.act || compareNumber(a.number, b.number));

export function compareNumber(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] ?? 0) - (pb[i] ?? 0); if (d !== 0) return d; }
  return 0;
}

export const missionOf = (id: string, list: readonly MissionDoc[] = MISSIONS): MissionDoc | undefined => list.find((m) => m.id === id);

/** The acts that have at least one mission, each with its missions in play order. */
export function actsOf(list: readonly MissionDoc[] = MISSIONS): { act: number; missions: MissionDoc[] }[] {
  const acts = new Map<number, MissionDoc[]>();
  for (const m of list) acts.set(m.act, [...(acts.get(m.act) ?? []), m]);
  return [...acts.entries()].sort((a, b) => a[0] - b[0]).map(([act, missions]) => ({ act, missions }));
}

/** The words sources: each file under content/campaign/words, its name (minus `.md`) as its id. */
export function campaignSources(files: Readonly<Record<string, string>> = wordFiles): { id: string; text: string }[] {
  return Object.entries(files).map(([path, text]) => ({ id: `campaign/${path.replace(/^.*\//, '').replace(/\.md$/, '')}`, text }));
}

let rules: Promise<ReturnType<typeof withVictoryRules>> | null = null;
function shippedRules(): Promise<ReturnType<typeof withVictoryRules>> {
  rules ??= (async () => {
    const files: Record<string, { entries: { id: string }[] }> = {};
    await Promise.all(Object.entries(rulesFiles).map(async ([path, load]) => { files[path] = await load(); }));
    return withVictoryRules(rulesLookup(files));
  })();
  return rules;
}

let defaultBook: Promise<CampaignWords> | null = null;

/** The campaign's words with the keys in force (`{{key:...}}` names the player's own key); with none, the default keys' book, made once. */
export function campaignWords(keys?: KeyLabels): Promise<CampaignWords> {
  const make = (k: KeyLabels): Promise<CampaignWords> => shippedRules().then((r) => new CampaignWords(new HelpBook([...helpSources(), ...campaignSources()], { rules: r, keys: k })));
  if (keys !== undefined) return make(keys);
  defaultBook ??= make(defaultKeyLabels());
  return defaultBook;
}

/** Who says a line: the `person.<id>` card's name and side, and the two letters the placeholder portrait shows. */
export interface Speaker { id: string; /** The name a line is signed with ("Commander Halloran"). */ name: string; /** The person card's full name. */ full: string; /** One line about them. */ about: string; faction: FactionKey | null; initials: string }

export interface ObjectiveWords { title: string; hint: string; runs: readonly HelpRun[] }

/**
 * The portrait's letters: the initials of the last two words of a name, a nickname in quotes left out ("Juno "Splice" Ardel" is JA, "Commander Ines Halloran" IH); a one-word
 * name gives its first two letters (MERIDIAN is ME).
 */
export function initialsOf(name: string): string {
  const words = name.replace(/["“”][^"“”]*["“”]/g, ' ').split(/\s+/).filter((w) => /\p{L}/u.test(w));
  if (words.length === 0) return '?';
  if (words.length === 1) return (words[0] as string).slice(0, 2).toUpperCase();
  return words.slice(-2).map((w) => (w.match(/\p{L}/u)?.[0] ?? '').toUpperCase()).join('');
}

/** A faction named in words ("Argent", "Null Directive") as the theme's key, or null. */
export function factionNamed(text: string): FactionKey | null {
  const f = factionLookOf(text.trim().toLowerCase().replace(/\s+/g, '-'));
  return f === null || f === 'random' ? null : f;
}

/** The words of the campaign, read by key. A key with no card reads as null; the content check makes sure every key a mission names has one. */
export class CampaignWords {
  constructor(readonly book: HelpBook) {}

  card(key: string): HelpCardText | null { return this.book.card(key) ?? null; }

  person(id: string): Speaker | null {
    const c = this.card(`person.${id}`);
    if (c === null) return null;
    return { id, name: c.title, full: c.title, about: c.text, faction: factionNamed(c.kicker), initials: initialsOf(c.title) };
  }

  /** A `say` line of a mission: its speaker (the card's kicker names them; its title is the name the line is signed with) and its text. */
  say(doc: Pick<MissionDoc, 'words'>, line: string): { speaker: Speaker; text: string } | null {
    const c = this.card(`${doc.words}.say.${line}`);
    if (c === null) return null;
    const person = this.person(c.kicker);
    const speaker: Speaker = person === null
      ? { id: c.kicker, name: c.title, full: c.title, about: '', faction: null, initials: initialsOf(c.title) }
      : { ...person, name: c.title === '' ? person.full : c.title };
    return { speaker, text: c.text };
  }

  objective(doc: Pick<MissionDoc, 'words'>, id: string): ObjectiveWords {
    const c = this.card(`${doc.words}.objective.${id}`);
    return { title: c?.title ?? id, hint: c?.text ?? '', runs: c?.runs ?? [] };
  }

  /**
   * The briefing's card. For a mission that lets you pick a side (`sides`), the picked side's own card (`<words>.brief.<side>`) comes first, then the shared one
   * (docs/formats/mission.md, Sides).
   */
  brief(doc: Pick<MissionDoc, 'words'>, side?: string | null): HelpCardText | null {
    return (side === undefined || side === null ? null : this.card(`${doc.words}.brief.${side}`)) ?? this.card(`${doc.words}.brief`);
  }

  /** A shown timer's label (`<words>.timer.<id>`: its title, else its text), or the timer's id when it has no card (the validator refuses a shown timer without one). */
  timer(doc: Pick<MissionDoc, 'words'>, id: string): string {
    const c = this.card(`${doc.words}.timer.${id}`);
    return c === null ? id : c.title !== '' ? c.title : c.text !== '' ? c.text : id;
  }

  /**
   * The result card's words. A win with a side picked reads that side's own card (`<words>.debrief.win.<side>`) first, then the shared one. A loss reads the card of a line
   * said as it ended (`<words>.debrief.lose.<line>`), where there is one: the reason it was lost.
   */
  debrief(doc: Pick<MissionDoc, 'words'>, result: 'win' | 'lose', side?: string | null, lines: readonly string[] = []): HelpCardText | null {
    const why = result === 'lose' ? lines.map((l) => this.card(`${doc.words}.debrief.lose.${l}`)).find((c) => c !== null) : null;
    if (why !== undefined && why !== null) return why;
    const own = result === 'win' && side !== undefined && side !== null ? this.card(`${doc.words}.debrief.win.${side}`) : null;
    return own ?? this.card(`${doc.words}.debrief.${result}`);
  }

  /**
   * Who gives the briefing: the speaker of the mission's first `say` line, in trigger order (the voice that opens the mission's comms opens its briefing too). Null when the
   * mission says nothing.
   */
  briefer(doc: Pick<MissionDoc, 'words' | 'triggers'>): Speaker | null {
    for (const t of doc.triggers) for (const a of t.do) if (a.type === 'say') { const s = this.say(doc, a.line); if (s !== null) return this.person(s.speaker.id) ?? s.speaker; }
    return null;
  }

  /** An act's name, when the words give one (`act.<n>` in any words file); null otherwise, and the screens say "Act n" alone. */
  actName(act: number): string | null { return this.card(`act.${act}`)?.title ?? null; }

  /**
   * The campaign's last act: the highest act the words name, counting `act.1`, `act.2` ... up to the first gap (acts.md seeds one card per act, the finale's included). Null when
   * the words name none. A mission is the campaign's last only inside this act (`campaignFinaleOf`), so an act still being written never says the campaign is complete.
   */
  lastAct(): number | null {
    let n = 0;
    while (this.card(`act.${n + 1}`) !== null) n++;
    return n === 0 ? null : n;
  }

  /** The words the campaign closes on (`campaign.complete` in acts.md): its kicker, its title and its line; null when the words have none. */
  campaignComplete(): { kicker: string; title: string; text: string } | null {
    const c = this.card('campaign.complete');
    return c === null ? null : { kicker: c.kicker === '' ? 'Campaign complete' : c.kicker, title: c.title, text: c.text };
  }
}
