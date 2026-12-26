// The Ways to win page (content/help/u2050/victory.md) and the `victory` rules kind it reads: the win rules of the sim (VICTORY_RULES), so the page states the hold time as a token.
import { describe, expect, it } from 'vitest';
import { helpBook, rulesLookup, withVictoryRules } from '../../src/help/helpBook';
import { resolveRulesToken } from '@threat-command/client/ui/helpModel';
import type { HelpBlock, HelpRun } from '@threat-command/client/ui/helpModel';

const words = (runs: readonly HelpRun[]): string => runs.map((r) => r.text).join('');
const lines = (blocks: readonly HelpBlock[]): string[] => blocks.flatMap((b) => (b.kind === 'list' ? b.items.map(words) : b.kind === 'para' || b.kind === 'heading' ? [words(b.runs)] : []));

describe('the victory rules kind', () => {
  const rules = withVictoryRules(rulesLookup({}));

  it('reads the domination hold and the decapitation rule from VICTORY_RULES', () => {
    expect(rules('victory', 'rules')).toEqual({ dominationHoldSeconds: 180, dominationHoldMinutes: 3, decapitation: 'anyHq' });
  });

  it('fills a victory token with its number', () => {
    expect(resolveRulesToken('victory/rules/dominationHoldMinutes', rules)).toEqual({ ok: true, text: '3' });
  });

  it('passes every shipped kind through unchanged', () => {
    const shipped = withVictoryRules(rulesLookup({ 'objects.json': { entries: [{ id: 'u2050.Warden' }] } }));
    expect(shipped('objects', 'u2050.Warden')).toEqual({ id: 'u2050.Warden' });
    expect(shipped('objects', 'u2050.Nothing')).toBeUndefined();
    expect(shipped('victory', 'other')).toBeUndefined();
  });
});

describe('the Ways to win page', () => {
  it('is the manual\'s second page, after Basics, with every token filled', async () => {
    const book = await helpBook();
    expect(book.problems).toEqual([]);
    const order = book.topics().filter((t) => t.group === null).map((t) => t.id);
    expect(order.slice(0, 3)).toEqual(['basics', 'victory', 'controls']);
    expect(book.topic('victory')?.title).toBe('Ways to win');
  });

  it('states the domination hold in minutes, from the rules', async () => {
    const text = lines((await helpBook()).topic('victory')?.blocks ?? []).join('\n');
    expect(text).toContain('holds every objective on the map for 3 minutes without a break');
    expect(text).toContain('Surrender');
    expect(text).toContain('Command Hub (Argent)');
  });
});
