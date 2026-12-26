// gen.scenario/3 (Milestone 7 plan 7.1, 7.2): the top-level `overlays` and the `overlay.apply` command. Every earlier document stays
// valid; a document that declares an older schema may not use the additions.
import { describe, expect, it } from 'vitest';
import { OVERLAY_SCHEMA } from '../src/overlay';
import { SCENARIO_COMMAND_TYPES, SCENARIO_COMMAND_TYPES_M7, SCENARIO_SCHEMA, SCENARIO_SCHEMA_V3, validateScenario } from '../src/simScenario';

type Doc = Record<string, any>;

const overlay = (id = 'o'): Doc => ({ schema: OVERLAY_SCHEMA, id, label: id, targets: { pack: 'fixture:mini', schema: '^3' }, patches: [] });

const base = (schema = 'gen.scenario/3'): Doc => ({
  schema, id: 't', description: '', ruleset: { pack: 'fixture:mini', schema: '^3' }, seed: 1,
  map: { synthetic: { kind: 'flat', cells: [120, 120], height: 0 } },
  players: [{ id: 'a', faction: 'fx.A' }, { id: 'b', faction: 'fx.B' }],
  objects: [{ ref: 'u', template: 'fx.Crusader', owner: 'a', pos: [10, 10] }],
  commands: [],
  run: { maxTicks: 10 },
});

function rejected(d: Doc, path: string, part?: string): void {
  const r = validateScenario(d);
  expect(r.ok, 'expected a rejection').toBe(false);
  const hit = r.errors.find((e) => e.path === path);
  expect(hit, JSON.stringify(r.errors)).toBeDefined();
  if (part !== undefined) expect(hit?.message).toContain(part);
}

describe('gen.scenario/3', () => {
  it('is valid, and accepts a plain document; the GLA milestone moved the schema new files are written with to /5', () => {
    expect(SCENARIO_SCHEMA).toBe('gen.scenario/5');
    expect(SCENARIO_SCHEMA_V3).toBe('gen.scenario/3');
    expect(validateScenario(base()).ok).toBe(true);
  });

  it('every earlier schema keeps validating', () => {
    for (const s of ['gen.scenario/0', 'gen.scenario/1', 'gen.scenario/2', 'gen.scenario/3', 'gen.scenario/4', 'gen.scenario/5']) expect(validateScenario(base(s)).ok, s).toBe(true);
    expect(validateScenario(base('gen.scenario/7')).ok).toBe(false);
  });

  it('a /3 document keeps the /2 features (ids as refs, ai players, command sources)', () => {
    const d = base();
    d.players[1].ai = { difficulty: 'easy' };
    d.commands = [{ tick: 1, player: 'a', type: 'stop', objects: ['#3'], source: 'player' }];
    expect(validateScenario(d).errors).toEqual([]);
  });

  it('overlays: file paths and inline overlay documents, in order', () => {
    const d = base();
    d.overlays = ['content/overlays/m7-gate.json', overlay('inline')];
    expect(validateScenario(d).errors).toEqual([]);
    d.overlays = [];
    expect(validateScenario(d).ok).toBe(true);
  });

  it('overlays: rejects a non-array, an empty path, a non-overlay object and a wrong inline schema', () => {
    const d = base();
    d.overlays = 'x';
    rejected(d, 'overlays', 'array');
    d.overlays = [''];
    rejected(d, 'overlays[0]', 'overlay file path');
    d.overlays = [7];
    rejected(d, 'overlays[0]', 'overlay file path');
    d.overlays = [{ ...overlay(), schema: 'gen.overlay/0' }];
    rejected(d, 'overlays[0].schema', OVERLAY_SCHEMA);
  });

  it('overlays and overlay.apply need gen.scenario/3', () => {
    for (const s of ['gen.scenario/0', 'gen.scenario/1', 'gen.scenario/2']) {
      const withOverlays = base(s);
      withOverlays.overlays = [overlay()];
      rejected(withOverlays, 'overlays', 'gen.scenario/3');
      const withCommand = base(s);
      withCommand.commands = [{ tick: 1, player: 'a', type: 'overlay.apply', stack: [] }];
      rejected(withCommand, 'commands[0].type', 'gen.scenario/3');
    }
  });

  it('overlay.apply: names no objects, carries the whole stack ([] is Vanilla), may come from a controller', () => {
    expect([...SCENARIO_COMMAND_TYPES_M7]).toEqual(['overlay.apply']);
    expect(SCENARIO_COMMAND_TYPES).toContain('overlay.apply');
    const d = base();
    d.commands = [
      { tick: 5, player: 'a', type: 'overlay.apply', stack: ['content/overlays/m7-gate.json', overlay('x')] },
      { tick: 5, player: 'a', type: 'overlay.apply', stack: [] },
      { tick: 6, player: 'a', type: 'overlay.apply', stack: [], source: 'ai' },
    ];
    expect(validateScenario(d).errors).toEqual([]);
  });

  it('overlay.apply: a missing or malformed stack is an error with its path', () => {
    const d = base();
    d.commands = [{ tick: 1, player: 'a', type: 'overlay.apply' }];
    rejected(d, 'commands[0].stack', 'whole desired stack');
    d.commands = [{ tick: 1, player: 'a', type: 'overlay.apply', stack: {} }];
    rejected(d, 'commands[0].stack', 'array');
    d.commands = [{ tick: 1, player: 'a', type: 'overlay.apply', stack: [{ id: 'x' }] }];
    rejected(d, 'commands[0].stack[0].schema', OVERLAY_SCHEMA);
    d.commands = [{ tick: 1, player: 'zz', type: 'overlay.apply', stack: [] }];
    rejected(d, 'commands[0].player', 'unknown player');
  });
});
