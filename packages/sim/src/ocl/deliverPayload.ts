// Owner: WP-A (Milestone 6b). The `DeliverPayload` nugget of an object creation list (ObjectCreationList.cpp:249, `DeliverPayloadNugget::create`): `formationSize` transports are created
// toward the target, loaded with the `payload` (each item in a `putInContainer` parachute when named), given the step's delivery data (`ai/deliverPayload`, DeliverPayloadAIUpdate.cpp)
// and sent at the target. Docs: docs/components/deliver-payload.md.
//
// `ctx.pos` is EA's `primary` (where the formation enters, the map edge for the stock powers), `ctx.secondary` its `secondary` (the target; `pos` when absent). With `ctx.createOwner`
// false (`USE_OWNER_OBJECT`) the source itself is the one transport. The draws from the logic stream are EA's, in EA's order: `DelayDeliveryMax` per transport, then the error radius
// and angle of every transport but the first.

import type { ObjectId, OclDeliverPayloadStep, OclRuntime, SimObject, Vec3, World } from '../contracts';
import { PI, TWO_PI, atan2, cos, sin } from '../math/dmath';
import type { LocomotionImpl } from '../move/locomotion';
import { deliverPayloadOf } from '../payload/deliverPayload';
import { setPowerCreator } from '../power/creator';
import { groundHeight, placeObject } from './runtime';

type Ctx = Parameters<OclRuntime['run']>[1];

const f32 = Math.fround;

/** Runs one `deliverPayload` step; pushes the ids of the objects it creates (the transports, and the payload and containers loaded into them) onto `created`. */
export function runDeliverPayload(world: World, ctx: Ctx, step: OclDeliverPayloadStep, created: ObjectId[]): void {
  const source = ctx.source;
  if (source === null) return; // "You must have a primary and secondary source for this effect"
  const primary: Vec3 = ctx.pos;
  const secondary: Vec3 = ctx.secondary ?? ctx.pos;
  const createOwner = ctx.createOwner !== false;

  // the formation: unit vector from the target to the lead aircraft, turned 90 degrees each way (and added to itself, as EA does)
  let ccwX = 0;
  let ccwY = 0;
  let cwX = 0;
  let cwY = 0;
  if (step.formationSize > 1) {
    let dx = primary.x - secondary.x;
    let dy = primary.y - secondary.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    // `Coord3D::normalize` leaves a zero vector alone: a target on the map edge is its own entry point (the edge point nearest it), and dividing by 0 made the
    // formation offsets NaN, which `world.create` cannot place (the formation then stacks on one spot, as in EA)
    if (length !== 0) {
      dx /= length;
      dy /= length;
    }
    const radians = (90 * PI) / 180;
    const s = sin(radians);
    const c = cos(radians);
    ccwX = dx * c + dy * -s + dx;
    ccwY = dx * s + dy * c + dy;
    const s2 = sin(-radians);
    const c2 = cos(-radians);
    cwX = dx * c2 + dy * -s2 + dx;
    cwY = dx * s2 + dy * c2 + dy;
  }

  for (let formationIndex = 0; formationIndex < step.formationSize; formationIndex++) {
    const multiplier = Math.trunc(Math.trunc((formationIndex + 1) / 2) * step.formationSpacing); // `Int offsetMultiplier = ( formationIndex + 1 ) / 2 * m_formationSpacing` (integer division)
    const offset = formationIndex % 2 === 1 ? { x: ccwX * multiplier, y: ccwY * multiplier } : { x: cwX * multiplier, y: cwY * multiplier };
    const startPos: Vec3 = { x: primary.x + offset.x, y: primary.y + offset.y, z: primary.z };
    const moveToPos: Vec3 = { x: secondary.x + offset.x, y: secondary.y + offset.y, z: secondary.z };
    // the target of a formation: between the lead's move-to and its own, by the convergence factor
    const targetPos: Vec3 = { x: secondary.x + offset.x * (1 - step.weaponConvergenceFactor), y: secondary.y + offset.y * (1 - step.weaponConvergenceFactor), z: secondary.z };
    // "first guy in each formation is always spot-on (to keep targeting cursor well-matched)"
    if (step.weaponErrorRadius > 1 && formationIndex > 0) {
      const r = world.rng.real(0, step.weaponErrorRadius);
      const a = world.rng.real(0, TWO_PI);
      targetPos.x += r * cos(a);
      targetPos.y += r * sin(a);
    }
    const orient = atan2(moveToPos.y - startPos.y, moveToPos.x - startPos.x);
    if (step.deliveryDistance > 0) {
      const SLOP = 1.5;
      startPos.x -= cos(orient) * step.deliveryDistance * SLOP;
      startPos.y -= sin(orient) * step.deliveryDistance * SLOP;
    }

    let transport: SimObject;
    if (createOwner) {
      if (step.transport === null || world.content.template(step.transport) === undefined) return;
      transport = world.create(step.transport, ctx.owner, startPos, orient);
      world.buildComplete(transport);
      transport.producer = source.id;
      created.push(transport.id);
    } else {
      transport = source;
    }
    const delay = createOwner && step.delayDeliveryMaxTicks > 0 ? world.rng.int(0, step.delayDeliveryMaxTicks) : 0;
    setPowerCreator(transport, formationIndex === 0 ? source.id : null);

    const ai = deliverPayloadOf(transport);
    if (ai === undefined) continue; // "You should really have a DeliverPayloadAIUpdate here"

    const loco = (transport.slots.locomotion as LocomotionImpl | undefined)?.locomotor;
    if (step.startAtMaxSpeed && createOwner) {
      const physics = transport.slots.physics;
      if (physics !== undefined && loco !== undefined) {
        const speed = loco.maxSpeed(transport.slots.body?.damageState() ?? 'pristine');
        const factor = speed * physics.mass;
        (physics as unknown as { applyMotiveForce?(f: Vec3): void }).applyMotiveForce?.({ x: cos(orient) * factor, y: sin(orient) * factor, z: 0 });
      }
    }
    ai.deliverPayload(moveToPos, targetPos, step, delay);
    if (step.startAtPreferredHeight && createOwner && loco !== undefined) {
      startPos.z = f32(groundHeight(world, startPos.x, startPos.y) + loco.preferredHeight);
      placeObject(world, transport, startPos.x, startPos.y, startPos.z);
    }

    const container = step.putInContainer === null || step.putInContainer === '' ? null : step.putInContainer;
    for (const p of step.payload) {
      if (world.content.template(p.object) === undefined) return; // "couldn't create %s (template not found)"
      for (let i = 0; i < p.count; i++) {
        let payload = world.create(p.object, ctx.owner, startPos, orient);
        world.buildComplete(payload);
        payload.producer = transport.id;
        created.push(payload.id);
        setPowerCreator(payload, formationIndex === 0 && i === 0 ? source.id : null);
        if (container !== null && world.content.template(container) !== undefined) {
          const box = world.create(container, ctx.owner, startPos, orient);
          world.buildComplete(box);
          box.producer = transport.id;
          created.push(box.id);
          setPowerCreator(box, formationIndex === 0 && i === 0 ? source.id : null);
          if (box.slots.contain !== undefined && box.slots.contain.canContain(payload) && box.slots.contain.add(payload)) payload = box;
        }
        const contain = transport.slots.contain;
        if (contain !== undefined && contain.canContain(payload)) contain.add(payload);
      }
    }
  }
}
