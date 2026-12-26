// Placement mode against the worker's answers (plan 6.12 step 4; mutation 23: a client-side legality copy instead of the worker's
// answer). The state machine holds no rule; these tests drive it with answers a client could never compute (a supply border).
import { describe, expect, it } from 'vitest';
import type { LegalBuildCode } from '@threat-command/sim';
import { BLOCKED_TEXT, blockedReason, confirm, dragAnchor, ghostState, movePointer, nextQuery, onAnswer, pressAnchor, releaseAnchor, rotate, settle, startPlacement } from '../../src/ui/placement';
import type { PlacementState } from '../../src/ui/placement';

/** Drives one frame: ask if the state wants to, let `worker` answer, return the state after the answer. */
function frame(s: PlacementState, worker: (q: { x: number; y: number; yawDeg: number; template: string; dozer: number }) => LegalBuildCode): { state: PlacementState; asked: number } {
  const n = nextQuery(s);
  if (n.query === null) return { state: n.state, asked: 0 };
  return { state: onAnswer(n.state, n.query.id, worker(n.query)), asked: 1 };
}

/** A rule only the sim knows: nothing within 100 of a supply dock at (500, 500). */
const supplyBorder = (q: { x: number; y: number }): LegalBuildCode => (Math.hypot(q.x - 500, q.y - 500) < 100 ? 'tooCloseToSupplies' : 'ok');

describe('placement mode', () => {
  it('PL1: the ghost is green only when the worker said ok for exactly where it is, and red with the worker`s reason otherwise', () => {
    let s = movePointer(startPlacement('o.Plant', 7), { x: 900, y: 900 });
    expect(ghostState(s)).toBe('ok'); // before any answer: green, never a third colour
    s = frame(s, supplyBorder).state;
    expect(ghostState(s)).toBe('ok');
    s = frame(movePointer(s, { x: 540, y: 520 }), supplyBorder).state;
    expect(ghostState(s)).toBe('blocked');
    expect(blockedReason(s)).toBe('tooCloseToSupplies');
    expect(BLOCKED_TEXT[blockedReason(s) as LegalBuildCode]).toBe('Too close to a supply source');
  });

  it('PL2: a click builds only on a green ghost: the build command carries the dozer, the template, the position and the yaw in radians', () => {
    let s = rotate(movePointer(startPlacement('o.Plant', 7), { x: 900, y: 900 }), 6); // 90 degrees
    s = frame(s, supplyBorder).state;
    expect(confirm(s, 1)).toEqual([{ type: 'build', player: 1, objects: [7], template: 'o.Plant', pos: { x: 900, y: 900 }, yaw: Math.PI / 2 }]);
    const red = frame(movePointer(s, { x: 520, y: 500 }), supplyBorder).state;
    expect(confirm(red, 1)).toEqual([]);
  });

  it('PL3: before the first answer, and after the pointer moved past the last answer, a click does nothing (the old colour is not trusted)', () => {
    const s = movePointer(startPlacement('o.Plant', 7), { x: 900, y: 900 });
    expect(confirm(s, 1)).toEqual([]);
    const answered = frame(s, () => 'ok').state;
    expect(confirm(answered, 1)).toHaveLength(1);
    const moved = movePointer(answered, { x: 910, y: 900 });
    expect(ghostState(moved)).toBe('ok'); // still the last answer's colour while the next is pending
    expect(confirm(moved, 1)).toEqual([]);
  });

  it('PL4: one question at a time, none while the ghost is where it was already answered, a new one after it moves or turns', () => {
    let s = movePointer(startPlacement('o.Plant', 7), { x: 10, y: 10 });
    const first = nextQuery(s);
    expect(first.query).toMatchObject({ id: 1, dozer: 7, template: 'o.Plant', x: 10, y: 10, yawDeg: 0 });
    s = movePointer(first.state, { x: 20, y: 10 });
    expect(nextQuery(s).query).toBeNull(); // the first is still in flight
    s = onAnswer(s, 1, 'ok');
    expect(ghostState(s)).toBe('ok'); // answered for (10, 10), the ghost is at (20, 10): the last answer's colour
    const second = nextQuery(s);
    expect(second.query).toMatchObject({ id: 2, x: 20, y: 10 });
    s = onAnswer(second.state, 2, 'ok');
    expect(nextQuery(s).query).toBeNull();
    expect(nextQuery(rotate(s, 1)).query).toMatchObject({ id: 3, yawDeg: 15 });
  });

  it('PL5: an answer to a question that is not the one in flight is ignored', () => {
    const n = nextQuery(movePointer(startPlacement('o.Plant', 7), { x: 10, y: 10 }));
    expect(onAnswer(n.state, 99, 'ok')).toBe(n.state);
    expect(ghostState(onAnswer(n.state, 99, 'tooCloseToSupplies'))).toBe('ok'); // ignored: no answer yet, so green
  });

  it('PL6: off the map (pointer above the horizon) there is no ghost, no question and no build', () => {
    let s = startPlacement('o.Plant', 7);
    s = movePointer(s, null);
    expect(ghostState(s)).toBe('ok'); // the ghost is hidden then; the colour is still one of the two
    expect(nextQuery(s).query).toBeNull();
    expect(confirm(s, 1)).toEqual([]);
  });

  it('PL8: the ghost is only ever green or red: while an answer is pending it keeps the last answer`s colour, and before any answer it is green', () => {
    const seen = new Set<string>();
    let s = movePointer(startPlacement('o.Plant', 7), { x: 900, y: 900 });
    seen.add(ghostState(s));
    s = frame(s, supplyBorder).state;
    seen.add(ghostState(s));
    s = frame(movePointer(s, { x: 540, y: 520 }), supplyBorder).state;
    expect(ghostState(s)).toBe('blocked');
    seen.add(ghostState(s));
    // the pointer moves to a legal spot: the question is in flight, the answer on hand is red and for another spot
    const moved = movePointer(s, { x: 900, y: 900 });
    const asked = nextQuery(moved);
    expect(asked.query).not.toBeNull();
    expect(ghostState(asked.state)).toBe('blocked');
    seen.add(ghostState(asked.state));
    // and the same the other way round
    const green = frame(moved, supplyBorder).state;
    const next = nextQuery(movePointer(green, { x: 530, y: 500 }));
    expect(ghostState(next.state)).toBe('ok');
    seen.add(ghostState(next.state));
    seen.add(ghostState(movePointer(s, null)));
    expect([...seen].sort()).toEqual(['blocked', 'ok']);
  });

  it('PL9: a pending answer still blocks placing: a click or a release on a spot the sim has not answered builds nothing', () => {
    let s = frame(movePointer(startPlacement('o.Plant', 7), { x: 900, y: 900 }), () => 'ok').state; // answered ok
    s = movePointer(s, { x: 905, y: 900 }); // a new spot, no answer yet: the colour is still green
    expect(ghostState(s)).toBe('ok');
    expect(confirm(s, 1)).toEqual([]);
    const anchored = releaseAnchor(pressAnchor(s, { x: 5, y: 5 }, { x: 905, y: 900 }));
    expect(settle(anchored, 1).commands).toEqual([]);
  });

  it('PL7: rotating goes by 15 degrees a notch and wraps both ways', () => {
    const s = startPlacement('o.Plant', 7);
    expect(rotate(s, 1).yawDeg).toBe(15);
    expect(rotate(s, -1).yawDeg).toBe(345);
    expect(rotate(rotate(s, 23), 2).yawDeg).toBe(15);
    expect(rotate(s, 24).yawDeg).toBe(0);
  });

  it('PL8: every legal-build code the sim has a text for', () => {
    const codes: LegalBuildCode[] = ['ok', 'restrictedTerrain', 'notFlatEnough', 'objectsInTheWay', 'noClearPath', 'tooCloseToSupplies', 'shroud', 'genericFailure'];
    expect(Object.keys(BLOCKED_TEXT).sort()).toEqual([...codes].sort());
  });
});

// solar.io's bug 2: press anchors, dragging while held turns the ghost about the anchor, the release places at that angle (EA PlaceEventTranslator.cpp:76-353, InGameUI.cpp:1419-1441).
describe('placement anchor and drag rotation', () => {
  const allOk = (): LegalBuildCode => 'ok';
  const start = () => startPlacement('o.Plant', 7);

  it('PL9: a press anchors the ghost; moving the pointer no longer moves it', () => {
    let s = pressAnchor(movePointer(start(), { x: 100, y: 100 }), { x: 400, y: 300 }, { x: 100, y: 100 });
    expect(s.pos).toEqual({ x: 100, y: 100 });
    s = movePointer(s, { x: 900, y: 900 });
    expect(s.pos).toEqual({ x: 100, y: 100 });
  });

  it('PL10: dragging turns the ghost to face from the anchor toward the pointer, counter-clockwise from +x in degrees', () => {
    let s = pressAnchor(start(), { x: 400, y: 300 }, { x: 100, y: 100 });
    s = dragAnchor(s, { x: 450, y: 300 }, { x: 160, y: 100 });
    expect(s.yawDeg).toBeCloseTo(0, 6); // dragging toward +x
    s = dragAnchor(s, { x: 400, y: 250 }, { x: 100, y: 180 });
    expect(s.yawDeg).toBeCloseTo(90, 6); // toward +y
    s = dragAnchor(s, { x: 350, y: 300 }, { x: 40, y: 100 });
    expect(s.yawDeg).toBeCloseTo(180, 6);
    s = dragAnchor(s, { x: 400, y: 350 }, { x: 100, y: 20 });
    expect(s.yawDeg).toBeCloseTo(270, 6);
  });

  it('PL11: a wobble under 5 pixels keeps the angle, and a drag with no anchor does nothing', () => {
    const s = pressAnchor(start(), { x: 400, y: 300 }, { x: 100, y: 100 });
    expect(dragAnchor(s, { x: 403, y: 303 }, { x: 150, y: 150 }).yawDeg).toBe(0);
    expect(dragAnchor(start(), { x: 500, y: 300 }, { x: 150, y: 150 }).yawDeg).toBe(0);
  });

  it('PL12: the release places at the dragged angle, at the anchor, once the sim has answered for that angle', () => {
    let s = pressAnchor(start(), { x: 400, y: 300 }, { x: 100, y: 100 });
    s = dragAnchor(s, { x: 400, y: 250 }, { x: 100, y: 180 });
    s = releaseAnchor(s);
    expect(settle(s, 1).commands).toEqual([]); // no answer yet for this angle: wait
    expect(settle(s, 1).state.anchor).toBeDefined(); // and stay anchored, not give up
    expect(settle(s, 1).blocked).toBeNull();
    s = frame(s, allOk).state;
    const done = settle(s, 1);
    expect(done.commands).toHaveLength(1);
    expect(done.commands[0]).toMatchObject({ type: 'build', template: 'o.Plant', pos: { x: 100, y: 100 } });
    expect((done.commands[0] as { yaw: number }).yaw).toBeCloseTo(Math.PI / 2, 9);
  });

  it('PL13: a red answer at release places nothing and unhooks the anchor, keeping the angle (EA lets them try again)', () => {
    let s = pressAnchor(start(), { x: 400, y: 300 }, { x: 100, y: 100 });
    s = dragAnchor(s, { x: 400, y: 250 }, { x: 100, y: 180 });
    s = releaseAnchor(s);
    s = frame(s, () => 'objectsInTheWay').state;
    const done = settle(s, 1);
    expect(done.commands).toEqual([]);
    expect(done.blocked).toBe('objectsInTheWay');
    expect(done.state.anchor).toBeUndefined();
    expect(done.state.yawDeg).toBeCloseTo(90, 6);
    expect(movePointer(done.state, { x: 300, y: 300 }).pos).toEqual({ x: 300, y: 300 }); // following the pointer again
  });
});
