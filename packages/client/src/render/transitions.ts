// Owner: WP-B (Models in motion, shadows, special draws and road junctions). Transition animations between keyed states and the finish rule: a port of the state machine of
// `W3DModelDraw::setModelState` (W3DModelDraw.cpp:2911-3181) and the completion step of `doDrawModule` (:2056-2071).
//
// A part has real states (chosen from the model-condition bits) and transition states keyed by (from, to). When the chosen state changes from a state with a `transitionKey` to one with a
// `transitionKey` and a transition between the two keys exists, the transition plays first and the real state is held back until its animation completes. A state that names
// `WaitForStateToFinishIfPossible = K` waits, when the current state's `transitionKey` is K and its animation has not completed, instead of cutting it off. This is what stops "the factory
// door snaps open" on the War Factory, the Airfield and the like.
import type { VisualPartV1 } from '@threat-command/packs';

type KeyedPart = {
  states: readonly Pick<VisualPartV1['states'][number], 'transitionKey' | 'finishKey'>[];
  transitions: readonly Pick<VisualPartV1['transitions'][number], 'fromKey' | 'toKey'>[];
};

/** What a part shows: a real state, or a transition (an index into `transitions`). */
export type Shown = { kind: 'state'; index: number } | { kind: 'transition'; index: number };

/** The transition to play when a part goes from state `from` to `to`, or null for none (EA's `findTransitionForSig(buildTransitionSig(a, b))`). */
export function transitionFor(part: KeyedPart, from: number, to: number): number | null {
  const a = part.states[from]?.transitionKey ?? null;
  const b = part.states[to]?.transitionKey ?? null;
  if (a === null || b === null || from === to) return null;
  const i = part.transitions.findIndex((t) => t.fromKey === a && t.toKey === b);
  return i < 0 ? null : i;
}

export class StateMachine {
  /** What is shown now; null before the first request. */
  shown: Shown | null = null;
  /** The real state held back until the transition (or the state being allowed to finish) completes. */
  next: number | null = null;

  constructor(private readonly part: KeyedPart) {}

  /** Index of the real state the part is in, or the one the transition leads to. */
  get stateIndex(): number {
    if (this.shown === null) return -1;
    return this.shown.kind === 'state' ? this.shown.index : (this.next ?? -1);
  }

  private currentKey(): string | null {
    // a transition state has no key of its own (EA clears them)
    return this.shown !== null && this.shown.kind === 'state' ? (this.part.states[this.shown.index]?.transitionKey ?? null) : null;
  }

  /**
   * The condition bits chose real state `wanted`. Returns true when the shown picture changed. `animationComplete` is whether the animation now playing has finished (a state without an
   * animation counts as complete, as `isAnimationComplete` says for a model with none).
   */
  request(wanted: number, animationComplete: boolean): boolean {
    if (wanted < 0 || wanted >= this.part.states.length) return false;
    const cur = this.shown;
    let nextState: number | null = null;
    let show: Shown = { kind: 'state', index: wanted };
    if (cur !== null) {
      const isCur = cur.kind === 'state' && cur.index === wanted;
      // the requested state is the current one and nothing is pending, or it is the pending one: nothing to do
      if ((isCur && this.next === null) || this.next === wanted) return false;
      const want = this.part.states[wanted] as KeyedPart['states'][number];
      const curKey = this.currentKey();
      if (!isCur && want.finishKey !== null && want.finishKey === curKey && !animationComplete) {
        // allow-to-finish: keep playing the current state, then switch
        this.next = wanted;
        return false;
      }
      if (!isCur && curKey !== null && want.transitionKey !== null && cur.kind === 'state') {
        const t = transitionFor(this.part, cur.index, wanted);
        if (t !== null) { nextState = wanted; show = { kind: 'transition', index: t }; }
      }
    }
    this.shown = show;
    this.next = nextState;
    return true;
  }

  /** Once the shown animation has completed, a pending real state takes over. Returns true when the shown picture changed. */
  tick(animationComplete: boolean): boolean {
    if (this.shown === null || this.next === null || !animationComplete) return false;
    const n = this.next;
    this.next = null;
    this.shown = { kind: 'state', index: n };
    return true;
  }
}
