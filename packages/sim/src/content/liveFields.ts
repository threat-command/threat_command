// The live-field registry (Milestone 7, plan 7.3; docs/components/live-content.md): which fields of the ruleset an `overlay.apply` may
// change in a running game, and how existing objects pick the new value up. A whitelist: anything not listed is `restart`, and a stack
// that changes a restart field is refused as a whole (`overlayNotLive`). Pure data and two lookups.
//
// Owner: M7 phase 0 wrote the table from plan 7.3 so the panel's catalogue (WP-B) can check itself against it from day one. WP-A owns
// it from here: a row may move between `live` and `newObjects` when its named test (`tests/content/live.test.ts`, one test per row) settles
// the read site (plan 17, questions 2), and says so in the merge note. Rows are written in PATTERNS: `patternOf` of the path, so a selector
// group is `[]` (`weaponSets[].weapons[].ref`) and a `*` step matches any plain field name (`damagePercent.*`).

import { parsePath, patternOf } from '@threat-command/packs/sim';
import type { OverlayLiveClass } from '@threat-command/packs/sim';

export interface LiveFieldRow {
  kind: string;
  pattern: string;
  policy: Exclude<OverlayLiveClass, 'restart'>;
  /** How existing objects pick the value up (the test that proves it names this row). */
  pickup: string;
}

export const LIVE_FIELDS: readonly LiveFieldRow[] = [
  // weapons: in place; a projectile in flight keeps its speed; a shot already fired detonates with the definition it reads at detonation
  ...['damage.primary', 'damage.secondary', 'damage.primaryRadius', 'damage.secondaryRadius', 'range', 'minRange', 'delayBetweenShotsMs.min', 'delayBetweenShotsMs.max',
    'clipSize', 'clipReloadMs', 'autoReloadWhenIdleMs', 'preAttackDelayMs', 'projectileSpeed', 'scatter.radius', 'scatter.vsInfantry', 'bonuses[].percent']
    .map((pattern): LiveFieldRow => ({ kind: 'weapons', pattern, policy: 'live', pickup: 'in place: the Weapon holds its WeaponDef and reads it on every use' })),
  { kind: 'armors', pattern: 'damagePercent.*', policy: 'live', pickup: 'in place' },
  ...['speed', 'speedDamaged', 'minSpeed', 'acceleration', 'accelerationDamaged', 'braking', 'turnRateDegPerSec', 'turnRateDamagedDegPerSec', 'lift', 'liftDamaged']
    .map((pattern): LiveFieldRow => ({ kind: 'locomotors', pattern, policy: 'live', pickup: 'onContentChanged rebind: a Locomotor is a per-object copy of its LocomotorDef' })),
  { kind: 'objects', pattern: 'cost.money', policy: 'live', pickup: 'the next queue or charge reads the template' },
  { kind: 'objects', pattern: 'cost.buildTimeSec', policy: 'live', pickup: 'an item in production recomputes its time every frame' },
  // plan 17 question 2, settled by tests/content/live.test.ts (WP-A): the vision pass (`updateLooks`) compares every object's wanted look with its drawn one on every update, so a changed
  // `shroudClearRange` is picked up by an object that already stands there; `vision.range` is read by the AI's guard states on each scan. Both stay `live`.
  { kind: 'objects', pattern: 'vision.range', policy: 'live', pickup: 'template read on every use (the guard states read it each scan; verified: a guarding unit goes for a target beyond its old range)' },
  { kind: 'objects', pattern: 'vision.shroudClearRange', policy: 'live', pickup: 'template read on every vision update (verified: an object that stands still clears the larger circle on the next update)' },
  { kind: 'objects', pattern: 'experience.value', policy: 'live', pickup: 'Experience.onContentChanged takes the new table; read when a kill is scored (verified: the killer earns the new value)' },
  { kind: 'objects', pattern: 'experience.required', policy: 'live', pickup: 'Experience.onContentChanged takes the new table; read whenever points are added (verified: the level thresholds move)' },
  { kind: 'objects', pattern: 'components[].config.maxHealth', policy: 'newObjects', pickup: 'the body copies it when the object is created (EA does the same); body components only' },
  { kind: 'objects', pattern: 'components[].config.initialHealth', policy: 'newObjects', pickup: 'the body copies it when the object is created; body components only' },
  { kind: 'objects', pattern: 'weaponSets[].weapons[].ref', policy: 'live', pickup: 'onContentChanged: Weapon.rebindDef, keeping ammo, reload and barrel state' },
  { kind: 'objects', pattern: 'armorSets[].armor', policy: 'live', pickup: 'onContentChanged: the active set re-resolves its armour' },
  { kind: 'objects', pattern: 'locomotorSets[].refs', policy: 'live', pickup: 'onContentChanged: Locomotor.rebind' },
  // Milestone 6b (plan 5.11): the kernel reads the compiled science and power definitions at the moment it needs them, and the compile updates them in place
  { kind: 'sciences', pattern: 'purchaseCost', policy: 'live', pickup: 'in place: `purchaseScience` reads the ScienceDef at the next purchase (an owned science keeps what it cost)' },
  // GLA milestone: the per-player tunnel network reads `world.gameData.maxTunnelCapacity` at every enter (`player/tunnels.ts` `isValidContainerFor`), and the live apply assigns it into the game data
  { kind: 'gameData', pattern: 'maxTunnelCapacity', policy: 'live', pickup: 'in place: the tunnel network reads the game data at the next enter (a passenger already inside stays, even over a lowered cap)' },
  { kind: 'specialPowers', pattern: 'reloadMs', policy: 'live', pickup: 'in place: `startRecharge` reads `reloadTicks` at the next recharge (a countdown already running keeps its tick)' },
];

/** Component types whose `maxHealth` / `initialHealth` the registry's `newObjects` rows cover. */
export const BODY_COMPONENT_PREFIX = 'body.';

const segmentsMatch = (pattern: string, actual: string): boolean => {
  const p = pattern.split('.');
  const a = actual.split('.');
  return p.length === a.length && p.every((seg, i) => seg === '*' ? !(a[i] as string).includes('[') : seg === a[i]);
};

/**
 * Classifies one field by its pattern (`patternOf` of its path). `componentType` is the `type` of the component a
 * `components[].config.*` path goes into; the body rows cover `body.*` types only, so any other type (or none known: `undefined`
 * is taken as a body, the panel's catalogue does not know) is `restart` when it is given and not a body.
 */
export function classifyLiveField(kind: string, pattern: string, componentType?: string): OverlayLiveClass {
  const row = LIVE_FIELDS.find((r) => r.kind === kind && segmentsMatch(r.pattern, pattern));
  if (row === undefined) return 'restart';
  if (pattern.startsWith('components[].config.') && componentType !== undefined && !componentType.startsWith(BODY_COMPONENT_PREFIX)) return 'restart';
  return row.policy;
}

/** `classifyLiveField` for a path as written; a path that does not parse is `restart`. */
export function classifyLivePath(kind: string, path: string, componentType?: string): OverlayLiveClass {
  const steps = parsePath(path);
  return Array.isArray(steps) ? classifyLiveField(kind, patternOf(steps), componentType) : 'restart';
}

/** A `clone` is live for the kinds whose definitions other things reference by id (new map entries), restart for whole objects. */
export function classifyClone(kind: string): OverlayLiveClass {
  return kind === 'weapons' || kind === 'armors' || kind === 'locomotors' ? 'live' : 'restart';
}
