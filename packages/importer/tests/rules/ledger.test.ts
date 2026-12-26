// The property ledger (plan section 6.6): every source line must end up with a disposition, and the one that
// does not is named by file and line.
import { describe, expect, it } from 'vitest';
import { createCursor } from '../../src/rules/cursor';
import { createLedger } from '../../src/rules/ledger';
import { entryOf, lineOf, load } from './source/helpers';

const WEAPON = [
  'Weapon Gun',
  '  AttackRange = 100',
  '  ClipSize = 3',
  '  DamageType = ARMOR_PIERCING',
  '  FireSound = Boom',
  '  PrimaryDamage = 40',
  '  DeathType = NORMAL',
  'End',
  '',
].join('\n');

describe('M2A property ledger', () => {
  it('M2A-G01 a mapper that takes two fields, routes three and never touches the sixth leaves exactly that line unaccounted, with its file:line', async () => {
    const src = await load({ 'weapon.ini': WEAPON });
    const ledger = createLedger();
    const cur = createCursor(entryOf(src, 'weapon', 'Gun'), ledger);
    cur.take('AttackRange');
    cur.take('ClipSize');
    for (const key of ['DamageType', 'FireSound', 'PrimaryDamage']) ledger.mark(src.properties.find((p) => p.key === key)!.file, src.properties.find((p) => p.key === key)!.line, 'unmapped');
    const summary = ledger.summary(src);
    expect(summary.total).toBe(6);
    expect(summary.by).toEqual({ native: 2, unmapped: 3, skin: 0, superseded: 0 });
    expect(summary.unaccounted).toEqual([{ file: 'Data\\INI\\weapon.ini', line: lineOf(WEAPON, 'DeathType'), key: 'DeathType', store: 'weapon' }]);
    expect(lineOf(WEAPON, 'DeathType')).toBe(7);
  });

  it('M2A-G02 with nothing marked every property is unaccounted; the ledger starts empty', async () => {
    const src = await load({ 'weapon.ini': WEAPON });
    const summary = createLedger().summary(src);
    expect(summary.unaccounted).toHaveLength(6);
    expect(summary.by).toEqual({ native: 0, unmapped: 0, skin: 0, superseded: 0 });
  });

  it('M2A-G03 a line the resolver reports as superseded is accounted once the build marks it', async () => {
    const text = 'Weapon Twice\n  AttackRange = 1\n  AttackRange = 2\nEnd\n';
    const src = await load({ 'weapon.ini': text });
    const ledger = createLedger();
    createCursor(entryOf(src, 'weapon', 'Twice'), ledger).take('AttackRange'); // takes the winner
    expect(ledger.summary(src).unaccounted.map((p) => p.line)).toEqual([2]);
    for (const s of src.superseded) ledger.mark(s.file, s.line, 'superseded');
    const summary = ledger.summary(src);
    expect(summary.unaccounted).toEqual([]);
    expect(summary.by).toEqual({ native: 1, unmapped: 0, skin: 0, superseded: 1 });
  });

  it('M2A-G04 a line marked native by one entry and unmapped by another counts once, as native', async () => {
    const src = await load({ 'weapon.ini': 'Weapon A\n  AttackRange = 1\nEnd\n' });
    const p = src.properties[0]!;
    const ledger = createLedger();
    ledger.mark(p.file, p.line, 'unmapped');
    ledger.mark(p.file, p.line, 'native');
    ledger.mark(p.file, p.line, 'native');
    ledger.mark(p.file, p.line, 'superseded');
    expect(ledger.summary(src).by).toEqual({ native: 1, unmapped: 0, skin: 0, superseded: 0 });
    expect(ledger.summary(src).total).toBe(1);
  });

  it('M2A-G05 the best disposition is native, then unmapped, then skin, then superseded', async () => {
    const src = await load({ 'weapon.ini': 'Weapon A\n  K1 = 1\n  K2 = 2\n  K3 = 3\nEnd\n' });
    const ledger = createLedger();
    const [a, b, c] = src.properties;
    ledger.mark(a!.file, a!.line, 'skin');
    ledger.mark(a!.file, a!.line, 'superseded');
    ledger.mark(b!.file, b!.line, 'superseded');
    ledger.mark(b!.file, b!.line, 'unmapped');
    ledger.mark(c!.file, c!.line, 'superseded');
    expect(ledger.disposition(a!.file, a!.line)).toBe('skin');
    expect(ledger.disposition(b!.file, b!.line)).toBe('unmapped');
    expect(ledger.disposition(c!.file, c!.line)).toBe('superseded');
    expect(ledger.summary(src).by).toEqual({ native: 0, unmapped: 1, skin: 1, superseded: 1 });
  });

  it('M2A-G06 marks for lines that are not properties of the source are ignored', async () => {
    const src = await load({ 'weapon.ini': 'Weapon A\n  K1 = 1\nEnd\n' });
    const ledger = createLedger();
    ledger.mark('Data\\INI\\other.ini', 99, 'native');
    expect(ledger.summary(src).by.native).toBe(0);
    expect(ledger.summary(src).unaccounted).toHaveLength(1);
  });
});
