// The play path may not import the importer, so it carries its own copy of where each skin document lives (storeData.ts SKIN_DOC_PATHS). This pins the copy to the registry.
import { describe, expect, it } from 'vitest';
import { SKIN_DOCS, SKIN_DOC_IDS } from '@threat-command/importer';
import { SKIN_DOC_PATHS } from '@threat-command/client/store/storeData';

describe('SKIN_DOC_PATHS equals the importer registry', () => {
  it('has every document and the same path, keyed or not', () => {
    expect(Object.keys(SKIN_DOC_PATHS).sort()).toEqual([...SKIN_DOC_IDS].sort());
    expect(SKIN_DOC_IDS.length).toBeGreaterThan(9);
    for (const id of SKIN_DOC_IDS) {
      expect(SKIN_DOC_PATHS[id]?.('controlbar'), id).toBe(SKIN_DOCS[id].pathOf('controlbar'));
      expect(SKIN_DOC_PATHS[id]?.(undefined), id).toBe(SKIN_DOCS[id].pathOf(undefined));
    }
  });
});
