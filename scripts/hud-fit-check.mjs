#!/usr/bin/env node
// The real-browser check that the 2050 bar fits the window, phones included (hud.css "phones and narrow windows"). Like scripts/resize-check.mjs it drives no browser itself:
// `plan` prints the URL to open and `code` the Playwright function to run against that tab (Agent Brave: `browser_run_code_unsafe`). The function puts a turned, hurt, warm Kiln
// Breaker of yours beside an enemy one (so the panel shows the name, the role, the health, the heat block and, as the player is Argent, the Mesh line: the tallest set of facts),
// selects it, pauses the game, then sets the window to each size and asserts:
//   - the bar is on the window's bottom edge, at most 45 percent of its height, and every plate and command button inside the window;
//   - the selection's facts are at least 150 px wide and each line (name, role, health, heat, Mesh) lies inside them, the name, the health figures, the heat words and the Mesh
//     line whole (not cut off or ellipsed);
//   - the command buttons are at least 44 px square (a thumb) and the panels over the field (Rank, the powers) sit above the bar;
//   - at desktop sizes (1440 x 900, 2560 x 1440) the bar is the desktop one: one row, the portrait and the control groups shown.
// It returns { ok, failures, steps }.
//
//   node scripts/hud-fit-check.mjs plan [--base http://127.0.0.1:7124]
//   node scripts/hud-fit-check.mjs code
//
// The URL carries `&qa=hudfit`: the function refuses to run in a tab without it (the browser is shared).
import { pathToFileURL } from 'node:url';

export const QUERY = 'game=2050&mapseed=3&mapsize=S&qa=hudfit';

/** The check. Self-contained (it is printed as source): everything it needs comes through `page`. */
export async function hudFitCheck(page) {
  if (!page.url().includes('qa=hudfit')) return { ok: false, failures: ['wrong tab: the URL has no qa=hudfit'], steps: [] };
  const failures = [];
  const steps = [];
  const cdp = await page.context().newCDPSession(page);
  const sleep = (ms) => page.waitForTimeout(ms);
  await page.waitForFunction(() => window.__game?.objects?.().some((o) => o.owner === 1), null, { timeout: 120000 });
  const setup = await page.evaluate(async () => {
    const g = window.__game;
    const until = async (f, ms) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < ms) await new Promise((r) => setTimeout(r, 150)); return f(); };
    for (const b of document.querySelectorAll('button')) if (b.textContent.trim() === 'Got it') b.click(); // the first-game card
    const hub = g.objects().find((o) => o.owner === 1);
    const before = new Set(g.objects().map((o) => o.id));
    g.debugCommand({ type: 'debug.spawn', player: 1, template: 'u2050.Breaker', owner: 1, pos: { x: hub.x + 130, y: hub.y - 90, z: 0 }, yaw: 1.2 });
    g.debugCommand({ type: 'debug.spawn', player: 1, template: 'u2050.Breaker', owner: 2, pos: { x: hub.x + 230, y: hub.y - 90, z: 0 }, yaw: 0 });
    await until(() => g.objects().some((o) => !before.has(o.id) && o.owner === 1 && o.template === 'u2050.Breaker'), 10000);
    const mine = g.objects().find((o) => !before.has(o.id) && o.owner === 1 && o.template === 'u2050.Breaker');
    if (mine === undefined) return { error: 'the Breaker was not spawned' };
    g.centerOn(hub.x + 180, hub.y - 90);
    g.selectIds([mine.id]);
    await until(() => (g.app.client.store.cur.get(mine.id)?.heat?.fill ?? 0) >= 0.3, 10000);
    g.freezeAt(g.stats().tick + 1);
    await new Promise((r) => setTimeout(r, 500));
    const heat = document.querySelector('.cb-heat');
    const mesh = document.querySelector('.cb-mesh');
    return { id: mine.id, heat: g.app.client.store.cur.get(mine.id)?.heat ?? null, heatShown: heat !== null && !heat.hidden, meshShown: mesh !== null };
  });
  if (setup.error !== undefined) return { ok: false, failures: [`setup: ${setup.error}`], steps };
  if (!setup.heatShown || !setup.meshShown) failures.push(`setup: the panel shows heat ${setup.heatShown} and Mesh ${setup.meshShown}; both are needed (heat ${JSON.stringify(setup.heat)})`);

  const measure = () => page.evaluate(() => {
    const box = (e) => { if (e === null) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
    const shown = (e) => e !== null && !e.hidden && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
    const q = (s) => document.querySelector(s);
    const text = (e) => { const r = document.createRange(); r.selectNodeContents(e); return box(r); };
    const facts = q('.cb-facts');
    const lines = {};
    for (const [k, sel] of [['name', '.cb-name'], ['role', '.cb-role'], ['healthBar', '.cb-health'], ['heat', '.cb-heat'], ['heatValue', '.cb-heat-value'], ['heatNote', '.cb-heat-note'], ['mesh', '.cb-mesh']]) {
      const e = facts?.querySelector(sel) ?? null;
      lines[k] = shown(e) ? { ...box(e), text: text(e), cut: e.scrollWidth > e.clientWidth + 1 } : null;
    }
    const health = [...(facts?.querySelectorAll('.cb-line') ?? [])].find((e) => e.textContent.startsWith('Health'));
    lines.health = health === undefined ? null : { ...box(health), text: text(health), cut: health.scrollWidth > health.clientWidth + 1 };
    const plates = {};
    for (const [k, sel] of [['radar', '.controlbar .cb-left'], ['selection', '.controlbar .cb-mid'], ['economy', '.controlbar .sh-econ'], ['commands', '.controlbar .cb-right']]) plates[k] = shown(q(sel)) ? box(q(sel)) : null;
    return {
      vw: innerWidth, vh: innerHeight, bar: box(q('.controlbar')), facts: box(facts), lines, plates,
      portrait: shown(q('.controlbar .cb-portrait')), groups: shown(q('.controlbar .sh-groups')),
      buttons: [...document.querySelectorAll('.cb-grid > *')].map(box),
      over: ['.pw-promo-btn', '.pw-shortcuts'].map((s) => [s, shown(q(s)) ? box(q(s)) : null]),
    };
  });

  const sizes = [
    ['390x844 phone upright', 390, 844, false],
    ['844x390 phone on its side', 844, 390, false],
    ['667x375 small phone on its side', 667, 375, false],
    ['768x1024 tablet upright', 768, 1024, false],
    ['1054x640', 1054, 640, false],
    ['1440x900 desktop', 1440, 900, true],
    ['2560x1440 desktop', 2560, 1440, true],
  ];
  for (const [label, w, h, desktop] of sizes) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(700);
    const m = await measure();
    const f0 = failures.length;
    const fail = (s) => failures.push(`${label}: ${s}`);
    const r1 = (v) => Math.round(v);
    if (m.bar === null) { fail('no bar'); continue; }
    if (Math.abs(m.bar.b - m.vh) > 1 || m.bar.l > 1 || Math.abs(m.bar.r - m.vw) > 1) fail(`the bar is not along the bottom edge: ${JSON.stringify(m.bar)}`);
    if (m.bar.h > m.vh * 0.45) fail(`the bar takes ${r1(m.bar.h)} of ${m.vh} px`);
    for (const [k, p] of Object.entries(m.plates)) {
      if (p === null) continue;
      if (p.l < -0.5 || p.r > m.vw + 0.5 || p.t < m.bar.t - 0.5 || p.b > m.vh + 0.5) fail(`the ${k} plate is outside the bar or the window: ${JSON.stringify([r1(p.l), r1(p.t), r1(p.r), r1(p.b)])}`);
    }
    const order = ['radar', 'selection', 'economy', 'commands'].map((k) => m.plates[k]).filter((p) => p !== null);
    for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
      const a = order[i]; const b = order[j];
      if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) fail('two plates overlap');
    }
    if (m.plates.selection === null || m.facts === null) fail('no selection plate');
    else {
      if (m.facts.w < 150) fail(`the facts are ${r1(m.facts.w)} px wide`);
      for (const [k, l] of Object.entries(m.lines)) {
        if (l === null) { if (k !== 'heatNote') fail(`the ${k} line is not shown`); continue; }
        if (l.l < m.facts.l - 1 || l.r > m.facts.r + 1 || l.b > m.facts.b + 1 || l.t < m.facts.t - 1) fail(`the ${k} line lies outside the facts (${r1(l.l)},${r1(l.t)} to ${r1(l.r)},${r1(l.b)} in ${r1(m.facts.l)},${r1(m.facts.t)} to ${r1(m.facts.r)},${r1(m.facts.b)})`);
        if (['name', 'health', 'mesh'].includes(k) && l.cut) fail(`the ${k} line is cut off`);
        if (['heatValue', 'heatNote'].includes(k) && (l.text.r > m.facts.r + 1 || l.cut)) fail(`the ${k} words are cut off`);
      }
    }
    if (m.buttons.length !== 14) fail(`${m.buttons.length} command slots, not 14`);
    for (const b of m.buttons) {
      if (b.r > m.vw + 0.5 || b.b > m.vh + 0.5 || b.l < -0.5) { fail(`a command button is outside the window: ${JSON.stringify([r1(b.l), r1(b.t), r1(b.r), r1(b.b)])}`); break; }
      if (b.w < 44 - 0.5 || b.h < 44 - 0.5) { fail(`a command button is ${r1(b.w)} x ${r1(b.h)} px`); break; }
    }
    for (const [s, o] of m.over) if (o !== null && o.b > m.bar.t + 0.5) fail(`${s} reaches into the bar (its bottom ${r1(o.b)}, the bar's top ${r1(m.bar.t)})`);
    if (desktop) {
      if (!m.portrait) fail('the desktop bar lost its portrait');
      if (!m.groups) fail('the desktop bar lost its control groups');
      const tops = order.map((p) => r1(p.t));
      if (new Set(tops).size !== 1) fail(`the desktop bar is not one row: plate tops ${tops}`);
    }
    steps.push({ label, ok: failures.length === f0, bar: r1(m.bar.h), facts: m.facts === null ? null : [r1(m.facts.w), r1(m.facts.h)], tile: m.buttons[0] === undefined ? null : r1(m.buttons[0].w), plates: Object.fromEntries(Object.entries(m.plates).map(([k, p]) => [k, p === null ? null : [r1(p.l), r1(p.t), r1(p.w), r1(p.h)]])) });
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  return { ok: failures.length === 0, failures, steps };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [cmd] = process.argv.slice(2);
  const flag = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
  if (cmd === 'plan') {
    console.log(`# 1. browser_tabs new (then select) with:\n${flag('--base') ?? 'http://127.0.0.1:7124'}/?${QUERY}\n# 2. browser_run_code_unsafe with:  node scripts/hud-fit-check.mjs code`);
  } else if (cmd === 'code') {
    console.log(`async (page) => (${hudFitCheck.toString()})(page)`);
  } else {
    console.error('usage: hud-fit-check.mjs plan|code [--base url]');
    process.exit(2);
  }
}
