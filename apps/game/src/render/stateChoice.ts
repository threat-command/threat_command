// Visual-state choice: a port of EA's SparseMatchFinder::findBestInfoSlow (plan 3.7, 11.2). Pure: no Babylon, no DOM.
//
// A part's states each carry `conditions`, an OR of AND-sets of model-condition names. The current object has a set of
// condition bits (the snapshot's four u32 words). EA picks the alternative with the MOST required bits that are set; a
// tie goes to the alternative with the FEWEST required bits that are not set (so `frontCrushed` alone beats
// `frontCrushed + backCrushed` when only front is crushed). Candidates are scanned in state order and, inside a state,
// alternatives from last to first; an equal candidate never replaces an earlier one. `ignoreConditions` are cleared
// from the flags before matching. When nothing matches, the part's default state is used.
import { CONDITION_WORDS, MODEL_CONDITIONS } from '@threat-command/packs/sim';

const INDEX: ReadonlyMap<string, number> = new Map(MODEL_CONDITIONS.map((n, i) => [n, i]));

export function popcount32(x: number): number {
  let v = x >>> 0;
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Condition bit words for a list of names. Unknown names are counted, never dropped silently. */
export function maskOf(names: readonly string[]): { words: Uint32Array; unknown: string[] } {
  const words = new Uint32Array(CONDITION_WORDS);
  const unknown: string[] = [];
  for (const n of names) {
    const i = INDEX.get(n);
    if (i === undefined) { unknown.push(n); continue; }
    words[i >> 5] = ((words[i >> 5] ?? 0) | (1 << (i & 31))) >>> 0;
  }
  return { words, unknown };
}

/** Names of the bits set in a condition word array. */
export function namesOf(words: ArrayLike<number>): string[] {
  const out: string[] = [];
  for (let i = 0; i < MODEL_CONDITIONS.length; i++) if (((words[i >> 5] ?? 0) >>> (i & 31)) & 1) out.push(MODEL_CONDITIONS[i] as string);
  return out;
}

export interface StateLike { conditions: readonly (readonly string[])[] }
export interface PartLike { states: readonly StateLike[]; defaultState: number; ignoreConditions: readonly string[] }

interface Alt { state: number; yes: Uint32Array; unknown: number }
export interface CompiledPart { alts: Alt[]; ignore: Uint32Array; defaultState: number }

/** Compiles a part once (scan order: states ascending, alternatives last to first). */
export function compilePart(part: PartLike): CompiledPart {
  const alts: Alt[] = [];
  part.states.forEach((s, state) => {
    for (let i = s.conditions.length - 1; i >= 0; i--) {
      const { words, unknown } = maskOf(s.conditions[i] as readonly string[]);
      alts.push({ state, yes: words, unknown: unknown.length });
    }
  });
  return { alts, ignore: maskOf(part.ignoreConditions).words, defaultState: part.states.length === 0 ? -1 : (part.defaultState >= 0 && part.defaultState < part.states.length ? part.defaultState : 0) };
}

/** Index of the state to show for the given condition words (`flags`), or the default state when no alternative exists. */
export function chooseState(c: CompiledPart, flags: ArrayLike<number>): number {
  let best = -1;
  let bestYes = 0; // want to maximize
  let bestExtraneous = 999; // want to minimize
  for (const alt of c.alts) {
    let yesMatch = 0;
    let extraneous = alt.unknown; // a required bit no object can have is a required bit that is not set
    for (let w = 0; w < CONDITION_WORDS; w++) {
      const bits = ((flags[w] ?? 0) & ~(c.ignore[w] ?? 0)) >>> 0;
      const yes = alt.yes[w] ?? 0;
      yesMatch += popcount32(bits & yes);
      extraneous += popcount32(~bits & yes);
    }
    if (yesMatch > bestYes || (yesMatch >= bestYes && extraneous < bestExtraneous)) {
      best = alt.state;
      bestYes = yesMatch;
      bestExtraneous = extraneous;
    }
  }
  return best >= 0 ? best : c.defaultState;
}
