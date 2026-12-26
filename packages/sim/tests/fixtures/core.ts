// Test fixtures for the kernel. Owner: WP-A (WP-B and WP-C own fixtures/move.ts and fixtures/combat.ts).
// Synthetic only: nothing here comes from Zero Hour data.

import type { SimComponentSpec } from '@threat-command/packs/sim';
import { DEFAULT_GAME_DATA, EMPTY_ECONOMY_CONTENT, TEMPLATE_ECONOMY_DEFAULTS, createWorld, flat } from '../../src';
import type {
  AiSlot, Component, ComponentFactory, DeathInfo, Geometry, Phase, PlayerSetup, Sleep, SimConfig, SimContent, TemplateDef, Vec2, World,
} from '../../src';
import { withState } from '../../src/persist/registry';

export const TANK_GEOMETRY: Geometry = { shape: 'box', majorRadius: 15, minorRadius: 8, height: 10 };

export function spec(type: string, key = type): SimComponentSpec {
  return { type, key, config: {} };
}

/** A test template: an id and components, plus any other `TemplateDef` field (kinds, energy, cost ... ; the rest default). */
export type TestTemplate = Pick<TemplateDef, 'id' | 'components'> & Partial<Omit<TemplateDef, 'index'>>;

export function makeContent(templates: readonly TestTemplate[]): SimContent {
  const defs: TemplateDef[] = templates.map((t, index) => ({ ...TEMPLATE_ECONOMY_DEFAULTS, kinds: ['vehicle'], geometry: TANK_GEOMETRY, layer: 'ground', ...t, index }));
  // persist: immutable - the test content's lookup
  const byId = new Map(defs.map((t) => [t.id, t]));
  return { contentHash: '00000000', templates: defs, gameData: DEFAULT_GAME_DATA, template: (id) => byId.get(id), ...EMPTY_ECONOMY_CONTENT };
}

/** A five-rank table in the shape of a ruleset's `gameData.ranks` (the engine assumes none: `DEFAULT_GAME_DATA.ranks` is empty). Thresholds 0, 800, 1500, 2500, 5000; purchase points 1, 1, 1, 1, 3. */
export const TEST_RANKS = [
  { level: 1, skillPointsNeeded: 0, sciencesGranted: ['fx.Rank1'], sciencePurchasePointsGranted: 1 },
  { level: 2, skillPointsNeeded: 800, sciencesGranted: ['fx.Rank2'], sciencePurchasePointsGranted: 1 },
  { level: 3, skillPointsNeeded: 1500, sciencesGranted: ['fx.Rank3'], sciencePurchasePointsGranted: 1 },
  { level: 4, skillPointsNeeded: 2500, sciencesGranted: ['fx.Rank4'], sciencePurchasePointsGranted: 1 },
  { level: 5, skillPointsNeeded: 5000, sciencesGranted: ['fx.Rank5'], sciencePurchasePointsGranted: 3 },
] as const;

/** Content whose game data carries `TEST_RANKS` and any other `gameData` fields given. */
export function makeRankedContent(templates: readonly TestTemplate[] = [], gameData: Partial<SimContent['gameData']> = {}): SimContent {
  const c = makeContent(templates);
  return { ...c, gameData: { ...c.gameData, ranks: TEST_RANKS, ...gameData } };
}

export interface Probe {
  /** Every update call as "<phaseOfFactory>:<objectId>:<type>@<tick>" in call order. */
  calls: string[];
  /** Sleep returned by each probe type; default 1. */
  sleeps: Map<string, Sleep>;
  deaths: string[];
}

/** A component type that records its calls. `phase` is the phase its factory declares. */
export function probeFactory(type: string, phase: Phase, probe: Probe): ComponentFactory {
  return {
    type,
    phase,
    status: 'ported',
    create(obj): Component {
      return {
        type,
        key: type,
        update: (ctx) => {
          probe.calls.push(`${phase}:${obj.id}:${type}@${ctx.tick}`);
          return probe.sleeps.get(type) ?? 1;
        },
        onDie: (ctx, info: DeathInfo) => {
          probe.deaths.push(`${type}:${ctx.self.id}:${info.damage.deathType}`);
        },
        writeHash: () => {},
      };
    },
  };
}

/** A component that consumes the logic RNG each update and keeps a counter, so state is observable through the hash. */
export function wanderFactory(): ComponentFactory {
  return {
    type: 'test.wander',
    phase: 'normal',
    status: 'ported',
    create(obj): Component {
      const st = {
        steps: 0,
      };
      return withState({
        type: 'test.wander',
        key: 'wander',
        update: (ctx) => {
          st.steps++;
          obj.pos.x += ctx.world.rng.int(-5, 5);
          obj.pos.y += ctx.world.rng.real(-1, 1);
          return 1;
        },
        writeHash: (h) => h.u32(st.steps),
      }, st);
    },
  };
}

/** A component whose only state is a counter taken from its config, to test that component state reaches the hash. */
export function counterFactory(): ComponentFactory {
  return {
    type: 'test.counter',
    phase: 'normal',
    status: 'ported',
    create(_obj, config): Component {
      const state = (config as { start: number }).start;
      return { type: 'test.counter', key: 'c', writeHash: (h) => h.u32(state) };
    },
  };
}

/** Records AI calls so command dispatch can be asserted. */
// persist: transient - a test's record of AI calls, read by the test
export function aiRecorderFactory(calls: string[]): ComponentFactory {
  return {
    type: 'test.ai',
    phase: 'normal',
    status: 'ported',
    create(obj): Component {
      const note = (s: string): void => void calls.push(`${obj.id}:${s}`);
      const ai: AiSlot = {
        stateName: () => 'idle',
        goal: () => ({ kind: 'idle' }),
        moveTo: (to: Vec2) => note(`move ${to.x},${to.y}`),
        attackMove: (to: Vec2) => note(`attackMove ${to.x},${to.y}`),
        attackObject: (t) => note(`attackObject ${t}`),
        attackPosition: (to: Vec2) => note(`attackPosition ${to.x},${to.y}`),
        guardPosition: (at: Vec2) => note(`guardPosition ${at.x},${at.y}`),
        guardObject: (t) => note(`guardObject ${t}`),
        stop: () => note('stop'),
        moveOutOfTheWay: () => note('moveOutOfTheWay'),
      };
      obj.slots.ai = ai;
      return { type: 'test.ai', key: 'ai', writeHash: () => {} };
    },
  };
}

export const TWO_PLAYERS: readonly PlayerSetup[] = [
  { index: 1, faction: 'fx.A', color: 1, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.B', color: 2 },
];

export function newProbe(): Probe {
  return { calls: [], sleeps: new Map(), deaths: [] };
}

export interface TestWorldOptions extends Partial<SimConfig> {
  templates?: readonly TestTemplate[];
}

export function makeWorld(opts: TestWorldOptions = {}): World {
  const { templates, ...rest } = opts;
  return createWorld({
    seed: 1,
    content: makeContent(templates ?? []),
    map: flat(80, 60),
    players: TWO_PLAYERS,
    ...rest,
  });
}
