// The GPU memory estimate's arithmetic (render/gpuAudit.ts). A wrong block rate here once made the estimate say 968 MB for 152 MB of KTX2 textures (a compressed format code read as
// uncompressed RGBA), so the compressed formats are pinned.
import { describe, expect, it } from 'vitest';
import { bytesPerTexel, compressedBytesPerTexel, effectFault, type AuditedEffect } from '../src/render/gpuAudit';

describe('bytes per texel', () => {
  it('UASTC transcoded to ASTC 4x4 is one byte a texel', () => {
    expect(compressedBytesPerTexel(37808)).toBe(1); // COMPRESSED_RGBA_ASTC_4x4_KHR
    expect(bytesPerTexel(37808, 0)).toBe(1);
  });
  it('the other ASTC block sizes, S3TC, BPTC and ETC2 at their block rates', () => {
    expect(compressedBytesPerTexel(37815)).toBeCloseTo(0.25, 5); // 8x8
    expect(compressedBytesPerTexel(37821)).toBeCloseTo(16 / 144, 5); // 12x12
    expect(compressedBytesPerTexel(37840)).toBe(1); // ASTC 4x4 sRGB
    expect(compressedBytesPerTexel(33776)).toBe(0.5); // DXT1
    expect(compressedBytesPerTexel(33779)).toBe(1); // DXT5
    expect(compressedBytesPerTexel(36492)).toBe(1); // BC7
    expect(compressedBytesPerTexel(37492)).toBe(0.5); // ETC2 RGB8
    expect(compressedBytesPerTexel(37496)).toBe(1); // ETC2 RGBA8
  });
  it('uncompressed textures by channels and type', () => {
    expect(bytesPerTexel(5, 0)).toBe(4); // RGBA, unsigned byte
    expect(bytesPerTexel(5, 1)).toBe(16); // RGBA, float
    expect(bytesPerTexel(5, 2)).toBe(8); // RGBA, half float
    expect(bytesPerTexel(6, 1)).toBe(4); // R, float
    expect(bytesPerTexel(4, 0)).toBe(3); // RGB
  });
  it('is null for an uncompressed format code', () => {
    expect(compressedBytesPerTexel(5)).toBeNull();
    expect(compressedBytesPerTexel(6)).toBeNull();
  });
});

describe('effectFault (what the audit may call a faulty program)', () => {
  const live = new Set<unknown>();
  const isProgram = (p: unknown): boolean => live.has(p);
  const effect = (over: Partial<AuditedEffect> & { program?: unknown } = {}): AuditedEffect => {
    const { program, ...rest } = over;
    return { isReady: () => true, _pipelineContext: { program }, ...rest };
  };

  it('a ready effect whose program the context knows is fine; one whose program is gone is a fault', () => {
    const p = {};
    live.add(p);
    expect(effectFault(effect({ program: p }), isProgram)).toBeNull();
    expect(effectFault(effect({ program: {} }), isProgram)).toBe('program object is gone');
    expect(effectFault(effect({ _pipelineContext: null }), isProgram)).toBe('program object is gone');
  });

  it('a DISPOSED effect is never a fault, however dead its program: re-preparing it compiles an empty shader that poisons the live effect\'s pipeline cache (every loss left flat green terrain)', () => {
    expect(effectFault(effect({ program: {}, _isDisposed: true }), isProgram)).toBe('disposed');
    expect(effectFault(effect({ program: {}, _isDisposed: true, _compilationError: 'x' }), isProgram)).toBe('disposed');
  });

  it('a compilation error is reported (trimmed), and an effect still compiling is neither a fault nor checked yet', () => {
    expect(effectFault(effect({ _compilationError: 'e'.repeat(200) }), isProgram)).toBe('e'.repeat(80));
    expect(effectFault(effect({ isReady: () => false, program: {} }), isProgram)).toBe('compiling');
  });
});

describe('a shader sampler left on a disposed texture (report 20261103-200546)', () => {
  it('is an audit problem, and a sampler on a live texture is not', async () => {
    const { NullEngine, Scene, ShaderMaterial, RawTexture, RenderTargetTexture } = await import('@babylonjs/core');
    const { auditGpu } = await import('../src/render/gpuAudit');
    const engine = new NullEngine();
    const scene = new Scene(engine);
    // NullEngine has no GL context and the audit reads one: a stand-in that knows every object keeps the rest of it out of the way
    (engine as unknown as { _gl: unknown })._gl = { isContextLost: () => false, isTexture: () => true, isBuffer: () => true, isFramebuffer: () => true, isProgram: () => true };
    const mat = new ShaderMaterial('terrainLike', scene, { vertexSource: 'void main(){}', fragmentSource: 'void main(){}' }, { samplers: ['lookShadowMap', 'cells'] });
    mat.setTexture('cells', RawTexture.CreateRGBATexture(new Uint8Array(4), 1, 1, scene));
    const rtt = new RenderTargetTexture('shadowMap', 16, scene);
    mat.setTexture('lookShadowMap', rtt);
    const before = auditGpu(engine, scene, { framebufferStatus: false });
    expect(before.problems.filter((p) => p.what.includes('no GL object'))).toEqual([]);
    rtt.dispose();
    const after = auditGpu(engine, scene, { framebufferStatus: false });
    expect(after.ok).toBe(false);
    expect(after.problems.map((p) => p.what)).toContain('terrainLike.lookShadowMap samples a texture with no GL object');
    scene.dispose();
    engine.dispose();
  });
});
