// WP-4F mutation list: each entry breaks one mechanism of the 2050 theme (a text replacement in one file), runs the test that guards it, expects a NAMED test to fail, and puts
// the file back. `node scripts/theme2050-mutations.mjs [id ...]` runs all or some; it prints one line per mutation and exits 1 if any mutation survived.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const T = 'apps/game/tests/theme2050';
const S = 'apps/game/src/ui/theme2050';

/** id, file, text to find (must occur), its replacement, the test file, the test name that must fail. */
const MUTATIONS = [
  ['M1', 'apps/game/src/ui/startScreen.ts', 'if (this.themed !== null) { this.themed.show(note, needsData); return; }', '', `${T}/hooks.test.ts`, 'hands show and hide to the theme'],
  ['M2', 'apps/game/src/ui/endScreen.ts', 'if (this.themed !== null) { this.themed.show(outcome, tick, rows); return; }', '', `${T}/hooks.test.ts`, 'hands the outcome, the time and the rows'],
  ['M3', 'apps/game/src/ui/controlBar.ts', "      b.append(el('div', 'cb-btn-name', c.label.text));\n", '', `${T}/hooks.test.ts`, "prints each button's name"],
  ['M4', 'apps/game/src/ui/controlBar.ts', "if (sub !== null) lines.push(el('div', 'cb-role', sub));", '', `${T}/hooks.test.ts`, "prints each button's name"],
  ['M5', `${S}/setupModel.ts`, 'const at = order[k]?.i ?? -1;', 'const at = k;', `${T}/setupModel.test.ts`, 'put the person first'],
  ['M6', `${S}/setupModel.ts`, "out.push('Everyone is on one team: there is nobody to fight.');", '', `${T}/setupModel.test.ts`, 'refuse a game where every open player is on one team'],
  ['M7', `${S}/setupModel.ts`, "start: typeof x.start === 'number' && x.start > n ? 'random' : x.start", 'start: x.start', `${T}/setupModel.test.ts`, 'keeps the slots it can'],
  ['M8', `${S}/loadModel.ts`, 'if (at < now) return s;', '', `${T}/screens.test.ts`, 'never runs backwards'],
  ['M9', `${S}/scoreModel.ts`, 'if (!c.more) return;', '', `${T}/screens.test.ts`, 'marks the best figure'],
  ['M10', `${S}/escapeModel.ts`, "case 'closed': return armed ? { screen, effect: 'pass' } : { screen: 'menu', effect: 'pause' };", "case 'closed': return { screen: 'menu', effect: 'pause' };", `${T}/screens.test.ts`, 'leaves Escape to the game'],
  ['M11', `${S}/hud.ts`, "power: state.usesPower === false ? null : `${r.consumption} / ${r.production}`", 'power: `${r.consumption} / ${r.production}`', `${T}/screens.test.ts`, 'has no power line'],
  ['M12', `${S}/backdrop.ts`, 'const yaw = Math.atan2(w / 2 - x, h / 2 - y);', 'const yaw = Math.atan2(h / 2 - y, w / 2 - x);', `${T}/screens.test.ts`, 'circles the middle of the map'],
  ['M13', `${S}/book.ts`, 'const picture = target !== null && icons[target] !== undefined ? iconImage(target)', 'const picture = false ? iconImage(String(target))', `${T}/art.test.ts`, "draws a train or build button with its unit's render"],
  ['M14', `${S}/book.ts`, "setRallyPoint: { label: 'Rally point', tip: 'Click the ground: new units gather there.' },", '', `${T}/art.test.ts`, 'gives every command of the ruleset a picture and a label'],
  ['M15', `${S}/icons.ts`, "import.meta.glob('../../../../../docs/skins/2050/*/icon/*.webp'", "import.meta.glob('../../../../docs/skins/2050/*/icon/*.webp'", `${T}/art.test.ts`, 'names pictures the bundle carries'],
  ['M16', `${S}/maps.ts`, 'if (t !== undefined && t !== id) swap.set(id, t);', '', `${T}/flow.test.ts`, 'move a source made for the fixture palette'],
  ['M17', `${S}/maps.ts`, 'if (from !== null && from !== PALETTE_2050) {', 'if (false) {', `${T}/flow.test.ts`, 'compile a core map with the 2050 palette'],
  ['M18', `${S}/optionsPorts.ts`, 'if (inGame) return { previousRes: null };', '', `${T}/flow.test.ts`, 'leaves detail and resolution alone in a game'],
  ['M19', 'apps/game/src/sim/simHost.ts', "relation: team(i) > 0 && team(i) === team(j) ? ('allies' as const) : ('enemies' as const)", "relation: 'enemies' as const", `${T}/flow.test.ts`, 'makes players of one team allies'],
  ['M20', 'apps/game/src/games/placeholder2050.ts', 'if (opensShell(params)) { await startShell2050(app as never, params, skins); return; }', '', `${T}/flow.test.ts`, 'start2050 hands a real App'],
  ['M21', `${S}/iconIndex.json`, '    "u2050.Anvil": "kiln/anvil",\n', '', `${T}/art.test.ts`, 'is what the faction documents make today'],
  ['M22', `${S}/index.ts`, "export const DIRECT_START: readonly string[] = ['mapseed', 'mapcore', 'mapsettings', 'rules', 'autopilot', 'scenario'];", "export const DIRECT_START: readonly string[] = ['mapseed'];", `${T}/flow.test.ts`, 'opens the main menu for ?game=2050'],
  ['M23', 'apps/game/src/ui/controlBar.ts', "...(more?.role != null ? [el('div', 'cb-tip-role', more.role)] : []),", '', `${T}/hooks.test.ts`, 'adds the role and what a button is strong and weak against'],
  ['M24', 'apps/game/src/ui/controlBar.ts', '.filter(([, v]) => v !== null)', '', `${T}/hooks.test.ts`, 'adds the role and what a button is strong and weak against'],
  ['M25', `${S}/screens/score.ts`, "button({ label: 'Back to setup', act: 'score-setup', onClick: () => act.setup() }),", '', `${T}/hooks.test.ts`, 'the score screen goes back to the setup'],
  ['M26', `${S}/screens/options.ts`, '    this.uiScale.set(this.uiScaleValue);\n', '', `${T}/hooks.test.ts`, 'options keep the interface size until Accept'],
  ['M27', `${S}/screens/options.ts`, 'onChange: (v) => { this.uiScaleValue = Number(v); this.uiScaleSeg.set(v); } });', 'onChange: (v) => { this.uiScaleValue = Number(v); this.uiScaleSeg.set(v); this.uiScale.set(Number(v)); } });', `${T}/hooks.test.ts`, 'options keep the interface size until Accept'],
  ['M28', `${S}/hud.ts`, 'return p !== undefined && p.dead !== true;', 'return p !== undefined;', `${T}/screens.test.ts`, 'count only the live members'],
  ['M29', `${S}/hud.ts`, 'powerFill: Math.min(1, r.consumption / Math.max(1, r.production))', 'powerFill: r.consumption / Math.max(1, r.production)', `${T}/screens.test.ts`, 'shows the cash, the power used'],
  ['M30', `${S}/setupModel.ts`, 'const g = team > 0 ? groups.find((o) => o.team === team) : undefined;', 'const g = team > 0 ? undefined : undefined;', `${T}/setupModel.test.ts`, 'groups each team as one side'],
  ['M31', `${S}/setupModel.ts`, "side: i % 2 === 1 ? other : human", 'side: other', `${T}/setupModel.test.ts`, 'Fill open slots makes every closed slot'],
  ['M32', `${S}/setupModel.ts`, 'return i < 0 || n < 1 || n > s.starts ? s :', 'return i < 0 ? s :', `${T}/setupModel.test.ts`, 'a click on a start marker gives you that start'],
  ['M33', `${S}/setupModel.ts`, "· $${s.model.cash.toLocaleString('en-US')}${from}`;", "· $${s.model.cash}${from}`;", `${T}/setupModel.test.ts`, 'describes the last setup'],
  ['M34', `${S}/setupModel.ts`, 'export const DEFAULT_CASH_2050 = 15000;', 'export const DEFAULT_CASH_2050 = 10000;', `${T}/setupModel.test.ts`, 'starts everyone with $15,000'],
  ['M35', `${S}/mapPreview.ts`, 'if (d <= reach && (best === null || d < best.d))', 'if (best === null || d < best.d)', `${T}/screens.test.ts`, 'find the start under a click'],
  ['M36', `${S}/screens/load.ts`, 'const mine = slots.filter((s) => s === me || (team > 0 && s.team === team));', 'const mine = slots.filter((s) => s === me);', `${T}/screens.test.ts`, 'puts you and your team on the left'],
  ['M37', `${S}/shell.ts`, 'return UI_SCALES.includes(v) ? v : 1;', 'return Number.isFinite(v) && v > 0 ? v : 1;', `${T}/screens.test.ts`, 'keeps only an offered size'],
  // solar.io's HUD notes of 2026-10-21: the power once and in the bar, plates with edges, rules between their parts
  ['M38', `${S}/hud.ts`, '    mountEconomy(barRoot, this.readouts);\n', '    hudRoot.append(this.readouts);\n', `${T}/hooks.test.ts`, 'puts the cash and the power in the bar'],
  ['M39', `${S}/hud.ts`, '  if (commands !== null) bar.insertBefore(plate, commands);\n  else bar.append(plate);', '  bar.append(plate);', `${T}/hooks.test.ts`, 'puts the cash and the power in the bar'],
  ['M40', `${S}/hud.ts`, '  if (column !== null) column.hidden = true;', '', `${T}/hooks.test.ts`, 'shows the power once'],
  ['M41', `${S}/theme.css`, '--hud-edge: #4a4c53;', '--hud-edge: #2f3136;', `${T}/hudLook.test.ts`, 'draws each plate with an edge'],
  ['M42', `${S}/hud.css`, 'background: var(--ed-panel); border: 1px solid var(--hud-edge);', 'background: var(--ed-panel); border: 1px solid var(--ed-line);', `${T}/hudLook.test.ts`, 'draws each plate with an edge'],
  ['M43', `${S}/hud.css`, 'padding-left: calc(var(--sh-u) * 16); border-left: 1px solid var(--hud-rule);', 'padding-left: calc(var(--sh-u) * 16);', `${T}/hudLook.test.ts`, 'divides the parts inside a plate'],
  ['M44', `${S}/hud.css`, '.sh-ro + .sh-ro { padding-top: calc(var(--sh-u) * 14); border-top: 1px solid var(--hud-rule); }', '.sh-ro + .sh-ro { padding-top: calc(var(--sh-u) * 14); }', `${T}/hudLook.test.ts`, 'divides the parts inside a plate'],
  ['M45', `${S}/hud.css`, 'background: var(--sh-well); border: 1px solid var(--ed-line-2); overflow: hidden; }', 'background: var(--sh-well); border: 1px solid var(--ed-line-2); }', `${T}/hudLook.test.ts`, "keeps the power meter's fill inside its well"],
  // the hack and firewall pictures (tools/skin-art/ability-renders.json): a power's own picture, its promotion's, and the index entries the renders add
  ['M46', `${S}/book.ts`, 'POWER_ACTIONS.has(c.action) ? c.specialPower ?? null', 'false ? null', `${T}/art.test.ts`, "draws each faction's hack power"],
  // M47 retired (2026-10-27): the hack promotions became uplink upgrades with their own art, so no purchaseScience command has a pictured science and the book's science lookup cannot change a picture
  ['M48', 'scripts/make-2050-icon-index.ts', '    for (const id of g.ids) icons[id] = art;\n', '', `${T}/art.test.ts`, 'is what the faction documents make today'],
  // the hack picker (ui/hackPicker.ts): its columns, its one-click order, Escape, its status, and the faction it takes from the bar
  ['M49', 'apps/game/src/ui/hackPicker.ts', "const ids = [...o.facts.categories.filter((c) => c !== 'cash'), 'cash'];", 'const ids = [...o.facts.categories];', `${T}/hackPicker.test.ts`, "offers the sim's categories in its order and cash last"],
  ['M50', 'apps/game/src/ui/hackPicker.ts', "b.addEventListener('click', () => { this.close(); this.h.onPick(r.player, c.id); });", "b.addEventListener('click', () => { this.h.onPick(r.player, c.id); });", `${T}/hackPicker.test.ts`, 'a click on a cell closes the panel'],
  ['M51', 'apps/game/src/ui/hackPicker.ts', "if (ev.key === 'Escape') { ev.stopPropagation(); this.close(); }", "if (ev.key === 'Escape') { this.close(); }", `${T}/hackPicker.test.ts`, 'Cancel, the close button and Escape close it'],
  ['M52', 'apps/game/src/ui/hackPicker.ts', "const ready = o.cooldown === '' || o.cooldown.toLowerCase() === 'ready';", 'const ready = true;', `${T}/hackPicker.test.ts`, 'marks a ready hack ready'],
  ['M54', `${S}/hud.css`, '.cb-mid .cb-portrait { flex: none; width: calc(var(--hud-tile) * 1.2); height: calc(var(--hud-tile) * 1.2); }', '', `${T}/hudLook.test.ts`, 'shrinks the portrait to a cameo-sized picture'],
  ['M55', `${S}/hud.css`, 'text-wrap: balance;', '', `${T}/hudLook.test.ts`, 'balances a command name over its two lines'],
  ['M56', 'scripts/make-2050-icon-index.ts', 'icons[c.specialPower] !== undefined && icons[c.upgrade] === undefined', 'icons[c.specialPower] !== undefined', `${T}/art.test.ts`, 'is what the faction documents make today'],
  ['M53', `${S}/hud.ts`, "for (const sel of ['.toast', '.hk-picker'])", "for (const sel of ['.toast'])", `${T}/hackPicker.test.ts`, 'takes the faction of the person playing'],
];

const only = new Set(process.argv.slice(2));
let survived = 0;
for (const [id, file, find, repl, test, name] of MUTATIONS) {
  if (only.size > 0 && !only.has(id)) continue;
  const path = join(repo, file);
  const before = readFileSync(path, 'utf8');
  if (!before.includes(find)) { console.log(`${id} NOT APPLIED: text not found in ${file}`); survived++; continue; }
  writeFileSync(path, before.replace(find, repl));
  let out = '';
  try {
    out = execFileSync('npx', ['vitest', 'run', test, '--reporter=verbose'], { cwd: repo, stdio: 'pipe', encoding: 'utf8' });
  } catch (e) {
    out = `${e.stdout ?? ''}${e.stderr ?? ''}`;
  } finally {
    writeFileSync(path, before);
  }
  const failedLines = out.split('\n').filter((l) => /^\s*[×✗x]\s/.test(l) || l.includes(' FAIL ') || /\s×\s/.test(l));
  const named = failedLines.some((l) => l.includes(name));
  if (named) console.log(`${id} caught: "${name}" failed (${file})`);
  else { survived++; console.log(`${id} SURVIVED (${file}): no failure named "${name}"\n${failedLines.slice(0, 5).join('\n')}`); }
}
process.exit(survived > 0 ? 1 : 0);
