// Owner: render. Wraps the few GL calls that allocate or compile, on one WebGL context, so the flight recorder can say what arrived just before a loss: each texture upload (what, size,
// format, bytes), each renderbuffer, each program link. Draw calls and state changes are NOT wrapped (they run hundreds of times a frame); the wrapped calls run a few dozen times a
// second at most, and only while assets stream in. Results and arguments pass through untouched.
import { chainBytes, formatName, imageBytes } from './glFormats';

export interface GlSink {
  now(): number;
  /** A texture or renderbuffer was allocated or filled. `bytes` null: unknown format. */
  alloc(kind: 'tex' | 'rb', data: { api: string; label: string | null; w: number; h: number; format: string; bytes: number | null; levels: number; empty: boolean; call: string }): void;
  shader(kind: 'link' | 'compile', ms: number): void;
  /** `loseContext()` was called on this context by the page. */
  forced(): void;
  /** What the texture currently bound to `target` is (an asset url or a name), or null. Called only when an upload happens. */
  label(target: number, source: unknown): string | null;
}

type Fn = (...args: never[]) => unknown;
type GlLike = Record<string, unknown>;

const BINDING_FOR: Record<number, string> = { 0x0de1: 'TEXTURE_BINDING_2D', 0x8513: 'TEXTURE_BINDING_CUBE_MAP', 0x8c1a: 'TEXTURE_BINDING_2D_ARRAY', 0x806f: 'TEXTURE_BINDING_3D' };

const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

/** The pixel size of an image source (`ImageBitmap`, canvas, image, video), or null. */
function sourceSize(s: unknown): { w: number; h: number } | null {
  const o = s as { width?: number; height?: number; videoWidth?: number; videoHeight?: number } | null;
  if (o === null || typeof o !== 'object') return null;
  const w = o.videoWidth ?? o.width;
  const h = o.videoHeight ?? o.height;
  return typeof w === 'number' && typeof h === 'number' ? { w, h } : null;
}

/** Instruments `gl` once. Safe on a context that lacks a call (WebGL1) or a test double. */
export function instrumentGl(gl: GlLike, api: string, sink: GlSink): void {
  if (gl.__genFlight === true) return;
  gl.__genFlight = true;
  const wrap = (name: string, make: (orig: Fn) => Fn): void => {
    const orig = gl[name];
    if (typeof orig !== 'function') return;
    const bound = (orig as Fn).bind(gl) as Fn;
    gl[name] = make(bound);
  };
  const safe = (f: () => void): void => { try { f(); } catch { /* the recorder never breaks a draw */ } };
  const label = (target: number, source?: unknown): string | null => { try { return sink.label(target, source); } catch { return null; } };

  // texImage2D(target, level, internalformat, width, height, border, format, type, data | offset)   or   (target, level, internalformat, format, type, source)
  wrap('texImage2D', (orig) => ((...a: unknown[]) => {
    const r = (orig as (...x: unknown[]) => unknown)(...a);
    safe(() => {
      if (num(a[1]) !== 0) return;
      const six = a.length <= 6;
      const size = six ? sourceSize(a[5]) : { w: num(a[3]), h: num(a[4]) };
      if (size === null) return;
      const ifmt = num(a[2]);
      sink.alloc('tex', { api, label: label(num(a[0]), six ? a[5] : undefined), w: size.w, h: size.h, format: formatName(ifmt), bytes: imageBytes(ifmt, size.w, size.h), levels: 1, empty: !six && (a[8] === null || a[8] === undefined), call: 'texImage2D' });
    });
    return r;
  }) as Fn);

  // texStorage2D(target, levels, internalformat, width, height): the immutable storage Babylon uses for compressed and mipmapped textures
  wrap('texStorage2D', (orig) => ((...a: unknown[]) => {
    const r = (orig as (...x: unknown[]) => unknown)(...a);
    safe(() => {
      const ifmt = num(a[2]);
      sink.alloc('tex', { api, label: label(num(a[0])), w: num(a[3]), h: num(a[4]), format: formatName(ifmt), bytes: chainBytes(ifmt, num(a[3]), num(a[4]), Math.max(1, num(a[1]))), levels: num(a[1]), empty: true, call: 'texStorage2D' });
    });
    return r;
  }) as Fn);

  // texStorage3D(target, levels, internalformat, width, height, depth): array textures
  wrap('texStorage3D', (orig) => ((...a: unknown[]) => {
    const r = (orig as (...x: unknown[]) => unknown)(...a);
    safe(() => {
      const ifmt = num(a[2]);
      const per = chainBytes(ifmt, num(a[3]), num(a[4]), Math.max(1, num(a[1])));
      sink.alloc('tex', { api, label: label(num(a[0])), w: num(a[3]), h: num(a[4]), format: `${formatName(ifmt)} x${num(a[5])}`, bytes: per === null ? null : per * num(a[5]), levels: num(a[1]), empty: true, call: 'texStorage3D' });
    });
    return r;
  }) as Fn);

  // compressedTexImage2D(target, level, internalformat, width, height, border, data)
  wrap('compressedTexImage2D', (orig) => ((...a: unknown[]) => {
    const r = (orig as (...x: unknown[]) => unknown)(...a);
    safe(() => {
      if (num(a[1]) !== 0) return;
      const ifmt = num(a[2]);
      const d = a[6] as { byteLength?: number } | number | undefined;
      const given = typeof d === 'number' ? d : d?.byteLength;
      sink.alloc('tex', { api, label: label(num(a[0])), w: num(a[3]), h: num(a[4]), format: formatName(ifmt), bytes: imageBytes(ifmt, num(a[3]), num(a[4])) ?? given ?? null, levels: 1, empty: false, call: 'compressedTexImage2D' });
    });
    return r;
  }) as Fn);

  // renderbufferStorage(target, internalformat, width, height) / renderbufferStorageMultisample(target, samples, internalformat, width, height)
  wrap('renderbufferStorage', (orig) => ((...a: unknown[]) => {
    const r = (orig as (...x: unknown[]) => unknown)(...a);
    safe(() => sink.alloc('rb', { api, label: null, w: num(a[2]), h: num(a[3]), format: formatName(num(a[1])), bytes: imageBytes(num(a[1]), num(a[2]), num(a[3])), levels: 1, empty: true, call: 'renderbufferStorage' }));
    return r;
  }) as Fn);
  wrap('renderbufferStorageMultisample', (orig) => ((...a: unknown[]) => {
    const r = (orig as (...x: unknown[]) => unknown)(...a);
    safe(() => {
      const per = imageBytes(num(a[2]), num(a[3]), num(a[4]));
      sink.alloc('rb', { api, label: null, w: num(a[3]), h: num(a[4]), format: `${formatName(num(a[2]))} x${num(a[1])}`, bytes: per === null ? null : per * Math.max(1, num(a[1])), levels: 1, empty: true, call: 'renderbufferStorageMultisample' });
    });
    return r;
  }) as Fn);

  wrap('linkProgram', (orig) => ((...a: unknown[]) => {
    const t0 = sink.now();
    const r = (orig as (...x: unknown[]) => unknown)(...a);
    safe(() => sink.shader('link', sink.now() - t0));
    return r;
  }) as Fn);
  wrap('compileShader', (orig) => ((...a: unknown[]) => {
    const t0 = sink.now();
    const r = (orig as (...x: unknown[]) => unknown)(...a);
    safe(() => sink.shader('compile', sink.now() - t0));
    return r;
  }) as Fn);

  // loseContext on the extension object: a loss the page asked for is not a loss the browser inflicted
  wrap('getExtension', (orig) => ((...a: unknown[]) => {
    const ext = (orig as (...x: unknown[]) => unknown)(...a) as { loseContext?: () => void; __genFlight?: boolean } | null;
    if (a[0] === 'WEBGL_lose_context' && ext !== null && typeof ext === 'object' && typeof ext.loseContext === 'function' && ext.__genFlight !== true) {
      const real = ext.loseContext.bind(ext);
      try {
        Object.defineProperty(ext, '__genFlight', { value: true });
        ext.loseContext = (): void => { safe(() => sink.forced()); real(); };
      } catch { /* a frozen extension object: the loss is then counted as the browser's */ }
    }
    return ext;
  }) as Fn);
}

/** The WebGLTexture bound to `target` right now (GL-side state, served from the browser's own cache), for resolving an upload to the asset behind it. */
export function boundTexture(gl: GlLike, target: number): unknown {
  const name = BINDING_FOR[target];
  const get = gl.getParameter;
  if (name === undefined || typeof get !== 'function') return null;
  const pname = gl[name];
  return typeof pname === 'number' ? (get as (p: number) => unknown).call(gl, pname) : null;
}
