// The score screen's footer holds up to six actions; on a 390px phone they ran off the panel. Under 760px they are two columns that may shrink, with Main menu across both.
// The browser is the proof that it fits; this fails by name if the rules that make it fit are dropped.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../src/ui/theme2050/replays.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ');
const narrow = css.match(/@media \(max-width: 760px\) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/)?.[1] ?? '';
const foot = '.sh-score .sh-sheet__foot:has([data-act="score-replays"])';
const rule = (sel: string): string => { const at = narrow.indexOf(`${sel} {`); return at < 0 ? '' : narrow.slice(at + sel.length + 2, narrow.indexOf('}', at)); };

describe('the score screen footer on a narrow screen', () => {
  it('lays its actions in two columns that can shrink to the panel', () => {
    expect(rule(foot)).toContain('display: grid');
    expect(rule(foot)).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
  });

  it('drops the spacer and gives Main menu the whole row', () => {
    expect(rule(`${foot} .sh-grow`)).toContain('display: none');
    expect(rule(`${foot} [data-act="score-menu"]`)).toContain('grid-column: 1 / -1');
  });
});
