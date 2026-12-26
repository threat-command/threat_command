// Object creation list mapper (plan sections 6.3 and 7 item 5). Schema 0 and 1 keep every nugget verbatim in `unmapped`.
// Schema 2 turns the four nugget types the sim runs into `steps[]`, in source order: CreateObject (ObjectCreationList.cpp
// GenericObjectCreationNugget::parseObject), FireWeapon, ApplyRandomForce and Attack. CreateDebris is presentation (decision
// M5-D3: the debris model names, mass and bounce are skin), DeliverPayload stays in `unmapped` until M6's cargo planes.
// A nugget's keys no step field takes stay verbatim: presentation keys (particle systems, fades, the delivery decal) in
// the skin, the rest in `unmapped`, each under the nugget's header.
import type { ObjectCreationListEntryV0, ObjectCreationListEntryV2, OclDeliverPayloadStepV4, OclStepV2, OclStepV4, UnmappedEntryV0, WeaponSlotNameV0 } from '@threat-command/packs';
import type { BlockCursor, EntryCursor, Mapped, MapContext } from '../contracts';
import { deliverPayloadData } from './components/m6b';
import { coord3 } from './coords';
import { domainOf, restDomain } from './domains';
import { OCL_DISPOSITIONS, WEAPON_SLOTS } from './names';
import { Reader, engineName, flagNames, report } from './reader';
import type { Where } from './reader';
import { softRef as softRefSoft } from './refs';
import { isNone, scanInt } from './tokens';

/** The nugget types that become steps, in the form the INI spells them. */
export const OCL_STEP_NUGGETS = ['CreateObject', 'ApplyRandomForce', 'FireWeapon', 'Attack'] as const;

/** Keys of a nugget that are presentation only. */
const NUGGET_SKIN_KEYS = new Set([
  'particlesystem', 'fadein', 'fadeout', 'fadetime', 'fadesound', 'deliverydecal',
  // the DeliverPayload nugget's presentation (gen.rules/4): the decal radius, the visible payload's bone and sub-object names, the strafe FX
  'deliverydecalradius', 'visibledropbonebasename', 'visiblesubobjectbasename', 'strafeweaponfx',
]);

/**
 * `parseDebrisObjectNames`: EA reads a token, stores it, then reads and DROPS the next one before the loop reads again,
 * so only the 1st, 3rd, 5th ... token of each `ObjectNames` line is kept (the stock lists name one object, so the
 * quirk shows only in lists of two or more).
 */
function objectNames(lines: readonly (readonly string[])[]): string[] {
  const out: string[] = [];
  for (const values of lines) for (let i = 0; i < values.length; i += 2) out.push(values[i]!);
  return out;
}

function softRef(kind: 'object' | 'weapon', token: string | undefined, ctx: MapContext, w: Where, field: string): string | null {
  if (token === undefined || isNone(token)) return null;
  if (ctx.ids.has(kind, token)) return `zh.${token}`;
  const ci = ctx.ids.caseInsensitive(kind, token);
  if (ci !== undefined) {
    report(ctx, w, 'warning', 'ref-case', `${field}: "${token}" matches ${kind} "${ci}" only by case; using "${ci}"`);
    return `zh.${ci}`;
  }
  report(ctx, w, 'warning', 'dead-ref', `${field}: no ${kind} named "${token}"; the game skips it`);
  return null;
}

function createObject(b: BlockCursor, ctx: MapContext, w: Where): OclStepV2 {
  const r = new Reader(b, ctx, w);
  const names = objectNames(b.takeAll('ObjectNames').map((f) => f.values));
  const objects = names.map((n) => softRef('object', n, ctx, w, 'ObjectNames')).filter((x): x is string => x !== null);
  const disposition = flagNames(OCL_DISPOSITIONS, b.takeAll('Disposition'), ['ON_GROUND_ALIGNED'], ctx, w, 'Disposition');
  b.take('ObjectCount'); // parsed by the game and never read
  const container = b.take('PutInContainer');
  return {
    kind: 'createObject',
    objects,
    count: r.int('Count', 1),
    disposition,
    dispositionIntensity: r.real('DispositionIntensity', 0),
    offset: coord3(b.take('Offset'), { x: 0, y: 0, z: 0 }, ctx, w),
    minHealthPercent: r.real('MinHealth', 100),
    maxHealthPercent: r.real('MaxHealth', 100),
    minLifetimeMs: r.uint('MinLifetime', 0),
    maxLifetimeMs: r.uint('MaxLifetime', 0),
    containInsideSourceObject: r.bool('ContainInsideSourceObject', false),
    inheritsVeterancy: r.bool('InheritsVeterancy', false),
    skipIfSignificantlyAirborne: r.bool('SkipIfSignificantlyAirborne', false),
    requiresLivePlayer: r.bool('RequiresLivePlayer', false),
    preserveLayer: r.bool('PreserveLayer', true),
    invulnerableTimeMs: r.uint('InvulnerableTime', 0),
    spreadFormation: r.bool('SpreadFormation', false),
    force: {
      minMagnitude: r.real('MinForceMagnitude', 0),
      maxMagnitude: r.real('MaxForceMagnitude', 0),
      minPitchDeg: r.real('MinForcePitch', 0),
      maxPitchDeg: r.real('MaxForcePitch', 0),
    },
    spinRateDegPerSec: r.real('SpinRate', -1),
    yawRateDegPerSec: r.real('YawRate', -1),
    rollRateDegPerSec: r.real('RollRate', -1),
    pitchRateDegPerSec: r.real('PitchRate', -1),
    orientInForceDirection: r.bool('OrientInForceDirection', false),
    formation: {
      minDistanceA: r.real('MinDistanceAFormation', 0),
      minDistanceB: r.real('MinDistanceBFormation', 0),
      maxDistance: r.real('MaxDistanceFormation', 0),
    },
    putInContainer: softRef('object', container?.values[0], ctx, w, 'PutInContainer'),
    ignorePrimaryObstacle: r.bool('IgnorePrimaryObstacle', false),
    diesOnBadLand: r.bool('DiesOnBadLand', false),
  };
}

function applyRandomForce(b: BlockCursor, ctx: MapContext, w: Where): OclStepV2 {
  const r = new Reader(b, ctx, w);
  return {
    kind: 'applyRandomForce',
    spinRate: r.real('SpinRate', 0),
    minForce: r.real('MinForceMagnitude', 0),
    maxForce: r.real('MaxForceMagnitude', 0),
    minPitchDeg: r.real('MinForcePitch', 0),
    maxPitchDeg: r.real('MaxForcePitch', 0),
  };
}

function attack(b: BlockCursor, ctx: MapContext, w: Where): OclStepV2 {
  const r = new Reader(b, ctx, w);
  const slot = b.take('WeaponSlot');
  const slotName = slot === undefined ? 'primary' : (engineName(WEAPON_SLOTS, slot.values[0], ctx, w, 'WeaponSlot') ?? 'primary');
  return {
    kind: 'attack',
    numberOfShots: r.int('NumberOfShots', 1),
    weaponSlot: slotName as WeaponSlotNameV0,
    deliveryDecalRadius: r.real('DeliveryDecalRadius', 0),
  };
}

function fireWeapon(b: BlockCursor, ctx: MapContext, w: Where): OclStepV2 | null {
  const weapon = softRef('weapon', b.take('Weapon')?.values[0], ctx, w, 'Weapon');
  return weapon === null ? null : { kind: 'fireWeapon', weapon };
}

/**
 * `DeliverPayloadNugget` (ObjectCreationList.cpp:249-540, gen.rules/4): the transport, the formation and the payload list, then the shared
 * `DeliverPayloadData` block (`deliverPayloadData`). Its constructor holds a start at preferred height, no max speed, one plane 25 apart, no error.
 */
function deliverPayload(b: BlockCursor, ctx: MapContext, w: Where): OclDeliverPayloadStepV4 {
  const r = new Reader(b, ctx, w);
  const payload: OclDeliverPayloadStepV4['payload'] = [];
  for (const f of b.takeAll('Payload')) {
    // parsePayload: NAME [COUNT], the count defaults to 1
    const object = softRefSoft('object', f.values[0], ctx, w, 'payload.object');
    if (object !== null) payload.push({ object, count: f.values[1] === undefined ? 1 : (scanInt(f.values[1]) ?? 1) });
  }
  return {
    kind: 'deliverPayload',
    transport: softRefSoft('object', r.word('Transport'), ctx, w, 'transport'),
    startAtPreferredHeight: r.bool('StartAtPreferredHeight', true),
    startAtMaxSpeed: r.bool('StartAtMaxSpeed', false),
    formationSize: r.uint('FormationSize', 1),
    formationSpacing: r.real('FormationSpacing', 25),
    weaponConvergenceFactor: r.real('WeaponConvergenceFactor', 0),
    weaponErrorRadius: r.real('WeaponErrorRadius', 0),
    delayDeliveryMaxMs: r.uint('DelayDeliveryMax', 0),
    payload,
    ...deliverPayloadData(b, ctx, w, 1),
  };
}

/** One DeliverPayload block as a step plus its leftovers on each side (the decal and the visible-object names are skin), for `migrate-rules --to 4` too. */
export function mapDeliverPayloadBlock(b: BlockCursor, ctx: MapContext, w: Where): { step: OclDeliverPayloadStepV4; rules: UnmappedEntryV0[]; skin: UnmappedEntryV0[] } {
  const step = deliverPayload(b, ctx, w);
  const left = b.rest((k) => (NUGGET_SKIN_KEYS.has(k.toLowerCase()) ? 'skin' : 'rules'));
  return { step, rules: wrap(b.header, left.rules), skin: wrap(b.header, left.skin) };
}

function wrap(header: readonly string[], entries: UnmappedEntryV0[]): UnmappedEntryV0[] {
  return entries.length === 0 ? [] : [{ block: header.join(' '), entries }];
}

/** Steps and leftovers of an object creation list from its cursor; shared by the importer and `migrate-rules --to 2`. */
export function mapOclSteps(cur: EntryCursor | BlockCursor, ctx: MapContext, w: Where): { steps: OclStepV4[]; rules: UnmappedEntryV0[]; skin: UnmappedEntryV0[] } {
  const steps: OclStepV4[] = [];
  const deliver = (ctx.rulesSchema ?? 1) >= 4;
  const rules: UnmappedEntryV0[] = [];
  const skin: UnmappedEntryV0[] = [];
  // every nugget, in source order: the four step types become steps (their leftovers kept under the nugget's header),
  // debris and payload deliveries stay whole, on the side the domain table names
  for (const b of cur.childBlocks([...OCL_STEP_NUGGETS, 'CreateDebris', 'DeliverPayload'])) {
    const type = (b.header[0] ?? '').toLowerCase();
    if (type === 'createdebris' || (type === 'deliverpayload' && !deliver)) {
      const side = domainOf('objectCreationList', b.header[0] ?? '', true) === 'skin' ? 'skin' : 'rules';
      const left = b.rest(() => side);
      (side === 'skin' ? skin : rules).push({ block: b.header.join(' '), entries: left[side] });
      continue;
    }
    const step = type === 'createobject' ? createObject(b, ctx, w)
      : type === 'applyrandomforce' ? applyRandomForce(b, ctx, w)
        : type === 'attack' ? attack(b, ctx, w)
          : type === 'deliverpayload' ? deliverPayload(b, ctx, w)
            : fireWeapon(b, ctx, w);
    if (step !== null) steps.push(step);
    const left = b.rest((k) => (NUGGET_SKIN_KEYS.has(k.toLowerCase()) ? 'skin' : 'rules'));
    rules.push(...wrap(b.header, left.rules));
    skin.push(...wrap(b.header, left.skin));
  }
  const rest = cur.rest(restDomain('objectCreationList')); // anything that is not a nugget
  return { steps, rules: [...rules, ...rest.rules], skin: [...skin, ...rest.skin] };
}

export function mapObjectCreationList(cur: EntryCursor, ctx: MapContext): Mapped {
  if ((ctx.rulesSchema ?? 1) < 2) {
    // gen.rules/0 and 1 predate the debris-to-skin decision: every nugget stays in `unmapped`
    const rest = cur.rest(() => 'rules');
    const entry: ObjectCreationListEntryV0 = { id: `zh.${cur.entry.name}`, unmapped: rest.rules };
    return { entry, skin: rest.skin };
  }
  const w: Where = { kind: 'objectCreationList', name: cur.entry.name, file: cur.entry.source.file };
  const { steps, rules, skin } = mapOclSteps(cur, ctx, w);
  // at schema 4 `steps` may also hold deliverPayload steps (ObjectCreationListEntryV4)
  const entry = { id: `zh.${cur.entry.name}`, steps, unmapped: rules } as ObjectCreationListEntryV2;
  return { entry, skin };
}

