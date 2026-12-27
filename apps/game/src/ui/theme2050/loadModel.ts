// The load screen's progress as data (WP-4F): the steps a 2050 skirmish goes through between Start and the first frame, each a share of the bar, and the step a progress
// message belongs to. The map steps are the shell's own; the terrain, objects and roads messages are the App's (`render/mapLayer.ts`); Starting is `beginRulesSkirmishOn`'s last.
// The bar only moves forward. Pure.

import { clockOf } from '../../sim/inProgress';

export type LoadStep = 'rules' | 'map' | 'terrain' | 'objects' | 'roads' | 'art' | 'start' | 'done';

/** Each step's end on the bar (0..1), in the order they happen. */
export const STEP_END: Readonly<Record<LoadStep, number>> = { rules: 0.05, map: 0.2, terrain: 0.3, objects: 0.45, roads: 0.5, art: 0.9, start: 0.98, done: 1 };
const ORDER: readonly LoadStep[] = ['rules', 'map', 'terrain', 'objects', 'roads', 'art', 'start', 'done'];

/** What the screen says during each step. */
export const STEP_TEXT: Readonly<Record<LoadStep, string>> = {
  rules: 'Reading the rules', map: 'Making the map', terrain: 'Building the terrain', objects: 'Placing the scenery', roads: 'Laying roads', art: 'Loading the art', start: 'Deploying the forces', done: 'Ready',
};

/** `download`: the match's files still on their way, in MB, while the art step waits for them. */
export interface LoadState { step: LoadStep; fraction: number; text: string; download?: { done: number; total: number; files?: { done: number; total: number } } }
export const LOAD_START: LoadState = { step: 'rules', fraction: 0, text: STEP_TEXT.rules };

/** The step a progress message names, or null for a message the screen does not know (it keeps its state). */
export function stepOfMessage(text: string): { step: LoadStep; part: number } | null {
  const objects = /Building objects (\d+)\/(\d+)/.exec(text);
  if (objects !== null) {
    const total = Number(objects[2]);
    return { step: 'objects', part: total > 0 ? Math.min(1, Number(objects[1]) / total) : 1 };
  }
  // the match's art, downloaded on this screen ("Loading art 37/100"), then built once the game is set up ("Preparing art 4/25")
  const art = /Loading art (\d+)\/(\d+)/.exec(text);
  if (art !== null) return { step: 'art', part: Number(art[2]) > 0 ? Math.min(1, Number(art[1]) / Number(art[2])) : 1 };
  const built = /Preparing art (\d+)\/(\d+)/.exec(text);
  if (built !== null) return { step: 'start', part: Number(built[2]) > 0 ? Math.min(1, Number(built[1]) / Number(built[2])) : 1 };
  if (/terrain/i.test(text)) return { step: 'terrain', part: 0 };
  if (/roads|bridges/i.test(text)) return { step: 'roads', part: 0 };
  if (/^Starting/i.test(text)) return { step: 'start', part: 0 };
  return null;
}

/**
 * The state after a step began (`part` of it done, 0..1). A step earlier than the current one (a late message) changes nothing, so the bar never runs backwards; within the
 * current step the larger part wins.
 */
export function advance(s: LoadState, step: LoadStep, part = 0): LoadState {
  const at = ORDER.indexOf(step);
  const now = ORDER.indexOf(s.step);
  if (at < now) return s;
  const begin = at === 0 ? 0 : STEP_END[ORDER[at - 1] as LoadStep];
  const fraction = Math.max(s.fraction, begin + (STEP_END[step] - begin) * Math.max(0, Math.min(1, part)));
  return { step, fraction: step === 'done' ? 1 : Math.min(fraction, STEP_END[step]), text: STEP_TEXT[step] };
}

/** A progress message from the App, applied. A load's replay ("Replaying the saved game 1800/18000", docs/plans/save-load.md) is the start step, and says so. */
export function onMessage(s: LoadState, text: string): LoadState {
  // save/load stage 2: a checkpoint load says so while the worker restores the state (one step, no progress to show)
  if (text === 'Restoring the saved game') {
    const next = advance(s, 'start', 0.5);
    return next.step === 'start' ? { ...next, text: 'Restoring the saved game' } : next;
  }
  const replay = /^Replaying the saved game (\d+)\/(\d+)/.exec(text);
  if (replay !== null) {
    const of = Number(replay[2]);
    const next = advance(s, 'start', of > 0 ? Number(replay[1]) / of : 1);
    return next.step === 'start' ? { ...next, text: 'Replaying the saved game' } : next;
  }
  // "Start in progress": the sim plays the opening before the first frame. It is most of the wait, so it has the whole bar (the one place the bar runs again from the left, with its own words)
  const opening = /^Playing the opening (\d+)\/(\d+)/.exec(text);
  if (opening !== null) {
    const of = Number(opening[2]);
    const part = of > 0 ? Math.max(0, Math.min(1, Number(opening[1]) / of)) : 1;
    const fraction = part > 0 && s.text.startsWith('Playing the opening') ? Math.max(s.fraction, part * STEP_END.start) : part * STEP_END.start;
    return { step: 'start', fraction: Math.min(fraction, STEP_END.start), text: `Playing the opening: ${clockOf(Number(opening[1]))} of ${clockOf(of)}` };
  }
  // after the opening, the screen holds for the art of what it handed over (`App.holdForStartingArt`): its words take over from the opening's, so the count is seen to move
  const forces = /^Loading your forces: (.+)$/.exec(text);
  if (forces !== null) return { step: 'start', fraction: Math.max(s.fraction, STEP_END.start), text: `Loading your forces: ${forces[1]}` };
  // while the opening plays its words and bar stay; the art that finishes preparing meanwhile does not take them back
  if (s.text.startsWith('Playing the opening')) return s;
  const m = stepOfMessage(text);
  if (m === null) return s;
  const next = advance(s, m.step, m.part);
  const mb = /^Loading art .* (\d+) of (\d+) MB(?: · (\d+) of (\d+) files)?$/.exec(text);
  if (mb === null || next.step !== 'art') return next;
  return { ...next, download: { done: Number(mb[1]), total: Number(mb[2]), ...(mb[3] === undefined ? {} : { files: { done: Number(mb[3]), total: Number(mb[4]) } }) } };
}
