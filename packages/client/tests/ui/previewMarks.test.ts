// The skirmish preview's supply and tech markers (EA MapUtil.cpp ParseObjectDataChunk): which placements get an icon, and where.
import { describe, expect, it } from 'vitest';
import { PREVIEW_MARK_SIZE, previewMarks } from '../../src/ui/previewMarks';

const KINDS: Record<string, string[]> = {
  'x.Dock': ['structure', 'supplySourceOnPreview', 'supplySource'],
  'x.Pile': ['structure', 'supplySourceOnPreview', 'supplySource'],
  'x.Derrick': ['structure', 'capturable', 'techBuilding'],
  'x.Both': ['techBuilding', 'supplySourceOnPreview'],
  'x.Warehouse': ['structure', 'supplySource'], // a supply source the preview does not show (no SUPPLY_SOURCE_ON_PREVIEW)
  'x.Tree': ['shrubbery'],
};
const kindsOf = (t: string): string[] | undefined => KINDS[t];
const at = (object: string, x: number, y: number) => ({ object, position: [x, y, 0] as const });

describe('previewMarks', () => {
  it('puts a supply icon on every preview supply source and a tech icon on every tech building, in file order', () => {
    const m = previewMarks([at('x.Dock', 10, 20), at('x.Tree', 1, 1), at('x.Derrick', 30, 40), at('x.Pile', 50, 60), at('x.Dock', 70, 80)], kindsOf);
    expect(m.supplies).toEqual([{ x: 10, y: 20 }, { x: 50, y: 60 }, { x: 70, y: 80 }]);
    expect(m.tech).toEqual([{ x: 30, y: 40 }]);
  });

  it('counts a template with both kinds once, as tech (EA\'s else-if chain)', () => {
    const m = previewMarks([at('x.Both', 5, 6)], kindsOf);
    expect(m.tech).toEqual([{ x: 5, y: 6 }]);
    expect(m.supplies).toEqual([]);
  });

  it('ignores a supply source without SUPPLY_SOURCE_ON_PREVIEW and a template the ruleset does not know', () => {
    const m = previewMarks([at('x.Warehouse', 1, 2), at('x.Nope', 3, 4)], kindsOf);
    expect(m).toEqual({ supplies: [], tech: [] });
  });

  it('keeps EA\'s marker size', () => {
    expect(PREVIEW_MARK_SIZE).toBe(15);
  });
});
