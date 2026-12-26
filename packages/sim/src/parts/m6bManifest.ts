// Owner: orchestrator (Milestone 6b phase 0). The module types the eight USA and China sides use that the engine does not run yet (plan 6b section 4), with the work package
// that ports each, the file it goes in and the spec page it writes. One row per engine type of `SIM_COMPONENT_TYPES_V4` (the `ai.chinook` row is the combat-drop extension of an
// existing component). `tests/parts/m6bManifest.test.ts` keeps this table, the stub files and the gen.rules/4 descriptors in step, so a work package cannot add a type
// without a row, and a row cannot point at a file that is not there. Phase 0 registers nothing for any row: a type with no factory is reported once as `unportedComponent`.

export interface M6bRow {
  /** The engine component type. */
  readonly type: string;
  /** The work package that ports it. */
  readonly owner: 'A' | 'B' | 'C';
  /** The file under `packages/sim/src` (a stub from phase 0, or an existing file the owner extends). */
  readonly file: string;
  /** The component spec page the owner writes (`docs/components/*.md`, with vectors a test reads). */
  readonly spec: string;
  /** Overflow work (`A2`: Spectre, EMP, leaflets), which the orchestrator may hand to whoever has finished (plan 12). */
  readonly a2?: true;
}

export const M6B_MANIFEST: readonly M6bRow[] = [
  { type: 'power.spawn', owner: 'A', file: 'power/modules/index.ts', spec: 'docs/components/special-powers.md' },
  { type: 'power.ability', owner: 'A', file: 'power/modules/index.ts', spec: 'docs/components/special-powers.md' },
  { type: 'power.cashHack', owner: 'A', file: 'power/modules/index.ts', spec: 'docs/components/special-powers.md' },
  { type: 'power.spyVision', owner: 'A', file: 'power/modules/index.ts', spec: 'docs/components/special-powers.md' },
  { type: 'power.cleanupArea', owner: 'A', file: 'power/modules/index.ts', spec: 'docs/components/special-powers.md' },
  { type: 'onCreate.specialPower', owner: 'A', file: 'power/modules/index.ts', spec: 'docs/components/special-powers.md' },
  { type: 'death.powerCompletion', owner: 'A', file: 'power/modules/index.ts', spec: 'docs/components/special-powers.md' },
  { type: 'emp', owner: 'A', file: 'power/effects/emp.ts', spec: 'docs/components/emp.md', a2: true },
  { type: 'leafletDrop', owner: 'A', file: 'power/effects/leafletDrop.ts', spec: 'docs/components/leaflet-drop.md', a2: true },
  { type: 'weaponBonus', owner: 'A', file: 'power/effects/weaponBonus.ts', spec: 'docs/components/weapon-bonus-update.md' },
  { type: 'ai.deliverPayload', owner: 'A', file: 'payload/index.ts', spec: 'docs/components/deliver-payload.md' },
  { type: 'container.parachute', owner: 'A', file: 'payload/index.ts', spec: 'docs/components/deliver-payload.md' },
  { type: 'smartBombTargetHoming', owner: 'A', file: 'payload/index.ts', spec: 'docs/components/deliver-payload.md' },
  { type: 'bunkerBuster', owner: 'A', file: 'payload/index.ts', spec: 'docs/components/deliver-payload.md' },
  { type: 'particleUplinkCannon', owner: 'A', file: 'superweapon/index.ts', spec: 'docs/components/superweapons.md' },
  { type: 'neutronMissile', owner: 'A', file: 'superweapon/index.ts', spec: 'docs/components/superweapons.md' },
  { type: 'slowDeath.neutronMissile', owner: 'A', file: 'superweapon/index.ts', spec: 'docs/components/superweapons.md' },
  { type: 'neutronBlast', owner: 'A', file: 'superweapon/index.ts', spec: 'docs/components/superweapons.md' },
  { type: 'missileLauncherBuilding', owner: 'A', file: 'superweapon/index.ts', spec: 'docs/components/superweapons.md' },
  { type: 'spectreGunship', owner: 'A', file: 'airstrike/index.ts', spec: 'docs/components/spectre.md', a2: true },
  { type: 'spectreGunshipDeployment', owner: 'A', file: 'airstrike/index.ts', spec: 'docs/components/spectre.md', a2: true },
  { type: 'stealthDetector', owner: 'B', file: 'vision/detector.ts', spec: 'docs/components/stealth-detector.md' },
  { type: 'dynamicShroudClearingRange', owner: 'B', file: 'vision/dynamicRange.ts', spec: 'docs/components/dynamic-shroud-range.md' },
  { type: 'container.garrison', owner: 'B', file: 'contain/garrison/index.ts', spec: 'docs/components/garrison.md' },
  { type: 'body.hive', owner: 'B', file: 'combat/hiveBody.ts', spec: 'docs/components/hive-body.md' },
  { type: 'structureCollapse', owner: 'B', file: 'civilian/index.ts', spec: 'docs/components/civilian.md' },
  { type: 'structureTopple', owner: 'B', file: 'civilian/index.ts', spec: 'docs/components/civilian.md' },
  { type: 'death.keep', owner: 'B', file: 'civilian/index.ts', spec: 'docs/components/civilian.md' },
  { type: 'death.crushed', owner: 'B', file: 'civilian/index.ts', spec: 'docs/components/civilian.md' },
  { type: 'float', owner: 'B', file: 'civilian/index.ts', spec: 'docs/components/civilian.md' },
  { type: 'fireWeapon.whenDamaged', owner: 'B', file: 'civilian/index.ts', spec: 'docs/components/civilian.md' },
  { type: 'techBuilding', owner: 'B', file: 'tech/index.ts', spec: 'docs/components/tech-buildings.md' },
  { type: 'autoDeposit', owner: 'B', file: 'tech/index.ts', spec: 'docs/components/tech-buildings.md' },
  { type: 'upgrade.costModifier', owner: 'B', file: 'tech/index.ts', spec: 'docs/components/tech-buildings.md' },
  { type: 'periodicSpawn', owner: 'B', file: 'tech/index.ts', spec: 'docs/components/tech-buildings.md' },
  { type: 'battlePlan', owner: 'B', file: 'battlePlan/index.ts', spec: 'docs/components/battle-plans.md' },
  { type: 'spyVision', owner: 'B', file: 'battlePlan/index.ts', spec: 'docs/components/battle-plans.md' },
  { type: 'generateMinefield', owner: 'B', file: 'mines/index.ts', spec: 'docs/components/mines.md' },
  { type: 'minefield', owner: 'B', file: 'mines/index.ts', spec: 'docs/components/mines.md' },
  { type: 'specialAbility', owner: 'C', file: 'specialAbility/index.ts', spec: 'docs/components/special-ability.md' },
  { type: 'stickyBomb', owner: 'C', file: 'specialAbility/index.ts', spec: 'docs/components/special-ability.md' },
  { type: 'commandButtonHunt', owner: 'C', file: 'ai/commandButtonHunt.ts', spec: 'docs/components/command-button-hunt.md' },
  { type: 'slaved', owner: 'C', file: 'drones/index.ts', spec: 'docs/components/slaved.md' },
  { type: 'pointDefenseLaser', owner: 'C', file: 'combat/pointDefense.ts', spec: 'docs/components/point-defense.md' },
  { type: 'ai.deployStyle', owner: 'C', file: 'ai/deployStyle.ts', spec: 'docs/components/deploy-style.md' },
  { type: 'ai.assaultTransport', owner: 'C', file: 'ai/assaultTransport.ts', spec: 'docs/components/assault-transport.md' },
  { type: 'ai.chinook', owner: 'C', file: 'ai/chinookDrop.ts', spec: 'docs/components/chinook-drop.md' },
  { type: 'death.ejectPilot', owner: 'C', file: 'pilot/index.ts', spec: 'docs/components/pilots.md' },
  { type: 'pilotFindVehicle', owner: 'C', file: 'pilot/index.ts', spec: 'docs/components/pilots.md' },
  { type: 'poisoned', owner: 'C', file: 'hazard/index.ts', spec: 'docs/components/hazards.md' },
  { type: 'cleanupHazard', owner: 'C', file: 'hazard/index.ts', spec: 'docs/components/hazards.md' },
  { type: 'projectileStream', owner: 'C', file: 'combat/projectileStream.ts', spec: 'docs/components/projectile-stream.md' },
  { type: 'firestormDynamicGeometryInfo', owner: 'C', file: 'fire/firestorm.ts', spec: 'docs/components/firestorm.md' },
  { type: 'ai.wander', owner: 'C', file: 'ai/wander.ts', spec: 'docs/components/wander.md' },
  { type: 'ai.hackInternet', owner: 'C', file: 'ai/hackInternet.ts', spec: 'docs/components/hack-internet.md' },
  { type: 'container.internetHack', owner: 'C', file: 'contain/internetHack.ts', spec: 'docs/components/internet-hack.md' },
  { type: 'onCreate.preorder', owner: 'C', file: 'onCreate/preorder.ts', spec: 'docs/components/preorder.md' },
  { type: 'upgrade.stealth', owner: 'B', file: 'vision/stealth.ts', spec: 'docs/components/stealth.md' },
];
