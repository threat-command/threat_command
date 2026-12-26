// The settings export (APP_STANDARDS section 2): export, wipe, import, compare; and a refused file changes nothing.
import { describe, expect, it } from 'vitest';
import { SETTINGS_EXPORT_VERSION, applySettingsExport, buildSettingsExport, isExportedKey, parseSettingsExport } from '../src/settingsExport';

class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length(): number { return this.m.size; }
  key(i: number): string | null { return [...this.m.keys()][i] ?? null; }
  getItem(k: string): string | null { return this.m.get(k) ?? null; }
  setItem(k: string, v: string): void { this.m.set(k, v); }
  removeItem(k: string): void { this.m.delete(k); }
  clear(): void { this.m.clear(); }
  [name: string]: unknown;
}

/** A realistic profile: the included keys with values the game writes (some with awkward bytes), and the keys that must stay behind. */
const INCLUDED: Record<string, string> = {
  'gen.settings.scrollSpeed': '90',
  'gen.settings.gamma': '55',
  'gen.settings.retaliation': '1',
  'gen.settings.alternateMouse.2050': '1',
  'gen.settings.keys.2050': '{"camera.up":["KeyI"],"select.all":["KeyQ","ControlLeft"]}',
  'gen.settings.palette.2050': 'cvd',
  'gen.settings.tips.seen': '["build","power","éclair ☃"]',
  'gen.settings.terms.accepted': '3',
  'gen.audio.volumes': '{"music":25,"sound":80,"voice":60,"musicCurve":2}',
  'gen.ui.res': '1920x1080',
  'gen.2050.firstgame': 'done',
  'gen.2050.challenges': '{"v":1,"best":{"c1":{"medal":"gold","metric":812,"tick":9000,"at":"2026-12-01T10:00:00Z"}}}',
  'gen.2050.setup.last': '{"map":"core:ridge","players":2}',
  'gen.2050.ui.scale': '1.2',
  'gen.2050.setup.queueLimit': '5',
  'gen.music.prefs.2050': '{"shuffle":true}',
  'gen.frontDoor.game': '2050',
  'gen.editor.ui/1': '{"grid":true}',
};
const EXCLUDED: Record<string, string> = {
  'gen.contextResume.history.v1': '[1,2,3]',
  'gen.contextResume.quality.v1': '2',
  'gen.data.source': 'server',
  'gen.zh.data': 'own',
  'gen.tuning.stack/1': '[]',
  'somebody.elses.key': 'x',
};

const fill = (s: Storage, o: Record<string, string>): void => { for (const [k, v] of Object.entries(o)) s.setItem(k, v); };
const dump = (s: Storage): Record<string, string> => { const o: Record<string, string> = {}; for (let i = 0; i < s.length; i++) { const k = s.key(i) as string; o[k] = s.getItem(k) as string; } return o; };

describe('settings export', () => {
  it('round trip: export, wipe, import gives back every included key byte for byte, and the file holds no excluded key', () => {
    const s = new MemStorage();
    fill(s, INCLUDED);
    fill(s, EXCLUDED);
    const file = JSON.stringify(buildSettingsExport(s, 'abc123', new Date('2026-12-20T12:00:00Z')));
    const doc = JSON.parse(file) as { schema: string; version: number; appVersion: string; exportedAt: string; values: Record<string, string> };
    expect(doc.schema).toBe('gen.settings-export/1');
    expect(doc.version).toBe(1);
    expect(doc.appVersion).toBe('abc123');
    expect(doc.exportedAt).toBe('2026-12-20T12:00:00.000Z');
    expect(Object.keys(doc.values).sort()).toEqual(Object.keys(INCLUDED).sort());
    for (const k of Object.keys(EXCLUDED)) expect(file).not.toContain(k);

    s.clear(); // a clean install
    const r = parseSettingsExport(file);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(applySettingsExport(s, r.values)).toBe(Object.keys(INCLUDED).length);
    expect(dump(s)).toEqual(INCLUDED);
  });

  it('the key rule: the keys the game writes are in, machine state is out', () => {
    for (const k of Object.keys(INCLUDED)) expect(isExportedKey(k), k).toBe(true);
    for (const k of Object.keys(EXCLUDED)) expect(isExportedKey(k), k).toBe(false);
  });

  it('a file of a newer or unknown version, or not a settings file at all, is refused and changes nothing', () => {
    const base = { schema: 'gen.settings-export/1', version: 1, appVersion: null, exportedAt: 'x', values: { 'gen.audio.volumes': '{}' } };
    const bad: [string, string, RegExp][] = [
      ['newer version', JSON.stringify({ ...base, schema: 'gen.settings-export/2', version: 2 }), /newer Threat Command/],
      ['version zero', JSON.stringify({ ...base, schema: 'gen.settings-export/0', version: 0 }), /damaged/],
      ['schema and version disagree', JSON.stringify({ ...base, version: 7 }), /damaged/],
      ['other schema', JSON.stringify({ ...base, schema: 'gen.save/2' }), /not a Threat Command settings file/],
      ['not json', 'nope{', /not JSON/],
      ['array', '[]', /not a settings file/],
      ['a key the game does not export', JSON.stringify({ ...base, values: { 'gen.audio.volumes': '{}', 'gen.contextResume.v1': '1' } }), /does not know/],
      ['a non-text value', JSON.stringify({ ...base, values: { 'gen.audio.volumes': 5 } }), /not text/],
      ['no values', JSON.stringify({ ...base, values: null }), /no values/],
    ];
    const s = new MemStorage();
    fill(s, { 'gen.settings.gamma': '10' });
    for (const [name, text, msg] of bad) {
      const r = parseSettingsExport(text);
      expect(r.ok, name).toBe(false);
      if (!r.ok) expect(r.error, name).toMatch(msg);
    }
    expect(dump(s)).toEqual({ 'gen.settings.gamma': '10' });
    expect(SETTINGS_EXPORT_VERSION).toBe(1);
  });
});
