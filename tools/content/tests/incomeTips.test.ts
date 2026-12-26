// Passive income buildings (solar.io's report 20261025-190612, "it doesn't look like drop pads are doing anything"): the Argent Drop Pad and the Fray Bazaar (the Scrapyard, since cut) were bought and paid nothing. Their Build
// tooltips now say what they pay, and these tests hold the words to the numbers of the components, so a retuned crate or timer cannot leave a stale sentence behind.
import { describe, expect, it } from 'vitest';
import { objectOf, toolchain } from './helpers';

const componentOf = (obj: Record<string, any>, type: string): Record<string, any> => {
  const c = (obj['components'] as { type: string; config: Record<string, any> }[]).find((x) => x.type === type);
  if (c === undefined) throw new Error(`${obj['id']} has no ${type}`);
  return c.config;
};

const stringsOf = (): { key: string; value: string }[] => {
  const file = [...toolchain().all.files.entries()].find(([path]) => path.endsWith('ui/strings/en.json'));
  if (file === undefined) throw new Error('the build writes no ui/strings/en.json');
  return (JSON.parse(file[1]) as { strings: { key: string; value: string }[] }).strings;
};

const tipOf = (key: string): string => {
  const found = stringsOf().find((s) => s.key === key);
  if (found === undefined) throw new Error(`no string ${key}`);
  return found.value;
};

describe('passive income buildings', () => {
  // The Drop Pad's timer and its Cargo Drone delivery are cut with the Cargo Drone (FI-1); the Exchange redesign (plan table, Drop Pad row) brings its income back.

  it('the Chop Shop has no passive income: its tooltip names the Sell Scrap toggle with the exchange numbers', () => {
    const { built } = toolchain();
    const o = objectOf(built, 'u2050.ChopShop');
    expect((o['components'] as { type: string }[]).some((c) => c.type === 'autoDeposit')).toBe(false);
    const ex = componentOf(o, 'exchange');
    expect(ex['source']).toBe('scrap');
    expect(ex['reserve']).toBe(300);
    expect(ex['perSecond']).toBe(10);
    expect(ex['rate']).toBe(0.3);
    expect(tipOf('u2050.cmd_buildchopshop.tip')).toContain('Sell Scrap trades scrap above a reserve of 300 for $0.30 each, 10 a second');
  });

  it('no tooltip promises a timed payment: the Chop Shop sells on a toggle, Kiln has no passive income building, and the Drop Pad pays nothing until its redesign', () => {
    const withNote = stringsOf().filter((s) => s.key.endsWith('.tip') && /(Pays|Earns) \$\d+ every \d+ seconds\./.test(s.value)).map((s) => s.key).sort();
    expect(withNote).toEqual([]);
  });
});
