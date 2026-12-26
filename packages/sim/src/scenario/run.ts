// The scenario runner (plan 10.2 of Milestone 4, 5.8 of Milestone 5). Builds a world from a validated scenario (v0 or v1),
// schedules its commands, steps until the run condition or `maxTicks`, then evaluates the expectations and the recorded
// hashes. Pure: no file or console access; the CLI and the game both call this. Spec: docs/formats/scenario.md.
// persist-file: transient - the scenario runner's own bookkeeping (refs, trails, recorded series): not world state; the conformance check builds its second world here

import type { OverlayV1, ScenarioAi, ScenarioCheck, ScenarioCommand, ScenarioObject, ScenarioV2 } from '@threat-command/packs/sim';
import type { Command, EnterCollideKind, MapSource, ObjectId, PlayerSetup, SimContent, SimEvent, SimObject, Vec2, World } from '../contracts';
import { CONSTRUCTION_COMPLETE } from '../contracts';
import { compileContent } from '../content/compile';
import type { RulesetInput } from '../content/compile';
import { formatOverlayIssues, overlayRuleset } from '../content/overlays';
import { compileRoster } from '../content/skirmishAi';
import type { RosterInput } from '../content/skirmishAi';
import { createSim } from '../core/sim';
import type { EncodeOptions } from '../persist/codec';
import { diffGraphs, firstHashDifference } from '../persist/diff';
import type { WorldCheckpoint } from '../persist/checkpoint';
import { heatOf } from '../combat/heat';
import { shieldOf } from '../combat/shield';
import { domePoolOf } from '../combat/dome';
import { hasCondition, hasStatus, setCondition } from '../core/status';
import { PI, atan2 } from '../math/dmath';
import { angleDiff } from '../math/angles';
import { spawnMapObjects } from '../setup/mapObjects';
import { startSkirmish } from '../setup/skirmish';
import { createMissionDirector, placeMission } from '../mission';
import { perceivedAs } from '../vision/disguise';
import type { EnginePartsProvider, MapBuilder } from './assembly';
import { defaultMapBuilder } from './assembly';
import { CELL_CODES, SIGHT_CODES, evaluateCheck, recordedEventTypes, seriesKeys } from './expect';
import type { CheckResult, Point, RecordedEvent, RunFacts } from './expect';

export interface RunOptions {
  content: SimContent;
  parts: EnginePartsProvider;
  mapBuilder?: MapBuilder;
  /** Hash sampling interval when the scenario does not carry hashes (recording uses it). Default 30. */
  hashEvery?: number;
  /** Called after every tick with the world and the ref table (the CLI's `--trace`). */
  onTick?(tick: number, world: World, refs: ReadonlyMap<string, ObjectId>): void;
  /** Called with every tick's events as they happen (the CLI's `--events`). */
  onEvents?(events: readonly SimEvent[], tick: number): void;
  /** Milestone 6: committed roster files by the path a scenario names them with (the CLI reads them; the sim reads no files). */
  rosters?: Readonly<Record<string, RosterInput>>;
  /** Milestone 6, tests: hand the controllers a world view behind a throwing proxy (the purity test). */
  guardControllers?: boolean;
  /** Milestone 6: run the controllers or not, overriding the scenario's `run.controllers` (the command-replay equivalence test runs the same scenario both ways). */
  controllers?: 'live' | 'off';
  /**
   * Milestone 7: the ruleset `content` was compiled from (stock: no overlays, no roster). A scenario with `overlays` or an `overlay.apply` command is run on a
   * private compile of it (`overlayRuleset` then `compileContent`), and it is the `LiveConfig.ruleset` of the world. Required for such a scenario.
   */
  ruleset?: RulesetInput;
  /** Milestone 7: overlay files by the path a scenario names them with (the CLI reads and validates them; the sim reads no files). */
  overlayFiles?: Readonly<Record<string, OverlayV1>>;
  /** Milestone 7: overlays appended to the scenario's own `overlays` (the CLI's `--overlay`). */
  overlays?: readonly OverlayV1[];
  /**
   * Save/load stage 2: the checkpoint conformance check (scenario CLI `--checkpoint`, docs/plans/save-load.md section 10). After each of `ticks` the world is
   * checkpointed, the checkpoint goes through JSON, a second world is built from the same setup and restored from it, and the two are compared: the world and
   * controller hashes, then the whole state graph; then the restored world runs beside the original for `continueTicks` ticks with the same commands and every
   * tick's hashes must agree, and the graphs again at the end. Each check is reported to `onResult`.
   */
  checkpoints?: CheckpointConformance;
}

export interface CheckpointConformance {
  ticks: readonly number[];
  continueTicks: number;
  /** Mutation testing only: a field the checkpoint leaves out (`EncodeOptions.omit`), to show the check fails and names it. */
  omit?: EncodeOptions['omit'];
  onResult(result: CheckpointCheck): void;
  /** A clock for the timings in the results (the sim reads none itself). */
  now?(): number;
  /** Debugging and tests: called with the original world and the restored one right after each restore. */
  onRestored?(original: World, restored: World, tick: number): void;
}

export interface CheckpointCheck {
  /** The checkpoint tick. */
  tick: number;
  ok: boolean;
  /** `checkpoint` (the save threw), `restore` (the restore itself threw), `hash` / `controllers` (after the restore or at tick `at` of the continuation), `state` (the graphs differ). */
  failure: 'checkpoint' | 'restore' | 'hash' | 'controllers' | 'state' | null;
  /** The tick the failure showed at (the checkpoint tick, or a continuation tick). */
  at: number;
  detail: string;
  /** Bytes of the checkpoint as JSON, and how long the checkpoint, the restore (from the parsed JSON) and the continuation took. */
  bytes: number;
  ms: { checkpoint: number; restore: number };
  /** How many continuation ticks ran and matched (the scenario may end first). */
  continued: number;
}

export interface HashCheck { ok: boolean; detail: string }

export interface ScenarioResult {
  id: string;
  ok: boolean;
  endTick: number;
  endReason: 'until' | 'maxTicks';
  winner: string | null;
  contentHash: string;
  /** State hash after the last tick, 8 hex digits. */
  finalHash: string;
  /** Sampled hashes: `values[i]` is after tick `(i + 1) * every`. */
  hashes: { every: number; values: string[] };
  /** The controller hash at the same ticks (`World.controllersHash`, 8 hex digits; all `00000000` without controllers). */
  controllerHashes: string[];
  /** Milestone 7: one row per accepted `overlay.apply`: the tick, the stack's hash and the live diff's hash afterwards (null while the diff is empty). */
  liveContent: { tick: number; stackHash: string; liveDiffHash: string | null }[];
  hashCheck: HashCheck | null;
  checks: CheckResult[];
  eventCounts: Record<string, number>;
  /** Component types that were skipped because no factory is registered, once each. */
  unported: string[];
}

const UNIT_KINDS = ['vehicle', 'infantry', 'aircraft', 'hero', 'boat'];
const isUnit = (o: SimObject): boolean => o.template.kinds.some((k) => UNIT_KINDS.includes(k));
const hex8 = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');
const isDown = (o: SimObject): boolean => hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed');
const rad = (deg: number | undefined): number => ((deg ?? 0) * PI) / 180;

const pair = (p: readonly [number, number] | undefined): Vec2 => ({ x: (p as readonly [number, number])[0], y: (p as readonly [number, number])[1] });

/** An overlay list of a scenario (`overlays`, the `stack` of an `overlay.apply`): inline documents, or file paths the caller resolved (`RunOptions.overlayFiles`). */
function resolveOverlays(sc: ScenarioV2, list: readonly (string | OverlayV1)[], files: RunOptions['overlayFiles']): OverlayV1[] {
  return list.map((entry) => {
    if (typeof entry !== 'string') return entry;
    const found = files?.[entry];
    if (found === undefined) throw new Error(`scenario ${sc.id}: overlay "${entry}" was not provided (RunOptions.overlayFiles)`);
    return found;
  });
}

export function runScenario(sc: ScenarioV2, opts: RunOptions): ScenarioResult {
  const map = (opts.mapBuilder ?? defaultMapBuilder)(sc.map);

  // Milestone 7: the overlays are applied to the ruleset BEFORE the content is compiled (decision M7-D2). A scenario that has overlays, or an `overlay.apply`
  // command, runs on a PRIVATE compile (a live apply updates the compiled definitions in place, and content is shared between worlds only when neither is live).
  // A scenario with neither runs on `opts.content` exactly as before, so no existing hash moves.
  const startStack = [...resolveOverlays(sc, sc.overlays ?? [], opts.overlayFiles), ...(opts.overlays ?? [])];
  const wantsLive = startStack.length > 0 || sc.commands.some((c) => c.type === 'overlay.apply');
  const compileRun = (): SimContent => {
    if (!wantsLive) return opts.content;
    if (opts.ruleset === undefined) throw new Error(`scenario ${sc.id}: it uses overlays, so the runner needs the ruleset the content was compiled from (RunOptions.ruleset)`);
    const started = overlayRuleset(opts.ruleset, startStack);
    if (!started.ok) throw new Error(`scenario ${sc.id}: the overlays do not apply:\n${formatOverlayIssues(started.errors)}`);
    return compileContent(started.input);
  };
  const runContent: SimContent = compileRun();

  // Milestone 6: the roster filter (decision M6-D4) is part of the content the parts and the world are built from.
  const rosterInput: RosterInput | undefined = sc.roster === undefined ? undefined : typeof sc.roster === 'string' ? opts.rosters?.[sc.roster] : sc.roster;
  if (typeof sc.roster === 'string' && rosterInput === undefined) throw new Error(`scenario ${sc.id}: roster "${sc.roster}" was not provided (RunOptions.rosters)`);
  const withRoster = (c: SimContent): SimContent => (rosterInput === undefined ? c : { ...c, roster: compileRoster(rosterInput) });
  const content: SimContent = withRoster(runContent);
  /** The AI of each scenario player: its own `ai`, else the one the skirmish block gives it. */
  const aiOf = (id: string): ScenarioAi | undefined => sc.players.find((p) => p.id === id)?.ai ?? sc.skirmish?.players.find((p) => p.id === id)?.ai;

  const playerIndex = new Map<string, number>();
  sc.players.forEach((p, i) => playerIndex.set(p.id, i + 1));
  const startCash = sc.skirmish === undefined ? 0 : content.gameData.defaultStartingCash;
  const players: PlayerSetup[] = sc.players.map((p, i) => ({
    index: i + 1,
    faction: p.faction,
    color: p.color ?? i + 1,
    relations: [
      ...(p.enemies ?? []).map((id) => ({ with: playerIndex.get(id) as number, relation: 'enemies' as const })),
      ...(p.allies ?? []).map((id) => ({ with: playerIndex.get(id) as number, relation: 'allies' as const })),
    ],
    type: p.type ?? (aiOf(p.id) === undefined ? 'human' : 'computer'),
    ...(aiOf(p.id) === undefined ? {} : { difficulty: (aiOf(p.id) as ScenarioAi).difficulty }),
    money: p.money ?? startCash,
    sciences: p.sciences ?? [],
    rank: p.rank ?? 1,
    upgrades: p.upgrades ?? [],
  }));
  /** The scenario id of a player index; neutral (player 0, the owner of the map's own objects) has none and reads as an empty id. */
  const playerOfIndex = (i: number): string => sc.players[i - 1]?.id ?? '';
  const controllersMode = opts.controllers ?? sc.run.controllers ?? 'live';

  /** The world of the scenario before its first tick: content, parts, players, controllers. The checkpoint conformance check builds a second one with it. */
  const assemble = (withContent: SimContent, onMap: MapSource): { world: World; parts: ReturnType<EnginePartsProvider> } => {
    const builtParts = opts.parts(onMap, withContent);
    const built = createSim({
      seed: sc.seed,
      content: builtParts.content ?? withContent,
      map: onMap,
      players,
      factories: builtParts.factories,
      services: builtParts.services,
      debugCommands: true,
      ...(sc.queueLimit === undefined ? {} : { queueLimit: sc.queueLimit }),
      ...(sc.noRushTicks === undefined ? {} : { noRushTicks: sc.noRushTicks }),
      ...(sc.superweaponRestriction === undefined ? {} : { superweaponRestriction: sc.superweaponRestriction }),
      ...(sc.victoryMode === undefined ? {} : { victoryMode: sc.victoryMode }),
      ...(sc.mission === undefined ? {} : { mission: sc.mission }),
      ...(wantsLive ? { live: { ruleset: opts.ruleset as RulesetInput, startStack, prepare: builtParts.prepare ?? ((c: SimContent) => c) } } : {}),
      ...(opts.guardControllers === true ? { guardControllers: true } : {}),
    });
    builtParts.bind?.(built);
    // Milestone 6: a controller for every AI player, unless the run replays a command log with the controllers off.
    if (controllersMode === 'live') {
      for (const p of sc.players) {
        const ai = aiOf(p.id);
        if (ai === undefined) continue;
        if (builtParts.controllers === undefined) throw new Error(`scenario ${sc.id}: player "${p.id}" is an AI player but the engine parts provide no controller factory`);
        const controller = builtParts.controllers(playerIndex.get(p.id) as number, { difficulty: ai.difficulty }, built);
        if (controller !== null) built.addController(controller);
      }
    }
    // Campaign: the mission director, unless the run replays a command log with the controllers off (the director's own commands are then in `commands`, source "ai")
    if (sc.mission !== undefined && controllersMode === 'live') built.setDirector?.(createMissionDirector(built));
    return { world: built, parts: builtParts };
  };

  /** The scenario's own objects, then the skirmish block (plan 3.9, 6.13): map objects first, then each player's start building and units. `named` registers each for the run. */
  const populate = (into: World, intoParts: ReturnType<EnginePartsProvider>, onMap: MapSource, named?: (ref: string, obj: SimObject, owner: string) => void): void => {
    for (const so of sc.objects as readonly ScenarioObject[]) {
      const x = so.pos[0];
      const y = so.pos[1];
      const z = so.pos[2] ?? intoParts.services.terrain?.heightAt(x, y) ?? 0;
      const complete = so.complete !== false;
      const obj = into.create(so.template, playerIndex.get(so.owner) as number, { x, y, z }, rad(so.yawDeg), complete && so.name === undefined ? undefined : { ...(complete ? {} : { underConstruction: true }), ...(so.name === undefined ? {} : { name: so.name }) });
      if (!complete) {
        obj.constructionPercent = so.constructionPercent ?? 0;
        setCondition(obj.conditions, 'awaitingConstruction');
      } else {
        into.buildComplete(obj);
      }
      for (const u of so.upgrades ?? []) into.giveObjectUpgrade(obj, u);
      if (so.boxes !== undefined) {
        if (obj.slots.supplyTruck !== undefined) obj.slots.supplyTruck.setBoxes(so.boxes);
        else if (obj.slots.dock?.setBoxes !== undefined) obj.slots.dock.setBoxes(so.boxes);
        else throw new Error(`scenario ${sc.id}: object "${so.ref}" (${so.template}) has \`boxes\` but is neither a supply truck nor a warehouse`);
      }
      named?.(so.ref, obj, so.owner);
    }
    if (sc.skirmish !== undefined) {
      if (sc.skirmish.spawnMapObjects) spawnMapObjects(into, onMap);
      const started = startSkirmish(into, sc.skirmish.players.map((p) => ({ player: playerIndex.get(p.id) as number, faction: p.faction, start: p.start })));
      for (const s of started) {
        const owner = playerOfIndex(s.player);
        if (s.building !== null) named?.(`${owner}.start`, into.get(s.building) as SimObject, owner);
        s.units.forEach((id, i) => named?.(`${owner}.unit${i + 1}`, into.get(id) as SimObject, owner));
      }
    }
    // Campaign: the mission's start groups, after everything else is placed (the host does the same after `startSkirmish`)
    if (sc.mission !== undefined) placeMission(into);
  };

  const { world, parts } = assemble(content, map);

  const maxTicks = sc.run.maxTicks;
  const stride = 2;
  const refs = new Map<string, ObjectId>();
  const refOf = new Map<ObjectId, string>();
  const ownerOfRef = new Map<string, string>();
  const startingUnits = new Map<string, number>();
  const objectsByOwner = new Map<string, string[]>();
  const trail = new Map<string, Float64Array>();
  const altitude = new Map<string, Float64Array>();
  const terrain = parts.services.terrain;
  const deathTicks = new Map<string, number>();

  /** Names an object: starting counts, the position trail (back-filled with where it appeared) and the owner lists. */
  const register = (ref: string, obj: SimObject, owner: string, starting = true): void => {
    refs.set(ref, obj.id);
    refOf.set(obj.id, ref);
    ownerOfRef.set(ref, owner);
    (objectsByOwner.get(owner) ?? objectsByOwner.set(owner, []).get(owner))!.push(ref);
    if (starting && isUnit(obj)) startingUnits.set(owner, (startingUnits.get(owner) ?? 0) + 1);
    const a = new Float64Array((maxTicks + 1) * stride);
    const alt = new Float64Array(maxTicks + 1);
    const ground = terrain?.heightAt(obj.pos.x, obj.pos.y) ?? 0;
    for (let t = 0; t <= maxTicks; t++) {
      a[t * stride] = obj.pos.x;
      a[t * stride + 1] = obj.pos.y;
      alt[t] = obj.pos.z - ground;
    }
    trail.set(ref, a);
    altitude.set(ref, alt);
  };

  populate(world, parts, map, register);

  // Milestone 6b: `@name` refs name map objects (or scenario objects with a `name`); each is registered as soon as the world has an object of that name, so commands and checks use it like any ref.
  const pendingNames = new Set<string>();
  const scanRef = (r: unknown): void => {
    if (typeof r === 'string' && r.startsWith('@')) pendingNames.add(r);
  };
  for (const c of sc.commands) {
    for (const r of c.objects ?? []) scanRef(r);
    scanRef(c.target);
    scanRef(c.passenger);
  }
  for (const ck of sc.expect ?? []) scanRef((ck as { ref?: unknown }).ref);
  const resolveNames = (): void => {
    for (const r of [...pendingNames]) {
      const found = world.named(r.slice(1));
      if (found === undefined) continue;
      register(r, found, playerOfIndex(found.owner), false);
      pendingNames.delete(r);
    }
  };
  resolveNames();

  // What the expectations need recorded while the run goes: per-tick series and whole events of the named types.
  const checks: readonly ScenarioCheck[] = sc.expect ?? [];
  const seriesKeyList = [...new Set(checks.flatMap(seriesKeys))];
  const series = new Map<string, Float64Array>(seriesKeyList.map((k) => [k, new Float64Array(maxTicks + 1).fill(Number.NaN)]));
  const wantedEvents = new Set(checks.flatMap(recordedEventTypes));
  const recordedEvents = new Map<string, RecordedEvent[]>();
  /** The AI counters and flags after each event (`aiState` checks), by series key without the viewer: `aiState:<player id>:<counter|flag>:<name>`. */
  const aiStateValues = new Map<string, number>();
  let eventSeq = 0;

  const readSeries = (key: string): number => {
    const [kind, a, b, c] = key.split(':') as [string, string, string, string | undefined];
    if (kind === 'aiState') return aiStateValues.get(key) ?? 0;
    if (kind === 'facing') {
      // facing:<ref>:<x>:<y> -> heading error in degrees while the object is working, else NaN
      const id = refs.get(a);
      const o = id === undefined ? undefined : world.get(id);
      if (o === undefined || isDown(o) || !hasCondition(o.conditions, 'activelyConstructing')) return Number.NaN;
      const bearing = atan2(Number(c) - o.pos.y, Number(b) - o.pos.x);
      return (Math.abs(angleDiff(o.yaw, bearing)) * 180) / PI;
    }
    if (kind === 'sight') {
      const viewer = playerIndex.get(a);
      const id = refs.get(b);
      const o = id === undefined ? undefined : world.get(id);
      return viewer === undefined || o === undefined ? Number.NaN : SIGHT_CODES.indexOf(world.vision.sightOf(viewer, o));
    }
    if (kind === 'cell') {
      const viewer = playerIndex.get(a);
      if (viewer === undefined) return Number.NaN;
      const size = world.vision.cellSize;
      const cx = Math.max(0, Math.min(world.vision.cellsX - 1, Math.floor((Number(b) - map.extent.lo.x) / size)));
      const cy = Math.max(0, Math.min(world.vision.cellsY - 1, Math.floor((Number(c) - map.extent.lo.y) / size)));
      return CELL_CODES.indexOf(world.vision.cell(viewer, cx, cy));
    }
    if (kind === 'power') {
      const idx = playerIndex.get(a);
      return idx === undefined ? Number.NaN : world.powers.modulesOf(idx, b as string).some((s) => s.isReady()) ? 1 : 0;
    }
    if (kind === 'science') {
      const p = world.players[playerIndex.get(a) as number];
      return p === undefined ? Number.NaN : p.sciences.has(b as string) ? 1 : 0;
    }
    if (kind === 'upgrade') {
      const p = world.players[playerIndex.get(a) as number];
      return p === undefined ? Number.NaN : p.upgrades.has(b as string) ? 1 : 0;
    }
    if (kind === 'rank') {
      const p = world.players[playerIndex.get(a) as number];
      if (p === undefined) return Number.NaN;
      return b === 'skillPoints' ? p.skillPoints : b === 'purchasePoints' ? p.sciencePurchasePoints : p.rankLevel;
    }
    if (kind === 'stealth') {
      const viewer = playerIndex.get(a);
      const id = refs.get(b as string);
      const o = id === undefined ? undefined : world.get(id);
      if (viewer === undefined || o === undefined) return Number.NaN;
      // the viewer's own and allied objects are `visible` whatever their stealth; an enemy's stealthed object is `stealthed` until a detector sees it
      if (!hasStatus(o.status, 'stealthed') || o.owner === viewer || world.relationship(viewer, o.owner) === 'allies') return 0;
      return hasStatus(o.status, 'detected') ? 2 : 1;
    }
    // GLA milestone (gen.scenario/5)
    if (kind === 'contained') {
      const id0 = refs.get(a);
      const o0 = id0 === undefined ? undefined : world.get(id0);
      if (o0 === undefined) return Number.NaN;
      if (b === 'tunnels') return world.players[o0.owner]?.tunnels.contained().includes(o0.id) === true ? 1 : 0;
      const container = refs.get(b as string);
      return container !== undefined && o0.containedBy === container ? 1 : 0;
    }
    if (kind === 'tunnel') {
      const p = world.players[playerIndex.get(a) as number];
      if (p === undefined) return Number.NaN;
      return b === 'count' ? p.tunnels.used() : p.tunnels.capacity();
    }
    if (kind === 'disguise') {
      const viewer = playerIndex.get(a);
      const id0 = refs.get(b as string);
      const o0 = id0 === undefined ? undefined : world.get(id0);
      if (viewer === undefined || o0 === undefined) return Number.NaN;
      const seen = perceivedAs(world, viewer, o0);
      return (seen === null ? '' : seen.template.id) === (c ?? '') ? 1 : 0;
    }
    if (kind === 'setFlag') {
      const id0 = refs.get(a);
      const o0 = id0 === undefined ? undefined : world.get(id0);
      if (o0 === undefined) return Number.NaN;
      const on = b === 'weapon' ? o0.slots.weapons?.hasWeaponSetCondition?.(c as string) : o0.slots.body?.hasArmorSetCondition?.(c as string);
      return on === true ? 1 : 0;
    }
    if (kind === 'rider') {
      const id0 = refs.get(a);
      const o0 = id0 === undefined ? undefined : world.get(id0);
      if (o0 === undefined) return Number.NaN;
      const riderId = o0.slots.rider?.rider() ?? null;
      const riderTemplate = riderId === null ? '' : world.get(riderId)?.template.id ?? '';
      return riderTemplate === (b ?? '') ? 1 : 0;
    }
    if (kind === 'exists') {
      const idx = a === 'neutral' ? 0 : (playerIndex.get(a) as number);
      let n = 0;
      for (const o of world.objects()) if (o.owner === idx && o.template.id === b && !isDown(o)) n++;
      return n;
    }
    if (kind === 'player') {
      const idx = playerIndex.get(a) as number;
      const p = world.players[idx];
      if (p === undefined) return Number.NaN;
      switch (b) {
        case 'money': return p.money;
        case 'energyProduction': return p.energyProduction;
        case 'energyConsumption': return p.energyConsumption;
        case 'brownOut': return p.brownOut ? 1 : 0;
        case 'radar': return world.services.economy.hasRadar(idx) ? 1 : 0;
        case 'rank': return p.rankLevel;
        case 'skillPoints': return p.skillPoints;
        case 'brownoutTier': return p.brownoutTier ?? 0;
        case 'scrap': return p.scrap ?? 0;
        default: return Number.NaN;
      }
    }
    if (kind === 'count') {
      const idx = playerIndex.get(a) as number;
      const want = c === 'any' ? null : c === 'true';
      let n = 0;
      for (const o of world.objects()) {
        if (o.owner !== idx || o.template.id !== b || isDown(o)) continue;
        const done = o.constructionPercent === CONSTRUCTION_COMPLETE;
        if (want === null || want === done) n++;
      }
      return n;
    }
    const id = refs.get(a);
    const o = id === undefined ? undefined : world.get(id);
    if (o === undefined) return Number.NaN;
    switch (b) {
      case 'constructionPercent': return o.constructionPercent;
      case 'boxes': return o.slots.supplyTruck?.boxes() ?? o.slots.dock?.boxesStored?.() ?? 0;
      case 'contained': return o.containedBy === null ? 0 : 1;
      case 'owner': return o.owner;
      case 'garrison': return o.slots.garrison?.count() ?? o.slots.contain?.used() ?? 0;
      case 'disabled': return (o.disabled[0] ?? 0) !== 0 ? 1 : 0;
      case 'health': return o.slots.body?.health ?? 0;
      case 'shield': return shieldOf(o)?.current(world.tick) ?? domePoolOf(o, world.tick) ?? 0; // 2050: the Aegis pool now, or the pool of the dome the object carries (0 for an object with neither)
      case 'heat': return heatOf(o)?.heat ?? 0; // 2050: the heat points now (0 for an object with no heat)
      case 'silenced': return hasStatus(o.status, 'silenced') ? 1 : 0; // 2050: the Hush pulse's silence is on the object
      case 'faraday': return hasStatus(o.status, 'faraday') ? 1 : 0; // 2050: the Static's field covers the object
      default: return Number.NaN;
    }
  };

  const record = (tick: number): void => {
    for (const [ref, id] of refs) {
      const o = world.get(id);
      const a = trail.get(ref) as Float64Array;
      const alt = altitude.get(ref) as Float64Array;
      if (o !== undefined && !isDown(o)) {
        a[tick * stride] = o.pos.x;
        a[tick * stride + 1] = o.pos.y;
        alt[tick] = o.pos.z - (terrain?.heightAt(o.pos.x, o.pos.y) ?? 0);
      } else {
        alt[tick] = tick > 0 ? (alt[tick - 1] as number) : 0;
        if (!deathTicks.has(ref)) deathTicks.set(ref, tick);
        a[tick * stride] = a[(tick - 1) * stride] as number;
        a[tick * stride + 1] = a[(tick - 1) * stride + 1] as number;
      }
    }
    for (const [key, values] of series) values[tick] = readSeries(key);
  };
  record(0);

  const movers = new Map<string, Point>();
  const byTick = new Map<number, ScenarioCommand[]>();
  let lastCommandTick = 0;
  for (const c of sc.commands) {
    (byTick.get(c.tick) ?? byTick.set(c.tick, []).get(c.tick))!.push(c);
    lastCommandTick = Math.max(lastCommandTick, c.tick);
  }

  const every = sc.hashes?.every ?? opts.hashEvery ?? 30;
  const hashes: string[] = [];
  const liveContent: ScenarioResult['liveContent'] = [];
  const controllerHashes: string[] = [];
  const eventCounts = new Map<string, number>();
  const unported: string[] = [];
  /** `train.as`: per (producer, template) the name the units produced from now on take (`as`, `as2` ...). */
  const naming = new Map<string, { name: string; n: number }>();

  const countEvents = (events: readonly SimEvent[], tick: number): void => {
    opts.onEvents?.(events, tick);
    for (const e of events) {
      eventCounts.set(e.type, (eventCounts.get(e.type) ?? 0) + 1);
      if (e.type === 'unportedComponent') unported.push(e.componentType);
      if (e.type === 'aiCounter') aiStateValues.set(`aiState:${playerOfIndex(e.player)}:counter:${e.name}`, e.value);
      if (e.type === 'aiFlag') aiStateValues.set(`aiState:${playerOfIndex(e.player)}:flag:${e.name}`, e.value ? 1 : 0);
      eventSeq++;
      if (wantedEvents.has(e.type)) (recordedEvents.get(e.type) ?? recordedEvents.set(e.type, []).get(e.type))!.push({ tick, event: e, seq: eventSeq });
      if (e.type === 'unitProduced') {
        const next = naming.get(`${e.producer}|${e.template}`);
        const unit = world.get(e.id);
        if (next !== undefined && unit !== undefined) {
          next.n++;
          register(next.n === 1 ? next.name : `${next.name}${next.n}`, unit, playerOfIndex(unit.owner), false);
        }
      }
    }
  };

  const liveUnits = (owner: string): number =>
    world.objects().filter((o) => isUnit(o) && !isDown(o) && playerOfIndex(o.owner) === owner).length;

  const ended = (tick: number): boolean => {
    if (sc.run.until?.anyPlayerHasNoUnits === true) {
      for (const [owner, n] of startingUnits) if (n > 0 && liveUnits(owner) === 0) return true;
    }
    if (sc.run.until?.allArrived === true && tick > lastCommandTick) {
      let any = false;
      for (const ref of movers.keys()) {
        const o = world.get(refs.get(ref) as ObjectId);
        if (o === undefined || isDown(o)) continue;
        any = true;
        if (o.slots.ai?.stateName() !== 'idle') return false;
      }
      return any;
    }
    return false;
  };

  const toCommand = (c: ScenarioCommand): Command => {
    const player = playerIndex.get(c.player) as number;
    const id = (r: string): ObjectId => {
      if (r.startsWith('#')) return Number(r.slice(1)); // a replayed command log names objects by id
      const v = refs.get(r);
      if (v === undefined) throw new Error(`scenario ${sc.id}: the ${c.type} command at tick ${c.tick} names "${r}", which does not exist yet`);
      return v;
    };
    const objects = (c.objects ?? []).map(id);
    /** The aim of a power command: an object ref, a position and a heading (`yawRad` of a replayed log wins over `yawDeg`). */
    const aim = (cmd: ScenarioCommand): { target?: ObjectId; pos?: Vec2; to?: Vec2; objs?: ObjectId[]; yaw?: number; targetPlayer?: number; category?: string } => ({
      // a hack names an enemy player (`targetPlayer`, a scenario player id; a replayed log has the index as a number) and what to hack there (`category`)
      ...(cmd['targetPlayer'] === undefined ? {} : { targetPlayer: typeof cmd['targetPlayer'] === 'number' ? cmd['targetPlayer'] : (playerIndex.get(cmd['targetPlayer'] as string) as number) }),
      ...(typeof cmd['category'] === 'string' ? { category: cmd['category'] } : {}),
      ...(cmd.target === undefined ? {} : { target: id(cmd.target) }),
      ...(cmd.pos === undefined ? {} : { pos: pair(cmd.pos) }),
      // 2050 line target: the far end of a drawn line (`pos` is its start); absent in every other power command
      ...(cmd.to === undefined || cmd.to === null ? {} : { to: pair(cmd.to) }),
      // 2050 selection target (FI-7 A3): the refs of the selected objects; absent in every other power command
      ...(Array.isArray(cmd['objs']) ? { objs: (cmd['objs'] as string[]).map(id) } : {}),
      ...(cmd.yawRad !== undefined || cmd.yawDeg !== undefined ? { yaw: cmd.yawRad ?? rad(cmd.yawDeg) } : {}),
    });
    switch (c.type) {
      // Milestone 6 (gen.scenario/2)
      case 'hunt':
        return { type: 'hunt', player, objects, ...(c.commonTarget === true ? { commonTarget: true } : {}) }; // a replayed AI team order names its common target
      case 'guardArea':
        return { type: 'guardArea', player, objects, area: c.area as string };
      case 'attackArea':
        return { type: 'attackArea', player, objects, area: c.area as string, ...(c.commonTarget === true ? { commonTarget: true } : {}) };
      case 'followPath':
        return { type: 'followPath', player, objects, path: c.path as string, asGroup: c.asGroup === true, ...(c.attack === true ? { attack: true } : {}) };
      case 'fireWeapon': {
        const slot = c.slot as 'primary' | 'secondary' | 'tertiary';
        return { type: 'fireWeapon', player, objects, slot, ...(c.target === undefined ? {} : { target: id(c.target) }), ...(c.pos === undefined ? {} : { pos: pair(c.pos) }) };
      }
      case 'switchWeapon':
        return { type: 'switchWeapon', player, objects, slot: c.slot as 'primary' | 'secondary' | 'tertiary' };
      case 'setAttackPriority':
        return { type: 'setAttackPriority', player, objects, set: c.set === undefined ? null : c.set };
      case 'ai.giveMoney':
        return { type: 'ai.giveMoney', player, amount: c.amount as number };
      case 'ai.teleport':
        return { type: 'ai.teleport', player, objects: objects as [ObjectId], to: pair(c.to as readonly [number, number]) };
      case 'debug.reveal':
        return { type: 'debug.reveal', player, to: playerIndex.get(c.toPlayer as string) as number };
      case 'move':
      case 'attackMove':
        return { type: c.type, player, objects, to: pair(c.to as readonly [number, number]), ...(c.queue === true ? { queue: true as const } : {}) };
      case 'attackPosition':
        return { type: c.type, player, objects, to: pair(c.to as readonly [number, number]) };
      case 'patrol':
        return { type: 'patrol', player, objects, points: (c.points ?? []).map((p) => pair(p as readonly [number, number])) };
      case 'scatter':
        return { type: 'scatter', player, objects };
      case 'gatherScrap':
        return { type: 'gatherScrap', player, objects, target: id(c.target as string) };
      case 'fitKit':
        return { type: 'fitKit', player, objects, kit: c.kit as string };
      case 'towWreck':
        return { type: 'towWreck', player, objects, target: id(c.target as string) };
      case 'releaseWreck':
        return { type: 'releaseWreck', player, objects };
      case 'guardPosition':
        return { type: 'guardPosition', player, objects, at: pair(c.at) };
      case 'guardZone':
        return { type: 'guardZone', player, objects, at: pair(c.at), radius: c.radius as number };
      case 'attackObject':
        return { type: 'attackObject', player, objects, target: id(c.target as string), ...(c.queue === true ? { queue: true as const } : {}) };
      case 'guardObject':
        return { type: c.type, player, objects, target: id(c.target as string) };
      case 'stop':
        return { type: 'stop', player, objects };
      case 'debug.kill':
        return { type: 'debug.kill', player, objects };
      case 'debug.damage':
        return { type: 'debug.damage', player, objects, amount: c.amount as number, ...(c.damageType !== undefined ? { damageType: c.damageType as string } : {}) };
      case 'debug.setVeterancy':
        return { type: 'debug.setVeterancy', player, objects, level: c.level as 'regular' | 'veteran' | 'elite' | 'heroic' };
      // Milestone 5 (gen.scenario/1)
      case 'build':
        return { type: 'build', player, objects: objects as [ObjectId], template: c.template as string, pos: pair(c.pos), yaw: c.yawRad ?? rad(c.yawDeg) };
      case 'resumeBuild':
      case 'repair':
      case 'dock':
      case 'enter':
        return { type: c.type, player, objects, target: id(c.target as string) };
      case 'train':
        return { type: 'train', player, objects: objects as [ObjectId], template: c.template as string, ...(c.count === undefined ? {} : { count: c.count }), ...(c.gather === false ? { gather: false as const } : {}) };
      case 'upgrade':
        return { type: 'upgrade', player, objects, upgrade: c.upgrade as string };
      case 'cancel':
        return { type: 'cancel', player, objects: objects as [ObjectId], entry: c.entry as number };
      case 'cancelBuild':
      case 'sell':
      case 'evacuate':
      case 'toggleOvercharge':
        return { type: c.type, player, objects };
      case 'setRally':
        return { type: 'setRally', player, objects, to: c.to === null || c.to === undefined ? null : pair(c.to as readonly [number, number]) };
      case 'exit':
        return { type: 'exit', player, objects: objects as [ObjectId], passenger: id(c.passenger as string) };
      case 'debug.giveMoney':
      case 'debug.addSkillPoints':
        return { type: c.type, player, to: c.toPlayer === undefined ? player : (playerIndex.get(c.toPlayer) as number), amount: c.amount as number };
      case 'debug.complete':
        return { type: 'debug.complete', player, objects };
      case 'debug.setUpgrade':
        return { type: 'debug.setUpgrade', player, objects, upgrade: c.upgrade as string, on: c.on !== false };
      // Milestone 6b (gen.scenario/4)
      case 'setRetaliation':
        return { type: 'setRetaliation', player, on: c.on !== false };
      case 'surrender':
        return { type: 'surrender', player };
      // Campaign (gen.scenario/6): the director's commands act for the neutral player the mission stands for
      case 'mission.spawnTeam':
        return { type: 'mission.spawnTeam', player: 0, team: c['team'] as string, at: c['area'] as string };
      case 'mission.objective':
        return { type: 'mission.objective', player: 0, id: c['id'] as string, state: c['state'] as 'active' | 'complete' | 'failed' };
      case 'mission.end':
        return { type: 'mission.end', player: 0, result: c['result'] as 'win' | 'lose' };
      case 'mission.placeObjects':
        return { type: 'mission.placeObjects', player: 0, team: c['team'] as string };
      case 'purchaseScience':
        return { type: 'purchaseScience', player, science: c.science as string };
      case 'specialPower':
        return { type: 'specialPower', player, objects, power: c.power as string, ...aim(c) };
      case 'specialPowerShortcut':
        return { type: 'specialPowerShortcut', player, power: c.power as string, ...aim(c) };
      case 'combatDrop':
        return { type: 'combatDrop', player, objects, ...(c.target === undefined ? {} : { target: id(c.target) }), ...(c.pos === undefined ? {} : { pos: pair(c.pos) }) };
      case 'hackInternet':
        return { type: 'hackInternet', player, objects };
      case 'commandButtonHunt':
        return { type: 'commandButtonHunt', player, objects, button: c.button as string };
      case 'battlePlan':
        return { type: 'battlePlan', player, objects, plan: c.plan as 'bombardment' | 'holdTheLine' | 'searchAndDestroy' };
      // GLA milestone (gen.scenario/5)
      case 'enterAndCollide':
        return { type: 'enterAndCollide', player, objects, target: id(c.target as string), kind: c.kind as EnterCollideKind };
      case 'specialPowerConstruct':
        return { type: 'specialPowerConstruct', player, objects, power: c.power as string, pos: pair(c.pos), yaw: c.yawRad ?? rad(c.yawDeg) };
      case 'specialPowerConstructShortcut':
        return { type: 'specialPowerConstructShortcut', player, power: c.power as string, pos: pair(c.pos), yaw: c.yawRad ?? rad(c.yawDeg) };
      case 'overlay.apply':
        return { type: 'overlay.apply', player, stack: resolveOverlays(sc, c.stack ?? [], opts.overlayFiles) };
      default:
        throw new Error(`scenario command type "${c.type}" has no runner mapping`);
    }
  };

  // Save/load stage 2: the checkpoint conformance check (RunOptions.checkpoints)
  interface Twin { world: World; check: CheckpointCheck; until: number }
  const twins: Twin[] = [];
  const conformance = opts.checkpoints;
  const checkpointTicks = new Set(conformance?.ticks ?? []);
  const now = (): number => conformance?.now?.() ?? 0; // the sim reads no clock: the caller passes one for the timings
  const stateDiff = (a: World, b: World): string | null => {
    try {
      const ca = a.checkpoint();
      const cb = b.checkpoint();
      const d = diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals);
      return d === null ? null : `${d.path}: ${d.a} (original) vs ${d.b} (restored)`;
    } catch (e) {
      // a world that lost a field cannot always be checkpointed again (its hash throws): that is the difference, named
      return `a checkpoint of the world threw: ${e instanceof Error ? e.message : String(e)}`;
    }
  };
  const finish = (t: Twin): void => {
    if (t.check.ok) {
      const d = stateDiff(world, t.world);
      if (d !== null) Object.assign(t.check, { ok: false, failure: 'state', at: world.tick, detail: `after ${t.check.continued} ticks: ${d}` });
    }
    conformance?.onResult(t.check);
  };
  const startTwin = (tick: number): void => {
    if (conformance === undefined) return;
    const t0 = now();
    let json: string;
    try {
      const cp: WorldCheckpoint = world.checkpoint(conformance.omit === undefined ? {} : { omit: conformance.omit });
      json = JSON.stringify(cp);
    } catch (e) {
      conformance.onResult({ tick, ok: false, failure: 'checkpoint', at: tick, detail: e instanceof Error ? e.message : String(e), bytes: 0, ms: { checkpoint: 0, restore: 0 }, continued: 0 });
      return;
    }
    const t1 = now();
    const check: CheckpointCheck = { tick, ok: true, failure: null, at: tick, detail: '', bytes: json.length, ms: { checkpoint: t1 - t0, restore: 0 }, continued: 0 };
    const twinMap = (opts.mapBuilder ?? defaultMapBuilder)(sc.map);
    const twinContent = wantsLive ? withRoster(compileRun()) : content;
    const built = assemble(twinContent, twinMap);
    populate(built.world, built.parts, twinMap);
    try {
      const t2 = now();
      built.world.restore(JSON.parse(json) as WorldCheckpoint, { skipHashCheck: true });
      check.ms.restore = now() - t2;
    } catch (e) {
      Object.assign(check, { ok: false, failure: 'restore', detail: e instanceof Error ? e.message : String(e) });
      conformance.onResult(check);
      return;
    }
    conformance.onRestored?.(world, built.world, tick);
    const twin: Twin = { world: built.world, check, until: tick + conformance.continueTicks };
    // a restored world that lost a field (a save that leaves one out) can make its own hash throw: that is a named failure, not a crash of the run
    let hashThrew = false;
    try {
      const h = hex8(world.hash());
      const th = hex8(twin.world.hash());
      const ch = hex8(world.controllersHash());
      const tch = hex8(twin.world.controllersHash());
      if (h !== th) Object.assign(check, { ok: false, failure: 'hash', detail: `restored world hashes ${th}, the original ${h}` });
      else if (ch !== tch) Object.assign(check, { ok: false, failure: 'controllers', detail: `restored controllers hash ${tch}, the original ${ch}` });
      else {
        const d = stateDiff(world, twin.world);
        if (d !== null) Object.assign(check, { ok: false, failure: 'state', detail: d });
      }
    } catch (e) {
      hashThrew = true;
      Object.assign(check, { ok: false, failure: 'hash', detail: `hashing the restored world threw: ${e instanceof Error ? e.message : String(e)}` });
    }
    if (!check.ok) {
      // name what differs when the hashes do: the graphs' first difference, else the first part of the hash that differs
      if (check.failure !== 'state') {
        const d = stateDiff(world, twin.world);
        if (d !== null) check.detail += `; first state difference: ${d}`;
        else if (!hashThrew) check.detail += `; the graphs agree, the hash differs at: ${firstHashDifference(world, twin.world) ?? '(no part)'}`;
      }
      conformance.onResult(check);
      return;
    }
    twins.push(twin);
  };
  const stepTwins = (tick: number, mainHash: number | null): void => {
    for (let i = 0; i < twins.length; i++) {
      const t = twins[i] as Twin;
      let failed: string | null = null;
      let failure: CheckpointCheck['failure'] = null;
      try {
        const r = t.world.step({ hash: true });
        const h = hex8(mainHash ?? world.hash());
        const th = hex8(r.hash ?? 0);
        if (h !== th) { failure = 'hash'; failed = `tick ${tick} after the restore: restored world hashes ${th}, the original ${h}`; }
        else if (hex8(world.controllersHash()) !== hex8(t.world.controllersHash())) { failure = 'controllers'; failed = `tick ${tick}: the controllers hashes differ`; }
      } catch (e) {
        failure = 'restore';
        failed = `tick ${tick}: the restored world threw: ${e instanceof Error ? `${e.message} [${(e.stack ?? '').split('\n').slice(1, 4).map((l) => l.trim()).join(' < ')}]` : String(e)}`;
      }
      if (failed !== null) {
        const d = stateDiff(world, t.world);
        Object.assign(t.check, { ok: false, failure, at: tick, detail: `${failed}${d === null ? `; the graphs agree, the hash differs at: ${firstHashDifference(world, t.world) ?? '(no part)'}` : `; first state difference: ${d}`}` });
      } else t.check.continued++;
      if (failed !== null || tick >= t.until) {
        twins.splice(i--, 1);
        finish(t);
      }
    }
  };

  let endTick = maxTicks;
  let endReason: 'until' | 'maxTicks' = 'maxTicks';
  for (let tick = 1; tick <= maxTicks; tick++) {
    resolveNames();
    for (const c of byTick.get(tick) ?? []) {
      world.enqueue(toCommand(c), c.source ?? 'player');
      for (const t of twins) t.world.enqueue(toCommand(c), c.source ?? 'player');
      if (c.type === 'train' && c.as !== undefined) {
        const producer = refs.get((c.objects as readonly string[])[0] as string) as ObjectId;
        naming.set(`${producer}|${c.template as string}`, { name: c.as, n: 0 });
      }
      if ((c.type === 'move' || c.type === 'attackMove') && c.to !== undefined && c.to !== null) {
        for (const r of c.objects ?? []) movers.set(r, { x: c.to[0], y: c.to[1] });
      }
    }
    const r = world.step({ hash: tick % every === 0 || twins.length > 0 });
    for (const e of r.events) {
      // a ref follows its object when the sim replaces it (a Hive that unpacks, docs/components/pack-unpack.md): commands and checks that name it reach the new object
      if (e.type === 'objectReplaced') for (const [ref, id] of refs) if (id === e.from) { refs.set(ref, e.to); refOf.delete(e.from); refOf.set(e.to, ref); }
      if (e.type === 'overlayApplied') liveContent.push({ tick, stackHash: e.stackHash, liveDiffHash: world.contentState().liveDiffHash });
    }
    if (r.hash !== null && tick % every === 0) {
      hashes.push(hex8(r.hash));
      controllerHashes.push(hex8(world.controllersHash()));
    }
    if (twins.length > 0) stepTwins(tick, r.hash);
    countEvents(r.events, tick); // before `record`, so a unit produced this tick is named and recorded from this tick
    resolveNames();
    record(tick);
    opts.onTick?.(tick, world, refs);
    if (checkpointTicks.has(tick)) startTwin(tick);
    if (ended(tick)) {
      endTick = tick;
      endReason = 'until';
      break;
    }
  }
  for (const t of twins.splice(0)) finish(t);
  // Fill positions after an early end so lookups past endTick stay valid.
  for (const a of trail.values()) for (let t = endTick + 1; t <= maxTicks; t++) {
    a[t * stride] = a[endTick * stride] as number;
    a[t * stride + 1] = a[endTick * stride + 1] as number;
  }
  for (const a of altitude.values()) for (let t = endTick + 1; t <= maxTicks; t++) a[t] = a[endTick] as number;
  for (const a of series.values()) for (let t = endTick + 1; t <= maxTicks; t++) a[t] = a[endTick] as number;

  const live = new Map<string, number>(sc.players.map((p) => [p.id, liveUnits(p.id)]));
  const withUnits = [...startingUnits.keys()].filter((o) => (live.get(o) ?? 0) > 0);
  const winner = withUnits.length === 1 && startingUnits.size > 1 ? (withUnits[0] as string) : null;

  const facts: RunFacts = {
    endTick,
    winner,
    eventCounts,
    liveUnits: (owner) => live.get(owner) ?? 0,
    deadUnits: (owner) => (startingUnits.get(owner) ?? 0) - (live.get(owner) ?? 0),
    isAlive: (ref) => {
      const o = world.get(refs.get(ref) as ObjectId);
      return o !== undefined && !isDown(o);
    },
    health: (ref) => world.get(refs.get(ref) as ObjectId)?.slots.body?.health ?? 0,
    positionAt(ref, tick) {
      const a = trail.get(ref);
      if (a === undefined || tick < 0 || tick > maxTicks) return null;
      return { x: a[tick * stride] as number, y: a[tick * stride + 1] as number };
    },
    deathTick: (ref) => deathTicks.get(ref) ?? null,
    altitudeAt(ref, tick) {
      const a = altitude.get(ref);
      return a === undefined || tick < 0 || tick > maxTicks ? null : (a[tick] as number);
    },
    refsOf: (owner) => objectsByOwner.get(owner) ?? [],
    movers,
    isIdle: (ref) => world.get(refs.get(ref) as ObjectId)?.slots.ai?.stateName() === 'idle',
    recorded: (type) => recordedEvents.get(type) ?? [],
    refId: (ref) => refs.get(ref),
    playerIndex: (pid) => playerIndex.get(pid),
    playerId: (index) => playerOfIndex(index),
    seriesAt(key, tick) {
      const a = series.get(key);
      if (a === undefined) return null;
      const v = a[Math.max(0, Math.min(tick, endTick))] as number;
      return Number.isNaN(v) ? null : v;
    },
  };

  const results = checks.map((c) => evaluateCheck(c, facts));

  let hashCheck: HashCheck | null = null;
  if (sc.hashes !== undefined) {
    const want = sc.hashes.values;
    let bad = -1;
    for (let i = 0; i < want.length; i++) if (hashes[i] !== want[i]) { bad = i; break; }
    hashCheck = bad < 0
      ? { ok: true, detail: `${want.length} recorded hashes match (every ${sc.hashes.every} ticks)` }
      : { ok: false, detail: `hash at tick ${(bad + 1) * sc.hashes.every} is ${hashes[bad] ?? 'missing (run ended earlier)'}, recorded ${want[bad]}` };
    // Milestone 6: the controller hashes, when the scenario records them (they are separate from the world hashes, decision M6-D1)
    const wantControllers = sc.hashes.controllers;
    if (hashCheck.ok && wantControllers !== undefined) {
      const badC = wantControllers.findIndex((h, i) => controllerHashes[i] !== h);
      if (badC >= 0) hashCheck = { ok: false, detail: `controller hash at tick ${(badC + 1) * sc.hashes.every} is ${controllerHashes[badC] ?? 'missing (run ended earlier)'}, recorded ${wantControllers[badC]}` };
      else hashCheck = { ok: true, detail: `${hashCheck.detail}; ${wantControllers.length} controller hashes match` };
    }
  }

  return {
    id: sc.id,
    ok: results.every((c) => c.ok) && (hashCheck === null || hashCheck.ok),
    endTick,
    endReason,
    winner,
    contentHash: runContent.contentHash,
    finalHash: hex8(world.hash()),
    liveContent,
    hashes: { every, values: hashes },
    controllerHashes,
    hashCheck,
    checks: results,
    eventCounts: Object.fromEntries([...eventCounts].sort(([a], [b]) => (a < b ? -1 : 1))),
    unported: [...new Set(unported)],
  };
}
