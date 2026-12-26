// `npm run content -- originality [--zh-rules <dir>]`: how much of 2050 is still Zero Hour (docs/plans/2050-originality.md §2, §6 step 1). It reports, and writes nothing:
// - `component`: a 2050 object that uses a component type that is a Zero Hour unit's signature (the roof bunker, the bus that becomes a bunker, the demo trap ...);
// - `cost`: a 2050 object that costs exactly what its Zero Hour counterpart costs (`counterparts()`, the pairs the art and footprints were sized against);
// - `replaces`: an entry of a faction document that still names the Zero Hour entry it replaces;
// - `name`: a Zero Hour mark or character name in the 2050 documents, voice scripts or strings;
// - `token`: a Zero Hour proper noun inside a token of the shipped 2050 rules (a component type or a special power kind such as `container.overlord` or `daisyCutter`; plan 3.3).
// The cost check reads a rules import of solar.io's own install (default: the stock pack cache) at run time; nothing from it is printed beyond ids and the two numbers, and nothing is written.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { REPO } from './build-rules';
import { counterparts } from './zh-footprints';
import { COMPONENT_TYPE_ALIASES } from '@threat-command/packs/sim';

/** Component types whose use in 2050 makes a 2050 entry a Zero Hour unit by mechanic. Generic primitives (stealth, transport, garrison, detector ...) are not listed. */
export const ZH_SIGNATURE_COMPONENTS: readonly string[] = [
  'container.overlord', 'container.helix', 'container.riderChange', 'container.internetHack', 'container.tunnel', 'slowDeath.battleBus', 'slowDeath.neutronMissile',
  'demoTrap', 'horde', 'mobMemberSlaved', 'ai.hackInternet', 'ai.chinook', 'stickyBomb', 'hijacker', 'particleUplinkCannon', 'spectreGunship', 'spectreGunshipDeployment',
  'neutronMissile', 'battlePlan', 'leafletDrop', 'rebuildHole', 'death.rebuildHole', 'power.cashBounty', 'power.cashHack', 'propagandaTower', 'overcharge',
  'infiltrate.commandCenter', 'infiltrate.fakeBuilding', 'infiltrate.hijack', 'infiltrate.internetCenter', 'infiltrate.militaryFactory', 'infiltrate.powerPlant',
  'infiltrate.superweapon', 'infiltrate.supplyCenter',
  // the neutral aliases the 2050 rules write for the signature types above (packs simAliases.ts): the same mechanics, so the same findings
  ...Object.keys(COMPONENT_TYPE_ALIASES),
];

/** Zero Hour unit, faction and product proper nouns that must not appear inside a token of the shipped 2050 rules (matched case-insensitively inside the JSON text of `rules/*.json`). */
export const ZH_TOKEN_NOUNS: readonly string[] = [
  'helix', 'overlord', 'chinook', 'spectre', 'scud', 'daisy', 'anthrax', 'blacklotus', 'paradrop', 'leaflet', 'battlebus', 'neutron', 'particlecannon', 'particleuplink', 'chinacarpet',
];

/** Zero Hour's named characters and faction name (docs/licensing.md, "Trademarks"), matched as whole words, case-sensitive, in every scanned file. */
export const ZH_NAMES: readonly string[] = [
  'Burton', 'Black Lotus', 'Jarmen Kell', 'GLA', 'Alexander', 'Townes', 'Granger', 'Kwai', 'Juhziz', 'Kassad', 'Thrax', 'General Fai', 'General Tao',
];

/** The game's own marks: flagged in data (json: faction documents, voice scripts, strings) but not in prose, where "compatible with Zero Hour" is a plain reference (docs/licensing.md). */
export const ZH_MARKS: readonly string[] = ['Zero Hour', 'Command & Conquer'];

/** Phrases that contain a name above but are not Zero Hour: removed from a text before it is scanned (a music credit, docs/licensing.md "Music"). */
export const NOT_ZH: readonly string[] = ['Alexander Ehlers'];

export type FindingKind = 'component' | 'cost' | 'replaces' | 'name' | 'token';
export interface Finding { kind: FindingKind; where: string; detail: string }

export interface OriginalityInput {
  /** The 2050 rules objects (`id`, `cost.money`, `components[].type`). */
  objects: readonly { id: string; cost?: { money?: number }; components?: readonly { type: string }[] }[];
  /** 2050 id to Zero Hour id. */
  pairs: Record<string, string>;
  /** Zero Hour cost by id, or null when no local import is available (the cost check is then skipped and said so). */
  zhCost: ((zhId: string) => number | undefined) | null;
  /** Faction documents, by file name. */
  factionDocs: Record<string, unknown>;
  /** Text files to scan for names, by repo-relative path. */
  texts: Record<string, string>;
  /** The shipped 2050 `rules/*.json` texts, by repo-relative path, scanned for Zero Hour proper nouns in tokens (absent: nothing to scan). */
  rulesTexts?: Record<string, string>;
}

/** A replaces slot that names nothing ("" or a dash). */
const EMPTY = new Set(['', '—', '–', '-']);

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every finding, in a stable order (kind, then where). */
export function originality(input: OriginalityInput): Finding[] {
  const out: Finding[] = [];
  const signature = new Set(ZH_SIGNATURE_COMPONENTS);
  for (const o of input.objects) {
    for (const t of new Set((o.components ?? []).map((c) => c.type))) if (signature.has(t)) out.push({ kind: 'component', where: o.id, detail: t });
    const zh = input.pairs[o.id];
    const money = o.cost?.money ?? 0;
    if (input.zhCost !== null && zh !== undefined && money > 0 && input.zhCost(zh) === money) out.push({ kind: 'cost', where: o.id, detail: `$${money} = ${zh}` });
  }
  for (const [file, doc] of Object.entries(input.factionDocs)) {
    const visit = (v: unknown, path: string): void => {
      if (Array.isArray(v)) {
        // upgrades are [name, where, description] and powers [name, description]: the document parser refuses the old shapes that had a replaces slot
        v.forEach((x, i) => visit(x, `${path}[${i}]`));
      } else if (typeof v === 'object' && v !== null) {
        const r = v as Record<string, unknown>;
        if (typeof r['replaces'] === 'string' && !EMPTY.has(r['replaces'])) out.push({ kind: 'replaces', where: `${file} ${String(r['slug'] ?? r['name'] ?? path)}`, detail: r['replaces'] });
        for (const [k, x] of Object.entries(r)) visit(x, `${path}.${k}`);
      }
    };
    visit(doc, '');
  }
  const word = (n: string): { n: string; re: RegExp } => ({ n, re: new RegExp(`(?<![A-Za-z])${escape(n)}(?![A-Za-z])`, 'g') });
  const names = ZH_NAMES.map(word);
  const marks = ZH_MARKS.map(word);
  for (const [file, raw] of Object.entries(input.texts)) {
    const text = NOT_ZH.reduce((t, p) => t.split(p).join(' '), raw);
    for (const { n, re } of file.endsWith('.md') ? names : [...names, ...marks]) {
      const hits = text.match(re)?.length ?? 0;
      if (hits > 0) out.push({ kind: 'name', where: file, detail: `${n} ×${hits}` });
    }
  }
  for (const [file, text] of Object.entries(input.rulesTexts ?? {})) {
    const lower = text.toLowerCase();
    for (const noun of ZH_TOKEN_NOUNS) {
      const hits = lower.split(noun).length - 1;
      if (hits > 0) out.push({ kind: 'token', where: file, detail: `${noun} ×${hits}` });
    }
  }
  const order: FindingKind[] = ['component', 'cost', 'replaces', 'name', 'token'];
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.where.localeCompare(b.where) || a.detail.localeCompare(b.detail));
}

export const DEFAULT_ZH_RULES = join(homedir(), 'Library/Caches/generals-engine/zh-packs-stock');

/** Zero Hour costs from a local rules import (`<dir>/zh-rules/rules/objects.json`), or null when there is none. */
export function zhCostsFrom(dir: string): ((zhId: string) => number | undefined) | null {
  const file = join(dir, 'zh-rules/rules/objects.json');
  if (!existsSync(file)) return null;
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { id: string; cost?: { money?: number } }[] };
  const byId = new Map(doc.entries.map((e) => [e.id, e.cost?.money]));
  return (id) => byId.get(id);
}

/** The committed 2050 data, read from the repo. */
export function repoInput(zhCost: OriginalityInput['zhCost'], repo = REPO): OriginalityInput {
  const objects = (JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/rules/objects.json'), 'utf8')) as { entries: OriginalityInput['objects'] }).entries;
  const skins = join(repo, 'docs/skins/2050');
  const factionDocs: Record<string, unknown> = {};
  const texts: Record<string, string> = {};
  for (const f of readdirSync(skins)) {
    if (f.endsWith('.md')) texts[`docs/skins/2050/${f}`] = readFileSync(join(skins, f), 'utf8');
    if (f.endsWith('.json')) {
      const text = readFileSync(join(skins, f), 'utf8');
      texts[`docs/skins/2050/${f}`] = text;
      const doc = JSON.parse(text) as Record<string, unknown>;
      if (typeof doc['faction'] === 'object') factionDocs[f] = doc;
    }
  }
  for (const f of readdirSync(join(skins, 'voice'))) if (f.endsWith('.json')) texts[`docs/skins/2050/voice/${f}`] = readFileSync(join(skins, 'voice', f), 'utf8');
  const strings = 'content/packs/u2050-rules/ui/strings/en.json';
  if (existsSync(join(repo, strings))) texts[strings] = readFileSync(join(repo, strings), 'utf8');
  const rulesTexts: Record<string, string> = {};
  const rulesDir = join(repo, 'content/packs/u2050-rules/rules');
  for (const f of readdirSync(rulesDir)) if (f.endsWith('.json')) rulesTexts[`content/packs/u2050-rules/rules/${f}`] = readFileSync(join(rulesDir, f), 'utf8');
  return { objects, pairs: counterparts(repo), zhCost, factionDocs, texts, rulesTexts };
}

/** The report printed by the command: counts per kind, then every finding. */
export function report(findings: readonly Finding[], costChecked: boolean): string {
  const lines: string[] = [];
  const count = (k: FindingKind): number => findings.filter((f) => f.kind === k).length;
  lines.push(`originality: ${findings.length} findings (component ${count('component')}, cost ${costChecked ? count('cost') : 'not checked: no local Zero Hour rules import'}, replaces ${count('replaces')}, name ${count('name')}, token ${count('token')})`);
  for (const f of findings) lines.push(`${f.kind.padEnd(9)} ${f.where}: ${f.detail}`);
  return `${lines.join('\n')}\n`;
}

/**
 * A 2050 object whose price is within `percent` of its Zero Hour counterpart's (`counterparts()`), exact matches included: the advisory "near copy" list, outside the `cost` finding count.
 * It needs the local Zero Hour rules import; without one there is nothing to compare and the list is empty.
 */
export function nearCosts(input: Pick<OriginalityInput, 'objects' | 'pairs' | 'zhCost'>, percent = 10): { where: string; detail: string }[] {
  if (input.zhCost === null) return [];
  const out: { where: string; detail: string }[] = [];
  for (const o of input.objects) {
    const zh = input.pairs[o.id];
    const money = o.cost?.money ?? 0;
    const zhMoney = zh === undefined ? undefined : input.zhCost(zh);
    if (zh === undefined || zhMoney === undefined || zhMoney <= 0 || money <= 0) continue;
    if (Math.abs(money - zhMoney) * 100 < percent * zhMoney) out.push({ where: o.id, detail: `$${money} against ${zh} $${zhMoney}` });
  }
  return out.sort((a, b) => a.where.localeCompare(b.where));
}
