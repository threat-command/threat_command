import { describe, expect, it } from 'vitest';
import { sortedRecord, stableJson } from '../src/json';

describe('stableJson', () => {
  it('sorts the keys of record-like maps', () => {
    const out = stableJson({ bindings: sortedRecord({ zh_b: 1, zh_a: 2, Zh_c: 3 }) });
    expect(Object.keys(JSON.parse(out).bindings)).toEqual(['Zh_c', 'zh_a', 'zh_b']);
  });

  it('keeps the key order of schema objects as constructed', () => {
    const out = stableJson({ schema: 'x', id: 'y', a: 1, parts: [] });
    expect(Object.keys(JSON.parse(out))).toEqual(['schema', 'id', 'a', 'parts']);
    const other = stableJson({ parts: [], a: 1, id: 'y', schema: 'x' });
    expect(Object.keys(JSON.parse(other))).toEqual(['parts', 'a', 'id', 'schema']);
  });

  it('sorts a Map the same way as sortedRecord', () => {
    const m = new Map([['b', 1], ['a', 2]]);
    expect(stableJson(m)).toBe(stableJson(sortedRecord({ b: 1, a: 2 })));
  });

  it('sorts nested records and leaves array order alone', () => {
    const out = stableJson({ list: [3, 1, 2], rec: sortedRecord({ y: sortedRecord({ b: 1, a: 1 }), x: 0 }) });
    expect(out).toBe('{\n  "list": [\n    3,\n    1,\n    2\n  ],\n  "rec": {\n    "x": 0,\n    "y": {\n      "a": 1,\n      "b": 1\n    }\n  }\n}\n');
  });

  it('ends with exactly one trailing newline and uses 2-space indent', () => {
    const out = stableJson({ a: [1, { b: null }] });
    expect(out.endsWith('}\n')).toBe(true);
    expect(out.endsWith('\n\n')).toBe(false);
    expect(out).toBe('{\n  "a": [\n    1,\n    {\n      "b": null\n    }\n  ]\n}\n');
  });

  it('is identical across two runs and for structurally equal input', () => {
    const make = () => ({ schema: 's', n: [0.1, 1e21, -0, 1.5], rec: sortedRecord({ b: 'x', a: 'y' }) });
    expect(stableJson(make())).toBe(stableJson(make()));
  });

  it('writes numbers with Number#toString and -0 as 0', () => {
    expect(stableJson([0.1, 1e21, -0, 1e-7])).toBe('[\n  0.1,\n  1e+21,\n  0,\n  1e-7\n]\n');
  });

  it('writes empty containers compactly', () => {
    expect(stableJson({ a: [], b: {}, c: sortedRecord({}) })).toBe('{\n  "a": [],\n  "b": {},\n  "c": {}\n}\n');
  });

  it('omits undefined object fields but rejects undefined elsewhere', () => {
    expect(stableJson({ a: 1, b: undefined })).toBe('{\n  "a": 1\n}\n');
    expect(() => stableJson([undefined])).toThrow(/unsupported undefined at \$\[0\]/);
  });

  it('rejects NaN, Infinity and binary data', () => {
    expect(() => stableJson({ x: NaN })).toThrow(/non-finite/);
    expect(() => stableJson({ x: Infinity })).toThrow(/non-finite/);
    expect(() => stableJson({ x: new Uint8Array(1) })).toThrow(/binary/);
  });

  it('escapes strings like JSON.stringify', () => {
    expect(stableJson('a"b\n')).toBe('"a\\"b\\n"\n');
  });
});
