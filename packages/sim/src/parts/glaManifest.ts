// Owner: orchestrator (GLA milestone phase 0). The module types the four GLA sides use that the engine does not run yet (docs/plans/milestone-gla.md section 4), with the work package
// that ports each, the file it goes in and the spec page it writes. One row per engine type of `SIM_COMPONENT_TYPES_V5` (the `container.transport` row is the eight-key extension of an
// existing component in `contain/open.ts`; `body.undead` is a `body.*` type). `tests/parts/glaManifest.test.ts` keeps this table, the stub files and the gen.rules/5 descriptors in step, so a
// work package cannot add a type without a row, and a row cannot point at a file that is not there. Phase 0 registers nothing for any row: a type with no factory is reported once as
// `unportedComponent` (M6b pattern), and the fragments `gla{A,B,C}.ts` register what a stub file exports for gen.rules/5 content only (`isV5Content`).

export interface GlaRow {
  /** The engine component type. */
  readonly type: string;
  /** The work package that ports it. */
  readonly owner: 'A' | 'B' | 'C';
  /** The file under `packages/sim/src` (a stub from phase 0, or an existing file the owner extends). */
  readonly file: string;
  /** The component spec page the owner writes (`docs/components/*.md`, with vectors a test reads). */
  readonly spec: string;
}

export const GLA_MANIFEST: readonly GlaRow[] = [
  { type: 'ai.worker', owner: 'A', file: 'ai/worker/index.ts', spec: 'docs/components/ai-worker.md' },
  { type: 'death.rebuildHole', owner: 'A', file: 'rebuild/index.ts', spec: 'docs/components/rebuild-hole.md' },
  { type: 'rebuildHole', owner: 'A', file: 'rebuild/index.ts', spec: 'docs/components/rebuild-hole.md' },
  { type: 'upgrade.replaceObject', owner: 'A', file: 'upgrades/replaceObject.ts', spec: 'docs/components/fake-buildings.md' },
  { type: 'crate.salvage', owner: 'A', file: 'crates/salvage.ts', spec: 'docs/components/salvage.md' },
  { type: 'power.cashBounty', owner: 'A', file: 'power/modules/cashBounty.ts', spec: 'docs/components/cash-bounty.md' },
  { type: 'productionExit.spawnPoint', owner: 'A', file: 'production/spawnPointExit.ts', spec: 'docs/components/spawn-point-exit.md' },
  { type: 'demoTrap', owner: 'A', file: 'demoTrap/index.ts', spec: 'docs/components/demo-trap.md' },
  { type: 'grantStealth', owner: 'A', file: 'stealth/grant.ts', spec: 'docs/components/grant-stealth.md' },
  { type: 'container.tunnel', owner: 'B', file: 'contain/tunnel.ts', spec: 'docs/components/tunnel-contain.md' },
  { type: 'container.riderChange', owner: 'B', file: 'contain/riderChange.ts', spec: 'docs/components/rider-change.md' },
  { type: 'body.undead', owner: 'B', file: 'combat/undeadBody.ts', spec: 'docs/components/undead-body.md' },
  { type: 'slowDeath.battleBus', owner: 'B', file: 'combat/battleBusDeath.ts', spec: 'docs/components/battle-bus.md' },
  { type: 'mobMemberSlaved', owner: 'B', file: 'mob/index.ts', spec: 'docs/components/mob.md' },
  { type: 'spawnAfterCooldown', owner: 'B', file: 'fire/afterCooldown.ts', spec: 'docs/components/spawn-after-cooldown.md' },
  { type: 'container.transport', owner: 'B', file: 'contain/open.ts', spec: 'docs/components/transport-keys.md' },
  { type: 'hijacker', owner: 'C', file: 'infiltrate/hijack.ts', spec: 'docs/components/hijack.md' },
  { type: 'infiltrate.hijack', owner: 'C', file: 'infiltrate/hijack.ts', spec: 'docs/components/hijack.md' },
  { type: 'infiltrate.carBomb', owner: 'C', file: 'infiltrate/carBomb.ts', spec: 'docs/components/car-bomb.md' },
  { type: 'infiltrate.powerPlant', owner: 'C', file: 'infiltrate/sabotage.ts', spec: 'docs/components/sabotage.md' },
  { type: 'infiltrate.supplyCenter', owner: 'C', file: 'infiltrate/sabotage.ts', spec: 'docs/components/sabotage.md' },
  { type: 'infiltrate.militaryFactory', owner: 'C', file: 'infiltrate/sabotage.ts', spec: 'docs/components/sabotage.md' },
  { type: 'infiltrate.commandCenter', owner: 'C', file: 'infiltrate/sabotage.ts', spec: 'docs/components/sabotage.md' },
  { type: 'infiltrate.superweapon', owner: 'C', file: 'infiltrate/sabotage.ts', spec: 'docs/components/sabotage.md' },
  { type: 'infiltrate.internetCenter', owner: 'C', file: 'infiltrate/sabotage.ts', spec: 'docs/components/sabotage.md' },
  { type: 'infiltrate.fakeBuilding', owner: 'C', file: 'infiltrate/sabotage.ts', spec: 'docs/components/sabotage.md' },
];

/**
 * Work that is not a component type (so it has no row above) and where it goes, for the packages that start from phase 0. `file` is under `packages/sim/src`; an existing file is an
 * additive edit in its own commit with a one-line note (plan 11.1).
 */
export interface GlaWorkItem {
  readonly item: string;
  readonly owner: 'A' | 'B' | 'C' | 'D';
  readonly file: string;
  readonly existing: boolean;
}

export const GLA_WORK_ITEMS: readonly GlaWorkItem[] = [
  { item: 'OCL `attack` honours `numberOfShots` (Scud Storm)', owner: 'A', file: 'ocl/runtime.ts', existing: true },
  { item: 'Sneak Attack: `power.spawn` with `createAtLocation` behind `specialPowerConstruct`', owner: 'A', file: 'power/modules/index.ts', existing: true },
  { item: '`killPilot` damage and the infantry re-crew', owner: 'B', file: 'pilot/killPilot.ts', existing: false },
  { item: '`killPilot` / re-crew hooks in the body and the physics collision pass', owner: 'B', file: 'combat/body.ts', existing: true },
  { item: 'TransportContain keys (eight, optional in gen.rules/5)', owner: 'B', file: 'contain/open.ts', existing: true },
  { item: 'Booby trap: `checkAndDetonateBoobyTrap` and its callers', owner: 'C', file: 'specialAbility/boobyTrap.ts', existing: false },
  { item: 'Disguise state in the stealth module (`slots.disguise`) and the `perceivedAs` callers (weapons, auto-acquire, AI victims)', owner: 'C', file: 'vision/stealth.ts', existing: true },
  { item: '`commandButtonHunt` with the enter-type buttons (issues `enterAndCollide`)', owner: 'C', file: 'ai/commandButtonHunt.ts', existing: true },
  { item: 'The nine AI kinds, the worker branches, holes in the base plan', owner: 'C', file: 'aiplayer/index.ts', existing: true },
];
