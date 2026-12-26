// The guided first game's coach against a real game (docs/plans/first-game.md section 4, "Headless run"): the page's own start path run in Node (the test-save maker's `SimHost` and
// `rulesSkirmishOf`), the guided setup on First Light, the human slot played by the Easy autopilot the way `?autopilot=easy&autopilotHuman=1` does. Each tick's snapshot goes into a
// `SnapshotStore` and its events into the facts, exactly as the live client feeds them, and the model reads them. The test driver plays the UI-only steps (it presses Start and hands over
// the Mason or the Muster Point as the selection); it asserts steps 1 to 8 complete within 25 game-minutes and logs the tick the win comes at, without gating on it.
import { describe, expect, it } from 'vitest';
import { compile } from '@threat-command/mapkit';
import { createSnapshotDecoder } from '@threat-command/sim';
import type { SimEvent } from '@threat-command/sim';
import type { RoadTypesV0 } from '@threat-command/packs';
import { readFileSync } from 'node:fs';
import { readCoreFolder } from '../../../../packages/mapkit/cli/coreMaps';
import { loadPalette } from '../../../../packages/mapkit/cli/fixtureHost';
import { REPO, generals2050, host, modes2050, rules2050 } from '../../../../scripts/testSaves/lib';
import { rulesSkirmishOf } from '../../src/sim/rulesSkirmish';
import { SnapshotStore } from '../../src/sim/snapshotStore';
import type { FromSim, SimSetup } from '../../src/sim/protocol';
import { PALETTE_2050, paletteOfSource, repalette } from '../../src/ui/theme2050/maps';
import { noSuperweaponsOf, slotsForGame, superweaponRestrictionOf } from '../../src/ui/theme2050/setupModel';
import { FIRST_GAME_MAP_SLUG, firstGameSetup } from '../../src/ui/theme2050/firstGame/setup';
import { FIRST_GAME_STEPS, FirstGameRun, TEMPLATE } from '../../src/ui/theme2050/firstGame/model';
import { FactsTracker } from '../../src/ui/theme2050/firstGame/facts';

const LIMIT_TICKS = 25 * 60 * 30;

describe('the coach on a real guided game', () => {
  it('completes steps 1 to 8 in a game the autopilot plays, within 25 game-minutes', async () => {
    const { files, roster } = rules2050();
    const setup = firstGameSetup();
    const slots = slotsForGame(setup, () => 0, modes2050(), generals2050());
    const roadTypes = JSON.parse(readFileSync(`${REPO}content/packs/u2050-world/roads.json`, 'utf8')) as RoadTypesV0;
    // the page's `resolveMap`: First Light is made for the fixture palette, so its supply docks become the 2050 ruleset's before the compile
    const folder = await readCoreFolder(FIRST_GAME_MAP_SLUG);
    const palette = loadPalette(PALETTE_2050);
    const doc = repalette(folder.doc, loadPalette(paletteOfSource(folder.doc) as string), palette).doc as typeof folder.doc;
    const compiled = await compile({ ...folder, doc }, { palette, roadTypes });
    const skirmish = {
      ...rulesSkirmishOf({
        slots, startingCash: setup.model.cash, ...(setup.model.noRush === undefined ? {} : { noRush: setup.model.noRush }),
        superweaponRestriction: superweaponRestrictionOf(setup), ...(noSuperweaponsOf(setup) ? { noSuperweapons: true } : {}), modes: modes2050(), generals: generals2050(),
      }),
      autopilot: 'easy' as const, autopilotHuman: true,
    };
    const sim: SimSetup = { kind: 'rules', seed: 61, files, spawns: [], map: compiled.mapInput(), roster, skirmish };
    const x = host();
    x.h.handle({ t: 'init', setup: sim });
    expect(x.posted.filter((p) => p.t === 'error')).toEqual([]);

    const enemy = compiled.map.startPositions[1];
    const enemyStart = enemy === undefined ? null : { x: enemy[0], y: enemy[1] };
    const store = new SnapshotStore();
    const decoder = createSnapshotDecoder();
    const tracker = new FactsTracker();
    const run = new FirstGameRun();
    const supplyTemplates = new Set([palette.supply.main, palette.supply.expansion]);
    const doneAt = new Map<string, number>();
    let read = 0;
    let outcome: 'victory' | 'defeat' | null = null;
    let welcomed = false;
    let state = run.update(tracker.facts({ cur: store.cur, selected: new Set(), outcome, events: [], welcomed, local: 1, enemyStart, supplyTemplates }));
    expect(state.active?.id).toBe('welcome');

    const t0 = performance.now();
    while (x.h.tick < LIMIT_TICKS && !state.finished && outcome === null) {
      x.h.stepOnce();
      const events: SimEvent[] = [];
      for (; read < x.posted.length; read++) {
        const m: FromSim = x.posted[read] as FromSim;
        if (m.t === 'tick') { store.ingest(decoder.decode(m.buffer), x.h.tick * 33); events.push(...m.events); }
        if (m.t === 'gameOver') outcome = m.winners.includes(1) ? 'victory' : 'defeat';
      }
      // the UI-only steps, by the driver: Start is pressed after a second; the Mason is selected after two; the Muster Point is selected once it stands
      if (x.h.tick > 30) welcomed = true;
      const selected = new Set<number>();
      if (x.h.tick > 60) for (const [id, p] of store.cur) if (p.owner === 1 && !p.dead && (p.template === TEMPLATE.mason || p.template === TEMPLATE.musterPoint)) selected.add(id);
      state = run.update(tracker.facts({ cur: store.cur, prev: store.prev, selected, outcome, events, welcomed, local: 1, enemyStart, supplyTemplates }));
      for (const id of state.doneIds) if (!doneAt.has(id)) doneAt.set(id, x.h.tick);
    }
    const log = FIRST_GAME_STEPS.map((s) => `${s.id}@${doneAt.get(s.id) ?? '-'}`).join(' ');
    console.log(`[first-game headless] ${log} outcome=${outcome} tick=${x.h.tick} wall=${Math.round(performance.now() - t0)}ms${state.finished ? ` victoryTick=${x.h.tick}` : ''}`);

    const first8 = FIRST_GAME_STEPS.slice(0, 8).map((s) => s.id);
    expect(first8.filter((id) => !doneAt.has(id)), `steps not completed (${log})`).toEqual([]);
    expect(Math.max(...first8.map((id) => doneAt.get(id) as number))).toBeLessThanOrEqual(LIMIT_TICKS);
    // Start and the selection came first, and the build steps only after the player had a Mason to select
    expect(doneAt.get('welcome') as number).toBeLessThanOrEqual(doneAt.get('select') as number);
    expect(doneAt.get('select') as number).toBeLessThanOrEqual(doneAt.get('power') as number);
    // a delivery needs a Depot, and training needs a Muster Point
    expect(doneAt.get('depot') as number).toBeLessThanOrEqual(doneAt.get('harvest') as number);
    expect(doneAt.get('barracks') as number).toBeLessThanOrEqual(doneAt.get('train') as number);
  }, 900_000);
});
