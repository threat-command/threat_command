// The 2050 game's help: the topics and tips in content/help/u2050 (Markdown, read at build time), the shipped rules their numbers come from
// (content/packs/u2050-rules/rules, loaded on first use as separate chunks, so the bundle does not carry them), and the key labels, from the keymap in force.
// The pure model is packages/client/src/ui/helpModel.ts; this file only supplies its inputs.
import { HelpBook } from '@threat-command/client/ui/helpModel';
import type { HelpSource, KeyLabels, RulesLookup } from '@threat-command/client/ui/helpModel';
import { defaultKeymap } from '@threat-command/client/input/keymap';
import { keymapLabels } from '@threat-command/client/ui/helpKeys';
import { VICTORY_RULES } from '@threat-command/sim';

const topicFiles = import.meta.glob('../../../../content/help/u2050/**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const rulesFiles = import.meta.glob('../../../../content/packs/u2050-rules/rules/*.json', { import: 'default' }) as Record<string, () => Promise<{ entries: { id: string }[] }>>;

const TOPIC_PREFIX = /^.*content\/help\/u2050\//;

/** The topic sources: each file under the help folder, with its path (minus `.md`) as its id. */
export function helpSources(files: Readonly<Record<string, string>> = topicFiles): HelpSource[] {
  return Object.entries(files).map(([path, text]) => ({ id: path.replace(TOPIC_PREFIX, '').replace(/\.md$/, ''), text }));
}

/** Rules lookup over loaded rules files: `rules(kind, id)` is the entry `id` of `rules/<kind>.json`. */
export function rulesLookup(files: Readonly<Record<string, { entries: { id: string }[] }>>): RulesLookup {
  const byKind = new Map<string, Map<string, unknown>>();
  for (const [path, doc] of Object.entries(files)) {
    const kind = path.replace(/^.*\//, '').replace(/\.json$/, '');
    byKind.set(kind, new Map(doc.entries.map((e) => [e.id, e])));
  }
  return (kind, id) => byKind.get(kind)?.get(id);
}

/**
 * The rules lookup with one synthetic kind: `victory/rules/<field>` reads the win rules of the sim (`VICTORY_RULES`), so a topic states the domination hold as
 * `{{rules:victory/rules/dominationHoldMinutes}}`. The shipped rules files hold no victory entry; every other kind passes through.
 */
export function withVictoryRules(rules: RulesLookup): RulesLookup {
  return (kind, id) => (kind === 'victory' && id === 'rules'
    ? { dominationHoldSeconds: VICTORY_RULES.dominationHoldSeconds, dominationHoldMinutes: VICTORY_RULES.dominationHoldSeconds / 60, decapitation: VICTORY_RULES.decapitation }
    : rules(kind, id));
}

let rules: Promise<RulesLookup> | null = null;
let book: Promise<HelpBook> | null = null;
let ready: HelpBook | null = null;

/** The shipped rules, loaded once (the first call starts the load; later calls share it). */
function shippedRules(): Promise<RulesLookup> {
  rules ??= (async () => {
    const files: Record<string, { entries: { id: string }[] }> = {};
    await Promise.all(Object.entries(rulesFiles).map(async ([path, load]) => { files[path] = await load(); }));
    return withVictoryRules(rulesLookup(files));
  })().catch((e: unknown) => { rules = null; throw e; }); // a connection that dropped: the next call asks again
  return rules;
}

/** The labels of the 2050 game's default keys (the WASD camera on, the default): the book the tests and the load-screen tips read. */
export const defaultKeyLabels = (): KeyLabels => keymapLabels(defaultKeymap('2050', true));

/**
 * The help book. With no `keys`, the one for the default keys, made once. With `keys` (the keymap in force, so the Controls page names the player's own keys), a book made
 * now over the same loaded rules: reading the topics again takes a few milliseconds.
 */
export function helpBook(keys?: KeyLabels): Promise<HelpBook> {
  if (keys !== undefined) return shippedRules().then((r) => new HelpBook(helpSources(), { rules: r, keys }));
  book ??= shippedRules().then((r) => { const b = new HelpBook(helpSources(), { rules: r, keys: defaultKeyLabels() }); ready = b; return b; }, (e: unknown) => { book = null; throw e; });
  return book;
}

/** The description of a skirmish mode (`mode.<key>` in the cards file) for the setup's picker, or undefined while the help is still loading or the mode has none. */
export function modeNote(key: string): string | undefined {
  return ready?.card(`mode.${key}`)?.text;
}

/** A random load-screen tip, or '' while the help is still loading (the screen then shows no tip). */
export function randomTip(random: () => number = Math.random): string {
  const tips = ready?.tips() ?? [];
  if (tips.length === 0) return '';
  return tips[Math.floor(random() * tips.length)]?.text ?? '';
}
