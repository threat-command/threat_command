// A skirmish AI of the GLA milestone (player 1, GLA, a computer) driven by hand against a live `fixture:glaC` world, like the Milestone 6b tests: the test steps the world, builds the
// controller context (a scripted RNG, the previous step's events as `ctx.events`, issued commands captured and applied), and calls `update`.
import type { AiEventInput, AiScriptDef, Command, ControllerCtx, MapSource, SimEvent, SimObject, SkirmishAiDef } from '../../src';
import { createReadonlyView } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { cWorld } from '../fixtures/glaCWorld';
import type { CWorld, CWorldOptions } from '../fixtures/glaCWorld';
import { def, scriptedRng } from './harness';

export interface GlaAiOptions extends Omit<CWorldOptions, 'players'> {
  scripts?: AiScriptDef[];
  teams?: SkirmishAiDef['teams'];
  buildList?: SkirmishAiDef['buildList'];
  rng?: number[];
  /** Apply the AI's commands (default true). */
  apply?: boolean;
  map?: MapSource;
  sideInfo?: Partial<SkirmishAiDef['sideInfo']>;
}

export function glaAi(opts: GlaAiOptions = {}) {
  const m: CWorld = cWorld({
    ...opts,
    players: [
      { index: 1, faction: 'fxg.FactionGla', color: 1, money: opts.money ?? 5000, type: 'computer', difficulty: 'normal', relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }, { with: 4, relation: 'allies' }] },
      { index: 2, faction: 'fx.FactionUsa', color: 2, money: 5000, type: 'human', relations: [{ with: 3, relation: 'enemies' }] },
      { index: 3, faction: 'fx.FactionChina', color: 3, money: 5000 },
      { index: 4, faction: 'fx.FactionUsa', color: 4, money: 0 },
      { index: 5, faction: 'fx.FactionUsa', color: 5, money: 0 },
    ],
  });
  const plan: SkirmishAiDef = def({
    faction: 'fxg.FactionGla', teams: opts.teams ?? [], scripts: opts.scripts ?? [], buildList: opts.buildList ?? [],
    sideInfo: { gatherers: { easy: 1, normal: 1, hard: 1 }, baseDefense: null, skillSets: [], ...(opts.sideInfo ?? {}) },
  });
  const rng = scriptedRng(opts.rng ?? []);
  const ai = new AiPlayer(1, 'normal', plan);
  const view = createReadonlyView(m.world);
  const issued: Command[] = [];
  const events: (AiEventInput & { tick: number })[] = [];
  let previous: readonly SimEvent[] = [];
  const injected: SimEvent[] = [];
  const apply = opts.apply !== false;
  const makeCtx = (): ControllerCtx => ({
    tick: m.world.tick, world: view, rng, events: previous,
    issue: (c) => { issued.push(c); if (apply) m.world.enqueue(c, 'ai'); },
    emit: (e) => events.push({ ...e, tick: m.world.tick }),
  });
  ai.ctx = makeCtx();
  ai.w = view;
  const g = {
    ...m, ai, rng, issued, events,
    /** One tick: the world steps, then the AI updates with the events of that step. */
    tick(n = 1): SimEvent[] {
      const all: SimEvent[] = [];
      for (let i = 0; i < n; i++) {
        previous = [...m.step(), ...injected.splice(0)];
        all.push(...previous);
        ai.update(makeCtx());
      }
      return all;
    },
    /** An event the next update sees as one of the previous step's. */
    inject(e: SimEvent): void { injected.push(e); },
    /** A call outside an update: refresh the context and the tick's scan first. */
    prime(): void { ai.ctx = makeCtx(); (ai as unknown as { scan(): void }).scan(); },
    commandsOf: <T extends Command['type']>(type: T) => issued.filter((c): c is Extract<Command, { type: T }> => c.type === type),
    /** A condition now (the player's controller state is primed first). */
    holds(kind: string, ...args: unknown[]): boolean { g.prime(); return ai.rules.evaluateCondition({ kind, args: args as never }); },
    run(...actions: AiScriptDef['then']): void { g.prime(); ai.rules.runActions(actions); },
    spawnNamed(template: string, owner: number, x: number, y: number, name: string): SimObject {
      const o = m.world.create(template, owner, { x, y, z: 0 }, 0, { name });
      m.world.buildComplete(o);
      return o;
    },
  };
  return g;
}
export type GlaAi = ReturnType<typeof glaAi>;
