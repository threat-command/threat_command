// `npm run content -- strings`: the names and descriptions of the faction documents become `ui/strings/en.json` (`gen.strings/0`): the text a button, a tooltip or a selection panel shows.
// Keys are the ruleset id, lowercase, plus a part: `u2050.sabre.name`, `u2050.sabre.desc`, `u2050.sabre.role`, `u2050.sabre.strong`, `u2050.sabre.weak`, `u2050.sabre.ability.1`. A button's
// text is its target's: `u2050.cmd_trainsabre.label` is the unit's name, `.tip` its description. The words are the content owner's; this only files them.
import { generalStrings } from './build-generals';
import { powerLabelOf } from './lib/abilities';
import { pascal } from './lib/factionDocs';
import { NS, upgradeIdOf } from './lib/model';
import type { FactionModel } from './lib/model';

export interface StringsFile { schema: 'gen.strings/0'; language: string; strings: { key: string; value: string }[] }

const key = (id: string, part: string): string => `${id}.${part}`.toLowerCase();

/**
 * The words of a promotion card that buys no power (FI-7 P): what its science does, from its assignments.json row. Only `startsVeteran` has one today (the Null Directive's Stalker
 * Firmware: "Stalkers and Rippers start as veterans", docs/skins/2050/null-directive.md); any other passive card keeps no tooltip until it is worded here.
 */
function passiveTip(f: FactionModel, item: string): string | undefined {
  const pm = f.promotionMap[item];
  if (pm?.use !== 'startsVeteran' || pm.on.length === 0) return undefined;
  const names = pm.on.map((slug) => `${f.bySlug.get(slug)?.name ?? slug}s`);
  return `${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`} start as veterans`;
}

export function buildStrings(models: FactionModel[], labels: Record<string, { label: string; tip: string }> = {}): StringsFile {
  const out = new Map<string, string>();
  const put = (id: string, part: string, value: string | undefined | null): void => {
    if (value === undefined || value === null || value.trim() === '') return;
    out.set(key(id, part), value.trim());
  };
  for (const m of models[0]?.modes ?? []) { put(upgradeIdOf(m.name), 'name', m.label); put(upgradeIdOf(m.name), 'desc', m.desc); }
  for (const [id, part, value] of generalStrings(models)) put(id, part, value);
  for (const f of models) {
    put(f.id, 'name', f.doc.faction.name);
    put(f.id, 'desc', f.doc.faction.identity);
    for (const e of f.entries) {
      put(e.id, 'name', e.name);
      put(e.id, 'desc', e.concept);
      put(e.id, 'role', e.role);
      const d = e.doc as { strong?: string; weak?: string; counter?: string };
      put(e.id, 'strong', d.strong);
      put(e.id, 'weak', d.weak);
      put(e.id, 'counter', d.counter);
      e.abilities.forEach((a, i) => put(e.id, `ability.${i + 1}`, a));
      if (e.kind === 'unit' || e.producible === true) { put(`${NS}.Cmd_Train${pascal(e.name)}`, 'label', e.name); put(`${NS}.Cmd_Train${pascal(e.name)}`, 'tip', e.concept); }
      if (e.kind === 'structure' || (e.kind === 'support' && e.archetype.startsWith('structure.'))) { put(`${NS}.Cmd_Build${pascal(e.name)}`, 'label', e.name); put(`${NS}.Cmd_Build${pascal(e.name)}`, 'tip', e.concept); }
    }
    for (const u of f.doc.upgrades) {
      put(upgradeIdOf(u[0]), 'name', u[0]);
      put(upgradeIdOf(u[0]), 'desc', u[2]);
      put(`${NS}.Cmd_Upgrade${pascal(u[0])}`, 'label', u[0]);
      put(`${NS}.Cmd_Upgrade${pascal(u[0])}`, 'tip', u[2]);
    }
    for (const p of f.doc.powers) {
      const shown = powerLabelOf(f.powerMap[p[0]], p[0]);
      put(`${NS}.Power_${pascal(p[0])}`, 'name', shown);
      put(`${NS}.Power_${pascal(p[0])}`, 'desc', p[1]);
      // the buttons of a power the toolchain builds (the host's and the shortcut bar's)
      if (f.powerMap[p[0]] !== undefined && !('defer' in f.powerMap[p[0]]!)) for (const c of ['Power', 'Shortcut']) { put(`${NS}.Cmd_${c}${pascal(p[0])}`, 'label', shown); put(`${NS}.Cmd_${c}${pascal(p[0])}`, 'tip', p[1]); }
    }
    // the purchase buttons of the promotions: one per science, a level named when the item has levels
    for (const row of f.promotionRows) {
      for (const item of row.items) {
        const tip = f.doc.powers.find((p) => p[0] === item.name)?.[1] ?? passiveTip(f, item.name);
        for (let n = 1; n <= item.levels; n++) {
          const id = `${NS}.Cmd_Promote${pascal(item.name)}${item.levels === 1 ? '' : String(n)}`;
          put(id, 'label', item.levels === 1 ? item.name : `${item.name} ${n}`);
          put(id, 'tip', tip);
        }
      }
    }
    for (const [id, l] of Object.entries(labels)) { put(id, 'label', l.label); put(id, 'tip', l.tip); }
  }
  return { schema: 'gen.strings/0', language: 'en', strings: [...out.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, value]) => ({ key: k, value })) };
}
