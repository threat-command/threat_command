// Which canvases and WebGL contexts the page made, what each is for, and which the browser took away (flight/canvasRegistry.ts).
import { describe, expect, it } from 'vitest';
import { CanvasRegistry, guessRole, installCanvasTracking, markCanvas } from '../src/flight/canvasRegistry';

const canvas = (w = 100, h = 50, extra: Record<string, unknown> = {}) => ({ width: w, height: h, ...extra });
const gl = () => { const s = { lost: false, isContextLost: () => s.lost }; return s; };

describe('CanvasRegistry', () => {
  it('names canvases by their mark, by the main view\'s id, by a guess from ancestors, and leaves the rest untagged with a creation site', () => {
    let t = 0;
    const reg = new CanvasRegistry(() => (t += 10));
    const main = canvas(4548, 2598, { id: 'scene' });
    const mini = markCanvas(canvas(220, 200), 'minimap-terrain');
    const guessed = canvas(10, 10, { parentElement: { id: 'x', className: 'cameo-bar', width: 0, height: 0 } });
    const plain = canvas(8, 8);
    reg.noteContext(main, 'webgl2', gl());
    reg.noteContext(mini, '2d', {});
    reg.noteContext(guessed, '2d', {});
    reg.noteContext(plain, '2d', {});
    const roles = Object.fromEntries(reg.roleSummary().roles.map((r) => [r.role, r]));
    expect(roles['main-view']).toMatchObject({ created: 1, alive: 1, gl: 1, twoD: 0, megapixels: 11.82 });
    expect(roles['minimap-terrain']).toMatchObject({ twoD: 1, gl: 0 });
    expect(roles['cameo']).toMatchObject({ created: 1 });
    expect(roles['untagged']).toMatchObject({ created: 1 });
    expect(guessRole(main)).toBe('main-view');
    expect(reg.created).toBe(4);
  });

  it('counts a context once however often it is asked for, and not the recorder\'s own probes', () => {
    const reg = new CanvasRegistry(() => 1);
    const c = canvas();
    const g = gl();
    reg.noteContext(c, 'webgl2', g);
    reg.noteContext(c, 'webgl2', g);
    reg.whileProbing(() => reg.noteContext(canvas(1, 1), 'webgl2', gl()));
    expect(reg.glContexts()).toHaveLength(1);
    expect(reg.liveGl()).toBe(1);
    expect(reg.roleSummary().roles.map((r) => r.role)).toEqual(['untagged']);
    expect(reg.facts().filter((f) => f.probe)).toHaveLength(1);
  });

  it('finds a context the browser took without an event by asking it, once', () => {
    let t = 100;
    const reg = new CanvasRegistry(() => t);
    const lost: string[] = [];
    reg.onLost = (c, via) => lost.push(`${c.role}#${c.id}:${via}:${c.silent}`);
    const a = canvas(10, 10, { id: 'scene' });
    const ga = gl();
    const b = canvas();
    reg.noteContext(a, 'webgl2', ga);
    reg.noteContext(b, 'webgl2', gl());
    reg.poll();
    expect(lost).toEqual([]);
    t = 900;
    ga.lost = true;
    reg.poll();
    reg.poll();
    expect(lost).toEqual(['main-view#1:poll:true']);
    expect(reg.liveGl()).toBe(1);
    expect(reg.glContexts()[0]).toMatchObject({ lostAtMs: 900, silent: true, lostNow: true });
  });

  it('records a lost event with the browser\'s message, and a later restore, and an event on an unknown or probe canvas changes nothing', () => {
    let t = 0;
    const reg = new CanvasRegistry(() => (t += 5));
    const c = canvas();
    reg.noteContext(c, 'webgl2', gl());
    reg.noteEvent('lost', c, 'GPU stall');
    reg.noteEvent('lost', c, 'later message');
    reg.noteEvent('restored', c);
    reg.noteEvent('lost', canvas());
    expect(reg.glContexts()[0]).toMatchObject({ lostAtMs: 10, restoredAtMs: 20, statusMessage: 'GPU stall', silent: false });
  });

  it('wraps getContext once, returns what the browser returned, and sees each context', () => {
    const reg = new CanvasRegistry(() => 1);
    const g = gl();
    class Canvas { width = 3; height = 3; getContext(kind: string): unknown { return kind === 'webgl2' ? g : kind === '2d' ? {} : null; } }
    const globals = { HTMLCanvasElement: Canvas } as unknown as Record<string, unknown>;
    expect(installCanvasTracking(reg, globals)).toBe(true);
    expect(installCanvasTracking(reg, globals)).toBe(false); // already wrapped
    const c = new Canvas();
    expect(c.getContext('webgl2')).toBe(g);
    expect(c.getContext('bogus')).toBeNull();
    expect(new Canvas().getContext('2d')).toEqual({});
    expect(reg.created).toBe(2);
    expect(reg.glContexts()).toHaveLength(1);
  });
});
