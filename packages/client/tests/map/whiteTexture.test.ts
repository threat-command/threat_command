// Every map load asked for 1x1 white stand-in textures (terrain, road and water materials, clouds, snow) and nothing disposed them, so a page that went from game to game
// kept four more textures for every game. One shared texture per scene instead.
import { NullEngine, Scene } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { whiteTexture } from '../../src/map/lookTextures';

describe('whiteTexture', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  it('hands every caller the same texture, so repeated map loads add none', () => {
    const before = scene.textures.length;
    const first = whiteTexture(scene);
    for (let game = 0; game < 5; game++) { whiteTexture(scene); whiteTexture(scene); whiteTexture(scene); whiteTexture(scene); }
    expect(scene.textures.length - before).toBe(1);
    expect(whiteTexture(scene)).toBe(first);
  });

  it('makes a new one when the shared one was disposed', () => {
    const first = whiteTexture(scene);
    first.dispose();
    const second = whiteTexture(scene);
    expect(second).not.toBe(first);
    expect(scene.textures).toContain(second);
  });

  it('keeps one per scene', () => {
    const other = new Scene(engine);
    expect(whiteTexture(other)).not.toBe(whiteTexture(scene));
    other.dispose();
  });
});
