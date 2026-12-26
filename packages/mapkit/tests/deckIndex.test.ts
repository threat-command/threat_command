// The analyser's overpass rule keys on the bridge's `overpass` flag, never on its name (placeholder.overpass.* decks used to be the rule).
import { describe, expect, it } from 'vitest';
import { deckIndexAt } from '../src/analyze/fields';

const deck = (name: string, overpass?: boolean) => ({ from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, scale: 1, minY: -20, maxY: 20, name, ...(overpass === undefined ? {} : { overpass }) });
const under = { x: 50, y: 0 };
const clear = (): boolean => true;
const blocked = (): boolean => false;

describe('deckIndexAt', () => {
  it('lets clear ground under a flagged bridge through, whatever its name', () => {
    expect(deckIndexAt([deck('real.overpass.model', true)], under, clear)).toBe(-1);
  });
  it('still reports the deck where the ground under a flagged bridge is not clear', () => {
    expect(deckIndexAt([deck('real.overpass.model', true)], under, blocked)).toBe(0);
  });
  it('treats an unflagged bridge named placeholder.overpass.x as a plain deck', () => {
    expect(deckIndexAt([deck('placeholder.overpass.x')], under, clear)).toBe(0);
  });
  it('reports a point beside the deck as off it', () => {
    expect(deckIndexAt([deck('d', true)], { x: 50, y: 30 }, blocked)).toBe(-1);
  });
});
