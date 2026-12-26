// A live `fixture:skirmish` world for the air tests: a flat 3,000 x 3,000 map (the fixture map is 1,200 across, too small for a jet at 6 per tick),
// player 1 (USA-like, rich) against player 2 (enemy, no controller), the real engine parts and every Work-package-B template (`fxb.*`).
import type { PlayerSetup, RulesetInput, SimEvent, SimObject, Vec3, World } from '../../src';
import { compileContent, createSim, flat } from '../../src';
import { skirmishParts } from '../fixtures/skirmishEngine';
import { skirmishRuleset } from '../fixtures/skirmishEngine';

export interface AirWorldOptions {
  seed?: number;
  money?: number;
  players?: readonly PlayerSetup[];
  /** Edits the compiled-from ruleset before it compiles (a test that needs an extra upgrade or science). */
  edit?: (rules: RulesetInput) => RulesetInput;
}

export interface AirWorld {
  world: World;
  /** Creates a finished object. `z` defaults to the ground. */
  create(template: string, owner: number, x: number, y: number, z?: number, yaw?: number): SimObject;
  /** Steps `n` ticks and returns every event of them, in order. */
  run(n: number): SimEvent[];
  /** Steps until `done()` or `max` ticks; returns the events and whether `done()` held. */
  until(done: () => boolean, max: number): { events: SimEvent[]; ok: boolean };
  events: SimEvent[];
}

export function airWorld(opts: AirWorldOptions = {}): AirWorld {
  const content = compileContent(opts.edit === undefined ? skirmishRuleset() : opts.edit(skirmishRuleset()));
  const map = flat(300, 300, 0);
  const parts = skirmishParts(map, content);
  const players: readonly PlayerSetup[] = opts.players ?? [
    { index: 1, faction: 'fx.FactionUsa', color: 1, money: opts.money ?? 100000, relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'fx.FactionChina', color: 2, money: opts.money ?? 100000 },
  ];
  const world = createSim({ seed: opts.seed ?? 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const events: SimEvent[] = [];
  const step = (): SimEvent[] => {
    const r = world.step();
    events.push(...r.events);
    return [...r.events];
  };
  return {
    world,
    events,
    create(template, owner, x, y, z = 0, yaw = 0) {
      const at: Vec3 = { x, y, z };
      const o = world.create(template, owner, at, yaw);
      world.buildComplete(o);
      return o;
    },
    run(n) {
      const out: SimEvent[] = [];
      for (let i = 0; i < n; i++) out.push(...step());
      return out;
    },
    until(done, max) {
      const out: SimEvent[] = [];
      for (let i = 0; i < max; i++) {
        out.push(...step());
        if (done()) return { events: out, ok: true };
      }
      return { events: out, ok: false };
    },
  };
}
