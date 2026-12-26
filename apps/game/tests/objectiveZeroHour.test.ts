// Objectives O11 shows nothing new in a Zero Hour match (solar.io: "Limit to 2050 and rollback any changes to zero hour"). Zero Hour packs are not on the test machines, so the
// checks run the UI functions on Zero Hour-shaped data: templates with no `objective` component (an oil derrick pays its holder, a civilian building takes a garrison), and a
// minimap frame of the shape the app hands it in Zero Hour. The app reads objective facts only in the 2050 game (`App.objectiveOf`), so these are the second line, not the only one.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { objectiveFactsOf } from '../src/ui/objectiveModel';
import { Minimap, type MinimapFrame } from '../src/ui/minimap';
import { CURSOR_KINDS, cursorSvg } from '../src/input/cursors';

describe('Zero Hour templates carry no objective facts', () => {
  it('an oil derrick that pays its holder, a garrisonable civilian building and a tech hospital give undefined', () => {
    const derrick = [{ type: 'body', config: { maxHealth: 1000 } }, { type: 'autoDeposit', config: { depositAmount: 200, depositTimingMs: 10000, initialCaptureBonus: 1000 } }];
    const civilian = [{ type: 'body', config: {} }, { type: 'garrison', config: { capacity: 5 } }];
    const hospital = [{ type: 'autoHeal', config: { healingAmount: 2, healingDelayMs: 1000, radius: 50 } }];
    for (const c of [derrick, civilian, hospital]) expect(objectiveFactsOf(c)).toBeUndefined();
  });
});

describe('Zero Hour cursor art', () => {
  it('keeps every cursor main has, with the same art; the capture art is an extra kind only the 2050 game asks for', () => {
    // main d54cab4d7's list, in its order
    const MAIN = ['select', 'move', 'attack', 'attackMove', 'guard', 'enter', 'dock', 'repair', 'salvage', 'rally', 'cannot'] as const;
    expect(CURSOR_KINDS.filter((k) => k !== 'capture')).toEqual([...MAIN]);
    // the enter art a Zero Hour capture shows is main's: a yellow arrow into a doorway
    expect(cursorSvg('enter')).toContain('#ffd84a');
    expect(cursorSvg('enter')).toContain('M5 16h13M14 11l5 5-5 5');
  });
});

// A canvas that records what is drawn on it, so two frames can be compared call for call.
class RecCtx {
  log: string[] = [];
  private rec = (name: string) => (...a: unknown[]): void => { this.log.push(`${name}(${a.map((v) => (typeof v === 'number' ? v.toFixed(2) : String(v))).join(',')})`); };
  putImageData = this.rec('putImageData');
  getImageData(): { data: Uint8ClampedArray } { return { data: new Uint8ClampedArray(0) }; }
  clearRect = this.rec('clearRect'); fillRect = this.rec('fillRect'); drawImage = this.rec('drawImage'); strokeRect = this.rec('strokeRect');
  beginPath = this.rec('beginPath'); arc = this.rec('arc'); stroke = this.rec('stroke'); moveTo = this.rec('moveTo'); lineTo = this.rec('lineTo'); closePath = this.rec('closePath'); fill = this.rec('fill');
  set fillStyle(v: string) { this.log.push(`fillStyle=${v}`); }
  set strokeStyle(v: string) { this.log.push(`strokeStyle=${v}`); }
  set lineWidth(v: number) { this.log.push(`lineWidth=${v}`); }
  set lineJoin(v: string) { this.log.push(`lineJoin=${v}`); }
  set globalAlpha(v: number) { this.log.push(`alpha=${v}`); }
  set imageSmoothingEnabled(_v: boolean) {}
}
class RecCanvas {
  width = 150; height = 150; readonly ctx = new RecCtx();
  getContext(): RecCtx { return this.ctx; }
  addEventListener(): void {}
  removeEventListener(): void {}
  getBoundingClientRect(): { width: number; height: number } { return { width: 150, height: 150 }; }
}

const g = globalThis as unknown as Record<string, unknown>;
let savedDoc: unknown, savedImageData: unknown;
beforeEach(() => {
  savedDoc = g['document']; savedImageData = g['ImageData'];
  g['document'] = { createElement: () => new RecCanvas() };
  g['ImageData'] = class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} };
});
afterEach(() => { g['document'] = savedDoc; g['ImageData'] = savedImageData; });

describe('Zero Hour minimap', () => {
  it('draws a match with structures exactly as main\'s frame (no objectives field) does: square marks, no diamonds', () => {
    const marks = [
      { id: 1, owner: 1, x: 100, y: 100, relation: 'own' as const, structure: true, ghost: false },
      { id: 2, owner: 0, x: 400, y: 300, relation: 'neutral' as const, structure: true, ghost: false }, // an oil derrick nobody holds
      { id: 3, owner: 2, x: 700, y: 600, relation: 'enemy' as const, structure: true, ghost: true },
      { id: 4, owner: 1, x: 120, y: 140, relation: 'own' as const, structure: false, ghost: false },
    ];
    const base: MinimapFrame = { radarOn: true, marks, camera: [], pings: [], tick: 1, colorOf: (p) => (p === 1 ? '#3b82f6' : p === 2 ? '#ef4444' : '#cccccc'), shroud: null };
    const draw = (f: MinimapFrame): { log: string[]; marks: number; objectives: number } => {
      const c = new RecCanvas();
      const m = new Minimap(c as unknown as HTMLCanvasElement, { onLook() {}, onOrder() {} });
      m.setMap({ width: 4, height: 4, data: new Uint8ClampedArray(64) }, { width: 800, height: 800 });
      c.ctx.log = [];
      m.draw(f, 1);
      return { log: c.ctx.log, marks: m.lastMarks, objectives: m.lastObjectives };
    };
    const main = draw(base);
    const zh = draw({ ...base, objectives: new Map() }); // what the app hands the minimap in Zero Hour (`objectiveOf` is undefined for every template)
    expect(zh.log).toEqual(main.log);
    expect(zh.objectives).toBe(0);
    expect(zh.marks).toBe(4);
    expect(zh.log.some((l) => l.startsWith('lineJoin'))).toBe(false); // the diamond pass sets the join; squares never do
    // the 2050 game: the same neutral structure, named an objective, is a diamond instead
    const y2050 = draw({ ...base, objectives: new Map([[2, 'solar']]) });
    expect(y2050.objectives).toBe(1);
    expect(y2050.log).not.toEqual(main.log);
  });
});
