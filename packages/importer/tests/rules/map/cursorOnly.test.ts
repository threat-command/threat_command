// A mapper must read the resolved entry only through its cursor, so the property ledger sees every read (plan 6.5/6.6).
// The entry handed to the mapper has `fields` and `blocks` rigged to throw: a mapper that reaches past the cursor
// for a raw field or block dies; one that stays inside the cursor (and the entry's name, source and module list)
// produces the same result as with the plain entry.
import { describe, expect, it } from 'vitest';
import type { EntryKind } from '../../../src/rules/contracts';
import { MAPPERS } from '../../../src/rules/map/index';
import { FIXTURES, OPTS } from './fixtures';
import { createTestCursor, entryFrom, makeCtx } from './helpers';

describe('mappers read through the cursor only', () => {
  for (const [kind, text] of FIXTURES) {
    it(`${kind}: same result when the entry's raw fields and blocks cannot be touched`, () => {
      const plain = entryFrom(kind, text);
      const c1 = makeCtx(OPTS);
      const expected = MAPPERS[kind](createTestCursor(plain, c1.ctx.modules).cursor, c1.ctx);

      const rigged = entryFrom(kind, text);
      const t = createTestCursor(rigged, makeCtx(OPTS).ctx.modules); // the test cursor captures the raw data first
      for (const prop of ['fields', 'blocks'] as const) {
        Object.defineProperty(rigged, prop, { get() { throw new Error(`mapper read entry.${prop} directly`); } });
      }
      const c2 = makeCtx(OPTS);
      const actual = MAPPERS[kind as EntryKind](t.cursor, c2.ctx);

      expect(actual).toEqual(expected);
      expect(t.unaccounted()).toEqual([]);
    });
  }
});
