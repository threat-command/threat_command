// The Objects tool's heading names the object that will be placed, and follows the pick: it was written once, when the list was built, and went on naming the first object.
import { afterEach, describe, expect, it } from 'vitest';
import type { EditorState } from '../../src/editor/api';
import { ToolsPanel } from '../../src/editor/ui/toolsPanel';

class El {
  children: (El | string)[] = [];
  textContent = ''; className = ''; hidden = false;
  setAttribute(): void { /* not read here */ }
  addEventListener(): void { /* not clicked here */ }
  append(...k: (El | string)[]): void { this.children.push(...k); }
  get firstElementChild(): El | null { return this.children.find((c): c is El => c instanceof El) ?? null; }
}
const g = globalThis as { document?: unknown };
const before = g.document;
afterEach(() => { g.document = before; });

const headings = (e: El): string[] => [...(e.className === 'ed-field__label' ? [e.textContent] : []), ...e.children.flatMap((c) => (c instanceof El ? headings(c) : []))];

describe('the object browser', () => {
  it('names the object picked now, not the one picked when the list was built', () => {
    g.document = { createElement: () => new El() };
    const state = (template: string) => ({ options: { template }, templates: { supply: ['fx.SupplyDock'], tech: [], props: ['u2050.prop.TreeOak'], other: [] } }) as unknown as EditorState;
    const updates: ((s: EditorState) => void)[] = [];
    const build = (ToolsPanel.prototype as unknown as { templates(this: unknown, s: EditorState): El }).templates;
    const panel = build.call({ setters: updates, opt: () => {} }, state('fx.SupplyDock'));
    updates.forEach((update) => update(state('u2050.prop.TreeOak')));
    expect(headings(panel)).toEqual(['Object: Tree Oak (prop)']);
  });
});
