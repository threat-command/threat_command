// The Fray computer's Wave Assault (tools/content/ai/build-orders/fray.json): an Ark and Partisans that board it before the wave marches, so there are riders to throw clear when it dies.
// The compiled plan of the committed rules and the real AI, driven by hand: its `Attack Sequence Wave Assault` runs on a team standing at home.
import { describe, expect, it } from 'vitest';
import type { AiPlanDef, Command, ControllerCtx, ObjectId, SimEvent } from '../../src';
import { createReadonlyView } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from '../aiplayer/harness';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const FRAY = 3;

function plan(): AiPlanDef {
  const all = loadU2050Files()['skirmishAi']!.entries as AiPlanDef[];
  return all.find((p) => p.id === 'u2050.FactionFray' && (p as { general?: string }).general === undefined)!;
}

describe('Wave Assault: the Ark takes its riders aboard, then marches', () => {
  it('the plan has an Ark and at least 3 Partisans in one attacking team', () => {
    const team = plan().teams.find((t) => t.name.endsWith(' Wave Assault'))!;
    expect(team.units.map((u) => [u.template, u.min])).toEqual([['u2050.Ark', 1], ['u2050.Partisan', 3]]);
    expect(team.genericHooks).toEqual(['Attack Hook Wave Assault']);
  });

  it('boards every rider before any march order reaches the Ark', () => {
    const w = u2050World(1);
    const compiled = plan();
    const aiDef = def({ faction: 'u2050.FactionFray', teams: compiled.teams, scripts: compiled.scripts });
    const ai = new AiPlayer(FRAY, 'normal', aiDef);
    const view = createReadonlyView(w.world);
    const issued: Command[] = [];
    let events: SimEvent[] = [];
    const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {}, events });
    ai.ctx = ctx();
    ai.w = view;
    w.make('u2050.Hideout', FRAY, 300, 300);
    w.make('u2050.CommandHub', 2, 2200, 2200); // something to hunt
    const ark = w.make('u2050.Ark', FRAY, 700, 700);
    const riders = [0, 1, 2].map((i) => w.make('u2050.Partisan', FRAY, 560, 640 + i * 40));
    const scan = (): void => { ai.ctx = ctx(); (ai as unknown as { scan(): void }).scan(); };
    ai.rules.init();
    scan();
    const team = ai.teams.createInstance(aiDef.teams.findIndex((t) => t.name.endsWith(' Wave Assault')), true);
    for (const o of [ark, ...riders]) ai.teams.join(team, o.id as ObjectId);
    ai.teams.startSequential(team, 'Attack Sequence Wave Assault', 0);
    /** Every order to the Ark: the plan's approach, path and hunt steps, whichever of them this flat map gives something to do. */
    const marches = (): Command[] => issued.filter((c) => c.type !== 'enter' && 'objects' in c && c.objects.includes(ark.id));
    let boardedAtFirstMarch = -1;
    for (let t = 0; t < 900 && boardedAtFirstMarch < 0; t++) {
      events = w.run(1);
      scan();
      ai.rules.progressSequential();
      if (marches().length > 0) boardedAtFirstMarch = ark.slots.contain!.used();
    }
    expect(issued.filter((c) => c.type === 'enter')).toEqual([{ type: 'enter', player: FRAY, objects: riders.map((r) => r.id), target: ark.id }]);
    expect(boardedAtFirstMarch).toBe(3);
  });
});
