// The unit skin lets go of its textures' file bytes as soon as a model is loaded (client render/textureBytes.ts). Real SkinTemplate over real Babylon (NullEngine); only the glb
// loader is replaced, by a container holding one texture as the glTF loader leaves a KTX2 one.
import { AssetContainer, BaseTexture, InternalTexture, InternalTextureSource, NullEngine, Scene } from '@babylonjs/core';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { SkinTemplate } from '../src/render/skin';

const load = vi.hoisted(() => vi.fn());
vi.mock('@babylonjs/core', async (original) => ({ ...(await original<object>()), LoadAssetContainerAsync: load }));
vi.mock('@threat-command/client/render/decoders', async (original) => ({ ...(await original<object>()), configureDecoders: () => {} }));

const engine = new NullEngine();
const scene = new Scene(engine);
afterEach(() => { scene.dispose(); engine.dispose(); });

it('holds no KTX2 file bytes once a model is loaded', async () => {
  const internal = new InternalTexture(engine, InternalTextureSource.Url);
  Object.assign(internal, { url: 'data:pack:models/../textures/aa.ktx2', _extension: '.ktx2', _buffer: new Uint8Array(4), isReady: true });
  const texture = new BaseTexture(scene, internal);
  const container = new AssetContainer(scene);
  container.textures.push(texture);
  load.mockResolvedValue(container);
  const pack = new MemoryPackSource({ 'models/unit.glb': new Uint8Array(4) });
  const unit = { id: 'unit', visualStates: { parts: [], warnings: [] }, pack, diagnostics: [] } as unknown as LoadedUnit;

  await new SkinTemplate(unit, scene).container('models/unit.glb');

  expect((internal as unknown as { _buffer: unknown })._buffer).toBeNull();
});
