// Windows pass D9: the GPU memory table said "UASTC to ASTC" on a machine whose transcode target is BC7. The label now comes from the texture's real format.
import { describe, expect, it } from 'vitest';
import { compressedFormatName, estimateGpuMemory } from '../src/render/gpuAudit';

const rows = (format: number): string[] => {
  const engine = { _internalTexturesCache: [{ width: 4, height: 4, format, type: 0 }], _renderTargetWrapperCache: [] };
  return estimateGpuMemory(engine as never, { meshes: [] } as never, { width: 1, height: 1 }, false).rows.map((r) => r.what);
};

describe('memory table label follows the real transcode target', () => {
  it('ASTC on Apple and mobile GPUs', () => {
    expect(rows(37808)).toContain('compressed textures (UASTC to ASTC, 1 byte a texel)');
  });
  it('BC7 on Windows and desktop GPUs, not ASTC', () => {
    expect(rows(36492)).toContain('compressed textures (UASTC to BC7, 1 byte a texel)');
    expect(rows(36492).join()).not.toContain('to ASTC');
  });
  it('names the other families', () => {
    expect(compressedFormatName(33776)).toBe('BC1-3 (S3TC)');
    expect(compressedFormatName(37496)).toBe('ETC');
    expect(compressedFormatName(5)).toBeNull();
  });
});
