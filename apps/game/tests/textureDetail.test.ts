// Which textures are held at full size (render/textureDetail.ts). The swap itself is covered by the client's textureTier test; here the textures are stand-ins that record what is asked.
import type { Scene } from '@babylonjs/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Fake { internal: object; isFull: boolean; wantsLow: boolean; asked: boolean[]; want(low: boolean): void }
const tier = vi.hoisted(() => ({ loadLow: false, list: [] as unknown[] }));
vi.mock('@threat-command/client/render/textureBytes', () => ({ textureTier: tier, tieredTextures: () => tier.list }));
const { TextureDetail, KEEP_FULL_MS } = await import('../src/render/textureDetail');

const fake = (isFull: boolean): Fake => ({
  internal: {}, isFull, wantsLow: !isFull, asked: [],
  // the swap lands at once
  want(low) { this.asked.push(low); this.wantsLow = low; this.isFull = !low; },
});

describe('TextureDetail', () => {
  let view: { zoom: number; rows: number };
  let onScreen: Fake[];
  const scene = {
    getActiveMeshes: () => ({ length: onScreen.length, data: onScreen.map((t) => ({ material: { getActiveTextures: () => [{ getInternalTexture: () => t.internal }] } })) }),
  } as unknown as Scene;
  beforeEach(() => { tier.loadLow = false; tier.list = []; onScreen = []; view = { zoom: 821, rows: 2594 }; });

  it('holds everything at half size at full zoom-out, in view or not', () => {
    const seen = fake(true), unseen = fake(true);
    tier.list = [seen, unseen]; onScreen = [seen];
    const detail = new TextureDetail(scene, () => view);
    detail.update(0);
    expect(tier.loadLow).toBe(true);
    expect([seen.isFull, unseen.isFull]).toEqual([true, true]); // not at once
    detail.update(KEEP_FULL_MS);
    expect([seen.isFull, unseen.isFull]).toEqual([false, false]);
  });

  it('brings back what is in view when zoomed in, and leaves the rest at half', () => {
    const seen = fake(false), unseen = fake(false);
    tier.list = [seen, unseen]; onScreen = [seen];
    view = { zoom: 197, rows: 2594 };
    new TextureDetail(scene, () => view).update(0);
    expect(tier.loadLow).toBe(false);
    expect([seen.isFull, unseen.isFull]).toEqual([true, false]);
  });

  it('keeps full textures on a taller screen at the same distance', () => {
    const seen = fake(false);
    tier.list = [seen]; onScreen = [seen];
    view = { zoom: 821, rows: 2880 };
    new TextureDetail(scene, () => view).update(0);
    expect([tier.loadLow, seen.isFull]).toEqual([false, true]);
  });

  it('keeps a texture that left the view for a while, and gives up at once on one that never arrived', () => {
    const arrived = fake(false), late = fake(false);
    late.want = function (low) { this.asked.push(low); this.wantsLow = low; }; // still loading
    tier.list = [arrived, late]; onScreen = [arrived, late];
    view = { zoom: 197, rows: 2594 };
    const detail = new TextureDetail(scene, () => view);
    detail.update(0);
    onScreen = [];
    detail.update(1000);
    expect([arrived.isFull, late.wantsLow]).toEqual([true, true]);
    detail.update(KEEP_FULL_MS);
    expect(arrived.isFull).toBe(false);
  });

  it('shrinks a few at a time', () => {
    const many = Array.from({ length: 20 }, () => fake(true));
    tier.list = many;
    const detail = new TextureDetail(scene, () => view);
    detail.update(0);
    const low = (): number => many.filter((t) => !t.isFull).length;
    detail.update(KEEP_FULL_MS);
    expect(low()).toBe(8);
    detail.update(KEEP_FULL_MS + 50); // within the same step
    expect(low()).toBe(8);
    detail.update(KEEP_FULL_MS + 200);
    expect(low()).toBe(16);
  });
});
