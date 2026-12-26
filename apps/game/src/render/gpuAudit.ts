// Owner: render. A GL-level audit of what the engine believes it holds: every Babylon texture, vertex/index/thin-instance buffer, render-target framebuffer and linked program is
// asked of the GL context itself (`isTexture`, `isBuffer`, `isFramebuffer`, `checkFramebufferStatus`, `isProgram`). After a context loss Babylon's own bookkeeping says "ready" for
// resources whose GL object died with the old context; this is the check that does not take Babylon's word for it. Used by the graphics recovery (to know the rebuild worked) and by
// the QA hooks (`__game.gpuAudit()`).
//
// It reads Babylon internals (`_internalTexturesCache`, `_renderTargetWrapperCache`, ...), typed here as the narrow shapes it needs; every read is defensive so a Babylon upgrade that
// renames one shows as "0 checked" in the counts (which the tests assert is not the case) rather than as a throw in the frame loop.
import type { BaseTexture, Engine, Scene } from '@babylonjs/core';

export interface AuditProblem {
  kind: 'texture' | 'buffer' | 'framebuffer' | 'program' | 'postprocess';
  what: string;
}

export interface GpuAudit {
  ok: boolean;
  /** Textures still loading (an upload in flight is not a fault, and not done either: the recovery waits for these to clear). */
  pending: number;
  checked: { textures: number; buffers: number; framebuffers: number; programs: number; postProcesses: number };
  problems: AuditProblem[];
  /** Rebuilds each faulty resource by itself (Babylon's own per-resource rebuild: a texture's `_rebuild`, a buffer's, a render target's, an effect's `_prepareEffect`); the number it touched. Cheaper and safer than a full engine rebuild, which re-queues every texture still loading. */
  repair(): number;
}

interface GlLike {
  isContextLost(): boolean;
  isTexture(t: unknown): boolean;
  isBuffer(b: unknown): boolean;
  isFramebuffer(f: unknown): boolean;
  isProgram(p: unknown): boolean;
  bindFramebuffer(target: number, f: unknown): void;
  checkFramebufferStatus(target: number): number;
  FRAMEBUFFER: number;
  FRAMEBUFFER_COMPLETE: number;
}

interface EngineInternals {
  _gl: GlLike;
  _internalTexturesCache?: { _hardwareTexture?: { underlyingResource?: unknown } | null; source?: number; url?: string; label?: string; width?: number; height?: number; isReady?: boolean }[];
  _renderTargetWrapperCache?: { _framebuffer?: unknown; label?: string; textures?: unknown[] }[];
}

interface BufferLike { getBuffer?: () => { underlyingResource?: unknown } | null; underlyingResource?: unknown }

/** The GL object behind a Babylon buffer wrapper (`VertexBuffer`, `Buffer`, `DataBuffer`) or a raw `WebGLBuffer`. */
function glBufferOf(x: unknown): unknown {
  if (x === null || x === undefined) return null;
  if (typeof WebGLBuffer !== 'undefined' && x instanceof WebGLBuffer) return x;
  const b = x as BufferLike;
  const d = typeof b.getBuffer === 'function' ? b.getBuffer() : b;
  return (d as BufferLike | null)?.underlyingResource ?? null;
}

/** The names a problem list shows: a handful per kind, so a thousand dead buffers do not make a thousand lines. */
const SAMPLE = 6;

/**
 * The internal textures something uses: a scene texture, a material's texture, a render target's, or one of `extra` (the skin containers' own, which belong to no scene until a unit is
 * made). The audit judges only these. A cache entry nothing references (the shell of a load that was lost with its context, a leftover copy) neither needs to be loaded nor can be repaired
 * to any purpose; waiting on it was what held a recovery for 36 seconds.
 */
export function liveInternalTextures(engine: Engine, scene: Scene, extra: Iterable<BaseTexture> = []): Set<unknown> {
  const live = new Set<unknown>();
  const mark = (t: { getInternalTexture?(): unknown } | null | undefined): void => { const it = t?.getInternalTexture?.(); if (it) live.add(it); };
  for (const t of scene.textures) mark(t);
  for (const m of scene.materials) for (const t of m.getActiveTextures()) mark(t);
  for (const t of extra) mark(t);
  for (const w of (engine as unknown as { _renderTargetWrapperCache?: { textures?: unknown[]; _depthStencilTexture?: unknown }[] })._renderTargetWrapperCache ?? []) {
    for (const t of w.textures ?? []) live.add(t);
    if (w._depthStencilTexture) live.add(w._depthStencilTexture);
  }
  return live;
}

export function auditGpu(engine: Engine, scene: Scene, opts: { framebufferStatus?: boolean; extraLive?: () => Iterable<BaseTexture> } = {}): GpuAudit {
  const e = engine as unknown as EngineInternals;
  const gl = e._gl;
  const problems: AuditProblem[] = [];
  const checked = { textures: 0, buffers: 0, framebuffers: 0, programs: 0, postProcesses: 0 };
  const counts: Record<string, number> = {};
  const fixes: (() => void)[] = [];
  const note = (kind: AuditProblem['kind'], what: string, fix?: () => void): void => {
    const n = (counts[kind] = (counts[kind] ?? 0) + 1);
    if (n <= SAMPLE) problems.push({ kind, what });
    if (fix) fixes.push(fix);
  };
  const repair = (): number => { let n = 0; for (const f of fixes) { try { f(); n++; } catch { /* a resource that cannot be rebuilt stays a problem for the next audit */ } } return n; };
  if (gl.isContextLost()) return { ok: false, pending: 0, checked, problems: [{ kind: 'framebuffer', what: 'the GL context is lost' }], repair: () => 0 };

  let pending = 0;
  const live = liveInternalTextures(engine, scene, opts.extraLive?.() ?? []);
  for (const t of e._internalTexturesCache ?? []) {
    if (!live.has(t)) continue;
    checked.textures++;
    if (t.isReady === false) { pending++; continue; }
    const r = t._hardwareTexture?.underlyingResource;
    if (!r || !gl.isTexture(r)) note('texture', `${(t.url ?? t.label ?? `source ${t.source}`).toString().slice(-48)} ${t.width}x${t.height}`, () => (t as unknown as { _rebuild(): void })._rebuild());
  }

  // A custom shader's sampler that holds a texture with no GL object at all (a render target that was disposed while the material still pointed at it): the draw is invalid, the audit above
  // never sees it (it only walks live textures) and nothing can repair it from here. Report 20261103-200546: the terrain stopped drawing and the recovery said "recovered, audit clean".
  for (const m of scene.materials) {
    const held = (m as unknown as { _textures?: Record<string, { getInternalTexture?(): unknown; isReady?(): boolean } | null> })._textures;
    if (m.getClassName() !== 'ShaderMaterial' || held === undefined) continue;
    for (const [sampler, tex] of Object.entries(held)) {
      if (tex && tex.getInternalTexture?.() === null) { checked.textures++; note('texture', `${m.name}.${sampler} samples a texture with no GL object`); }
    }
  }

  const seen = new Set<unknown>();
  const checkBuffer = (x: unknown, what: string, owner?: { _rebuild?(): void }): void => {
    const r = glBufferOf(x);
    const key = r ?? x;
    if (key === null || key === undefined || seen.has(key)) return;
    seen.add(key);
    checked.buffers++;
    if (!r || !gl.isBuffer(r)) note('buffer', what, () => { (x as { _rebuild?(): void })._rebuild?.(); owner?._rebuild?.(); });
  };
  for (const m of scene.meshes) {
    const g = m.geometry as unknown as { getVertexBuffers(): Record<string, unknown> | null; _indexBuffer?: unknown } | null;
    if (g) {
      const vbs = g.getVertexBuffers();
      if (vbs) for (const k of Object.keys(vbs)) checkBuffer(vbs[k], `${m.name}:${k}`, g as { _rebuild?(): void });
      if (g._indexBuffer) checkBuffer(g._indexBuffer, `${m.name}:indices`, g as { _rebuild?(): void });
    }
    const thin = (m as unknown as { _userThinInstanceBuffersStorage?: { vertexBuffers?: Record<string, unknown> } })._userThinInstanceBuffersStorage;
    if (thin?.vertexBuffers) for (const k of Object.keys(thin.vertexBuffers)) checkBuffer(thin.vertexBuffers[k], `${m.name.slice(0, 40)}:${k}`);
    const matrix = (m as unknown as { _thinInstanceDataStorage?: { matrixBuffer?: unknown } })._thinInstanceDataStorage?.matrixBuffer;
    if (matrix) checkBuffer(matrix, `${m.name.slice(0, 40)}:matrices`);
  }

  for (const w of e._renderTargetWrapperCache ?? []) {
    const fb = w._framebuffer;
    if (!fb) continue;
    checked.framebuffers++;
    const rebuildTarget = (): void => (w as unknown as { _rebuild(): void })._rebuild();
    if (!gl.isFramebuffer(fb)) { note('framebuffer', `${w.label ?? 'render target'}: framebuffer object is gone`, rebuildTarget); continue; }
    if (opts.framebufferStatus !== false) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (st !== gl.FRAMEBUFFER_COMPLETE) note('framebuffer', `${w.label ?? 'render target'}: incomplete (0x${st.toString(16)})`, rebuildTarget);
    }
  }
  if (opts.framebufferStatus !== false) engine.wipeCaches(true); // the raw binds above must not leave Babylon's cached binding stale

  const checkEffect = (what: string, effect: AuditedEffect | null | undefined): void => {
    if (!effect) return;
    const fix = (): void => { if (!effect._isDisposed) { effect._pipelineContext = null; effect._prepareEffect?.(); } };
    const fault = effectFault(effect, (p) => gl.isProgram(p));
    if (fault === 'disposed') return; // not a program anything draws with: see `effectFault`
    checked.programs++;
    if (fault !== null && fault !== 'compiling') note('program', `${what}: ${fault}`, fix);
  };
  // only materials of meshes drawn in the last frame: a material nothing draws keeps the effect it once had (its program deleted with it) until it is next used, which compiles a new one
  const drawn = new Set<unknown>();
  for (const m of scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length)) {
    for (const sm of m.subMeshes ?? []) { const mat = sm.getMaterial(); if (mat) drawn.add(mat); }
  }
  for (const mat of drawn as Set<{ name: string; getEffect?(): never }>) checkEffect(mat.name, mat.getEffect?.());
  for (const cam of scene.cameras) {
    for (const pp of (cam as unknown as { _postProcesses?: ({ name: string; getEffect(): never; isReady(): boolean } | null)[] })._postProcesses ?? []) {
      if (!pp) continue;
      checked.postProcesses++;
      checkEffect(`post-process ${pp.name}`, pp.getEffect());
    }
  }
  return { ok: problems.length === 0, pending, checked, problems, repair };
}

/** The parts of a Babylon `Effect` the audit reads. */
export interface AuditedEffect {
  isReady(): boolean;
  _pipelineContext?: { program?: unknown } | null;
  _compilationError?: string;
  _isDisposed?: boolean;
  _prepareEffect?(): void;
}

/**
 * What is wrong with an effect's program, or null. `'disposed'` is not a fault and is never repaired: a material's `getEffect()` can keep pointing at an effect Babylon already disposed
 * (its reference count reached zero when the material switched to a newer one, which also cleared its shader source), and re-preparing that dead object compiles an empty shader, whose
 * failure poisons the pipeline cache entry of the live effect with the same key (measured: terrain, water, roads and PBR parts drew flat green after every loss, "VERTEX SHADER ERROR:
 * 1:1" from an empty source, while the same scene with the repair switched off recovered perfectly). `'compiling'` is an effect whose program is still being built.
 */
export function effectFault(effect: AuditedEffect, isProgram: (p: unknown) => boolean): 'disposed' | 'compiling' | string | null {
  if (effect._isDisposed === true) return 'disposed';
  if (effect._compilationError) return effect._compilationError.slice(0, 80);
  if (!effect.isReady()) return 'compiling';
  const p = effect._pipelineContext?.program;
  if (!p || !isProgram(p)) return 'program object is gone';
  return null;
}

/** Bytes per texel of a block-compressed GL internal format (ASTC, S3TC, BPTC, ETC2 and ETC1), or null for an uncompressed one. */
export function compressedBytesPerTexel(format: number): number | null {
  if (format >= 37808 && format <= 37821) {
    // COMPRESSED_RGBA_ASTC_4x4..12x12_KHR, 16 bytes a block; texels per block in enum order 4x4 5x4 5x5 6x5 6x6 8x5 8x6 8x8 10x5 10x6 10x8 10x10 12x10 12x12
    const texels = [16, 20, 25, 30, 36, 40, 48, 64, 50, 60, 80, 100, 120, 144];
    return 16 / (texels[format - 37808] as number);
  }
  if (format >= 37840 && format <= 37853) return compressedBytesPerTexel(format - 32); // the sRGB variants
  if (format === 33776 || format === 33777 || format === 35916 || format === 35917) return 0.5; // S3TC DXT1 (and sRGB)
  if (format === 33778 || format === 33779 || format === 35918 || format === 35919) return 1; // DXT3, DXT5
  if (format >= 36492 && format <= 36495) return 1; // BPTC
  if (format === 37492 || format === 37493 || format === 36196) return 0.5; // ETC2 RGB8, sRGB8, ETC1
  if (format >= 37494 && format <= 37497) return 1; // ETC2 punch-through and RGBA8
  return null;
}

/** The block-compression family of a GL internal format (what the KTX2 transcoder chose on this GPU), or null for an uncompressed one. */
export function compressedFormatName(format: number): string | null {
  if (compressedBytesPerTexel(format) === null) return null;
  if (format >= 37808 && format <= 37853) return 'ASTC';
  if (format === 36492 || format === 36493) return 'BC7';
  if (format === 36494 || format === 36495) return 'BC6H';
  if (format >= 33776 && format <= 33779) return 'BC1-3 (S3TC)';
  if (format === 35916 || format === 35917 || format === 35918 || format === 35919) return 'BC1-3 (S3TC)';
  return 'ETC';
}

/** The memory-table row for a compressed texture: the transcode target is the GPU's own format (ASTC on Apple and mobile GPUs, BC7 on Windows/desktop GPUs). */
export function compressedRowLabel(format: number): string {
  const bpt = compressedBytesPerTexel(format) ?? 1;
  return `compressed textures (UASTC to ${compressedFormatName(format) ?? '?'}, ${bpt === 1 ? '1 byte' : `${Number(bpt.toFixed(2))} bytes`} a texel)`;
}

/** Bytes per texel of a Babylon internal texture format/type (`format` is Babylon's TEXTUREFORMAT_* or a compressed GL format), for the memory estimate. */
export function bytesPerTexel(format: number, type: number): number {
  const compressed = compressedBytesPerTexel(format);
  if (compressed !== null) return compressed;
  const channels = format === 6 /* RED */ || format === 3 /* ALPHA */ || format === 1 /* LUMINANCE */ || format === 36403 ? 1 : format === 7 /* RG */ ? 2 : format === 4 /* RGB */ ? 3 : 4;
  const size = type === 1 /* FLOAT */ ? 4 : type === 2 /* HALF_FLOAT */ ? 2 : 1;
  return channels * size;
}

export interface GpuMemoryRow { what: string; count: number; mb: number }
export interface GpuMemory {
  totalMb: number;
  rows: GpuMemoryRow[];
}

/** The part of the estimate that grows with the render size: render targets (colour and depth) and the canvas's own buffers. Other textures, buffers and shadow maps stay as they are. */
export function sizeBoundMb(mem: GpuMemory): number {
  const rows = new Set(['render target colour', 'render target depth', 'canvas drawing buffer', 'canvas depth/stencil', 'canvas preserved copy']);
  return mem.rows.reduce((n, r) => n + (rows.has(r.what) ? r.mb : 0), 0);
}

interface TexInfo {
  width?: number; height?: number; depth?: number; baseWidth?: number; baseHeight?: number; isCube?: boolean; generateMipMaps?: boolean; format?: number; type?: number; _compression?: string | null;
  is3D?: boolean; is2DArray?: boolean; samples?: number; source?: number; label?: string; url?: string; _hardwareTexture?: unknown;
}

/**
 * An estimate of the GPU memory the engine holds: textures (compressed ones at their block rate, a mip chain at 4/3), render targets with their depth buffers, the canvas's own
 * buffers, and the vertex/index/thin-instance buffers. It reads Babylon's texture cache, the way the brief asks, so it counts what the engine knows of; the browser's own
 * compositor copies are not in it (`canvasBuffers` is the drawing buffer plus its depth/stencil and, with `preserveDrawingBuffer`, the preserved copy).
 */
export function estimateGpuMemory(engine: Engine, scene: Scene, canvas: { width: number; height: number }, preserveDrawingBuffer: boolean): GpuMemory {
  const e = engine as unknown as EngineInternals;
  const rows = new Map<string, GpuMemoryRow>();
  const add = (what: string, bytes: number): void => {
    const r = rows.get(what) ?? { what, count: 0, mb: 0 };
    r.count++;
    r.mb += bytes / 1048576;
    rows.set(what, r);
  };
  const rtTextures = new Set<unknown>();
  for (const w of e._renderTargetWrapperCache ?? []) for (const t of (w as unknown as { textures?: unknown[] }).textures ?? []) rtTextures.add(t);
  for (const t of (e._internalTexturesCache ?? []) as unknown as TexInfo[]) {
    const w = t.width ?? t.baseWidth ?? 0;
    const h = t.height ?? t.baseHeight ?? 0;
    const layers = (t.isCube ? 6 : 1) * ((t.is3D || t.is2DArray) ? (t.depth ?? 1) : 1);
    const bpt = bytesPerTexel(t.format ?? 5, t.type ?? 0);
    const mips = t.generateMipMaps === true ? 4 / 3 : 1;
    const bytes = w * h * layers * bpt * mips * Math.max(1, t.samples ?? 1);
    const compressed = compressedBytesPerTexel(t.format ?? 5) !== null;
    if (rtTextures.has(t)) add('render target colour', bytes);
    else if (compressed) add(compressedRowLabel(t.format ?? 5), bytes);
    else if (t.type === 1 || t.type === 2) add('float data textures', bytes);
    else if (t.source === 4 /* Dynamic */) add('dynamic (canvas) textures', bytes);
    else add('uncompressed textures', bytes);
  }
  for (const w of e._renderTargetWrapperCache ?? []) {
    const wr = w as unknown as { _depthStencilTexture?: TexInfo | null; _generateDepthBuffer?: boolean; _generateStencilBuffer?: boolean; width?: number; height?: number; label?: string };
    const depth = wr._depthStencilTexture;
    if (depth) add('render target depth', (depth.width ?? 0) * (depth.height ?? 0) * 4);
    else if (wr._generateDepthBuffer) add('render target depth', (wr.width ?? 0) * (wr.height ?? 0) * (wr._generateStencilBuffer ? 4 : 3));
  }
  const px = canvas.width * canvas.height;
  add('canvas drawing buffer', px * 4);
  add('canvas depth/stencil', px * 4);
  if (preserveDrawingBuffer) add('canvas preserved copy', px * 4);
  const seen = new Set<unknown>();
  for (const m of scene.meshes) {
    const g = m.geometry as unknown as { getVertexBuffers(): Record<string, { getSize?(): number; getBuffer?(): { capacity?: number } | null; _buffer?: unknown }> | null; getTotalIndices(): number } | null;
    if (!g) continue;
    const vbs = g.getVertexBuffers();
    if (vbs && !seen.has(g)) {
      seen.add(g);
      for (const k of Object.keys(vbs)) {
        const vb = vbs[k] as unknown as { getData?(): ArrayLike<number> | ArrayBuffer | null; _buffer?: { getData?(): ArrayLike<number> | null } };
        const data = vb?._buffer?.getData?.() as ({ byteLength?: number; length?: number } | null | undefined);
        const key = vb?._buffer;
        if (key && !seen.has(key)) { seen.add(key); add('vertex buffers', data?.byteLength ?? (data?.length ?? 0) * 4); }
      }
      add('index buffers', g.getTotalIndices() * 4);
    }
  }
  const list = [...rows.values()].map((r) => ({ ...r, mb: Math.round(r.mb * 10) / 10 })).sort((a, b) => b.mb - a.mb);
  return { totalMb: Math.round(list.reduce((n, r) => n + r.mb, 0) * 10) / 10, rows: list };
}

/** The renderer and vendor strings: the unmasked ones when the browser allows (`WEBGL_debug_renderer_info`), else the masked ones. */
export function gpuInfo(engine: Engine): { renderer: string; vendor: string; version: string; unmasked: boolean } {
  const gl = (engine as unknown as { _gl: WebGL2RenderingContext })._gl;
  if (gl.isContextLost()) return { renderer: 'context lost', vendor: 'context lost', version: '', unmasked: false };
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  if (dbg !== null) return { renderer: String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)), vendor: String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)), version: String(gl.getParameter(gl.VERSION)), unmasked: true };
  return { renderer: String(gl.getParameter(gl.RENDERER)), vendor: String(gl.getParameter(gl.VENDOR)), version: String(gl.getParameter(gl.VERSION)), unmasked: false };
}
