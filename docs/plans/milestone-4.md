# Milestone 4 — Sim core: implementation plan (with the road through Milestones 5 and 6)

Oct 19, 2026 · systems-architect-planner · for repo commit `94e3b72`

Status of claims: **[verified]** means checked against EA's GPL source in `.ref/CnC_Generals_Zero_Hour/GeneralsMD/Code/GameEngine` (file and line cited) or against solar.io's install through a fresh `threat-command import --profile stock` into `/private/tmp/gen-packs-m4` (tree hash `bebedbf5…`, 28.6 s, 0 unaccounted). **[unverified]** marks an estimate or an assumption the coder must confirm.

**Gate (architecture doc):** units move, path and fight on a map, and the first scenario tests pass both headless and in the browser.

**Parallel work not planned over:** Milestone 3 (map viewer) owns `.map` import, the map pack format in `@threat-command/packs`, the viewer's terrain renderer and the team-colour palette remap. Milestone 4 touches none of those files, consumes the map through its own small interface (section 8), and adds an adapter once M3 merges.

---

## 1. Summary

Milestone 4 builds `@threat-command/sim`, a pure TypeScript simulation that runs at 30 ticks per second in Node and in a Web Worker, and `@threat-command/game`, a Babylon client that runs it in a worker and lets solar.io select units and order them around a synthetic map. It also extends the importer to ruleset schema `gen.rules/1`, because today every component's configuration sits verbatim in `unmapped` with Zero Hour key names (`TurretTurnRate 180`, `ControlledWeaponSlots PRIMARY`) that the engine may not read.

1. **Simulation.** A world of objects built from ruleset entries; each object is a list of components created by a registry keyed by engine type name (`body.active`, `physics`, `ai.basic`) from the M2 module map. The only input is a command queue; the output is a per-tick snapshot (positions, angles, model-condition flags, health) and a list of events (fired, hit, died). Determinism comes from a seeded RNG, our own `sin`/`cos`/`atan2`/`pow`, id-ordered iteration and a per-tick FNV-1a state hash. A test runs every scenario with `Math.sin`, `Math.random` and friends replaced by throwing functions, so purity is enforced by behaviour, not by grep.
2. **Components (first set).** Bodies (active, structure, inactive, immortal, highlander), armour and damage, physics, locomotors (treads, wheels, legs, hover, thrust; wings later), weapons and weapon sets with clips, delays, scatter, instant hit, delayed damage and radius damage, dumb projectiles and basic missiles, death (destroy, instant, slow death without debris), lifetime, deletion, height-die, veterancy, the unit AI states (idle, move, attack, attack-move, guard, stop), turret aim and helicopter flight. About 60 agent-days, close to the ≈ 70 the M2 table gave for this slice.
3. **Pathfinding** ports SAGE's approach: 10-unit cells classified clear, water, cliff or obstacle with a one-cell pinched border around cliffs, connectivity zones, an A* with EA's costs (10 orthogonal, 14 diagonal, turn and cliff penalties) and FIFO tie-breaking, far-first string-pulling, a queue processed under a 5,000-cell-per-tick budget, goal-cell claiming to spread groups at the destination, and position cells so units path around stationary allies. Hierarchical search, bridges, walls, formations and tunnelling are deferred.
4. **Map interface.** `MapSource` (heights, cliff bits, water, placements, waypoints, extents) with a synthetic builder for tests and an adapter seam for the M3 pack.
5. **Conformance suite as data.** `gen.scenario/0` JSON: starting state, command log, expectations with tolerances, optional per-tick hashes. `npm run scenario` runs them headless; the game runs the same files in the browser (`?scenario=…`) and must produce the same hashes. First scenarios: 5 Crusaders vs 3 Overlords, a Comanche crossing a ridge, a chokepoint, plus attack-move and guard. Layer 1 gains time-to-kill tables against an independent INI oracle (M2 has none).
6. **Client.** Sim in a worker posting full snapshots each tick as transferable buffers; Babylon renderer reusing the M1 visual states and glb loading, choosing states with a port of EA's sparse best-match, interpolating between ticks; RTS camera, box selection, right-click move and attack, A-click attack-move; debug overlays; data from the dev endpoint or the folder picker. Port 7110, front door 7111, launchd `com.dev.threat-command-game`.
7. **Work split.** Phase 0 contracts plus a walking-skeleton kernel, then four coders on disjoint files: **A** kernel, content, AI and conformance; **B** map, movement and pathfinding; **C** combat; **D** importer v1 and the browser client. Then an integration pass that runs the real-data gate.
8. **Road to M6.** M5 ≈ 65–70 agent-days (production, dozers and construction, supply, power, upgrades, OCL runtime, crates, control bar). M6 ≈ 165–200 for the full roster (≈ 115 days of remaining USA+China modules, ≈ 10 of map-object types the M2 count missed, ≈ 12 of systems, and a skirmish AI player at 25–60), or ≈ 105–130 with a core-roster gate. Two decisions for solar.io shape M6: the gate's roster scope and how the skirmish AI is built.

---

## 2. Context and requirements

### 2.1 User journeys

1. **Watch a fight.** solar.io opens `https://<host>:7111/?dev-data=1`, picks the scenario "5 Crusaders vs 3 Overlords", and watches the fight play out with Zero Hour models, turrets tracking, muzzle flashes, damaged and dying states.
2. **Command units.** solar.io starts the sandbox map, box-selects his Crusaders, right-clicks ground to move (they path around a cliff and through a gap), right-clicks an enemy to attack, A-clicks to attack-move, G to guard, S to stop.
3. **Check fidelity.** `npm run scenario -- packages/sim/scenarios/zh/crusaders-vs-overlords.json` prints the outcome, the end tick and the hash; the same file in the browser shows the same hash.
4. **See why.** Debug overlays show each unit's path, weapon ranges and the pathfinding grid (clear, cliff, pinched, water, obstacle).

### 2.2 Non-functional requirements

| Area | Requirement |
|---|---|
| Determinism | Same content, seed and command log give the same per-tick hash in Node and in Chrome's worker. No `Math` transcendental or random calls, no timers, no wall clock inside `@threat-command/sim`. |
| Purity | `@threat-command/sim/src` compiles with `lib: ["ES2023"]`, `types: []`; imports only `@threat-command/packs/sim` (types and validators). No DOM, Node, Babylon, `fetch`, workers. |
| Performance | Tick ≤ 4 ms for 200 moving and fighting vehicles on crichton (stress scenario, measured, not gated in CI) [unverified target]. Pathfinding bounded at 5,000 cells per tick, as EA. Snapshot encode ≤ 0.5 ms for 500 objects. Client: 60 fps with 100 units at 1080p on crichton [unverified target; instancing is M6]. |
| Fidelity | "Close enough to feel right" (non-goal: bit-for-bit). Layer 1 exact where the data fixes it (shots to kill), tolerances where timing matters. Scenario expectations come from an independent calculation, never from running the sim. |
| Longevity | Every component has a one-page spec with test vectors in `docs/components/`; vectors are JSON a future port can run. No new dependencies. |
| Observability | Every unported component on a spawned object is reported once per type (never fatal); the client shows a diagnostics drawer; the scenario runner prints events on failure. |

### 2.3 Constraints and assumptions

- Principle 2 holds inside M4: the sim never sees a Zero Hour key or constant. All component configuration the sim reads must be a native field in `gen.rules/1`; the importer converts it (section 9).
- No EA data committed. Scenario files may name ruleset ids (`zh.AmericaTankCrusader`) and typed-by-hand numbers, as `spotValues.ts` already does in M2.
- Dependencies stay TypeScript, Babylon, Vite, Vitest (decision log). The sim needs none.
- **Assumption:** M3 merges during or after M4. The gate is planned on synthetic maps; running a stock map is an integration step once the M3 pack exists (decision D9).
- **Assumption:** the M1 render modules in `apps/viewer/src/render/*` can be imported read-only by deep path (`@threat-command/viewer/src/render/stateLogic`), since `apps/viewer/package.json` has no `exports` field [verified]. M4 edits no viewer file.

---

## 3. Verified facts the design rests on

### 3.1 Logic loop [verified, `GameLogic.cpp:3572–3790`]

Per frame: scripts → terrain → (CRC) → process the command list → every "normal" update module in list order → sleepy updates popped from a heap by next-call frame → `TheAI->update()` (pathfind queue, then players) → partition update → destroy list → delayed weapon damage (`TheWeaponStore->UPDATE`) → locomotor store → victory conditions. Update modules carry a phase: initial 0, physics 1, normal 2, final 3 (`UpdateModule.h:85`). `LOGICFRAMES_PER_SECOND = 30`.

### 3.2 RNG [verified, `Common/RandomValue.cpp`]

A six-word add-with-carry generator seeded from one 32-bit value; `GetGameLogicRandomValue(lo, hi)` is `random % (hi − lo + 1) + lo`. Separate client and audio streams exist so presentation never touches the logic stream. We keep that separation and need not reproduce the algorithm (no bit-for-bit goal; decision D3).

### 3.3 Terrain and pathfinding [verified, `AIPathfind.cpp`, `WorldHeightMap.cpp`, `MapObject.h`]

| Fact | Source |
|---|---|
| Height samples every `MAP_XY_FACTOR = 10` world units; stored heights × `MAP_HEIGHT_SCALE = 10/16` | `MapObject.h:60–61` |
| Pathfind cell = 10 units (`PATHFIND_CELL_SIZE_F`) | `AIPathfind.h:439` |
| Cliff cell: stored per cell in maps of blend-tile version ≥ 7, else max − min of the four corner heights > 9.8 | `WorldHeightMap.cpp:65, 1105–1121, 2313–2329` |
| Cell types clear, water, cliff, rubble, obstacle, bridge-impassable, impassable; water if any corner is under water; obstacles only from object footprints | `AIPathfind.h:259`, `classifyMapCell` 4509 |
| Cliffs grow one cell (clear neighbours become cliff), then another ring of clear neighbours is marked *pinched* | `classifyMap` 4603–4660 |
| Connectivity zones per locomotor surface combination, recomputed when dirty | `PathfindZoneManager::calculateZones` 2298 |
| A* step costs: orthogonal 10, diagonal 14; turn penalty 4 / 8 / 16 for 45° / 90° / 135°; pinched +14; diagonal only if an adjacent orthogonal is open; cliff (not pinched) +98 when the height step < 10; obstacle +1000; stationary ally +42; not zone-passable +1000 | `costSoFar` 1715, `examineNeighboringCells` 6121–6320 |
| Heuristic: `10·max(dx,dy) + 5·min(dx,dy)` | `costToGoal` 1678 |
| Open list sorted by total cost; equal costs keep insertion order (FIFO) | `putOnSortedOpenList` 1511 |
| Requests are queued (512) and served while fewer than 5,000 cells have been examined this frame | 442, 1103, 5927 |
| Smoothing: from each anchor, try the farthest node first and walk back until a straight segment is passable, with collinear runs accepted | `Path::optimize` 474, `optimizeGroundPath` 602 |
| Before A*, a hierarchical pass marks passable zone blocks; human players may not leave the logical extent, the computer may | `findPath` 6388 |

### 3.4 Movement [verified, `Locomotor.cpp`, `PhysicsUpdate.cpp`, `GameData.ini`]

- Locomotors drive objects through `PhysicsBehavior` forces (force = mass × acceleration, clamped to what reaches the goal speed); physics integrates velocity with forward, lateral and Z friction (defaults 0.15, 0.15, 0.8; clamped 0.01–0.99) and gravity.
- Treads: speed falls linearly to 0 as the heading error reaches 45°; braking starts when the remaining path is shorter than the stopping distance; near the goal with heading error the speed drops to 60%. Other appearances (wheels, legs, hover, thrust, wings) have their own functions (`moveTowardsPosition*`, lines 1168–2030).
- `Gravity = -64` per s² (parsed as an acceleration, so −64/900 per frame²), `PartitionCellSize = 40`, `UnitDamagedThreshold = 0.7`, `UnitReallyDamagedThreshold = 0.35` (stock `GameData.ini`).

### 3.5 Combat [verified, `Weapon.cpp`, `Armor.cpp`, `ActiveBody.cpp`, `PartitionManager.cpp`, `Geometry.cpp`]

- **Attack range** is measured in 2D between bounding circles: centre distance minus both circle radii (`ATTACK_RANGE_IS_2D`, `distCalcProc_BoundaryAndBoundary_2D`). Box circle radius = √(major² + minor²); Crusader 18.0, Overlord 29.1, so they engage at centre distances 150 + 47 and 175 + 47.
- **Radius damage** uses 3D bounding spheres (`DAMAGE_RANGE_CALC_TYPE`); a victim within the primary radius takes primary damage, else secondary; allies, enemies and neutrals are filtered by `radiusDamageAffects`; the primary victim always counts.
- **Delay** between shots: random integer frames in [min, max] from the logic RNG, divided by the rate-of-fire bonus and floored; clip reload likewise.
- **No projectile:** damage arrives after `distance / weaponSpeed` frames, at once if under one frame, else queued for `ceil` frames (`WeaponStore` delayed damage). 999999 means instant.
- **Scatter:** radius uniform in [0, scatter (+ infantry inaccuracy vs infantry)], angle uniform in [0, 2π), via the logic RNG.
- **Armour:** damage × coefficient, floored at 0; `unresistable` and `subdualUnresistable` bypass armour. Body then applies healing, kill-pilot, status and subdual cases, the damage scalar, and notifies damage modules and damage-state changes.
- **Veterancy:** a kill grants the victim's `experience.value[victimLevel]` (0 for allies) × the killer's scalar; levels at `experience.required`; `HealthBonus_Veteran 120%`, `_Elite 130%`, `_Heroic 150%`; weapon bonuses `VETERAN` ROF 120% damage 110%, `ELITE` 140%/120%, `HERO` 160%/130% (stock `GameData.ini`).

### 3.6 AI [verified, `AIStateMachine.h`, `AIUpdate.cpp`, `JetAIUpdate.cpp`, `AIData.ini`]

- 40-odd states; M4 needs idle, move-to, attack object / position (approach, pursue, aim, fire sub-states), attack-move, guard, and the internal move-out-of-the-way.
- Idle units re-check for targets every `MoodAttackCheckRate` (default 2 s) with ± half random jitter (`AIUpdate.cpp:89, 4560–4575`).
- Guard ranges from `AIData`: inner/outer modifiers 1.8/2.2 for humans, 1.1/1.333 for the AI; chase 10 s; scan every 500 ms, on return every 1,000 ms.
- **Comanche** uses `JetAIUpdate` with `NeedsRunway No`, which builds `HeliAIStateMachine` instead of the jet machine (`JetAIUpdate.cpp:1708`). **Overlord** uses `TransportAIUpdate` (data). So M4 needs `ai.jet` in helicopter mode and `ai.transport` treated as basic AI.

### 3.7 Model conditions [verified, `SparseMatchFinder.h:123`, `conditions.ts`]

117 model-condition names; visual states use the engine spellings (`moving`, `firingA`, `reallyDamaged`, `turretRotate`). EA picks the state whose condition set has the most bits in common with the current flags, ties broken by the fewest required bits that are not set; candidates are scanned in order, OR-alternatives from last to first.

### 3.8 The real ruleset today [verified, `/private/tmp/gen-packs-m4`]

- `components[].config` is empty except `body.*` (`maxHealth`, `initialHealth`); everything else is the verbatim block, e.g. Crusader `ai.basic` → `{block: "Behavior AIUpdateInterface ModuleTag_03", entries: [{block: "Turret", entries: ["TurretTurnRate 180", "ControlledWeaponSlots PRIMARY"]}, "AutoAcquireEnemiesWhenIdle Yes"]}`.
- Weapon `unmapped` holds fields M4 needs: `ScatterRadius`, `ScatterRadiusVsInfantry`, `ScatterTarget`, `MinTargetPitch`/`MaxTargetPitch`, `ProjectileCollidesWith`, `ShotsPerBarrel`, `AutoReloadWhenIdle`. Locomotor `unmapped` holds `AllowAirborneMotiveForce`, `Apply2DFrictionWhenAirborne`, `AirborneTargetingHeight`, `LocomotorWorksWhenDead` and the pitch/roll presentation factors.
- GameData and AIData are not imported (M2 Q5 deferred them to M4).
- The rules phase alone runs in about 0.8 s in Node (open 40 ms, source 263 ms, build 504 ms, CSF skipped), so the browser can build the ruleset on start-up as the viewer builds its catalogue.
- Scenario units: Crusader 480 HP, `zh.TankArmor`, `zh.CrusaderTankGun` 60 armour-piercing, range 150, 2,000 ms, shell 400/s; Overlord 1,100 HP, same armour, `zh.OverlordTankGun` 80 (+20 in radius 10), range 175, clip 2, 300 ms, reload 2,000 ms, shell 300/s; Comanche 220 HP, `zh.ComancheLocomotor` hover, speed 120, acceleration 60, braking 240, preferred height 100, surface-relative Z.

### 3.9 Reachability gap in the M2 sizing [verified, inventory JSON]

`dock.supplyWarehouse`, `onCreate.supplyWarehouse`, `techBuilding`, `structureCollapse`, `structureTopple` and `bridge` have USA+China reachability 0, because they belong to map-placed objects (supply piles, tech buildings, civilian structures, bridges) that player templates never reach. Supply gathering cannot work without the first two. M5 and M6 add the map-object types of the chosen skirmish maps on top of the M2 figure (section 16).

### 3.10 Calibration evidence [verified, git log]

M2's plan estimated about 11–13 agent-days (P0 0.5, A 3–4, B 3–4, C 3, integration 1). The phase-0 commit is at 21:29 and the gate commit at 22:32 on 2026-10-18. Agent-days are therefore a relative size, not calendar time. Behaviour ports are harder to verify than M2's table work, so M4 records actual effort per component and rescales M5 and M6 (TASKS item from M2).

---

## 4. Architecture overview

### 4.1 Packages and data flow

```
install (.big, read only)
   │  @threat-command/importer (Node CLI or browser import worker)          ← only place that knows Zero Hour
   ▼
zh-rules (gen.rules/1: objects … factions + gameData)   zh-skin (visual states, glb, png)
   │                                                        │
   │ @threat-command/sim content compiler (INI units → per-tick units) │
   ▼                                                        │
SimContent ──► @threat-command/sim World ◄── Command queue             │
                  │  step() at 30 Hz                         │
                  ├─► Snapshot (transferable buffers) ──┐    │
                  └─► Events (fired, hit, died …) ──────┤    │
                                                        ▼    ▼
                                     @threat-command/game main thread: Babylon renderer, input, UI
```

Threads in the browser: **main** (Babylon, input, UI), **import worker** (the viewer's importer backend, extended to build `gen.rules/1` and convert units on demand), **sim worker** (fixed-step loop calling `sim.step()`; the loop and its timer live in `apps/game`, never in `@threat-command/sim`). Headless: `npm run scenario` runs the same `@threat-command/sim` in Node from packs on disk.

### 4.2 File layout and owners (section 15 has the packages)

```
packages/packs/src/
  rules.ts               D   gen.rules/1 types (adds gameData kind, typed component configs, new weapon/locomotor natives)
  simComponents.ts       P0→D component config shapes for every M4 component type
  simConditions.ts       P0  engine model-condition names (117, in bit order) and status names
  simScenario.ts         P0→A gen.scenario/0 types; validateScenario
  simMap.ts              P0→B gen.sim-map/0 (synthetic map JSON) types; validateSimMap
  sim.ts                 P0  subpath entry `@threat-command/packs/sim`: the above plus validators, nothing that touches fetch/DOM
  validateRules.ts       D   v1 validators; schemas/*.schema.json regenerated
packages/importer/src/
  rules/map/components/*.ts  D  one mapper per ported component type (ZH block → native config)
  rules/map/gameData.ts      D  GameData + AIData globals → gameData entry
  rules/map/weapons.ts, locomotors.ts  D  new native fields
  rules/source/stores.ts, iniOrder.ts  D  load GameData.ini and AIData.ini blocks
  rules/migrate.ts           D  gen.rules/0 → /1 converter (re-runs component mappers on v0 unmapped blocks)
  rules/moduleMap.ts         D  status column: ported / partial
  cli.ts                     D  `threat-command import --only rules`, `threat-command migrate-rules`
packages/sim/
  package.json, tsconfig.json (lib ES2023, types [])      P0
  src/contracts.ts           P0 (orchestrator-owned afterwards; changes need a note in the merge)
  src/index.ts               P0→A
  src/core/   world, objects, scheduler, commands, players, events, registry, status        A
  src/math/   rng, dmath, hash, vec, angles                                                 A
  src/spatial/ partition, distance, geometry                                                A
  src/content/ compile, units, templates, gameData                                           A
  src/snapshot/ encode, decode                                                               A
  src/scenario/ load, run, expect, record                                                    A
  src/ai/     machine, group, states/{idle,moveTo,attack,attackMove,guard,stop,moveAway}, basic, heli   A
  src/map/    mapSource, terrain, synthetic, fromSimMap, m3Adapter (stub)                    B
  src/move/   physics, locomotor, locomotorSet, locomotion, zBehaviour                       B
  src/path/   grid, classify, zones, astar, optimize, queue, goalCells, groupDest, aircraft, debug   B
  src/combat/ body, armor, damage, weapon, weaponSet, bonuses, delayedDamage, radiusDamage,
              targeting, turret, experience, projectiles/{dumb,missile},
              death/{destroy,instant,slowDeath}, lifetime, deletion, heightDie                  C
  cli/scenario.ts (+ tsconfig with node types)                                               A
  scenarios/synthetic/*.json  A (B and C add files they author, named by owner prefix)
  scenarios/zh/*.json         A
  tests/{core,math,spatial,content,snapshot,scenario,ai}  A · tests/{map,move,path}  B · tests/combat  C
  tests/vectors/<component>.json   owner of the component
  tests/fixtures/{core,move,combat}.ts   A, B, C (each owner writes only its own fixture file)
packages/importer/tests/realdata/ttk.real.test.ts, oracle/ttkOracle.ts   C (reads INI, runs @threat-command/sim duels)
packages/importer/tests/rules/map/components/*  D
apps/game/**                 D (P0 creates the skeleton)
scripts/game-service.sh      D
docs/components/*.md         owner of each component (TEMPLATE.md by P0)
docs/formats/scenario.md A · sim-map.md B · ruleset.md (v1 section) D
docs/plans/milestone-4.md    orchestrator (this plan, committed at P0)
```

Nothing here touches `apps/viewer/**`, the map format or the terrain renderer (M3).

---

## 5. Simulation design (`@threat-command/sim`)

### 5.1 World and object model

- **Coordinates:** EA's convention, kept: x and y on the ground, z up, world units; yaw in radians, counter-clockwise from +x. The renderer converts to Babylon's Y-up. Time in ticks. Internal speeds are per tick, accelerations per tick², turn rates radians per tick (content compiler, 5.10).
- **Ids:** `ObjectId` integers from 1, never reused in a game. Objects live in an array sorted by id; lookups use a `Map<ObjectId, SimObject>`. Iteration is always by ascending id.
- **Object:** `{id, template, owner, pos, yaw, velocity (via physics), geometry, status, conditions, layer ('ground'|'air'), components[], slots}`. *Slots* are typed references filled by components on attach, at most one each: `body`, `ai`, `physics`, `locomotion`, `weapons`, `turrets`, `experience`, `projectile`. Cross-component calls go through slots, never through a search by type.
- **Status** (engine-internal flags, EA's `OBJECT_STATUS_*` subset): `destroyed`, `dying`, `airborneTarget`, `braking`, `isFiring`, `isAttacking`, `canAttack`, `underConstruction` (M5) and so on, as a bitset with names in `simConditions.ts`.
- **Model conditions:** a 128-bit set (4 × u32) over the 117 names in `simConditions.ts`, the only thing the renderer uses to choose visual states. Components set and clear them (`moving` by locomotion, `firingA`/`betweenFiringShotsA`/`reloadingA` by weapons, `damaged`/`reallyDamaged`/`rubble` by body, `turretRotate` by turrets, `dying` by death).

### 5.2 Components and the registry

```ts
interface Component {
  readonly type: string;          // engine type, 'body.active'
  readonly key: string;           // module tag from the ruleset, opaque
  update?(ctx: UpdateContext): Sleep;          // Sleep = frames to sleep (>= 1) or SLEEP_FOREVER
  onCreate?(ctx: Ctx): void;
  onDamage?(ctx: Ctx, info: DamageInfo): void;
  onDamageState?(ctx: Ctx, from: DamageState, to: DamageState): void;
  onDie?(ctx: Ctx, info: DeathInfo): void;
  onVeterancy?(ctx: Ctx, level: VeterancyLevel): void;
  writeHash(h: HashWriter): void;              // every component contributes its mutable state
}
interface ComponentFactory {
  readonly type: string;
  readonly phase: 'initial' | 'physics' | 'normal' | 'final';
  readonly status: 'ported' | 'partial';
  create(obj: SimObject, config: unknown /* validated v1 config */, ctx: CreateContext): Component;
}
```

- `registry.register(factory)`; the world builds an object's components in ruleset order. A type without a factory is skipped and reported once per type per game (`unportedComponent` event with the type and template); never fatal (architecture rule).
- Families with one EA hierarchy (body, death, slowDeath, ai) share base code inside their owner's directory; the registry only sees engine type names.
- **Hooks instead of EA's interface masks:** a component implements what it handles; the world calls `onDie` on every component that has it, in module order, as EA does for die modules.

### 5.3 Tick and scheduling

`step()` does, in order (mirrors 3.1 minus scripts and terrain):

1. Increment tick. Apply queued commands in arrival order (5.4).
2. Run due updates: every component with an `update` whose `nextCallTick ≤ tick`, ordered by (phase, object id, module index). After the call, `nextCallTick = tick + sleep`. (EA's heap order is an implementation detail; ours is simpler and fully specified; decision D4.)
3. Pathfinding: serve the request queue under the 5,000-cell budget.
4. Partition: re-bucket objects that moved.
5. Destroy list: objects killed with zero destruction delay and expired objects are removed; `objectDestroyed` events.
6. Delayed damage due this tick is dealt (instant weapons with flight time).
7. Hash (when requested) and snapshot.

### 5.4 Commands (the only input)

```ts
type Command =
  | { type: 'move';           player: PlayerIndex; objects: ObjectId[]; to: Vec2 }
  | { type: 'attackMove';     player; objects; to: Vec2 }
  | { type: 'attackObject';   player; objects; target: ObjectId }
  | { type: 'attackPosition'; player; objects; to: Vec2 }        // force-fire at ground
  | { type: 'guardPosition';  player; objects; at: Vec2 }
  | { type: 'guardObject';    player; objects; target: ObjectId }
  | { type: 'stop';           player; objects }
  | { type: 'debug.spawn' | 'debug.kill' | 'debug.setVeterancy' | 'debug.setUpgrade'; … };  // only with config.debugCommands
```

- `enqueue` stamps the command for the next tick. A command naming objects the player does not own drops those objects and emits `commandRejected`.
- Multi-object commands go through `ai/group.ts` (group move: one shared path request plus per-unit destinations, section 7.6).
- Command type names are open: M5 adds `build`, `train`, `upgrade`, `sell`, `setRally`, `dozerRepair`; M6 adds special powers. The command log of any game is a valid scenario (5.9), so a replay is just a scenario without expectations.

### 5.5 Determinism

- **RNG (`math/rng.ts`):** xoshiro128** (public, 32-bit operations only, specified in four lines; decision D3), seeded with SplitMix32 from the scenario seed. Two streams: `logic` (sim) and `client` (presentation, owned by the app). API: `int(lo, hi)` inclusive via rejection sampling (no modulo bias), `real(lo, hi)`. Its state is part of the hash.
- **`dmath.ts`:** `sin`, `cos`, `tan`, `atan2`, `asin`, `acos`, `exp`, `log`, `pow` built from `+ − × ÷`, `Math.sqrt`, `Math.floor`, `Math.abs` (all exactly rounded IEEE in every engine). Accuracy target: max error ≤ 2 ulp-ish over the ranges the sim uses, checked against `Math.*` in tests (tolerance 1e-12); the vectors file pins exact outputs so a future port proves identical results. `Math.hypot`, `Math.cbrt`, `Math.random` and every `Math` transcendental are forbidden in `src`.
- **Purity test (behavioural):** `tests/core/purity.test.ts` replaces `Math.sin/cos/tan/atan2/asin/acos/exp/log/pow/hypot/random`, `Date.now`, `performance.now`, `setTimeout` with throwing functions, then runs every synthetic scenario. Mutation: use `Math.sin` in turret aim → test fails naming the call.
- **Iteration:** by ascending id or by explicit sorted keys; `Map`/`Set` iteration is allowed only over insertion-ordered structures built deterministically; no `for…in` over objects with numeric keys.
- **Numbers:** float64 throughout. Where EA's float32 changes a frame count, the content compiler applies `Math.fround` as `ruleset.md` already specifies (build frames, real ms durations).
- **State hash (`math/hash.ts`):** FNV-1a 32 over a canonical little-endian byte stream: tick, RNG state, player states, then each live object by id (id, template index, owner, pos, yaw, status, conditions, then each component's `writeHash`), the path queue and pending delayed damage. Floats are written as their 8 IEEE bytes. Spec and vectors in `docs/components/state-hash.md`.

### 5.6 Spatial partition

- Uniform grid of `PartitionCellSize` (40) cells over the map; each cell holds object ids sorted ascending; objects re-bucket after updates (step 4) and immediately on create/teleport.
- Queries: `inRange(pos, radius, distanceType, filter)` returning objects sorted by (distance², id); `closest(...)`. Distance types as EA: centre 2D/3D, bounding circle 2D, bounding sphere 3D (3.5). Geometry: sphere, cylinder, box radii per `Geometry.cpp` (3.5).
- Shroud, vision and stealth are not in M4; the partition API reserves `visibleTo(player)` for M6.

### 5.7 Lifecycle and death

- **Create:** `world.create(templateId, owner, pos, yaw)` builds components, runs `onCreate`, buckets the object, emits `objectCreated`.
- **Damage:** `world.damage(victim, info)` delegates to the victim's body (C). Death happens when health reaches 0: status `dying`, condition `dying`, the AI enters the dead state, `onDie` runs on every die-capable component in module order (each filters by death type and veterancy, as EA's `DieMuxData`), `objectDied` event.
- **Destroy:** death components decide when the object is removed (`death.destroy` at once; `slowDeath.*` after a delay). Removal goes through the destroy list at end of tick; ids are never reused.
- **Deferred:** OCL spawns (debris, crush effects, ejected pilots, crates) are recorded as `oclRequested` events for the client and implemented in M5's OCL runtime.

### 5.8 Players and teams

- `PlayerSetup {index, faction, color, relations}`; player 0 is neutral. Relationship matrix allies / enemies / neutral, symmetric by default.
- Player state holds a money and energy placeholder (M5), owned player upgrades as a set of ids (so `playerUpgrade` weapon and armour set conditions can be driven by scenarios now and by M5 upgrades later), and kill and loss counters (M6 win conditions).

### 5.9 Events and snapshots

- **Events** (per tick, plain objects): `objectCreated`, `objectDestroyed`, `objectDied {victim, killer, deathType}`, `weaponFired {source, slot, weapon, barrel, target | pos}`, `projectileLaunched`, `damaged {victim, source, amount, type}`, `veterancyChanged`, `oclRequested`, `commandRejected`, `unportedComponent`. The renderer uses them for muzzle flashes and death transitions; audio and FX use them in later milestones.
- **Snapshot** (`snapshot/encode.ts`, struct of arrays in one `ArrayBuffer`): count; `id u32`, `template u16` (index into a string table sent when it grows), `owner u8`, `pos f32×3`, `yaw f32`, `turretYaw f32×2`, `turretPitch f32×2`, `conditions u32×4`, `health f32` (fraction), `veterancy u8`, `flags u8` (dead, airborne). About 70 bytes per object; 500 objects ≈ 35 KB per tick ≈ 1 MB/s, posted as a transferable. Full snapshots every tick (decision D6); diffs only if profiling demands it.
- **Debug channels** on request: paths (smoothed nodes), current goals and targets, weapon ranges, pathfinding grid (cell types as a byte per cell, sent once and on change).

### 5.10 Content compilation

`compileContent(rules: RulesetV1)` → `SimContent` once at load:

- Templates indexed by id, with resolved weapon, armour and locomotor references; component configs validated against `simComponents.ts`.
- Unit conversions from `ruleset.md`: integer ms → frames `ceil(ms·3/100)`; real ms `ms·fround(0.03)`; per second → per tick ÷ 30; per s² ÷ 900; deg/s → rad/tick; percent ÷ 100; build time `trunc(fround(fround(sec)·30))`.
- Globals from the `gameData` entry: gravity, damage-state thresholds, partition cell size, veterancy health bonuses, weapon bonus table, guard and mood modifiers, pathfind diameters.
- A content hash (FNV-1a over the canonical v1 JSON) goes into the scenario result, so a changed import explains a changed outcome.

### 5.11 Purity enforcement summary

Structural: `tsconfig` without DOM or Node types; `@threat-command/packs/sim` subpath excludes `HttpPackSource`. Behavioural: the purity test (5.5). Dependency: `packages/sim/package.json` depends only on `@threat-command/packs`.

---

## 6. The first component set

### 6.1 Selection

Chosen from the M2 inventory (USA+China reachability) to reach the gate and to be the base the M5 and M6 components plug into.

| Engine type | ZH type | USA+China objects | Effort (M2) | M4 status | Notes |
|---|---|--:|---|---|---|
| `body.active` | ActiveBody | 111 | XL | ported (subdual partial) | health, damage states, armour sets, healing, veterancy bonus |
| `body.structure` | StructureBody | 29 | S | ported | active + structure flag (construction in M5) |
| `body.inactive`, `body.immortal`, `body.highlander` | | 50 / 10 / 4 | M / S / S | ported | trivial variants |
| `physics` | PhysicsBehavior | 132 | XL | partial | forces, friction, gravity, ground contact, turning; bounce, stun, shock waves and object collision later |
| `death.destroy`, `death.instant` | DestroyDie, InstantDeathBehavior | 113 / 16 | S / M | ported (OCL/FX as events) | death-type filters |
| `slowDeath.basic` | SlowDeathBehavior | 74 | L | partial | weighted choice, delay + variance, sink, phases as events; OCLs in M5 |
| `slowDeath.helicopter`, `slowDeath.jet` | | 3 / 12 | L / M | stub → basic semantics | spiral and fall later (M6) |
| `lifetime`, `deletion`, `heightDie` | | 52 / 14 / 14 | S / S / M | ported | projectiles and effects |
| `dumbProjectile` | DumbProjectileBehavior | 9 | L | ported | Bézier arc from first/second height and indent; detonates at the end |
| `ai.missile` | MissileAIUpdate | 18 | XL | partial | launch, ignition, homing via locomotor, proximity detonation, fuel; countermeasures M6 |
| `ai.basic` | AIUpdateInterface | 44 | XL | partial | the M4 state set (6.3); enter, dock, hunt, wander, panic later |
| `ai.transport` | TransportAIUpdate | 4 | M | basic only | evacuate commands with containers (M5) |
| `ai.jet` | JetAIUpdate | 5 | XL | helicopter mode | runway jets, parking, return to base in M6 |
| Core: weapons, weapon sets, bonuses, armour, damage, radius damage, delayed damage, targeting, turret, experience, locomotors, pathfinding, partition | | — | ≈ 30 days of the 45 "engine core" | ported | |

Explicitly **not** in M4 (reported as unported when spawned): `autoHeal`, `stealth`, `stealthDetector`, `flammable`, `poisoned`, `squish` (needs collide), `upgrade.*`, `production`, `container.*`, `death.spawn`, `death.dropCrate`, `death.ejectPilot`, `death.fireWeapon`, `countermeasures`, `fireWeapon.periodic`, special powers, presentation.

### 6.2 Behaviour notes per component (each gets `docs/components/<name>.md`)

- **Body** (`body.md`): `health`, `maxHealth`; damage state from health / max against 0.7 and 0.35 [comparison operators unverified: port `ActiveBody::calcDamageState`]; armour set chosen from the object's armour-set conditions (best match like weapon sets); `attemptDamage` order from 3.5; `kill` deals current health; healing capped at max; veterancy health bonus scales max and current health proportionally [unverified: check `ActiveBody::onVeterancyLevelChanged`]. Vectors: damage 60 armour-piercing vs `TankArmor`-like coefficients; unresistable bypass; state transitions at 70% and 35%.
- **Armour and damage** (`armor-and-damage.md`): coefficient table per damage type from `damagePercent`; damage types and death types are engine names.
- **Weapon** (`weapon.md`): per-object runtime per slot: status ready / between shots / reloading / pre-attack; clip count; `nextFireTick`; delay rule (3.5) with RNG; clip reload after the last shot of the clip; `autoReload` and `autoReloadWhenIdle`; pre-attack delay per shot / attack / clip; range and minimum range in 2D bounding-circle distance; target filters (`targets`: ground, air, projectiles…); scatter; instant hit vs delayed damage vs projectile; radius damage (3.5); bonuses from the weapon's own `bonuses` and the global table, by condition (`veteran`, `elite`, `hero`, `playerUpgrade`). Model conditions `firingX` for the firing frame, `betweenFiringShotsX`, `reloadingX`, `preattackX`. Vectors: frame schedules for clip 2 / 300 ms / 2,000 ms reload (fires at ticks 0, 9, 69, 78, 138, 147), ROF bonus 120% on a 2,000 ms delay (floor(60/1.2) = 50), a 999999-speed weapon (same tick), a 300/s instant weapon at 197 distance (delayed ceil(19.7) = 20 ticks).
- **Weapon set** (`weapon-set.md`): choose the set whose conditions best match the object's weapon-set flags (`playerUpgrade`, `veteran`, …); slot choice for a target (first slot that can target it and is in range, then preference rules) [unverified details: port `WeaponSet::chooseBestWeaponForTarget`]; shared reload time.
- **Targeting** (`targeting.md`): auto-acquire = closest enemy the object can attack, within its scan range (vision range or weapon range, per `AIUpdateInterface::getMoodTarget`) [unverified: confirm scan range], ordered by (distance², id).
- **Turret** (`turret.md`): yaw (and pitch where set) per turret slot `main`/`alt`, turn rate, controlled weapon slots, natural angle, recentre after idle; fires only within the weapon's acceptable aim delta; sets `turretRotate` while turning. Units without a turret rotate the body.
- **Projectiles** (`projectile-dumb.md`, `missile.md`): created as objects owned by the firer's player; carry the launcher id for experience and damage attribution; detonation fires the weapon's damage at the detonation point (`isProjectileDetonation` path). Collision with intervening objects (`ProjectileCollidesWith`) is deferred to M6 (needs collide).
- **Death** (`death.md`): death-type and veterancy filters; slow death chooses among eligible modules by `ProbabilityModifier` weights with the logic RNG; destruction after delay ± variance; `dying` condition; OCL and FX phases emitted as events.
- **Experience** (`experience.md`): 3.5; level-up sets the veterancy weapon-set and bonus conditions, adjusts health, grants the built-in veterancy upgrade ids to the object (consumed by M5's upgrade components such as elite auto-heal).
- **Physics** (`physics.md`): mass, friction per axis with EA's clamps, gravity, ground contact via terrain height, airborne check (`height > 9 × |gravity|` per tick², 3.4 / `Locomotor.cpp`), motive force application, velocity scrub when blocked, yaw rate from locomotor turning.
- **Locomotor** (`locomotor.md`): set selection by surface (`normal` vs `normalUpgraded` via condition; `freefall`, `taxiing`, `supersonic` later); damaged values; appearance functions ported for treads, wheels, legs, hover and thrust; wings in M6; Z behaviour `noZMotiveForce`, `surfaceRelativeHeight`, `absoluteHeight`, `seaLevel`; braking and arrival (3.4).
- **AI states** (`ai-states.md`): section 6.3.
- **Helicopter** (`heli.md`): take-off to preferred height on the first move, hover at height while idle, straight-line (aircraft) paths, attack while hovering, land only when ordered (M6 helipads).

### 6.3 AI states for units

A small hierarchical state machine per AI component, ported from `AIStates.cpp`:

| State | Enter | Each update | Exit |
|---|---|---|---|
| `idle` | clear goals; schedule mood check now + `forceIdle` | every `moodAttackCheckRate` ± half (RNG), if auto-acquire and a target exists → `attackObject` (marked "acquired", so it returns to idle) | new command |
| `moveTo` | request path (queued); condition `moving` while moving | follow smoothed path via locomotion; re-path when blocked longer than N ticks [unverified N, port `AIInternalMoveToState`]; arrive within the locomotor's close-enough distance | arrived → `idle`; unreachable → move to the closest reachable cell then `idle` |
| `attackObject` | sub-machine: `approach` → `aim` → `fire` | approach: path to within weapon range (A* attack mode with attack distance); aim: turret or body; fire: when the weapon is ready and aimed; `pursue` when the target leaves range | target dead or gone → previous state (idle, attack-move or guard) |
| `attackPosition` | as above with a ground target | | weapon has no clip left and auto-reload off, or stop |
| `attackMove` | like `moveTo` | every scan, if an enemy is in scan range → push `attackObject`; on its exit resume the move | arrived → `idle` |
| `guard` (position, object) | remember the guard point | scan at `GuardEnemyScanRate`; engage inside inner range (vision × inner modifier), chase up to outer range or `GuardChaseUnitsDuration`, then return and rescan at the return rate | new command |
| `stop` | clear everything, weapons stop | — | → `idle` |
| `moveOutOfTheWay` | issued by the pathfinder to an idle ally blocking a path | short move to a free cell | → previous |

Retaliation (idle units fire back when attacked), `hunt`, and the AI-player-only states come with M6.

---

## 7. Pathfinding

### 7.1 Grid and classification (`path/grid.ts`, `classify.ts`)

- One `PathCell` per 10 × 10 world units over the map extent (from `MapSource`): type `clear | water | cliff | obstacle | impassable` (rubble and bridges later), `pinched`, `zone`, obstacle id, goal-unit id, position-unit id. Packed into typed arrays for speed.
- Classification at map load: cliff from `MapSource.cliff(i, j)` (stored bits, else the 9.8 rule over the four corner heights, 3.3); water if any corner is under a water polygon's height; then the two cliff rings (grow, then pinch) exactly as `classifyMap`.
- Obstacles: object footprints (structures, and any object with `kinds` immobile + footprint) mark cells `obstacle` with the object id; removed on death. M4 uses them for synthetic walls placed as objects; M5 for buildings.

### 7.2 Zones (`zones.ts`)

Flood fill of connected cells per surface class (ground, water, cliff-capable, air), plus the equivalence classes EA combines (ground+cliff for climbers, ground+water for amphibious). `reachable(fromCell, toCell, surfaces)` is O(1) and gates every request: an unreachable goal is snapped to the closest reachable cell in the goal's neighbourhood (port `adjustDestination`, `snapClosestGoalPosition`). Recomputed lazily when obstacles change.

### 7.3 A* (`astar.ts`)

- 8 neighbours in EA's order (orthogonals first), diagonal only if one adjacent orthogonal was valid; costs, penalties and heuristic exactly as 3.3; open list as a binary heap keyed by (total cost, insertion sequence) so ties pop FIFO, matching EA's sorted list.
- Validity per neighbour: locomotor surfaces accept the cell type; unit diameter (`InfantryPathfindDiameter`, `VehiclePathfindDiameter` = 6 cells in stock [verified AIData], port `clearCellForDiameter` / `checkForMovement` with the radius); stationary allies add +42 (or block, when the unit cannot path through units); enemies fixed in cells block.
- First a straight-line check (`iterateCellsAlongLine`): if the line from start to goal is passable, the path is two nodes.
- Attack mode: heuristic is Euclidean minus half the attack distance; the search ends at the first cell within attack distance of the target with line of fire [line-of-fire check deferred to terrain-only].
- Cell budget per request and per tick (5,000), carried over in the queue; a request that exhausts its own cap (EA allocates a bounded pool [unverified size]) returns the best partial path toward the goal.
- Hierarchical pre-pass (zone blocks) deferred: maps up to 400 × 400 cells run plain A* within the budget [unverified on real maps; measure in the M3 integration step].

### 7.4 Smoothing (`optimize.ts`)

Port `Path::optimize` / `optimizeGroundPath`: from each anchor, try the farthest node and step back until the segment is passable for the unit's diameter (ground) or surfaces (others), accepting runs that are straight in a cell axis or diagonal. Output: optimized node chain used by locomotion; raw nodes kept for the debug overlay.

### 7.5 Following and local avoidance (`goalCells.ts`, locomotion in `move/`)

- **Position cells:** each ground unit marks the cells under it (`setPosUnit`); A* treats stationary allies as costed or blocking, moving allies as passable with a small cost.
- **Goal cells:** each unit with a destination claims the cells at its goal (`setGoalUnit`); a second unit asking for the same goal is shifted to the nearest free goal (port `adjustDestination`). This is what spreads a group at the destination.
- **Blocked handling:** when the next cell is held by a stationary ally, ask it to move out of the way (`moveAllies` → ally enters `moveOutOfTheWay`), otherwise wait; after the wait threshold re-path with that cell costed. Units never overlap by construction of cells; physics does not resolve collisions in M4.

### 7.6 Group movement (`groupDest.ts`, `ai/group.ts`)

Group move = one shared path computed for the group's centre, then each member gets a destination around the goal: vehicles and infantry separately, sorted by distance to the goal, assigned outward in rings of free goal cells (port the idea of `friend_moveVehicleToPos` / `friend_moveInfantryToPos`, not its code). Each member then paths individually (with the shared path as a hint only if it keeps it simple [optional]). Deferred: formations (keeping relative offsets), tighten, scatter, waypoint queues (shift-click).

### 7.7 Air

Aircraft paths are straight lines on the air layer (`getAircraftPath`); helicopters avoid nothing in M4. Cliffs do not matter; Z follows the locomotor's height behaviour over the terrain.

### 7.8 Deferred (stated, so the gate is honest)

Hierarchical pathfinding, bridges and layers, walls, rubble, tunnelling out of invalid cells beyond the basic fix-up, formations, waypoints, path patching after obstacle changes (M5 needs this when buildings appear), dozer passes through own structures, crushing, and AI-player cheating off the logical extent.

---

## 8. Map interface

```ts
// packages/sim/src/map/mapSource.ts (B)
interface MapSource {
  readonly id: string;
  readonly cellSize: 10;                       // world units between height samples
  readonly samples: { x: number; y: number };  // height-sample grid
  readonly extent: { lo: Vec2; hi: Vec2 };     // world bounds of the playable (logical) area
  readonly fullExtent: { lo: Vec2; hi: Vec2 }; // including border, for pathfinding
  height(i: number, j: number): number;        // world z at sample (i, j)
  cliff(i: number, j: number): boolean | null; // stored cell bit, or null to derive (3.3)
  readonly water: readonly { polygon: readonly Vec2[]; height: number }[];
  readonly placements: readonly { template: string /* ruleset id */; pos: Vec3; yaw: number; owner: string | null }[];
  readonly waypoints: readonly { name: string; pos: Vec3 }[];   // start positions are 'player1Start' …
}
```

- `map/terrain.ts`: ground height at any point by triangle interpolation over the sample grid (fixed diagonal in M4; M3's flip bits plug in through `MapSource` if exposed [unverified that the M3 pack keeps them]), terrain normal, under-water test.
- `map/synthetic.ts`: builders for tests: `flat(w, h, z)`, `heightField(w, h, fn)`, `ridge`, `cliffWall(x, gapFrom, gapTo)`, `pool(polygon, height)`. `gen.sim-map/0` JSON (`simMap.ts`) serializes the same recipes so scenarios embed maps as data (`{"kind":"cliffWall", …}` or a raw height array for small maps).
- `map/m3Adapter.ts`: stub that throws "M3 map pack not available"; after M3 merges, `fromMapPack(pack)` maps its heightmap (× 10/16), cliff bits, water areas, object placements (template names → `zh.` ids, via the importer if M3 keeps source names) and waypoints. Any Zero Hour name mapping happens in the importer, not here.

Alternatives considered: consuming M3's format directly (blocks M4 on M3 and couples the sim to a pack format still in flux), or a full terrain-logic port (bridges, layers; not needed for M4).

---

## 9. Ruleset v1 and the importer work (D)

### 9.1 Why

The sim may only read native fields. Today component data, the extra weapon and locomotor fields and the globals are either verbatim with ZH key names or absent (3.8). Reading `unmapped` in the sim would break principle 2.

### 9.2 What changes

1. **Component configs.** For each ported or partial component type, a mapper in `importer/src/rules/map/components/<type>.ts` turns the module block into a native config defined in `@threat-command/packs/src/simComponents.ts`, with engine names and the INI's units in field names (M2 decision D2): e.g. `ai.basic` → `{ autoAcquire: { whenIdle: true, ... }, moodCheckRateMs, turrets: [{ slot: 'main', turnRateDegPerSec: 180, pitchRateDegPerSec, naturalYawDeg, controlledSlots: ['primary'], recenterMs, ... }] }`; `physics` → `{ mass, forwardFriction, lateralFriction, zFriction, aerodynamicFriction, ... }`; `slowDeath.basic` → `{ deathTypes, veterancyLevels, probabilityModifier, destructionDelayMs, destructionDelayVarianceMs, sinkRate, sinkDelayMs, phases: { initial: {fx, ocl}, midpoint, final } }` (FX and OCL ids as references). Lines a mapper consumes leave `unmapped`; the ledger still accounts for every line.
2. **Weapon natives:** `scatter {radius, vsInfantry, targets[], targetScalar}`, `targetPitch {min, max}`, `projectileCollidesWith[]`, `shotsPerBarrel`, `autoReloadWhenIdleMs`, `acceptableAimDelta`, `damageDealtAtSelfPosition`, `radiusDamageAngle`, `leechRange`, `continuousFire*` [list finalized by D from the weapon parse table].
3. **Locomotor natives:** `allowAirborneMotiveForce`, `apply2DFrictionWhenAirborne`, `airborneTargetingHeight`, `worksWhenDead`, `circlingRadius`, `canMoveBackwards`, `turnPivotOffset`, `wanderWidthFactor`, `closeEnoughDist`, `downhillOnly`, and the presentation tilt factors as a `presentation` sub-object (rules data the client reads; decision D10).
4. **`gameData` kind** (twelfth file, one entry `zh.GameData`): gravity, thresholds, partition cell size, veterancy health bonuses, weapon bonus table, and the AIData globals M4 uses (guard, mood, repulsor, pathfind diameters, wall height). Side build lists and skill sets stay `unmapped` for M6.
5. **Schema `gen.rules/1`** with validators and regenerated JSON Schemas; `docs/formats/ruleset.md` gains a v1 section and a per-component config table.
6. **Converter** `threat-command migrate-rules --in <v0 pack> --out <v1 pack>`: re-runs the component mappers on v0 `unmapped` blocks (lossless by construction, since v0 kept verbatim blocks). Test: migrated v0 equals a fresh v1 import, byte for byte, on synthetic and real data. This satisfies "migrations, not breakage" at almost no cost.
7. **`MODULE_MAP` status** moves to `ported` / `partial` for the M4 set; the committed inventory regenerates.
8. **`threat-command import --only rules`** for fast real-data test setup (≈ 1 s).

### 9.3 Schema policy from here (decision D2)

Each milestone that ports components bumps the ruleset schema once (`/2` in M5, `/3` in M6), each with the same mechanical converter. Unported types keep `config: {}`. Overlays address `components[key=…].config.<field>`; an overlay written against `^1` keeps working while a field it touches does not move.

---

## 10. Conformance suite

### 10.1 Format `gen.scenario/0` (`docs/formats/scenario.md`, `simScenario.ts`)

```json
{
  "schema": "gen.scenario/0",
  "id": "zh.crusaders-vs-overlords",
  "description": "5 Crusaders vs 3 Overlords on flat ground, both sides attack-move",
  "ruleset": { "pack": "zh-rules", "schema": "^1" },
  "seed": 1,
  "map": { "synthetic": { "kind": "flat", "cells": [80, 60], "height": 0 } },
  "players": [
    { "id": "usa", "faction": "zh.FactionAmerica", "enemies": ["china"] },
    { "id": "china", "faction": "zh.FactionChina", "enemies": ["usa"] }
  ],
  "objects": [
    { "ref": "c1", "template": "zh.AmericaTankCrusader", "owner": "usa", "pos": [150, 240], "yawDeg": 0 }
  ],
  "commands": [ { "tick": 1, "player": "usa", "type": "attackMove", "objects": ["c1", "c2", "c3", "c4", "c5"], "to": [650, 300] } ],
  "run": { "maxTicks": 2700, "until": { "anyPlayerHasNoUnits": true } },
  "expect": [
    { "check": "winner", "is": "china" },
    { "check": "count", "owner": "china", "alive": true, "min": 2, "max": 3 },
    { "check": "endTick", "min": 300, "max": 1200 }
  ],
  "hashes": { "every": 30, "values": ["9f3a…"] }
}
```

- `ruleset.pack` is `zh-rules` (real data, local only) or `fixture:<name>` (synthetic rulesets built in `tests/fixtures`, CI).
- Expectation checks (closed set, extendable): `winner`, `count`, `alive`, `health {ref, min, max}`, `position {ref, near, within, byTick}`, `endTick`, `event {type, count…}`, `pathVia {ref, cells}`, `minSeparation {owner, distance, fromTick}`, `noIdleStuck`. Each has a tolerance; none may be derived from a sim run (rule: expectations come from the independent calculation recorded in the scenario's `description` or a sibling note).
- `hashes` optional; `npm run scenario -- <file> --record` writes them. A hash mismatch is a determinism regression or an intended behaviour change; re-recording requires a commit message line saying which.
- A recorded game (the client's command log plus seed and setup) is a scenario without `expect`.

### 10.2 Runner

`npm run scenario -- <file|dir> [--packs <dir>] [--record] [--trace <ref>] [--json]`: loads packs (default `packs/`, or `$GEN_PACKS`), compiles content, runs, prints per-expectation pass/fail with measured values, the end tick, the content hash and the final state hash; exit 0 when every expectation holds, 1 otherwise, 2 for usage or I/O. Real-data scenarios are skipped with a message when the pack is missing; `GEN_REAL_REQUIRED=1` turns the skip into a failure (M2 pattern).

### 10.3 First scenarios

| File | Setup | Expectations (independent basis) |
|---|---|---|
| `zh/crusaders-vs-overlords.json` | 5 Crusaders vs 3 Overlords, 500 apart, flat, both attack-move | China wins; 2–3 Overlords alive; ends within 300–1,200 ticks. Basis: an Overlord kills a Crusader in 6 hits at ticks 0, 9, 69, 78, 138, 147; a Crusader needs 19 hits at 60-tick spacing to kill an Overlord, so 5 Crusaders deal at most 5 × ⌈t/60⌉ hits in t ticks while 3 Overlords remove a Crusader every ≈ 49 ticks [estimate; C's TTK oracle replaces these bounds with computed ones before the gate] |
| `zh/comanche-crossing.json` | Comanche on a 2,400-unit diagonal over a 120-high ridge | arrives within 20 units of the goal by tick ≈ 690 ± 10% (2,400/4 per tick + acceleration ramp of v/2a ≈ 30 ticks + take-off) [estimate]; altitude above terrain 100 ± 15 after take-off, including over the ridge |
| `zh/chokepoint.json` | 8 Crusaders west of a cliff wall with a 6-cell gap, move to a point 600 east | all within 60 of their spread goals by T = (path length / speed) × 1.6 + 300 ticks; every path passes through the gap cells; min centre separation ≥ 15 after tick 30; no unit idle away from its goal |
| `synthetic/attack-move.json` | fixture tanks attack-move past a lone enemy | the enemy dies; the group resumes and arrives |
| `synthetic/guard.json` | fixture tank guards a point; enemy enters inner range, then flees past outer range | engages, chases no further than outer range, returns within 20 of the point |
| `synthetic/*` copies of the three zh scenarios on `fixture:mini` | literal fixture values | the same shape of expectations with hand-computed numbers (CI) |
| `synthetic/determinism.json` | 40 units, mixed orders, 1,800 ticks | per-tick hashes recorded; run twice in Node and once in the browser: identical |

### 10.4 Layer-1 time-to-kill tables (C, `importer/tests/realdata/ttk.real.test.ts`)

- An independent oracle (`oracle/ttkOracle.ts`) reads the raw INI through M2's `iniOracle` (no importer `rules/` code, no sim code): HP, armour coefficient, damage, delay, clip, reload, projectile speed.
- For each attacker–victim pair of USA+China direct-fire vehicles and aircraft whose weapons M4 runs (Crusader, Paladin main gun, Humvee gun, Overlord, Battlemaster, Gattling tank, Dragon? only if its weapon is instant, Comanche guns; the coder lists the final set from the data), it computes **shots to kill exactly** (⌈HP / (damage × coefficient)⌉, primary radius only) and **ticks to kill** from the fire schedule.
- The test runs a stationary duel in `@threat-command/sim` (in range, facing, regular veterancy) and asserts shots fired = oracle exactly and ticks within ± (projectile flight ticks + 2). Infantry victims (scatter) are reported, not asserted, in M4.
- Asserts the pair count (≥ 30) so an empty table cannot pass.

---

## 11. `apps/game` (`@threat-command/game`)

### 11.1 Structure (D)

```
apps/game/
  package.json (deps: @babylonjs/core, @babylonjs/loaders, @threat-command/packs, @threat-command/sim, @threat-command/importer, @threat-command/viewer [deep imports]), vite.config.ts (port 7110), index.html
  src/main.ts
  src/sim/simWorker.ts        fixed-step loop: accumulator on performance.now(), max 5 catch-up steps, pause, speed ×0.5–×4, single-step
  src/sim/protocol.ts         init {rules, map, scenario?, seed}, command, control; out: snapshot (transfer), events, debug, hash
  src/sim/client.ts           main-thread side; keeps the two latest snapshots
  src/data/                   dev endpoint and folder picker, through the viewer's directory and backend modules (deep import)
  src/data/rulesLoader.ts     import worker: build gen.rules/1 in-browser (≈ 1 s) or read a packs dir; content hash
  src/render/scene.ts         Babylon scene, light, sky colour, ground from MapSource (simple mesh; M3 terrain later)
  src/render/units.ts         per-object view: parts from visual states, state choice, interpolation, turret nodes, muzzle flash on weaponFired
  src/render/stateChoice.ts   port of the sparse best match (3.7), pure, tested
  src/render/projectiles.ts   projectile objects render like units (they have visual states); placeholder if none
  src/input/camera.ts         RTS camera: edge and WASD pan, wheel zoom with pitch curve, middle-drag rotate, bounds
  src/input/selection.ts      click, shift-add, box select (screen-space projection), double-click same type on screen
  src/input/orders.ts         right-click ground → move, on enemy → attackObject, A + click → attackMove, G → guard, S → stop, Ctrl+right → attackPosition
  src/ui/hud.ts               selection panel (count, health), speed, pause, scenario picker, diagnostics drawer
  src/debug/overlays.ts       paths, goals, ranges (min/max per slot), pathfinding grid, partition cells, object ids
  src/debug/scenarioMode.ts   ?scenario=<id>: runs a scenario file at max speed in the worker, shows expectations and the hash
  tests/                      protocol, stateChoice, selection maths, interpolation, orders mapping (no WebGL)
scripts/game-service.sh
```

### 11.2 Rendering rules

- Reuse from the viewer, read only: `resolveHidden`, `playbackFor`, `genMaterialFlags`, `retarget`, the container cache and team-colour tint (M1 D5; M3's palette remap later). The game writes its own multi-instance unit view on `AssetContainer.instantiateModelsToScene`; thin instancing is M6.
- **State choice:** from the snapshot's condition bits, per part, with `ignoreConditions`; transitions via `transitionKey` when the chosen state changes [port the M1 transition semantics as the viewer does].
- **Interpolation:** render time = last tick time + α; positions lerp, yaw and turret angles slerp the short way; objects created this tick appear at their position; destroyed objects vanish at the snapshot that lacks them (death animations play on `dying` before that).
- **Muzzle flash:** on `weaponFired`, show the slot's muzzle sub-objects for a few frames (the visual-states spec notes the original hides them at rest).
- Missing skin → magenta placeholder (pack rule), never a crash.

### 11.3 Data loading

Same two paths as the viewer: `?dev-data=1` uses the dev data plugin (D7) imported from `@threat-command/viewer/src/dev/devDataPlugin`; otherwise the folder picker. The import worker builds the ruleset and converts each unit type on first sight. A packs-directory mode (`?packs=<url>`) reads a CLI import served statically.

### 11.4 Service, ports and infrastructure

| Item | Value |
|---|---|
| Dev server | Vite on `127.0.0.1:7110` (block 7100–7149), `strictPort` |
| Tailnet front door | `tailscale serve --bg --https=7111 http://127.0.0.1:7110` → `https://<host>:7111/?dev-data=1` |
| Agent QA ports | 7102–7109 (viewer), 7120–7139 (game); update the registry note, which says "7102+" today |
| launchd | `com.dev.threat-command-game` → `scripts/game-service.sh` (copy of the viewer script with port 7110 and `GEN_VIEWER_PUBLIC_HOST`-style public host), `KeepAlive`, log `~/Library/Logs/threat-command-game.log`, restart with `launchctl kill TERM` as the viewer |
| Registry | add services 7110 and 7111 to `infra/port-registry.json` `threat_command.services` |
| Secrets | none (no Infisical entries) |
| Auth | none: personal tool on the tailnet with no user data, the same standing decision as the viewer (record it for the game) |
| LLM | none in M4 |
| Prod | none (crichton only, like the viewer) |
| Deploy script | add `scripts/deploy-dev.sh` that installs or refreshes both plists and the two `tailscale serve` entries, sourcing `shared-infra/lib/deploy-common.sh`, so services are not hand-restarted (deploy discipline) |

---

## 12. Cross-cutting concerns

- **Security and privacy:** no network listeners beyond loopback plus the tailnet front door; the dev data plugin stays dev-only and read-only (D7); no EA data in the repo, scenarios carry ids and numbers only.
- **Observability:** diagnostics for unported components, missing skins, rejected commands; the scenario runner's `--trace <ref>` prints per-tick state of one object (position, state, target, weapon status); the client's diagnostics drawer and overlays; a `stats` debug message (tick ms, path cells used, objects).
- **Resilience:** a component throwing inside `update` in the browser is caught by the worker host, reported with tick and object, and the sim pauses (state stays inspectable); in tests it fails the run.
- **Performance:** typed arrays for the path grid and snapshot; partition buckets as sorted arrays; a stress scenario (`synthetic/stress-200.json`) with `--profile` prints mean and p95 tick time.
- **Longevity:** specs and JSON vectors per component; scenario files are the conformance suite for any future port; no new dependencies.

---

## 13. Acceptance criteria (the gate)

1. `npm run scenario -- packages/sim/scenarios/synthetic` passes every synthetic scenario in CI, and `GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh --packs <import>` passes the three Zero Hour scenarios on solar.io's install.
2. The same scenario files run in Chrome through `?scenario=` produce the per-tick hashes recorded headless (all three zh scenarios and `synthetic/determinism.json`).
3. The purity test passes with every forbidden global throwing, and fails when one `Math.sin` is reintroduced (mutation evidence).
4. Layer-1 TTK: shots to kill equal the oracle for every asserted pair (≥ 30 pairs), ticks within tolerance.
5. In the browser on the sandbox map, solar.io can box-select, move through the chokepoint, attack and attack-move, and units show moving, firing, damaged and dying states (Agent Brave walkthrough with screenshots and console free of errors; solar.io's feel check is a separate item in TASKS).
6. `threat-command import --profile stock` writes `gen.rules/1` with 0 unaccounted lines, every M4 component type has a native config, and `threat-command migrate-rules` on a v0 import equals a fresh v1 import byte for byte.
7. Every M4 component has `docs/components/<name>.md` with vectors that a test reads.

---

## 14. Test strategy

Rules for every package (as M1 and M2): synthetic fixtures built in code; each acceptance criterion has a named test that the coder has shown to fail by breaking the mechanism, with the evidence in the merge note; assert counts and non-emptiness; never phrase an expectation in terms of the constant it pins; run counts checked with `scripts/assert-test-count.mjs`. Component unit tests read their vectors from `tests/vectors/<component>.json`.

### 14.1 Mutations that must make named tests fail (report each)

| # | Mutation | Must fail |
|---|---|---|
| 1 | `Math.sin` used in `turret.ts` | purity test |
| 2 | Iterate updates in insertion order instead of by id after a create/destroy churn | determinism scenario hashes; scheduler order test |
| 3 | RNG state omitted from the hash | hash test that changes only RNG state |
| 4 | Open list ties pop LIFO | A* vector with two equal-cost routes |
| 5 | Drop the pinched ring | classification vector; chokepoint path-cost test |
| 6 | Diagonal moves allowed with both orthogonals blocked | corner-cutting vector |
| 7 | Attack range from centre distance instead of bounding circles | weapon range vector; TTK engagement tick |
| 8 | Clip reload not applied after the last shot of a clip | weapon schedule vector (0, 9, 69, 78, 138, 147); TTK Overlord rows |
| 9 | ROF bonus multiplies instead of divides | bonus vector; veteran TTK row |
| 10 | Armour applied to `unresistable` | armour vector |
| 11 | Secondary damage applied to the primary victim | radius damage vector; TTK Overlord vs Crusader |
| 12 | Goal cells not claimed | chokepoint min-separation and spread checks |
| 13 | Locomotor speed not scaled by heading error | treads vector; chokepoint arrival bound |
| 14 | Heli ignores `surfaceRelativeHeight` (absolute instead) | Comanche altitude over the ridge |
| 15 | Guard chases past the outer range | guard scenario |
| 16 | Component mapper leaves `TurretTurnRate` in `unmapped` and the sim falls back to a default | importer mapper test; Crusader turret vector on real data |
| 17 | Sparse best match ignores the extraneous-bit tie-break | stateChoice test (`frontCrushed` vs `frontCrushed + backCrushed`) |
| 18 | Snapshot drops the conditions block | protocol round-trip test; browser QA shows no firing state |

Equivalent mutants to state, not count: FIFO vs LIFO ties where no fixture has equal costs (the vector must contain one); damage-state thresholds when no fixture crosses 35% (vectors must).

---

## 15. Work packages

Four coders after phase 0. File ownership is disjoint (section 4.2). **Merge early:** each package merges a first vertical slice within its first day or two (B: straight-line mover; C: instant-hit weapon and active body; A: idle and move states), so others test against real implementations rather than stand-ins.

### Phase 0 — contracts and walking skeleton (orchestrator or coder A, about 1 day)

Files: `packages/sim/{package.json,tsconfig.json}`, `src/contracts.ts` (sections 5.1–5.4, 5.9, 8 exactly, plus the cross-package interfaces below), `src/index.ts`, stubs for every file in 4.2; a minimal real kernel (`core/world.ts` create/destroy/step with the scheduler order, `core/commands.ts` queue, `math/rng.ts`, `map/synthetic.ts` `flat`), `packages/packs/src/{simConditions,simComponents,simScenario,simMap,sim}.ts` types plus validator stubs and the `./sim` subpath export, `apps/game` skeleton (Vite on 7110, blank scene), root scripts (`scenario`, `dev:game`), `tsconfig.json` references and the vitest include, `docs/components/TEMPLATE.md`, this plan as `docs/plans/milestone-4.md`, ADRs for section 18.

Cross-package interfaces fixed in phase 0:
- `Locomotion` (B → A): `setGoal({pos, mode: 'path' | 'direct', arriveWithin, desiredSpeed?, attackTarget?})`, `clearGoal()`, `state(): 'idle' | 'waitingForPath' | 'moving' | 'arrived' | 'blocked' | 'unreachable'`, `faceTowards(yaw)`, `path(): readonly Vec3[]`.
- `Pathfinder` (B → A, C): `request(obj, goal, opts) → handle`, `reachable(a, b, surfaces)`, `claimGoal`, `releaseGoal`, `debugGrid()`.
- `Combat` (C → A): `weapons.chooseFor(target) → slot | null`, `weapons.inRange(slot, target)`, `weapons.ready(slot)`, `weapons.fire(slot, target)`, `weapons.maxRange()`, `turrets.aim(target) → aligned`, `targeting.find(obj, range, filter)`, `world.damage(victim, info)`.
- `MapSource` (B → all), `HashWriter`, `UpdateContext`.

Done condition:
```bash
npm run typecheck && npx vitest run packages/sim packages/packs && node -e "import('@threat-command/packs/sim').then(m=>process.exit(typeof m.validateScenario==='function'?0:1))" \
 && npx vite build apps/game --logLevel error
```

### WP-A — Kernel, content, AI and conformance

**Goal:** the deterministic world, content compiler, partition, snapshot and hash, the unit AI, and the scenario runner with the first scenarios.
**Provides:** `createSim`, `compileContent`, partition queries, `encodeSnapshot`, `hash`, AI components (`ai.basic`, `ai.transport`, `ai.jet` heli mode), group commands, `npm run scenario`, `docs/formats/scenario.md`, specs: tick, rng, dmath, state-hash, partition, content-units, ai-states, heli.
**Consumes:** P0; B's `Locomotion`/`Pathfinder` and C's `Combat` (first slices early, full by phase 2).

Acceptance criteria:
1. Scheduler order, command application and destroy-list tests pass and fail under mutation 2; hash tests fail under mutation 3; purity test passes and fails under mutation 1.
2. dmath vectors: max error vs `Math` ≤ 1e-12 over 10⁵ sampled inputs per function, exact pinned outputs for 50 vectors; RNG vectors pinned (first 20 outputs for seeds 0, 1, 2³¹).
3. Content compiler: every conversion in 5.10 has a literal-value test (e.g. 2,000 ms → 60 ticks, 2.1 s build → 62 frames, 30/s → 1 per tick, 180°/s → π/30 per tick).
4. AI: each state in 6.3 has a scenario or unit test on real B and C code that fails when the state's rule is removed (mutation 15 for guard).
5. Runner: exit codes 0/1/2 tested; `--record` writes hashes; two runs identical; criterion 1 and 2 of section 13 at integration.

Done condition:
```bash
npm run typecheck && npx vitest run packages/sim/tests/{core,math,spatial,content,snapshot,scenario,ai} --reporter=json --outputFile=.scratch/a.json && node scripts/assert-test-count.mjs .scratch/a.json 70 \
 && npm run scenario -- packages/sim/scenarios/synthetic
# integration:
GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh --packs "$GEN_PACKS"
```

### WP-B — Map, movement and pathfinding

**Goal:** `MapSource` and synthetic maps, physics, locomotors, locomotion bridge, the pathfinder, local avoidance and group destinations.
**Provides:** `map/*`, `move/*`, `path/*`, `gen.sim-map/0` and `docs/formats/sim-map.md`, specs: map-source, physics, locomotor, pathfinder, group-move; the M3 adapter after M3 merges.
**Consumes:** P0 kernel; partition from A (P0 stub until A lands).

Acceptance criteria:
1. Classification vectors (cliff by slope 9.8, stored bits override, water by corner, cliff grow, pinched ring) pass and fail under mutation 5.
2. A* vectors from hand-drawn grids give exact node lists and costs (including a two-equal-route FIFO case, corner cutting, pinched, obstacle, ally cost); fail under mutations 4 and 6; the 5,000-cell budget carries a long request across ticks (asserted tick count).
3. Smoothing vectors: L-shaped and diagonal corridors reduce to the expected anchors.
4. Treads, wheels, hover vectors: speed after N ticks from rest, heading-error slowdown (mutation 13), braking distance, surface-relative height over a step.
5. Chokepoint synthetic scenario: spread, min separation and arrival bounds pass and fail under mutation 12.

Done condition:
```bash
npm run typecheck && npx vitest run packages/sim/tests/{map,move,path} --reporter=json --outputFile=.scratch/b.json && node scripts/assert-test-count.mjs .scratch/b.json 60 \
 && npm run scenario -- packages/sim/scenarios/synthetic/chokepoint.json packages/sim/scenarios/synthetic/heli-ridge.json
```

### WP-C — Combat

**Goal:** bodies, armour and damage, weapons and weapon sets, targeting, turrets, projectiles, death family, lifetime, deletion, height-die, experience; the TTK layer-1 test.
**Provides:** `combat/*`, `Combat` interface, specs: body, armor-and-damage, weapon, weapon-set, targeting, turret, projectile-dumb, missile, death, lifetime, deletion, height-die, experience; `importer/tests/realdata/ttk.real.test.ts` with its oracle.
**Consumes:** P0 kernel, A's partition (radius damage, targeting), B's locomotion for missiles (P0 interface; missiles land last).

Acceptance criteria:
1. Weapon schedule, bonus, range, scatter-distribution (mean radius within 2% over 10⁴ samples), instant vs delayed vs projectile vectors pass and fail under mutations 7–9.
2. Armour and radius damage vectors fail under mutations 10–11; damage-state transitions at 70% and 35% asserted.
3. Death: slow-death weighted choice frequencies within 2% of weights over 10⁴ deaths; destruction delay within [delay − variance, delay + variance]; filters by death type.
4. Experience: Crusader-like fixture reaches veteran after the right kills; health and weapon bonuses applied.
5. TTK: section 10.4 on solar.io's install, ≥ 30 asserted pairs.

Done condition:
```bash
npm run typecheck && npx vitest run packages/sim/tests/combat --reporter=json --outputFile=.scratch/c.json && node scripts/assert-test-count.mjs .scratch/c.json 70 \
 && GEN_ZH_DATA="$ZH" GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/ttk.real.test.ts
```

### WP-D — Importer v1, then the browser client

**Goal (part 1, first):** `gen.rules/1` (section 9): component config mappers for every M4 type, new weapon and locomotor natives, `gameData`, validators and schemas, `migrate-rules`, `--only rules`, `MODULE_MAP` statuses, `ruleset.md` v1.
**Goal (part 2):** `apps/game` (section 11), `scripts/game-service.sh`, `scripts/deploy-dev.sh`, launchd plist install, tailnet front door, registry entries.
**Consumes:** P0 types; A's sim and snapshot for part 2 (P0 skeleton until then).

Acceptance criteria:
1. Every M4 component type has a mapper test with a literal expected config from a hand-written block, and every consumed key leaves `unmapped` (mutation 16); real import: 0 unaccounted, `refsUnresolved` 0, configs validate for all 2,114 objects.
2. `migrate-rules` equality (section 13, criterion 6) on synthetic and real data.
3. Client unit tests: protocol round trip including conditions (mutation 18), state choice (mutation 17), box-selection projection, order mapping; count asserted.
4. Browser QA through Agent Brave on port 7120+: load real data, run each zh scenario in `?scenario=` mode with matching hashes, box-select and order units in the sandbox; screenshots and console log as evidence; tabs closed.
5. Service: `curl -sk https://<host>:7111/` returns 200 after `scripts/deploy-dev.sh`; launchd job listed.

Done condition:
```bash
npm run typecheck && npx vitest run packages/importer/tests/rules packages/packs/tests apps/game/tests --reporter=json --outputFile=.scratch/d.json && node scripts/assert-test-count.mjs .scratch/d.json 50 \
 && GEN_ZH_DATA="$ZH" GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/rules.real.test.ts \
 && npx vite build apps/game && curl -sfk -o /dev/null https://<host>:7111/
```

### Phase 2 — integration (orchestrator with A, about 2 days)

Wire the real ruleset into the runner and client; replace the estimated scenario bounds with oracle-computed ones (C's oracle); record hashes headless and confirm them in the browser; run the stress scenario; fill the calibration table (actual vs estimated effort per component) and rescale section 16; update `TASKS.md`, `PROJECT_STATUS.md`, `LAST_CHAT.md` after merging. When M3 has merged: B writes `m3Adapter.ts` and the chokepoint and Comanche scenarios get a stock-map variant.

### Order and parallelism

```
P0 ──┬─> WP-A kernel → AI → runner ───────────────┐
     ├─> WP-B map → physics/locomotor → pathfinder ┼─> phase 2: real gate, browser hashes, calibration ─> (M3 adapter when M3 merges)
     ├─> WP-C body/weapons → projectiles → TTK ────┤
     └─> WP-D importer v1 ──> apps/game ───────────┘
```

Sizes: P0 1; A ≈ 15; B ≈ 16; C ≈ 13; D ≈ 14 (importer 4–5, client 9); integration 2 → ≈ 61 agent-days [estimate; M2's ratio suggests far less wall clock, section 3.10]. Merge D part 1 first (real configs), then B and C, then A. Rollback: each package reverts as one merge; the v1 ruleset is new output and v0 packs convert with `migrate-rules`.

---

## 16. Road to Milestones 5 and 6

Sizes are M2 agent-days (S 0.5, M 1, L 2, XL 5) for module types, my estimates [unverified] for systems with no module, all to be rescaled by the M4 calibration.

### 16.1 Milestone 5 — Economy and base building (≈ 65–70)

The rows below sum to ≈ 68, of which ≈ 49 are module types from the M2 table and ≈ 19 are systems and UI with no module.

| Order | Item | Size | Relies on (M4 choice) |
|---|---|---|---|
| 1 | Player economy: money, energy, owned upgrades and sciences, rank points (CrateData, Rank import) | 4 [est] | player state placeholder (5.8); `gameData` kind (9.2) |
| 2 | Command dispatch: `build`, `train`, `upgrade`, `sell`, `setRally`, `cancel`; command sets and commands runtime | 2 [est] | open command union (5.4); command log = scenario |
| 3 | OCL runtime (`objectCreationLists` native mapping) + `death.spawn`, `upgrade.spawn` | 3 [est] + 1 + 0.5 | `oclRequested` events (5.7) become real spawns |
| 4 | `production` XL 5, `productionExit.default` M, `.queue` M, `.supplyCenter` M | 8 | lifecycle create; pathfinder goal cells for rally |
| 5 | Construction: placement legality, footprints, `underConstruction`, build progress, sell, repair; `body.structure` construction states | 3 [est] | pathfinder obstacles from footprints (7.1), zone recompute (7.2) |
| 6 | `ai.dozer` XL 5 (build, repair, clear mines later) | 5 | AI state machine (6.3), path to building edge |
| 7 | Supply: `ai.supplyTruck` L 2 (China), `ai.chinook` XL 5 (USA), `dock.supplyCenter` M, `dock.supplyWarehouse` M, `onCreate.supplyCenter` S, `onCreate.supplyWarehouse` S, AI dock state | 10 | 3.9: warehouse types missing from the M2 count; dock approach paths |
| 8 | Power: `powerPlant` M, `upgrade.powerPlant` M, underpowered effects; `radar` M, `upgrade.radar` M | 4 | player energy (1) |
| 9 | Upgrades family (USA+China 15 types: armorSet, weaponSet, commandSet, maxHealth, locomotorSet, experienceScalar, weaponBonus, …) | 9 | weapon/armour set condition flags and player upgrade set (5.8, 6.2) |
| 10 | Containers: `container.transport` L, `container.overlord` L, `container.helix` L; `ai.transport` evacuate | 7 | `ai.transport` registered as basic in M4 |
| 11 | Crates: `death.dropCrate` M, `crate.money` S, `crate.veterancy` M | 2.5 | experience (6.2) |
| 12 | `autoHeal` M, `baseRegenerate` M, `dock.repair` M | 3 | built-in veterancy upgrade ids (6.2) |
| 13 | Control bar UI: command buttons from command sets, cameos, queue, money and power, placement ghost, rally flag, extract shared `@threat-command/client` from viewer and game | 6 [est] | deep-import decision D8 |

Gate: dozers build, supply trucks and Chinooks harvest, factories produce, power works, all as scenarios plus a browser walkthrough.

### 16.2 Milestone 6 — Skirmish vs AI (≈ 165–200 full roster; ≈ 105–130 core roster)

Arithmetic: the M2 table gives ≈ 197 agent-days for USA+China rules modules. M4 takes ≈ 32 of them (bodies 8.5, physics 5, death and slow death 3.5, lifetime, deletion, height-die 2, dumb projectile 2, `ai.basic` 5, `ai.missile` 5, `ai.transport` 1) and M5 ≈ 49, leaving ≈ 115 (stealth, garrison, jets, special powers and the long tail). Add ≈ 10 for map-object types (3.9), ≈ 12 for systems and 25–60 for the AI player (D1). The whole USA vs China path M4 + M5 + M6 is then ≈ 300–330 agent-days, above M2's ≈ 240 because the client, map objects and the AI player were outside that count.

| Order | Item | Size | Relies on |
|---|---|---|---|
| 1 | M3 map integration: stock map start positions, placed objects, supply piles, tech buildings, civilian structures (`structureCollapse` L, `structureTopple` L, `techBuilding` M, garrisonable `container.garrison` XL) | ≈ 12 | `MapSource.placements` (8); 3.9 |
| 2 | Win and lose conditions (port `VictoryConditions.cpp`, 370 LOC) | 1 | player kill/loss counters (5.8) |
| 3 | Shroud and fog: vision ranges, shroud clearing, per-player visibility in snapshots; `stealth` XL, `stealthDetector` L | ≈ 11 | partition `visibleTo` reservation (5.6) |
| 4 | Minimap and radar view | 2 [est] | snapshot, radar (M5) |
| 5 | Skirmish setup UI: map, sides, colours, start money, AI difficulty | 2 [est] | scenario format as the session description |
| 6 | Remaining USA+China module types: jets with runways (`ai.jet` full, `parkingPlace` XL), `ai.deliverPayload` XL, special powers (`power.*`, `specialAbility` XL, sciences purchase), `countermeasures` L, `flammable`, `poisoned`, `squish` + collide, `slowDeath.jet/helicopter`, hordes, propaganda, mines, `ai.deployStyle`, hackers, … | ≈ 115 (≈ 55–65 for a core roster, D7) | component registry; schema bump policy D2 |
| 7 | Skirmish AI player | 25–60, see D1 | AI runs inside the sim and emits ordinary commands into the same queue (5.4), so AI games replay and hash like any other |
| 8 | Instancing and performance for full armies | 3 [est] | snapshot struct of arrays |

Gate: USA vs China on a stock map, playable to a win against the AI.

### 16.3 Decisions in M4 that M5 and M6 lean on

Open command union and command-log-as-scenario; player state with upgrades and energy; obstacle classification and lazy zone recompute; component registry with per-milestone schema bump and converter; `oclRequested` events; built-in veterancy upgrade grants; partition visibility hook; AI player as a command producer inside the sim; full snapshots with per-player visibility added in M6.

---

## 17. Risks and trade-offs

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| Pathing feel through chokepoints (the risk solar.io named) | High / high | Port EA's costs, pinched ring, goal cells and move-out-of-the-way; chokepoint scenario with separation and arrival bounds; solar.io's feel check on the stock map after M3 |
| AI states and pathfinder interact in ways unit tests miss | High / medium | Merge-early slices; every AI criterion proven in a scenario on real B and C code |
| dmath accuracy or speed | Low / medium | Range reduction plus minimax polynomials; accuracy test vs `Math`; per-tick budget measured |
| Hashes churn whenever behaviour changes legitimately | High / low | Hashes are optional golden data; outcome expectations are the real tests; re-record with a stated reason |
| Component configs are large to map (many fields per module) | Medium / medium | Map only what M4 runs; the rest stays `unmapped` until its component is ported; ledger guarantees nothing is lost |
| Plain A* too slow on 400 × 400-cell maps | Medium / medium | 5,000-cell budget per tick as EA; hierarchical pre-pass is the planned follow-up; measured in the M3 integration |
| Viewer deep imports break when M3 edits viewer modules | Medium / low | Imports limited to pure helpers; extraction into `@threat-command/client` at M5 start (D8) |
| Fidelity of feel (turn rates, accelerations, timing) | Medium / high | Port locomotor and physics functions rather than a simplified mover; side-by-side with the WebAssembly port (fidelity layer 3) once units move |
| Estimate error | High / medium | Calibration table after M4; rescale M5 and M6 |

**Alternatives considered:**
- *Plain ECS with system-wide passes* vs *objects with ordered components* (chosen): components mirror Zero Hour modules one to one (architecture rule), and module order matters for die and damage hooks.
- *Port EA's RNG* vs *xoshiro128\*\** (chosen, D3): no bit-for-bit goal; a published generator is easier to re-implement in 2046.
- *Snapshot diffs* vs *full snapshots* (chosen, D6): 1 MB/s is trivial; diffs add a failure mode.
- *Sim reads verbatim `unmapped`* vs *ruleset v1 natives* (chosen): the first breaks principle 2.
- *Our own pathfinder* (flow fields, navmesh) vs *SAGE port* (chosen): the architecture requires porting SAGE for chokepoint feel.

---

## 18. Decisions (recommendations; the orchestrator decides unless marked solar.io)

| # | Question | Recommendation |
|---|---|---|
| D1 (**solar.io**) | Skirmish AI in M6: port EA's `AIPlayer`/`AISkirmishPlayer` plus enough of the script engine to run `Data/Scripts/SkirmishScripts.scb` (≈ 5k + ≈ 20k LOC, 45–60 days [est]), or a native AI driven by `AIData` build lists with our own production and attack-wave logic (20–25 days [est]) | **Native AI first**, EA-script AI later if the feel is wrong. The gate is "playable to a win"; AI pressure can be tuned |
| D7 (**solar.io**) | M6 gate scope: the full USA vs China roster (≈ 300–330 agent-days for M4–M6), or a core roster first (tanks, infantry, basic aircraft, no general powers), full roster after | **Core roster gate, then the full roster** as M6b, so a playable skirmish arrives at roughly half the cost |
| D2 | Ruleset `gen.rules/1` now, one schema bump per milestone that ports components, each with a converter re-run from `unmapped` | **Accept** |
| D3 | RNG: xoshiro128** with SplitMix32 seeding, separate logic and client streams | **Accept** |
| D4 | Update order (phase, object id, module index) instead of EA's heap order | **Accept** |
| D5 | FNV-1a 32 state hash over canonical little-endian bytes | **Accept** |
| D6 | Full snapshots each tick as transferables | **Accept** |
| D8 | The game deep-imports viewer render and data helpers read-only; extract a shared `@threat-command/client` package at M5 phase 0, after M3 merges | **Accept** (no viewer edits during M3) |
| D9 | Gate on synthetic maps; stock-map scenario variants follow the M3 merge | **Accept** |
| D10 | Locomotor tilt factors become rules-side `presentation` fields the client reads | **Accept** (rules data, used by presentation only) |
| D11 | Ports 7110 (game) and 7111 (tailnet), QA 7120–7139; registry note updated | **Accept** |
| D12 | No auth, no secrets for the game, as for the viewer | **Accept**; record in the decision log |
| D13 | `units.json` (M2 Q11): keep for the viewer; the game reads `rules/objects.json` and `bindings.json` | **Accept**; retire after the M5 client extraction |
| D14 | Hierarchical pathfinding deferred until measured on stock maps | **Accept** |

**Open questions for coders (do not block):** exact `calcDamageState` comparisons; auto-acquire scan range; `AIInternalMoveToState` re-path threshold; A* per-request cell pool size; whether M3's pack keeps triangle flip bits and source template names.

---

## 19. Architecture verdict

**Safe to start with caveats.** The engine-facing facts (logic loop, RNG, terrain cells, A* costs, weapon timing, range and damage geometry, veterancy and the GameData values) are verified against EA source and the stock install, contracts are specified, and the four packages own disjoint files. Caveats to settle in flight: D1 and D7 need solar.io before M6 is planned in detail (not before M4 starts); the scenario bounds marked as estimates must be replaced by oracle-computed ones before the gate; and the stock-map variant waits for M3.
