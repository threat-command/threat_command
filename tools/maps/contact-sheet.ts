// The core-map contact sheet (docs/plans/maps-2050.md 6.1 step 3, task M3a): static HTML that solar.io picks the core maps from. `npm run map -- candidates` calls `writeContactSheet`, which
// writes `index.html` (one tile per slot) and `<slot>.html` (every candidate of the slot, big, best first) next to the candidates' folders. The pages are plain files with relative
// image links and no script, so they open straight from disk and the whole folder can be moved or zipped. Pure functions from the results to strings, so a test can read them.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CandidatesResult, Ranked, SlateSlot } from '../../packages/mapkit/cli/candidates';
import { spreadOf } from '../../packages/mapkit/cli/candidates';

export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const SIZE_WORDS = { S: 'Small', M: 'Medium', L: 'Large', XL: 'Extra large' } as const;
export const slotTitle = (s: SlateSlot): string => `${s.players}-player, ${SIZE_WORDS[s.size].toLowerCase()} map`;

/** 0..100: how alike the bases are served (nearest enemy, supply sites in reach, contested sites, base area). 100 = every base the same. */
export const evenness = (c: Ranked): number => {
  const f = c.fairness;
  return Math.round(100 * (1 - (spreadOf(f.enemyDistance) + spreadOf(f.supplyNear) + spreadOf(f.contested) + spreadOf(f.baseArea)) / 4));
};

export type Verdict = { kind: 'clean' | 'warn' | 'fail'; text: string };
export function verdictOf(c: Ranked): Verdict {
  if (!c.passed || c.errors.length > 0) return { kind: 'fail', text: c.errors.length > 0 ? `Failed checks (${c.errors.length})` : 'Failed checks' };
  if (c.warnings.length > 0) return { kind: 'warn', text: `${c.warnings.length} warning${c.warnings.length === 1 ? '' : 's'}` };
  return { kind: 'clean', text: 'No problems found' };
}

const CSS = `
  :root { color-scheme: light dark; --bg: #f4f4f1; --card: #fff; --ink: #1d1f22; --soft: #5d6168; --line: #d9dad5; --ok: #1f7a3a; --warn: #9a6200; --bad: #b3261e; }
  @media (prefers-color-scheme: dark) { :root { --bg: #16181b; --card: #202327; --ink: #eceef0; --soft: #a3a8af; --line: #34383d; --ok: #62c77d; --warn: #e5b04a; --bad: #ff8a80; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.45 -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; }
  header { padding: 20px 28px 8px; }
  h1 { margin: 0 0 4px; font-size: 28px; }
  h2 { margin: 24px 28px 8px; font-size: 20px; }
  p { margin: 6px 0; }
  .soft { color: var(--soft); }
  nav.slots { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 28px; position: sticky; top: 0; background: var(--bg); border-bottom: 1px solid var(--line); z-index: 2; }
  nav.slots a, nav.labels a { padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; text-decoration: none; color: var(--ink); background: var(--card); font-weight: 600; }
  nav.slots a.here { background: var(--ink); color: var(--bg); }
  nav.labels { display: flex; flex-wrap: wrap; gap: 6px; padding: 4px 28px 8px; }
  nav.labels a { font-weight: 500; font-size: 14px; padding: 2px 8px; }
  .legend { margin: 8px 28px; padding: 10px 14px; background: var(--card); border: 1px solid var(--line); border-radius: 8px; font-size: 14px; }
  .legend span { white-space: nowrap; margin-right: 14px; }
  .dot { display: inline-block; width: 11px; height: 11px; border-radius: 50%; vertical-align: -1px; margin-right: 4px; border: 1px solid #0006; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(520px, 1fr)); gap: 20px; padding: 8px 28px 40px; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 18px; padding: 8px 28px 40px; }
  .card, .tile { background: var(--card); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; scroll-margin-top: 64px; }
  .card:target { outline: 3px solid var(--ink); }
  .card img, .tile img { display: block; width: 100%; height: auto; background: #222; }
  .bar { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 10px 14px 4px; }
  .label { font-size: 30px; font-weight: 800; letter-spacing: .5px; font-variant-numeric: tabular-nums; }
  .rank { color: var(--soft); font-size: 14px; }
  .chip { display: inline-block; margin: 0 14px; padding: 2px 10px; border-radius: 99px; font-size: 14px; font-weight: 700; border: 1.5px solid currentColor; }
  .chip.clean { color: var(--ok); } .chip.warn { color: var(--warn); } .chip.fail { color: var(--bad); }
  .facts { padding: 6px 14px 4px; color: var(--soft); font-size: 14px; }
  details { padding: 2px 14px 12px; font-size: 13px; }
  details summary { cursor: pointer; color: var(--soft); }
  details ul { margin: 6px 0 0; padding-left: 18px; }
  .tile a { color: inherit; text-decoration: none; display: block; }
  .tile .bar { align-items: center; }
  .tile .name { font-size: 22px; font-weight: 800; }
`;

const LEGEND = `<div class="legend"><strong>Reading a preview.</strong>
  <span><i class="dot" style="background:#3b6fe0"></i><i class="dot" style="background:#d93a3a"></i><i class="dot" style="background:#3fb04a"></i><i class="dot" style="background:#e0b526"></i> big coloured dots: where each player starts</span>
  <span><i class="dot" style="background:#fff"></i> small white dots: supply sites</span>
  <span><i class="dot" style="background:#4a7fbf"></i> blue: water</span>
  <span><i class="dot" style="background:#969699"></i> grey bars: bridges</span>
  <span><i class="dot" style="background:#e2ce96"></i> light lines: roads</span>
  <span><i class="dot" style="background:#1e5024"></i> dark specks: trees</span>
  <span><i class="dot" style="background:#603c2c"></i> brown specks: buildings</span>
  <span>Darker shading: steeper ground. Cliffs and plateaus read as sharp light and dark edges.</span></div>`;

const page = (title: string, body: string): string => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body>\n${body}\n</body></html>\n`;

const slotNav = (res: CandidatesResult, here: string | null): string => `<nav class="slots"><a href="index.html"${here === null ? ' class="here"' : ''}>All slots</a>${res.slots.map((s) => `<a href="${esc(s.slot.id)}.html"${s.slot.id === here ? ' class="here"' : ''}>${esc(s.slot.id)}</a>`).join('')}</nav>`;

export function candidateCard(c: Ranked, rank: number, total: number): string {
  const v = verdictOf(c);
  const img = `${esc(c.slot)}/${esc(c.label)}/preview.png`;
  const findings = [...c.errors.map((e) => `<li><b>Error</b> ${esc(e.code)}: ${esc(e.message)}</li>`), ...c.warnings.map((e) => `<li>${esc(e.code)}: ${esc(e.message)}</li>`)];
  const facts = [`Layout: ${esc(c.layout)}`, `Symmetry: ${esc(c.symmetry)}`, `Even for every base: ${evenness(c)}%`, `Looks different from higher picks: ${Math.round(c.distinct * 100)}%`, `Seed ${c.seed}`];
  return `<article class="card" id="${esc(c.label)}">
  <div class="bar"><span class="label">${esc(c.label)}</span><span class="rank">#${rank} of ${total} by checks</span></div>
  <a href="${img}"><img src="${img}" alt="Preview of ${esc(c.label)}" loading="lazy"></a>
  <div><span class="chip ${v.kind}">${esc(v.text)}</span></div>
  <div class="facts">${facts.join(' &middot; ')}</div>
  ${findings.length === 0 ? '' : `<details><summary>What the checks said</summary><ul>${findings.join('')}</ul></details>`}
</article>`;
}

export function slotPage(res: CandidatesResult, slotId: string): string {
  const s = res.slots.find((x) => x.slot.id === slotId);
  if (s === undefined) throw new Error(`no slot ${slotId} in the results`);
  const byNumber = [...s.candidates].sort((a, b) => a.n - b.n);
  const clean = s.candidates.filter((c) => verdictOf(c).kind === 'clean').length;
  return page(`${s.slot.id}: ${slotTitle(s.slot)}`, `${slotNav(res, slotId)}
<header><h1>${esc(s.slot.id)}: ${esc(slotTitle(s.slot))}</h1>
<p><strong>Feature:</strong> ${esc(s.slot.feature)}. ${s.candidates.length} candidates, ${clean} with no problems found. Best first: the order mixes the checks' verdict with how different each layout looks.</p>
<p class="soft">To choose, reply with the label above the picture (for example <strong>${esc(s.candidates[0]?.label ?? `${s.slot.id}-01`)}</strong>), or say you want more of this slot.</p></header>
${LEGEND}
<h2>All of them, by number</h2><nav class="labels">${byNumber.map((c) => `<a href="#${esc(c.label)}">${esc(c.label)}</a>`).join('')}</nav>
<div class="grid">${s.candidates.map((c) => candidateCard(c, c.rank, s.candidates.length)).join('\n')}</div>`);
}

export function indexPage(res: CandidatesResult): string {
  const tiles = res.slots.map((s) => {
    const top = s.candidates[0] as Ranked;
    const clean = s.candidates.filter((c) => verdictOf(c).kind === 'clean').length;
    return `<div class="tile"><a href="${esc(s.slot.id)}.html"><img src="${esc(s.slot.id)}/${esc(top.label)}/preview.png" alt="First pick of ${esc(s.slot.id)}" loading="lazy">
  <div class="bar"><span class="name">${esc(s.slot.id)}</span><span class="rank">${s.candidates.length} candidates</span></div>
  <div class="facts">${esc(slotTitle(s.slot))}<br>${esc(s.slot.feature)}<br>${clean} with no problems found</div></a></div>`;
  });
  return page('Core map candidates', `${slotNav(res, null)}
<header><h1>Core map candidates</h1>
<p>${res.slots.length} slots, one map to choose for each. Open a slot to see every candidate big, then reply with the label you want for each slot (like <strong>${esc(res.slots[0]?.candidates[0]?.label ?? '2pSa-01')}</strong>), or ask for more of a slot.</p>
<p class="soft">Made by generator ${esc(res.generator.id)} ${esc(res.generator.version)}, palette ${esc(res.palette)}, biome ${esc(res.biome)} (the only 2050 biome for v1). The tile shows the first pick of each slot.</p></header>
${LEGEND}
<div class="tiles">${tiles.join('\n')}</div>`);
}

/** Writes `index.html` and one page per slot into `out`; returns their paths. */
export function writeContactSheet(res: CandidatesResult, out: string): { index: string; slots: string[] } {
  mkdirSync(out, { recursive: true });
  const index = join(out, 'index.html');
  writeFileSync(index, indexPage(res));
  const slots = res.slots.map((s) => { const p = join(out, `${s.slot.id}.html`); writeFileSync(p, slotPage(res, s.slot.id)); return p; });
  return { index, slots };
}
