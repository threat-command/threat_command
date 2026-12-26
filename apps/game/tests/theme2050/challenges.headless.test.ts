// The challenge scenarios against real games (docs/plans/challenges.md section 5, "Headless"): the page's own start path run in Node (`SimHost`, `rulesSkirmishOf`, the compiled core map), the
// human slot played by the Easy autopilot the way `?autopilot=easy&autopilotHuman=1` does, and every tick's snapshot and events fed into the tracker and judge exactly as the live client feeds them.
// One `it` per challenge. Each does two runs:
//   - the played run: autopilot plays; after 3 game-minutes the challenge must have started (no error, game on, objectives counted); then the driver forces the ending with real sim commands
//     (debug.kill of the enemy's structures or HQ, debug.spawn plus an `enter` order to capture) and the judge must reach at least bronze through real events;
//   - the idle run: slot 1 plays nothing and the judge must reach `failed`, by the limit of the goal or, where the goal has none, by a defeat the driver ends (debug.kill of slot 1's structures).
// Never hand-built facts. Each run logs the game-minutes it took. CHALLENGE_ONLY=<id> runs one.
import { describe, expect, it } from 'vitest';
import { compile } from '@threat-command/mapkit';
import { createSnapshotDecoder } from '@threat-command/sim';
import type { Command, SimEvent } from '@threat-command/sim';
import type { RoadTypesV0 } from '@threat-command/packs';
import { readFileSync, appendFileSync } from 'node:fs';
import { readCoreFolder } from '../../../../packages/mapkit/cli/coreMaps';
import { loadPalette } from '../../../../packages/mapkit/cli/fixtureHost';
import { REPO, generals2050, modes2050, rules2050, simVersion } from '../../../../scripts/testSaves/lib';
import { SimHost } from '../../src/sim/simHost';
import { rulesSkirmishOf } from '../../src/sim/rulesSkirmish';
import { SnapshotStore } from '../../src/sim/snapshotStore';
import type { FromSim, SimSetup } from '../../src/sim/protocol';
import { PALETTE_2050, paletteOfSource, repalette } from '../../src/ui/theme2050/maps';
import { noSuperweaponsOf, slotsForGame, superweaponRestrictionOf } from '../../src/ui/theme2050/setupModel';
import { CHALLENGES, challengeSetup } from '../../src/ui/theme2050/challenges/defs';
import type { ChallengeFacts } from '../../src/ui/theme2050/challenges/facts';
import { ChallengeTracker, templateSetsOf } from '../../src/ui/theme2050/challenges/facts';
import { ChallengeJudge } from '../../src/ui/theme2050/challenges/judge';
import type { ChallengeDef, ChallengeVerdict } from '../../src/ui/theme2050/challenges/types';

const TPS = 30;
const MIN = 60 * TPS;
const LOG = process.env['CHALLENGE_LOG'];
const only = process.env['CHALLENGE_ONLY'];

interface World { tick: number; objects(): readonly { id: number; owner: number; template: { id: string; kinds: readonly string[] }; pos?: { x: number; y: number } }[] }

interface Game {
  h: SimHost;
  def: ChallengeDef;
  outcome: 'victory' | 'defeat' | null;
  verdict: ChallengeVerdict;
  facts: ChallengeFacts;
  errors: string[];
  rejected: string[];
  /** Runs the sim one tick and feeds the tracker and the judge. */
  step(): void;
  world(): World;
  send(c: Command): void;
  objectivesTotal: number;
}

async function boot(def: ChallengeDef, autopilot: boolean): Promise<Game> {
  const { files, roster } = rules2050();
  const setup = challengeSetup(def);
  const slots = slotsForGame(setup, () => 0, modes2050(), generals2050());
  const roadTypes = JSON.parse(readFileSync(`${REPO}content/packs/u2050-world/roads.json`, 'utf8')) as RoadTypesV0;
  // the page's `resolveMap`: a core map is made for the fixture palette or the 2050 one; either way it is repaletted to the 2050 ruleset's before the compile
  const folder = await readCoreFolder(def.map);
  const palette = loadPalette(PALETTE_2050);
  const doc = repalette(folder.doc, loadPalette(paletteOfSource(folder.doc) as string), palette).doc as typeof folder.doc;
  const compiled = await compile({ ...folder, doc }, { palette, roadTypes });
  const skirmish = {
    ...rulesSkirmishOf({
      slots, startingCash: setup.model.cash, ...(setup.model.noRush === undefined ? {} : { noRush: setup.model.noRush }),
      superweaponRestriction: superweaponRestrictionOf(setup), ...(noSuperweaponsOf(setup) ? { noSuperweapons: true } : {}), modes: modes2050(), generals: generals2050(),
    }),
    ...(autopilot ? { autopilot: 'easy' as const, autopilotHuman: true } : {}),
  };
  const sim: SimSetup = { kind: 'rules', seed: 61, files, spawns: [], map: compiled.mapInput(), roster, skirmish };
  const posted: FromSim[] = [];
  const h = new SimHost({ now: () => performance.now(), simVersion: simVersion(), debugCommands: true }, (m) => void posted.push(m));
  h.handle({ t: 'init', setup: sim });

  const sets = templateSetsOf((files['objects']?.entries ?? []) as { id: string; kinds?: string[] }[]);
  const objectivesTotal = (doc.objects as { template: string }[]).filter((o) => sets.objective.has(o.template)).length;
  const store = new SnapshotStore();
  const decoder = createSnapshotDecoder();
  const tracker = new ChallengeTracker();
  const judge = new ChallengeJudge(def);
  const holdTicks = def.goal.kind === 'hold' ? def.goal.holdSeconds * TPS : 0;
  let read = 0;
  const game: Game = {
    h, def, outcome: null, errors: [], rejected: [], objectivesTotal,
    facts: tracker.facts({ cur: store.cur, outcome: null, events: [], tick: 0, local: 1, ...sets, objectivesTotal, holdTicks }),
    verdict: null as unknown as ChallengeVerdict,
    world: () => h.currentWorld as unknown as World,
    send: (command) => h.handle({ t: 'command', command }),
    step() {
      h.stepOnce();
      const events: SimEvent[] = [];
      for (; read < posted.length; read++) {
        const m = posted[read] as FromSim;
        if (m.t === 'tick') { store.ingest(decoder.decode(m.buffer), h.tick * 33); events.push(...m.events); }
        if (m.t === 'gameOver') game.outcome = m.winners.includes(1) ? 'victory' : 'defeat';
        if (m.t === 'error') game.errors.push(JSON.stringify(m));
        if (m.t === 'tick') for (const e of m.events) if (e.type === 'commandRejected') game.rejected.push(`${e.commandType}:${e.reason}${e.detail === undefined ? '' : JSON.stringify(e.detail)}`);
      }
      game.facts = tracker.facts({ cur: store.cur, ...(store.prev === undefined ? {} : { prev: store.prev }), outcome: game.outcome, events, tick: h.tick, local: 1, ...sets, objectivesTotal, holdTicks });
      game.verdict = judge.update(game.facts);
    },
  };
  game.verdict = judge.update(game.facts);
  game.errors.push(...posted.filter((p) => p.t === 'error').map((p) => JSON.stringify(p)));
  return game;
}

/** Runs until `until` says stop or `limit` ticks pass. */
function run(g: Game, limit: number, until: () => boolean, each?: () => void): void {
  while (g.h.tick < limit && !until()) { g.step(); each?.(); }
}

const enemies = (g: Game): number[] => [...new Set(g.world().objects().filter((o) => o.owner > 1).map((o) => o.owner))];
const idsOf = (g: Game, owner: number, pick: (o: ReturnType<World['objects']>[number]) => boolean): number[] => g.world().objects().filter((o) => o.owner === owner && pick(o)).map((o) => o.id);
const killStructures = (g: Game, owner: number): void => { const ids = idsOf(g, owner, (o) => o.template.kinds.includes('structure')); if (ids.length > 0) g.send({ type: 'debug.kill', player: 1, objects: ids }); };

const note = (line: string): void => {
  console.log(line);
  if (LOG !== undefined) appendFileSync(LOG, `${line}\n`);
};
const clock = (ticks: number): string => `${(ticks / MIN).toFixed(1)}min`;

/** Ticks of the goal's own limit (bronze), or null when it has none. */
const limitTicks = (d: ChallengeDef): number | null => (d.goal.kind === 'winMetric' ? null : d.goal.kind === 'survive' ? null : d.goal.tiersSeconds[0] * TPS);

/** When the played run forces its ending, in game-minutes. */
const FORCE_AT: Record<string, number> = {
  'argent-clean-sweep': 6, 'kiln-iron-tide': 6, 'kiln-three-fronts': 8, 'fray-headhunter': 4, 'fray-five-finger': 6, 'null-grid-discipline': 6, 'null-consensus': 1,
};

async function played(def: ChallengeDef): Promise<void> {
  const g = await boot(def, true);
  expect(g.errors, 'posted no error').toEqual([]);
  run(g, 3 * MIN, () => g.outcome !== null);
  expect(g.outcome, `${def.id} is still on after 3 game-minutes`).toBeNull();
  expect(g.h.tick).toBeGreaterThanOrEqual(3 * MIN);
  expect(g.verdict.failed).toBe(false);
  expect(g.verdict.seconds).toBeGreaterThanOrEqual(179);
  if (def.goal.kind === 'hold') expect(g.objectivesTotal).toBe(8);
  note(`[challenge ${def.id}] started: ok at ${clock(g.h.tick)}, metric=${g.verdict.metric}`);

  const t0 = performance.now();
  let driven = g;
  switch (def.goal.kind) {
    case 'survive': {
      // the autopilot defends itself; the judge earns each tier as the clock passes it
      run(g, 19 * MIN, () => g.verdict.final);
      break;
    }
    case 'killHq': {
      run(g, FORCE_AT[def.id]! * MIN, () => g.outcome !== null);
      // a scouted HQ: the client is only told of what it can see, so the driver shows the player the map (debug.reveal) before the kill
      g.send({ type: 'debug.reveal', player: 1, to: 1 });
      run(g, g.h.tick + 2 * TPS, () => false);
      const core = enemies(g).flatMap((p) => idsOf(g, p, (o) => o.template.kinds.includes('commandCenter')));
      expect(core.length, 'an enemy HQ stands').toBeGreaterThan(0);
      g.send({ type: 'debug.kill', player: 1, objects: core });
      run(g, g.h.tick + 2 * MIN, () => g.verdict.final);
      break;
    }
    case 'hold': {
      // the autopilot gives its own orders to every unit of player 1, including the driver's, so the capture is driven in a game nobody plays
      driven = await boot(def, false);
      run(driven, FORCE_AT[def.id]! * MIN, () => driven.outcome !== null);
      await holdAll(driven);
      break;
    }
    default: {
      run(g, FORCE_AT[def.id]! * MIN, () => g.outcome !== null);
      if (g.outcome === null) {
        for (const p of enemies(g)) killStructures(g, p);
        run(g, g.h.tick + 3 * MIN, () => g.outcome !== null);
      }
    }
  }
  const v = driven.verdict;

  note(`[challenge ${def.id}] played: earned=${v.earned} failed=${v.failed} final=${v.final} metric=${v.metric} outcome=${driven.outcome} gameTime=${clock(driven.h.tick)} wall=${Math.round(performance.now() - t0)}ms`);
  expect(v.earned, `${def.id} reaches at least bronze`).not.toBeNull();
  expect(v.failed).toBe(false);
}

/**
 * Null Consensus. The driver spawns ten Stalkers in a ring round an objective (a lone soldier does not outlive a drone tower), orders the capture with the ability the Field Manual names, and
 * while the hold runs it clears the enemy's units and takes back what is retaken. The cannons go first: a held cannon stops shooting at the driver's squads, and a war factory stands inside
 * a cannon's range. Everything the judge reads is a real sim event.
 */
async function holdAll(g: Game): Promise<void> {
  g.send({ type: 'debug.reveal', player: 1, to: 1 });
  run(g, g.h.tick + 2 * TPS, () => false);
  const objectives = g.world().objects().filter((o) => o.template.kinds.includes('objective'));
  expect(objectives.length).toBe(8);
  const squad = new Map<number, number[]>();
  const spawnSquad = (o: (typeof objectives)[number]): void => {
    const before = new Set(g.world().objects().map((x) => x.id));
    const n = o.template.id === 'u2050.obj.DroneTower' ? 20 : 10;
    for (let k = 0; k < n; k++) {
      const angle = (k / n) * Math.PI * 2;
      g.send({ type: 'debug.spawn', player: 1, template: 'u2050.Stalker', owner: 1, pos: { x: (o.pos?.x ?? 0) + Math.cos(angle) * 85, y: (o.pos?.y ?? 0) + Math.sin(angle) * 85, z: 0 }, yaw: 0 });
    }
    g.step();
    squad.set(o.id, g.world().objects().filter((x) => !before.has(x.id) && x.owner === 1 && x.template.id === 'u2050.Stalker').map((x) => x.id));
    expect(squad.get(o.id)?.length).toBe(n);
  };
  const mine = (o: (typeof objectives)[number]): boolean => g.world().objects().find((x) => x.id === o.id)?.owner === 1;
  const capture = (list: typeof objectives): void => {
    for (const o of list.filter((x) => !mine(x))) {
      const alive = (squad.get(o.id) ?? []).filter((id) => g.world().objects().some((x) => x.id === id));
      // a squad the objective wore down is replaced; the new one is ready to be ordered at the next round
      if (alive.length < 3) { spawnSquad(o); continue; }
      for (const id of alive) g.send({ type: 'specialPower', player: 1, objects: [id], power: 'u2050.Ability_StalkerCapture', target: o.id });
    }
  };
  const clearFoes = (): void => {
    const foes = g.world().objects().filter((x) => x.owner > 1 && !x.template.kinds.includes('structure') && x.template.kinds.includes('selectable')).map((x) => x.id);
    if (foes.length > 0) g.send({ type: 'debug.kill', player: 1, objects: foes });
  };
  const factories = objectives.filter((o) => o.template.id === 'u2050.obj.WarFactory');
  const first = objectives.filter((o) => o.template.id !== 'u2050.obj.WarFactory');
  const cannons = objectives.filter((o) => o.template.id === 'u2050.obj.MisfireCannon');
  for (const o of first) spawnSquad(o);
  // a spawned unit's power is still reloading for its first seconds (notReady)
  run(g, g.h.tick + 8 * TPS, () => false, clearFoes);
  capture(first);
  let factoriesSent = false;
  run(g, g.h.tick + 10 * MIN, () => g.verdict.final, () => {
    if (g.h.tick % (3 * TPS) === 0) clearFoes();
    if (g.h.tick % (45 * TPS) === 0) capture(factoriesSent ? objectives : first);
    if (!factoriesSent && cannons.every(mine)) {
      factoriesSent = true;
      for (const o of factories) spawnSquad(o);
      run(g, g.h.tick + 8 * TPS, () => false, clearFoes);
      capture(factories);
    }
    if (g.h.tick % (30 * TPS) === 0) {
      const w = g.world().objects();
      note(`  [consensus] ${clock(g.h.tick)} held=${g.facts.objectivesHeld}/${g.facts.objectivesTotal} holdStart=${g.facts.holdStartedAt} owners=${objectives.map((o) => w.find((x) => x.id === o.id)?.owner).join('')} rejected=${[...new Set(g.rejected)].join(',')}`);
    }
  });
}

async function idle(def: ChallengeDef): Promise<void> {
  const g = await boot(def, false);
  expect(g.errors).toEqual([]);
  const t0 = performance.now();
  const cap = def.goal.kind === 'survive' ? 4 * MIN : (limitTicks(def) ?? 12 * MIN) + 2 * TPS;
  run(g, cap, () => g.verdict.final);
  let how = g.outcome === 'defeat' ? 'defeat' : g.verdict.failed ? 'limit' : '-';
  if (!g.verdict.final) {
    killStructures(g, 1);
    run(g, g.h.tick + 2 * MIN, () => g.verdict.final);
    how = g.outcome === 'defeat' ? 'defeat (driver killed structures)' : how;
  }
  note(`[challenge ${def.id}] idle: failed=${g.verdict.failed} earned=${g.verdict.earned} by ${how} at ${clock(g.h.tick)} wall=${Math.round(performance.now() - t0)}ms`);
  expect(g.verdict.failed || g.verdict.earned !== null).toBe(true);
  if (def.goal.kind !== 'survive') expect(g.verdict.failed).toBe(true);
}

describe('the challenges on real games', () => {
  for (const def of CHALLENGES) {
    if (only !== undefined && only !== def.id) continue;
    it(`${def.id}: starts, can be met with real events, and fails when slot 1 is idle`, async () => {
      await played(def);
      await idle(def);
    }, 1_800_000);
  }
});
