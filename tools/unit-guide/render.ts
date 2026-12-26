// The guide as one self-contained HTML page: dark by default (the 2050 game's graphite and signal orange, Archivo), a light cream theme on a switch,
// searchable and filterable, every picture and the font inlined so the file works when it is sent on its own. Pure: the guide and the inlined assets in,
// the page out.
import type { Cell, Entry, FactionView, Guide, Tag, WeaponView } from './model';
import { KIND_LABEL } from './model';

export interface Assets {
  /** `<faction>/<slug>` to a `data:` URI of its 256 px icon. A key with no picture draws the entry's initials. */
  icons: ReadonlyMap<string, string>;
  /** The Archivo face as a `data:` URI, or null to fall back to the system sans. */
  font: string | null;
  /** "main 1a2b3c4, 15 Nov 2026": what the page was built from, shown in its header. */
  builtFrom: string;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const iconClass = (key: string): string => `i-${key.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
const initials = (name: string): string => name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase();
const money = (n: number): string => `$${n.toLocaleString('en-US')}`;

function icon(key: string | null, name: string, assets: Assets, cls = 'ic'): string {
  if (key !== null && assets.icons.has(key)) return `<span class="${cls} ${iconClass(key)}" role="img" aria-label="${esc(name)}"></span>`;
  return `<span class="${cls} mono-tile" aria-hidden="true">${esc(initials(name))}</span>`;
}
function tag(t: Tag): string {
  return `<span class="tag t-${t.tone}"${t.title ? ` title="${esc(t.title)}"` : ''}>${esc(t.text)}</span>`;
}
const link = (name: string, anchor: string | null): string => (anchor === null ? esc(name) : `<a href="#u-${anchor}">${esc(name)}</a>`);

/** Deals, one cell per target class: green where its weapons do full damage or more, a dash where they cannot hit that class at all. */
function cellTone(pct: number | null): string {
  if (pct === null) return 'c-none';
  return pct >= 120 ? 'c-good2' : pct >= 90 ? 'c-good' : pct >= 50 ? 'c-mid' : pct > 0 ? 'c-weak' : 'c-none';
}
function dealsStrip(cells: readonly Cell[]): string {
  const items = cells.map((c) => {
    const say = c.pct === null ? 'cannot hit' : `${c.pct}% of its damage lands`;
    return `<li class="${cellTone(c.pct)}" title="${esc(`${c.label}: ${say}`)}"><span>${esc(c.label)}</span><b>${c.pct === null ? '–' : c.pct}</b></li>`;
  }).join('');
  return `<div class="strip"><h6>Damage it deals, by target</h6><ul class="cells">${items}</ul></div>`;
}

/** Takes, hierarchy first: the weak spots, then what it shrugs off; types at full damage are summarised, not drawn as a row of hundreds. */
function takesBlock(e: Entry): string {
  const known = e.takes.filter((c): c is Cell & { pct: number } => c.pct !== null);
  const weak = known.filter((c) => c.pct > 100).sort((a, b) => b.pct - a.pct);
  const tough = known.filter((c) => c.pct < 100).sort((a, b) => a.pct - b.pct);
  const chip = (c: Cell & { pct: number }, tone: string): string =>
    `<span class="dmg ${tone}" title="${esc(`${c.label}: ${c.pct}% of its damage gets through`)}">${esc(c.label)} <b>${c.pct === 0 ? 'immune' : `${c.pct}%`}</b></span>`;
  const row = (label: string, chips: string): string => `<div class="dmg-row"><span class="dmg-k">${label}</span><span class="dmg-v">${chips}</span></div>`;
  const rest = known.length - weak.length - tough.length;
  return `<div class="takes"><h6>Damage it takes</h6>
    ${weak.length > 0 ? row('Weak to', weak.map((c) => chip(c, c.pct >= 130 ? 'd-bad2' : 'd-bad')).join('')) : ''}
    ${tough.length > 0 ? row('Shrugs off', tough.map((c) => chip(c, c.pct <= 30 ? 'd-good2' : 'd-good')).join('')) : ''}
    ${rest > 0 ? `<p class="note">${weak.length + tough.length === 0 ? 'Full damage from every type.' : `Full damage from the other ${rest === 1 ? 'type' : `${rest} types`}.`}</p>` : ''}
  </div>`;
}

function weaponLine(w: WeaponView): string {
  const bits: string[] = [];
  if (w.blast) bits.push(`one blast, ${w.damage}${w.radius > 0 ? ` in radius ${w.radius}` : ''}`);
  else {
    bits.push(`${w.damage}${w.radius > 0 ? ` (radius ${w.radius})` : ''} a hit`);
    if (w.clip > 0) bits.push(`${w.clip} shots, then reload`);
    else bits.push(`every ${w.everySec} s`);
    if (!w.utility) bits.push(`≈${Math.round(w.dps)}/s`);
  }
  bits.push(`range ${w.range}${w.minRange > 0 ? ` (min ${w.minRange})` : ''}`);
  return `<li class="wpn">
    <div class="wpn-h"><b>${esc(w.name)}</b><span class="tag t-neutral">${esc(w.typeLabel)}</span><span class="wpn-t">${esc(w.targets)}</span></div>
    <div class="wpn-m">${bits.map(esc).join('<i>·</i>')}</div>
    ${w.when !== null || w.notes.length > 0 ? `<div class="wpn-n">${[w.when, ...w.notes].filter((x): x is string => x !== null).map(esc).join('<i>·</i>')}</div>` : ''}
  </li>`;
}

function facts(list: readonly { label: string; value: string }[]): string {
  return list.length === 0 ? '' : `<span class="facts">${list.map((f) => `<span class="fact">${esc(f.label)} <b>${esc(f.value)}</b></span>`).join('')}</span>`;
}

function stat(label: string, value: string | null): string {
  return value === null || value === '' ? '' : `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
}

function card(e: Entry, guide: Guide, assets: Assets): string {
  const head = `<header class="ch">
    ${icon(e.icon, e.name, assets)}
    <div class="ch-t">
      <h4>${esc(e.name)}</h4>
      <p class="role">${esc(e.role || KIND_LABEL[e.kind])}</p>
      ${e.tags.length > 0 ? `<div class="tags">${e.tags.map(tag).join('')}</div>` : ''}
    </div>
    <div class="price"><b>${e.cost > 0 ? money(e.cost) : 'Free'}</b><span>${e.buildSec > 0 ? `${e.buildSec} s` : ''}</span></div>
  </header>`;
  const stats = `<dl class="stats">
    ${stat('Kind', esc(KIND_LABEL[e.kind]))}
    ${stat('Health', e.health > 0 ? String(e.health) : null)}
    ${stat('Armour', esc(e.armour))}
    ${stat('Speed', e.speed === null ? null : `${e.speed} <small>${esc(e.speedLabel ?? '')}</small>`)}
    ${stat('Vision', e.vision > 0 ? String(e.vision) : null)}
    ${stat('Power', e.power === null ? null : esc(e.power))}
    ${stat(e.kind === 'structure' ? 'Built by' : 'Built at', e.builtAt.length > 0 ? e.builtAt.map((b) => link(b.name, b.anchor)).join(', ') : null)}
    ${stat('Needs', e.requires.length > 0 ? e.requires.map(esc).join('; ') : null)}
  </dl>`;
  const weapons = e.weapons.length === 0 ? '' : `<section class="sec full"><h5>Weapons</h5><ul class="wpns">${e.weapons.map(weaponLine).join('')}</ul></section>`;
  const matchup = `<section class="sec full matchup">
    ${e.deals !== null ? dealsStrip(e.deals) : ''}
    ${takesBlock(e)}
    ${e.armourNotes.length > 0 ? `<div class="notes">${e.armourNotes.map((n) => `<p class="note">${esc(n)}</p>`).join('')}</div>` : ''}
  </section>`;
  const abilities = e.abilities.length + e.traits.length === 0 ? '' : `<section class="sec"><h5>Abilities</h5>
    ${e.abilities.length > 0 ? `<ul class="abils">${e.abilities.map((a) => `<li>${icon(a.icon, a.name, assets, 'ic ic-s')}<div><div class="ab-h"><b>${esc(a.name)}</b>${a.kind === 'tap' ? '<span class="tag t-neutral">Tap</span>' : ''}${facts(a.facts)}</div>${a.text ? `<p>${esc(a.text)}</p>` : ''}</div></li>`).join('')}</ul>` : ''}
    ${e.traits.length > 0 ? `<ul class="traits">${e.traits.map((t) => `<li>${esc(t.text)}${facts(t.facts)}${t.notInGame ? ' <span class="tag t-warn" title="The design describes it; the game does not run it yet">Not in game yet</span>' : ''}</li>`).join('')}</ul>` : ''}
  </section>`;
  const sw = [['Strong against', e.strong], ['Weak against', e.weak], ['Counter with', e.counter]].filter(([, v]) => v);
  const threats = e.threats.length > 0
    ? `<p class="threats full"><span title="Other factions' units that deal the most damage a second to it for each $1,000 they cost">Best buys vs it</span>${e.threats.map((t) => `<a href="#u-${t.anchor}" data-faction="${esc(t.faction)}" title="${esc(`${guide.factions.find((f) => f.key === t.faction)?.name ?? ''}: ${t.perK} damage a second per $1,000 against it`)}"><span class="lamp lamp-s" aria-hidden="true"></span>${esc(t.name)}</a>`).join('')}</p>`
    : '';
  const matchText = sw.length + e.threats.length === 0 ? '' : `<section class="sec sw">${sw.length > 0 ? `<dl>${sw.map(([k, v]) => `<div><dt>${esc(k!)}</dt><dd>${esc(v!)}</dd></div>`).join('')}</dl>` : ''}${threats}</section>`;
  const upRow = (u: Entry['upgrades'][number]): string => `<li>${icon(u.icon, u.name, assets, 'ic ic-xs')}<div><div class="up-h"><b>${esc(u.name)}</b><span>${esc(u.cost)}${u.where.length > 0 ? ` · ${esc(u.where.join(' or '))}` : ''}</span></div>${u.desc ? `<p>${esc(u.desc)}</p>` : ''}</div></li>`;
  const upgrades = e.upgrades.length === 0 ? '' : `<section class="sec full"><h5>Upgrades that affect it</h5><ul class="ups">${e.upgrades.map(upRow).join('')}</ul></section>`;
  const kits = e.kits.length === 0 ? '' : `<section class="sec full"><h5>Scrap kits it takes</h5><ul class="ups">${e.kits.map(upRow).join('')}</ul></section>`;
  const builds = e.builds.length === 0 ? '' : `<section class="sec full"><h5>${e.kind === 'structure' || e.tags.some((t) => t.text === 'Builder') ? 'Builds' : 'Builds in the field'}</h5><ul class="builds">${e.builds.map((b) => `<li>${b.anchor === null ? '' : `<a href="#u-${b.anchor}">`}${icon(b.icon, b.name, assets, 'ic ic-xs')}<span>${esc(b.name)}</span>${b.anchor === null ? '' : '</a>'}</li>`).join('')}</ul></section>`;
  const researches = e.researches.length === 0 ? '' : `<section class="sec full"><h5>Upgrades bought here</h5><ul class="ups">${e.researches.map(upRow).join('')}</ul></section>`;
  const powers = e.powers.length === 0 ? '' : `<section class="sec full"><h5>Powers launched here</h5><p class="plain">${e.powers.map(esc).join(' · ')}</p></section>`;
  const rework = e.rework === null ? '' : `<p class="rework"><b>Rework coming.</b> ${esc(e.rework)}</p>`;
  const foot = `<footer class="cf full"><code>${esc(e.id)}</code>${e.textVsRules.length > 0 ? `<span class="tag t-warn" title="${esc(e.textVsRules.join('; '))}">Text and rules differ</span>` : ''}</footer>`;
  return `<article class="card" id="u-${e.anchor}" data-id="${esc(e.id)}" data-kind="${e.kind}" data-faction="${e.faction}" data-search="${esc(e.search)}">
    ${head}
    ${e.desc ? `<p class="desc">${esc(e.desc)}</p>` : ''}
    ${stats}${rework}${weapons}${matchup}${abilities}${matchText}${builds}${researches}${powers}${upgrades}${kits}${foot}
  </article>`;
}

function factionSection(f: FactionView, guide: Guide, assets: Assets): string {
  const roster = [...f.units, ...f.structures].map((e) => `<a href="#u-${e.anchor}" title="${esc(e.name)}" data-roster="${esc(e.id)}">${icon(e.icon, e.name, assets, 'ic ic-r')}</a>`).join('');
  const mech = f.mechanics.map((m) => `<div class="mech"><h4>${esc(m.title)}</h4><p>${esc(m.text)}</p>${facts(m.facts)}</div>`).join('');
  const th = (cols: string[]): string => `<div class="tr th" role="row">${cols.map((c) => `<div class="td" role="columnheader">${esc(c)}</div>`).join('')}</div>`;
  const upTable = (rows: FactionView['upgrades'], scrap: boolean): string => `<div class="table" role="table">
    ${th(scrap ? ['Kit', 'Cost', 'Fitted at', 'What it does'] : ['Upgrade', 'Cost and time', 'Bought at', 'What it does'])}
    ${rows.map((u) => `<div class="tr" role="row">
      <div class="td td-name" role="cell">${icon(u.icon, u.name, assets, 'ic ic-xs')}<b>${esc(u.name)}</b></div>
      <div class="td td-cost" role="cell">${esc(u.cost)}${!scrap && u.time > 0 ? ` <small>${u.time} s</small>` : ''}</div>
      <div class="td td-where" role="cell">${esc(u.where.join(' or ') || '–')}</div>
      <div class="td td-desc" role="cell">${esc(u.desc)}${u.affects.length > 0 ? `<small class="aff">${scrap ? 'Taken by' : 'Affects'} ${esc(u.affects.join(', '))}</small>` : ''}</div>
    </div>`).join('')}
  </div>`;
  const powers = f.powers.length === 0 ? '' : `<h3>Powers</h3><div class="table" role="table">${th(['Power', 'Cooldown', 'Unlocked by', 'What it does'])}${f.powers.map((p) => `<div class="tr" role="row">
      <div class="td td-name" role="cell">${icon(p.icon, p.name, assets, 'ic ic-xs')}<b>${esc(p.name)}</b></div>
      <div class="td td-cost" role="cell">${p.reloadSec > 0 ? `${p.reloadSec} s <small>cooldown</small>` : ''}</div>
      <div class="td td-where" role="cell">${esc(p.unlock)}</div>
      <div class="td td-desc" role="cell">${esc(p.desc)}${p.from.length > 0 ? `<small class="aff">From the ${esc(p.from.join(' or '))}</small>` : ''}</div>
    </div>`).join('')}</div>`;
  const promos = f.promotions.length === 0 ? '' : `<h3>Promotions</h3><div class="promos">${f.promotions.map((p) => `<div class="promo"><h4>${esc(p.rank)}</h4><ul>${p.items.map((i) => `<li>${icon(i.icon, i.name, assets, 'ic ic-xs')}<span>${esc(i.name)}</span></li>`).join('')}</ul></div>`).join('')}</div>`;
  const hidden = f.hidden.length === 0 ? '' : `<p class="hiddenlist"><b>Not buildable in this build:</b> ${f.hidden.map((h) => `${esc(h.name)}. ${esc(h.reason)}`).join(' ')}</p>`;
  return `<section class="faction" id="${f.key}" data-faction="${f.key}">
    <header class="fh">
      <div class="fh-t"><h2><span class="lamp" aria-hidden="true"></span>${esc(f.name)}</h2><p class="count">${f.units.length} units · ${f.structures.length} buildings</p></div>
      <p class="identity">${esc(f.identity)}</p>
      ${f.reworkNote !== null ? `<p class="rework">${esc(f.reworkNote)}</p>` : ''}
      <nav class="roster" aria-label="${esc(f.name)} roster">${roster}</nav>
    </header>
    <div class="extras">
      <div class="mechs">${mech}</div>
    </div>
    <h3 class="grp">Units</h3>
    <div class="grid">${f.units.map((e) => card(e, guide, assets)).join('')}</div>
    <h3 class="grp">Buildings</h3>
    <div class="grid">${f.structures.map((e) => card(e, guide, assets)).join('')}</div>
    <div class="extras">
      ${f.upgrades.length > 0 ? `<h3>Upgrades</h3>${upTable(f.upgrades, false)}` : ''}
      ${f.kits.length > 0 ? `<h3>Scrap kits</h3>${upTable(f.kits, true)}` : ''}
      ${powers}${promos}${hidden}
    </div>
  </section>`;
}

const CSS = String.raw`
:root{color-scheme:dark;--bg:#131417;--plate:#1a1b1e;--plate2:#212226;--plate3:#2a2b30;--line:#2f3136;--line2:#46484e;--ink:#eceae4;--ink2:#c4c0b7;--ink3:#9a948a;
--accent:#ff8a1f;--accent-soft:rgba(255,138,31,.12);--ok:#86cc8a;--ok-soft:rgba(127,198,131,.16);--warn:#e9b24c;--warn-soft:rgba(233,178,76,.12);--err:#f27a62;--err-soft:rgba(240,111,85,.16);
--f-argent:#6fd3ec;--f-kiln:#f2c443;--f-fray:#a9d05e;--f-null-directive:#e2463c;--r:10px;--shadow:0 1px 0 rgba(255,255,255,.03) inset,0 8px 24px rgba(0,0,0,.28);
--font:'Archivo',ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif}
:root[data-theme=light]{color-scheme:light;--bg:#FDFCF9;--plate:#ffffff;--plate2:#f6f4ee;--plate3:#eeebe3;--line:#e6e1d6;--line2:#cfc8ba;--ink:#1B1A16;--ink2:#46423a;--ink3:#6b665c;
--accent:#b85400;--accent-soft:rgba(184,84,0,.09);--ok:#2c7a33;--ok-soft:rgba(44,122,51,.1);--warn:#8a5a00;--warn-soft:rgba(138,90,0,.09);--err:#b3361f;--err-soft:rgba(179,54,31,.09);
--f-argent:#1d87a8;--f-kiln:#9c7300;--f-fray:#5a8519;--f-null-directive:#c0302a;--shadow:0 1px 2px rgba(40,30,10,.05),0 6px 18px rgba(40,30,10,.06)}
*{box-sizing:border-box}
html{scroll-padding-top:150px}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 var(--font);font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration-color:var(--line2);text-underline-offset:2px}
a:hover{text-decoration-color:var(--accent)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:var(--r)}
h1,h2,h3,h4,h5,h6{margin:0;font-weight:700;line-height:1.2}
small{color:var(--ink3);font-size:12px}
[data-faction=argent]{--fc:var(--f-argent)}[data-faction=kiln]{--fc:var(--f-kiln)}[data-faction=fray]{--fc:var(--f-fray)}[data-faction=null-directive]{--fc:var(--f-null-directive)}
.top{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line)}
.top-in{max-width:1400px;margin:0 auto;padding:12px 24px;display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center}
.brand{display:flex;align-items:baseline;gap:10px;margin-right:auto}
.brand h1{font-size:22px;font-stretch:75%;letter-spacing:.01em}
.brand .glyph{display:inline-grid;place-items:center;height:28px;padding:0 8px;border-radius:var(--r);background:var(--accent);color:#1c1005;font-weight:800;font-size:13px;font-stretch:80%;align-self:center}
.brand .sub{color:var(--ink3);font-size:13px}
:root[data-theme=light] .brand .glyph{color:#fff}
.search{flex:1 1 280px;max-width:420px;position:relative}
.search input{width:100%;height:40px;padding:0 12px 0 36px;border-radius:var(--r);border:1px solid var(--line2);background:var(--plate);color:var(--ink);font:inherit}
.search input::placeholder{color:var(--ink3)}
.search svg{position:absolute;left:11px;top:11px;width:18px;height:18px;stroke:var(--ink3)}
.controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center;width:100%}
.pills{display:flex;flex-wrap:wrap;gap:6px}
.pill{height:34px;padding:0 12px;border-radius:var(--r);border:1px solid var(--line2);background:transparent;color:var(--ink2);font:inherit;font-size:14px;cursor:pointer;display:inline-flex;align-items:center;gap:7px}
.pill:hover{border-color:var(--ink3);color:var(--ink)}
.pill[aria-pressed=true]{background:var(--plate3);border-color:var(--ink3);color:var(--ink)}
.pill .lamp{width:8px;height:8px}
.sep{width:1px;height:22px;background:var(--line2);margin:0 4px}
.tools{margin-left:auto;display:flex;gap:6px;align-items:center}
.status{color:var(--ink3);font-size:13px;min-width:9ch}
main{max-width:1400px;margin:0 auto;padding:20px 24px 64px}
.intro{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:4px 0 12px}
.ov{display:block;text-decoration:none;background:var(--plate);border:1px solid var(--line);border-left:3px solid var(--fc);border-radius:var(--r);padding:14px 16px;box-shadow:var(--shadow);transition:border-color .15s,transform .15s}
.ov:hover{border-color:var(--line2);border-left-color:var(--fc);transform:translateY(-1px)}
.ov h2{font-size:19px;font-stretch:78%}
.ov p{margin:6px 0 0;color:var(--ink2);font-size:13.5px;line-height:1.45}
.ov .ov-n{margin-top:8px;color:var(--ink3);font-size:13px}
.ov .sig{margin-top:10px;display:flex;flex-wrap:wrap;gap:6px}
.howto{color:var(--ink3);font-size:13px;margin:0 0 8px;max-width:1100px}
.howto b{color:var(--ink2);font-weight:600}
.lamp{display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--fc);box-shadow:0 0 0 3px color-mix(in srgb,var(--fc) 22%,transparent)}
.lamp-s{width:7px;height:7px;box-shadow:none;margin-right:6px;vertical-align:1px}
.faction{margin-top:44px}
.fh{background:var(--plate);border:1px solid var(--line);border-top:3px solid var(--fc);border-radius:var(--r);padding:18px 20px;box-shadow:var(--shadow)}
.fh-t{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap}
.fh h2{font-size:32px;font-stretch:72%;display:flex;align-items:center;gap:12px}
.fh .count{margin:0;color:var(--ink3);font-size:14px}
.identity{margin:8px 0 0;color:var(--ink2);max-width:980px;font-size:15.5px}
.roster{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px}
.roster a{display:block;border-radius:var(--r);transition:transform .12s}
.roster a:hover{transform:translateY(-2px)}
.mechs{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;margin-top:12px}
.mech{background:var(--plate2);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px}
.mech h4{font-size:16px;font-stretch:80%;color:var(--fc)}
:root[data-theme=light] .mech h4{color:var(--ink)}
.mech p{margin:6px 0 8px;color:var(--ink2);font-size:14px}
h3{font-size:20px;font-stretch:78%;margin:28px 0 12px;display:flex;align-items:center;gap:10px}
h3::after{content:"";flex:1;height:1px;background:var(--line)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(400px,1fr));gap:14px;align-items:start}
.card{background:var(--plate);border:1px solid var(--line);border-radius:var(--r);padding:16px;box-shadow:var(--shadow);display:flex;flex-direction:column;gap:12px;min-width:0}
.card:target{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent-soft),var(--shadow)}
.ch{display:grid;grid-template-columns:auto 1fr auto;gap:14px;align-items:start}
.ic{display:inline-block;width:76px;height:76px;border-radius:var(--r);background:#0d0e10 center/cover no-repeat;flex:none;border:1px solid var(--line)}
:root[data-theme=light] .ic{background-color:#23242a}
.ic-s{width:44px;height:44px}.ic-xs{width:30px;height:30px}.ic-r{width:44px;height:44px}
.mono-tile{display:inline-grid;place-items:center;color:var(--ink2);font-weight:700;font-stretch:80%;background:var(--plate3)!important}
.ch h4{font-size:21px;font-stretch:80%}
.role{margin:2px 0 0;color:var(--ink2);font-size:14px}
.price{text-align:right;white-space:nowrap}
.price b{display:block;font-size:20px;font-weight:600}
.price span{color:var(--ink3);font-size:13px}
.tags{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px}
.tag{display:inline-flex;align-items:center;height:20px;padding:0 7px;border:1px solid var(--line2);border-radius:var(--r);font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--ink2);white-space:nowrap}
.t-accent{color:var(--accent);border-color:color-mix(in srgb,var(--accent) 55%,transparent)}
.t-warn{color:var(--warn);border-color:color-mix(in srgb,var(--warn) 55%,transparent)}
.t-err{color:var(--err);border-color:color-mix(in srgb,var(--err) 55%,transparent)}
.t-ok{color:var(--ok);border-color:color-mix(in srgb,var(--ok) 55%,transparent)}
.desc{margin:0;color:var(--ink2)}
.stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px 14px;margin:0;padding:12px 0 0;border-top:1px solid var(--line)}
.stats div{min-width:0}
.stats dt{color:var(--ink3);font-size:12px}
.stats dd{margin:0;font-weight:600;font-size:14px;overflow-wrap:anywhere}
.stats dd small{font-weight:400}
.sec{border-top:1px solid var(--line);padding-top:12px}
.sec h5{font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--ink3);margin-bottom:8px}
.sec h6{font-size:12px;font-weight:500;color:var(--ink3);margin:0 0 6px}
.wpns,.abils,.traits,.ups,.builds{list-style:none;margin:0;padding:0}
.wpn+.wpn{margin-top:8px}
.wpn-h{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center}
.wpn-t{color:var(--ink3);font-size:13px}
.wpn-m,.wpn-n{color:var(--ink2);font-size:13.5px;margin-top:2px}
.wpn-n{color:var(--ink3)}
.wpn-m i,.wpn-n i{font-style:normal;color:var(--line2);margin:0 6px}
.matchup{display:grid;gap:10px}
.notes{display:grid;gap:2px}
.cells{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(58px,1fr));gap:4px}
.cells li{border-radius:var(--r);padding:5px 6px;background:var(--plate2);border:1px solid var(--line);display:flex;flex-direction:column;gap:1px;min-width:0}
.cells span{font-size:11px;color:var(--ink3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cells b{font-size:15px;font-weight:600}
.c-good2{background:var(--ok-soft)!important;border-color:color-mix(in srgb,var(--ok) 45%,transparent)!important}.c-good2 b{color:var(--ok)}
.c-good b{color:var(--ok)}
.c-mid b{color:var(--ink)}
.c-weak b{color:var(--ink3)}
.c-bad b{color:var(--warn)}
.c-bad2{background:var(--err-soft)!important;border-color:color-mix(in srgb,var(--err) 45%,transparent)!important}.c-bad2 b{color:var(--err)}
.c-none b{color:var(--ink3);font-weight:400}
.note{margin:0;color:var(--ink3);font-size:13px}
.takes h6 span{color:var(--ink3);font-weight:400}
.dmg-row{display:grid;grid-template-columns:86px 1fr;gap:8px;align-items:start;margin-bottom:6px}
.dmg-k{color:var(--ink3);font-size:13px;padding-top:3px}
.dmg-v{display:flex;flex-wrap:wrap;gap:4px}
.dmg{display:inline-flex;gap:5px;align-items:baseline;font-size:13px;color:var(--ink2);border:1px solid var(--line);background:var(--plate2);border-radius:var(--r);padding:2px 8px;white-space:nowrap}
.dmg b{font-weight:600}
.d-bad b{color:var(--warn)}
.d-bad2{background:var(--err-soft);border-color:color-mix(in srgb,var(--err) 45%,transparent)}.d-bad2 b{color:var(--err)}
.d-good b{color:var(--ok)}
.d-good2{background:var(--ok-soft);border-color:color-mix(in srgb,var(--ok) 45%,transparent)}.d-good2 b{color:var(--ok)}
.abils li{display:grid;grid-template-columns:auto 1fr;gap:12px;align-items:start}
.abils li+li{margin-top:10px}
.ab-h{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center}
.abils p{margin:3px 0 0;color:var(--ink2);font-size:14px}
.facts{display:inline-flex;flex-wrap:wrap;gap:4px}
.fact{font-size:12px;color:var(--ink3);background:var(--plate2);border:1px solid var(--line);border-radius:var(--r);padding:1px 7px;white-space:nowrap}
.fact b{color:var(--ink);font-weight:600}
.mech .facts{margin-top:2px}
.traits{margin-top:10px}
.abils+.traits{padding-top:10px;border-top:1px dashed var(--line)}
.traits li{position:relative;padding-left:14px;color:var(--ink2);font-size:14px}
.traits li+li{margin-top:5px}
.traits li::before{content:"";position:absolute;left:2px;top:.62em;width:5px;height:5px;border-radius:50%;background:var(--line2)}
.traits .facts{margin-left:6px;vertical-align:1px}
.sw dl{margin:0;display:grid;gap:6px}
.sw dl div{display:grid;grid-template-columns:118px 1fr;gap:10px}
.sw dt{color:var(--ink3);font-size:13px}
.sw dd{margin:0;font-size:14px}
.threats{margin:10px 0 0;display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:13px}
.threats>span{color:var(--ink3);width:118px;margin-right:4px;cursor:help;text-decoration:underline dotted var(--line2);text-underline-offset:3px}
.threats a{border:1px solid var(--line2);border-radius:var(--r);padding:2px 8px;text-decoration:none}
.threats a:hover{border-color:var(--accent)}
.ups li{display:grid;grid-template-columns:auto 1fr;gap:10px;align-items:start}
.ups li+li{margin-top:8px}
.up-h{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}
.up-h span{color:var(--ink3);font-size:13px}
.ups p{margin:1px 0 0;color:var(--ink2);font-size:13.5px}
.builds{display:flex;flex-wrap:wrap;gap:6px}
.builds li a,.builds li{display:inline-flex;align-items:center;gap:6px;text-decoration:none}
.builds li{border:1px solid var(--line);border-radius:var(--r);padding:3px 8px 3px 3px;font-size:13.5px}
.builds .ic-xs{width:26px;height:26px}
.plain{margin:0;color:var(--ink2);font-size:14px}
.rework{margin:0;padding:10px 12px;border:1px solid color-mix(in srgb,var(--warn) 50%,transparent);background:var(--warn-soft);border-radius:var(--r);color:var(--ink2);font-size:14px}
.rework b{color:var(--warn)}
.fh .rework{margin-top:12px;max-width:980px}
.cf{display:flex;justify-content:space-between;gap:8px;align-items:center;border-top:1px solid var(--line);padding-top:10px}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:var(--ink3)}
.table{background:var(--plate);border:1px solid var(--line);border-radius:var(--r);overflow:hidden;box-shadow:var(--shadow)}
.tr{display:grid;grid-template-columns:minmax(200px,1.1fr) 120px minmax(150px,.9fr) minmax(0,2.4fr);gap:14px;padding:10px 14px;align-items:center}
.tr+.tr{border-top:1px solid var(--line)}
.th{padding-top:8px;padding-bottom:8px;background:var(--plate2)}
.th .td{font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--ink3)}
.td{min-width:0;font-size:14px}
.td-name{display:flex;align-items:center;gap:10px}
.td-cost{font-weight:600}
.td-where{color:var(--ink2)}
.td-desc{color:var(--ink2)}
.aff{display:block;margin-top:2px}
.promos{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.promo{background:var(--plate);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px;box-shadow:var(--shadow)}
.promo h4{font-size:15px;font-stretch:80%;margin-bottom:8px}
.promo ul{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.promo li{display:flex;align-items:center;gap:10px;font-size:14px}
.hiddenlist{margin:16px 0 0;color:var(--ink3);font-size:13.5px;max-width:1100px}
.hiddenlist b{color:var(--ink2)}
.empty{display:none;margin:40px auto;text-align:center;color:var(--ink2);max-width:560px}
.empty b{color:var(--ink)}
body.compact .full{display:none!important}
body.compact .grid{grid-template-columns:repeat(auto-fill,minmax(330px,1fr))}
body.searching .extras,body.searching .roster,body.searching .intro{display:none}
body.searching .faction{margin-top:24px}
[hidden]{display:none!important}
footer.site{max-width:1400px;margin:0 auto;padding:0 24px 48px;color:var(--ink3);font-size:13px}
footer.site p{margin:4px 0}
@media (max-width:1100px){.intro{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:720px){
  html{scroll-padding-top:150px}
  .top-in{padding:10px 14px;gap:8px}
  .brand .sub{display:none}
  .search{max-width:none;flex-basis:100%;order:3}
  .controls{order:4;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -14px;padding:0 14px 2px;width:calc(100% + 28px)}
  .controls::-webkit-scrollbar{display:none}
  .pills{flex-wrap:nowrap}
  .pill{flex:none;white-space:nowrap}
  .tools{margin-left:0}
  .status{display:none}
  main{padding:14px 14px 48px}
  .intro{grid-template-columns:1fr;gap:8px}
  .ov .ov-id{display:none}
  .grid,body.compact .grid{grid-template-columns:1fr}
  .card{padding:14px}
  .ch>.ic{width:60px;height:60px}
  .ch{gap:12px}
  .ch h4{font-size:19px}
  .fh{padding:16px}
  .fh h2{font-size:27px}
  .tr{grid-template-columns:1fr auto;gap:4px 10px}
  .td-where,.td-desc{grid-column:1 / -1}
  .td-cost{text-align:right}
  .th{display:none}
  .th+.tr{border-top:0}
  .sw dl div{grid-template-columns:1fr;gap:0}
  .threats>span{width:100%}
  .pill{height:36px}
  .cells{grid-template-columns:repeat(3,minmax(0,1fr))}
}
@media (prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}
`;

const JS = String.raw`
(()=>{
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const root=document.documentElement,body=document.body;
const store={get:k=>{try{return localStorage.getItem('ug-'+k)}catch(e){return null}},set:(k,v)=>{try{localStorage.setItem('ug-'+k,v)}catch(e){}}};
if(store.get('theme')==='light')root.dataset.theme='light';
if(store.get('compact')==='1')body.classList.add('compact');
const q=$('#q'),status=$('#status'),empty=$('#empty'),cards=$$('.card'),sections=$$('.faction');
let faction='all',kind='all';
function apply(){
  const terms=q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  body.classList.toggle('searching',terms.length>0||kind!=='all');
  let shown=0;
  for(const c of cards){const ok=(faction==='all'||c.dataset.faction===faction)&&(kind==='all'||c.dataset.kind===kind||(kind==='vehicle'&&c.dataset.kind==='aircraft'&&false))&&terms.every(t=>c.dataset.search.includes(t));c.hidden=!ok;if(ok)shown++;}
  for(const s of sections){const any=$$('.card',s).some(c=>!c.hidden);s.hidden=!any||(faction!=='all'&&s.dataset.faction!==faction);for(const g of $$('.grid',s)){const h=g.previousElementSibling;const vis=$$('.card',g).some(c=>!c.hidden);g.hidden=!vis;if(h&&h.classList.contains('grp'))h.hidden=!vis;}}
  $('.intro').hidden=faction!=='all';
  status.textContent=shown===cards.length?cards.length+' entries':shown+' of '+cards.length;
  empty.style.display=shown===0?'block':'none';
  if(shown===0)$('#empty-q').textContent=q.value.trim();
}
function press(group,btn){for(const b of $$('[data-'+group+']'))b.setAttribute('aria-pressed',b===btn?'true':'false');}
for(const b of $$('[data-f]'))b.addEventListener('click',()=>{faction=b.dataset.f;press('f',b);apply();if(faction!=='all')window.scrollTo({top:0});});
for(const b of $$('[data-k]'))b.addEventListener('click',()=>{kind=b.dataset.k;press('k',b);apply();});
for(const a of $$('.ov'))a.addEventListener('click',e=>{const f=a.dataset.go;const b=$('[data-f="'+f+'"]');if(b){e.preventDefault();faction=f;press('f',b);apply();window.scrollTo({top:0});}});
q.addEventListener('input',apply);
document.addEventListener('keydown',e=>{if(e.key==='/'&&document.activeElement!==q){e.preventDefault();q.focus();}if(e.key==='Escape'&&document.activeElement===q){q.value='';apply();}});
$('#compact').addEventListener('click',()=>{const on=body.classList.toggle('compact');store.set('compact',on?'1':'0');$('#compact').setAttribute('aria-pressed',on?'true':'false');});
$('#compact').setAttribute('aria-pressed',body.classList.contains('compact')?'true':'false');
$('#theme').addEventListener('click',()=>{const light=root.dataset.theme!=='light';if(light)root.dataset.theme='light';else delete root.dataset.theme;store.set('theme',light?'light':'dark');$('#theme').textContent=light?'Dark':'Light';});
$('#theme').textContent=root.dataset.theme==='light'?'Dark':'Light';
document.addEventListener('click',e=>{const a=e.target.closest('a[href^="#u-"]');if(!a)return;const t=document.getElementById(a.getAttribute('href').slice(1));if(t&&t.hidden){q.value='';faction='all';kind='all';press('f',$('[data-f="all"]'));press('k',$('[data-k="all"]'));apply();}});
apply();
})();
`;

/** The whole page. */
export function renderGuide(guide: Guide, assets: Assets): string {
  const iconCss = [...assets.icons].map(([key, uri]) => `.${iconClass(key)}{background-image:url("${uri}")}`).join('\n');
  const fontCss = assets.font === null ? '' : `@font-face{font-family:'Archivo';font-style:normal;font-weight:100 900;font-stretch:62% 125%;font-display:swap;src:url("${assets.font}") format('woff2')}`;
  const total = guide.factions.reduce((n, f) => n + f.units.length + f.structures.length, 0);
  const overview = guide.factions.map((f) => `<a class="ov" href="#${f.key}" data-go="${f.key}" data-faction="${f.key}">
      <h2>${esc(f.name)}</h2>
      <p class="ov-id">${esc(/^.*?[.!?](?=\s|$)/s.exec(f.identity)?.[0] ?? f.identity)}</p>
      <div class="sig">${f.mechanics.map((m) => `<span class="tag t-neutral">${esc(m.title)}</span>`).join('')}</div>
      <p class="ov-n">${f.units.length} units · ${f.structures.length} buildings</p>
    </a>`).join('');
  const kinds: [string, string][] = [['all', 'Everything'], ['infantry', 'Infantry'], ['vehicle', 'Vehicles'], ['aircraft', 'Aircraft'], ['structure', 'Buildings']];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<title>2050 units: abilities, weaknesses and upgrades</title>
<meta name="description" content="Every unit and building of threat_command's 2050 game, from the shipped rules.">
<style>${fontCss}
${CSS}
${iconCss}</style></head>
<body>
<header class="top"><div class="top-in">
  <div class="brand"><span class="glyph">2050</span><h1>Units</h1><span class="sub">${total} entries across ${guide.factions.length} factions · ${esc(assets.builtFrom)}</span></div>
  <label class="search"><svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="q" type="search" placeholder="Search a name, ability, upgrade or counter" aria-label="Search units" autocomplete="off"></label>
  <div class="controls">
    <div class="pills" role="group" aria-label="Faction"><button class="pill" data-f="all" aria-pressed="true">All factions</button>${guide.factions.map((f) => `<button class="pill" data-f="${f.key}" data-faction="${f.key}" aria-pressed="false"><span class="lamp" aria-hidden="true"></span>${esc(f.name)}</button>`).join('')}</div>
    <span class="sep" aria-hidden="true"></span>
    <div class="pills" role="group" aria-label="Kind">${kinds.map(([k, l]) => `<button class="pill" data-k="${k}" aria-pressed="${k === 'all' ? 'true' : 'false'}">${esc(l)}</button>`).join('')}</div>
    <div class="tools"><span id="status" class="status" role="status" aria-live="polite"></span><button class="pill" id="compact" title="Show only the essentials on each card">Compact</button><button class="pill" id="theme" title="Switch between the dark and light themes">Light</button></div>
  </div>
</div></header>
<main>
  <p class="howto">Every unit and building the 2050 game ships today, read from its rules. <b>Damage it takes</b> shows how much of each damage type gets through its armour: weak spots in red, what it shrugs off in green. <b>Damage it deals</b> is how much of its weapon damage lands on each kind of target; a dash means it cannot hit that kind. Many numbers are still placeholders the content tool filled in, not tuned values. Press / to search.</p>
  <nav class="intro" aria-label="Factions">${overview}</nav>
  ${guide.factions.map((f) => factionSection(f, guide, assets)).join('')}
  <p class="empty" id="empty">Nothing matches <b id="empty-q"></b>. Try a name like Ram, a role like anti-air, or a word like stealth.</p>
</main>
<footer class="site">
  <p>Built from ${esc(assets.builtFrom)} by <code>npm run unit-guide</code> (tools/unit-guide). Numbers: content/packs/u2050-rules/rules. Words: its ui/strings/en.json, written from docs/skins/2050/&lt;faction&gt;.json. Rework notes: docs/plans/fi-6c-fray.md.</p>
  <p>"Hit hardest for the money" ranks other factions' units by their best weapon's damage a second against this armour, per $1,000 of their cost; abilities, Heat, the Mesh and veterancy are left out.</p>
</footer>
<script>${JS}</script>
</body></html>
`;
}
