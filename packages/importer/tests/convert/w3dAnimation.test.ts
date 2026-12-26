import { ANIM_CHANNEL } from '@threat-command/formats';
import { animationChunk, hierarchyChunk, hlodChunk, meshChunk, w3dFile } from '@threat-command/formats/testing';
import type { AnimSpec } from '@threat-command/formats/testing';
import { describe, expect, it } from 'vitest';
import { RIGID, S, convert, skinnedModelFile, testHierarchy } from './fixtures';
import { hasNode, loadGlb, nodeIndex, pathOf, readAccessor } from './glbTools';
import type { Json } from './glbTools';
import { rotationKeys, translationKeys } from '../../src/convert/w3dAnimation';

const X = ANIM_CHANNEL.X;
const Y = ANIM_CHANNEL.Y;
const Q = ANIM_CHANNEL.Q;

function approx(actual: readonly number[], expected: readonly number[], digits = 6) {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, digits));
}

/** Animate the fixture hierarchy (pivots 0..2) and return the (single) animation glb. */
function anim(spec: Partial<AnimSpec>, hierarchy = testHierarchy()) {
  const bytes = w3dFile(hierarchy, animationChunk({ name: 'CLIP', hierarchyName: 'TESTMODEL_SKL', numFrames: 4, frameRate: 30, ...spec }));
  const { out, file } = convert(bytes, 'clipfile.w3d');
  expect(file.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  expect(out.animations).toHaveLength(1);
  const a = out.animations[0]!;
  return { a, g: a.glb.length ? loadGlb(a.glb) : undefined, out };
}

/** The sampler output of the animation channel that targets `node` with `path`. */
function channelValues(g: ReturnType<typeof loadGlb>, nodeName: string, path: string): number[] | undefined {
  const anim0 = g.json.animations[0] as Json;
  const target = nodeIndex(g, nodeName);
  const ch = (anim0.channels as Json[]).find((c) => c.target.node === target && c.target.path === path);
  return ch ? readAccessor(g, anim0.samplers[ch.sampler].output) : undefined;
}

describe('convertW3dFile: animation composition', () => {
  it('composes translation as pt + rotate(pr, at), not pt + at', () => {
    // HAND rest: t = (0,2,0), r = 90 degrees about X. Animation translation (0,0,1) in the pivot's frame:
    // Rx90 maps (0,0,1) -> (0,-1,0), so the key is (0,2,0) + (0,-1,0) = (0,1,0).  `pt + at` would be (0,2,1).
    // ARM rest: t = (1,0,0), r = 90 degrees about Z. Animation translation (1,0,0) -> Rz90 -> (0,1,0): key (1,1,0).
    const { g } = anim({
      channels: [
        { pivot: 1, type: X, firstFrame: 0, lastFrame: 3, values: [1, 1, 1, 1] },
        { pivot: 2, type: ANIM_CHANNEL.Z, firstFrame: 0, lastFrame: 3, values: [1, 1, 1, 1] },
      ],
    });
    const arm = channelValues(g!, 'ARM', 'translation')!;
    for (let f = 0; f < 4; f++) approx(arm.slice(f * 3, f * 3 + 3), [1, 1, 0]);
    const hand = channelValues(g!, 'HAND', 'translation')!;
    for (let f = 0; f < 4; f++) approx(hand.slice(f * 3, f * 3 + 3), [0, 1, 0]);
  });

  it('composes rotation as pr (x) aq with the base rotation FIRST: a non-commuting case', () => {
    // ARM rest rotation = 90 deg about Z = (0,0,s,s). aq = 90 deg about X = (s,0,0,s).
    // pr (x) aq = (0.5, 0.5, 0.5, 0.5); the reverse product aq (x) pr = (0.5, -0.5, 0.5, 0.5).
    const { g } = anim({ channels: [{ pivot: 1, type: Q, firstFrame: 0, lastFrame: 3, values: new Array(4).fill([S, 0, 0, S]).flat() }] });
    const q = channelValues(g!, 'ARM', 'rotation')!;
    for (let f = 0; f < 4; f++) approx(q.slice(f * 4, f * 4 + 4), [0.5, 0.5, 0.5, 0.5]);
  });

  it('exposes the composition helpers directly with the same hand-derived numbers', () => {
    const t = translationKeys([1, 0, 0], [0, 0, S, S], Float32Array.from([1, 0, 0]), 1);
    approx(Array.from(t.values), [1, 1, 0]);
    expect(t.atRest).toBe(false);
    const r = rotationKeys([0, 0, S, S], Float32Array.from([S, 0, 0, S]), 1);
    approx(Array.from(r.values), [0.5, 0.5, 0.5, 0.5]);
  });

  it('keeps consecutive rotation keys in one hemisphere so the shortest arc is taken', () => {
    // aq1 is the same rotation as aq0 negated; without the continuity pass key 1 would be the antipode of key 0
    const aq = Float32Array.from([0, 0, 0, 1, 0, 0, 0, -1]);
    const keys = rotationKeys([0, 0, 0, 1], aq, 2);
    approx(Array.from(keys.values), [0, 0, 0, 1, 0, 0, 0, 1]);
    expect(keys.atRest).toBe(true);
  });

  it('writes keys at every integer frame with time = frame / frameRate', () => {
    const { g, a } = anim({ numFrames: 5, frameRate: 15, channels: [{ pivot: 1, type: X, firstFrame: 0, lastFrame: 4, values: [0, 1, 2, 3, 4] }] });
    const anim0 = g!.json.animations[0] as Json;
    expect(anim0.name).toBe('testmodel_skl.clip');
    const times = readAccessor(g!, anim0.samplers[0].input);
    expect(times).toHaveLength(5);
    times.forEach((t, f) => expect(t).toBeCloseTo(f / 15, 6));
    expect(g!.json.accessors[anim0.samplers[0].input]).toMatchObject({ min: [0], max: [expect.closeTo(4 / 15, 6)] });
    expect(a).toMatchObject({ asset: 'anims/clipfile.glb', clip: 'testmodel_skl.clip', hierarchy: 'testmodel_skl', frames: 5, fps: 15 });
    expect(anim0.samplers[0].interpolation).toBe('LINEAR');
  });

  it('drops a track that equals the rest pose at every frame, keeps one that moves, and emits only tracks present in the W3D', () => {
    const { g } = anim({
      channels: [
        { pivot: 1, type: X, firstFrame: 0, lastFrame: 3, values: [0, 0, 0, 0] }, // constant at rest
        { pivot: 2, type: Y, firstFrame: 0, lastFrame: 3, values: [0, 0, 0, 0.5] }, // moves on the last frame
        { pivot: 2, type: Q, firstFrame: 0, lastFrame: 3, values: new Array(4).fill([0, 0, 0, 1]).flat() }, // identity at rest
      ],
    });
    expect(channelValues(g!, 'ARM', 'translation')).toBeUndefined();
    expect(channelValues(g!, 'HAND', 'rotation')).toBeUndefined();
    const hand = channelValues(g!, 'HAND', 'translation')!;
    expect(hand).toBeDefined();
    // HAND rest (0,2,0); Y anim 0.5 rotated by Rx90: (0,0.5,0) -> (0,0,0.5); key = (0,2,0.5) at frame 3
    approx(hand.slice(9, 12), [0, 2, 0.5]);
    approx(hand.slice(0, 3), [0, 2, 0]);
    expect((g!.json.animations[0] as Json).channels).toHaveLength(1);
  });

  it('turns visibility into STEP scale channels on the |meshes group: 1,1,1 visible and 0,0,0 hidden', () => {
    const { g } = anim({ bitChannels: [{ pivot: 2, firstFrame: 0, lastFrame: 3, defaultVal: 1, bits: [1, 0, 0, 1] }] });
    expect(hasNode(g!, 'HAND|meshes')).toBe(true);
    expect(pathOf(g!, nodeIndex(g!, 'HAND|meshes'))).toEqual(['testmodel_skl.clip', 'ROOTTRANSFORM', 'ARM', 'HAND', 'HAND|meshes']);
    const scale = channelValues(g!, 'HAND|meshes', 'scale')!;
    expect(scale).toEqual([1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1]);
    const anim0 = g!.json.animations[0] as Json;
    const ch = anim0.channels.find((c: Json) => c.target.path === 'scale');
    expect(anim0.samplers[ch.sampler].interpolation).toBe('STEP');
    // no group is created for pivots without a visibility track
    expect(hasNode(g!, 'ARM|meshes')).toBe(false);
  });

  it('drops an always-visible visibility track (it is the node rest state) but keeps an always-hidden one', () => {
    const visible = anim({ channels: [{ pivot: 1, type: X, firstFrame: 0, lastFrame: 3, values: [0, 1, 2, 3] }], bitChannels: [{ pivot: 2, firstFrame: 0, lastFrame: 3, defaultVal: 1, bits: [1, 1, 1, 1] }] });
    expect(hasNode(visible.g!, 'HAND|meshes')).toBe(false);
    const hidden = anim({ bitChannels: [{ pivot: 2, firstFrame: 0, lastFrame: 3, defaultVal: 0, bits: [0, 0, 0, 0] }] });
    expect(channelValues(hidden.g!, 'HAND|meshes', 'scale')).toEqual(new Array(12).fill(0));
  });

  it('ignores channels on the root pivot (the engine never animates pivot 0) with an info diagnostic', () => {
    const { a, g } = anim({ channels: [{ pivot: 0, type: X, firstFrame: 0, lastFrame: 3, values: [5, 6, 7, 8] }, { pivot: 1, type: X, firstFrame: 0, lastFrame: 3, values: [0, 1, 2, 3] }] });
    expect(a.diagnostics.map((d) => [d.severity, d.code])).toEqual([['info', 'root-channel-ignored']]);
    expect(channelValues(g!, 'ROOTTRANSFORM', 'translation')).toBeUndefined();
    expect(channelValues(g!, 'ARM', 'translation')).toBeDefined();
  });

  it('drops channels for pivots outside the hierarchy with one aggregated warning', () => {
    const { a, g } = anim({ channels: [{ pivot: 1, type: X, firstFrame: 0, lastFrame: 3, values: [0, 1, 2, 3] }, { pivot: 7, type: X, firstFrame: 0, lastFrame: 3, values: [1, 1, 1, 1] }, { pivot: 9, type: Q, firstFrame: 0, lastFrame: 3, values: new Array(16).fill(0.5) }] });
    expect(a.diagnostics.map((d) => d.code)).toEqual(['channel-pivot-out-of-range']);
    expect(a.diagnostics[0]!.message).toMatch(/7, 9/);
    expect(g!.json.animations[0].channels).toHaveLength(1);
  });

  it('keeps an all-rest clip alive with a rest-pose key so the duration survives', () => {
    const { a, g } = anim({ channels: [{ pivot: 1, type: X, firstFrame: 0, lastFrame: 3, values: [0, 0, 0, 0] }] });
    expect(a.diagnostics.map((d) => [d.severity, d.code])).toEqual([['info', 'static-animation']]);
    const anim0 = g!.json.animations[0] as Json;
    expect(anim0.channels).toHaveLength(1);
    expect(readAccessor(g!, anim0.samplers[0].input)).toHaveLength(4);
  });

  it('fails an animation whose hierarchy is missing, with an empty glb', () => {
    const bytes = w3dFile(animationChunk({ name: 'CLIP', hierarchyName: 'NOWHERE_SKL', numFrames: 2, frameRate: 30, channels: [{ pivot: 1, type: X, firstFrame: 0, lastFrame: 1, values: [0, 1] }] }));
    const { out } = convert(bytes, 'orphan.w3d');
    expect(out.animations).toHaveLength(1);
    expect(out.animations[0]!.glb).toHaveLength(0);
    expect(out.animations[0]!.diagnostics.map((d) => [d.severity, d.code])).toEqual([['error', 'missing-hierarchy']]);
    expect(out.animations[0]!.clip).toBe('nowhere_skl.clip');
  });

  it('resolves the hierarchy through the lookup when the file has none', () => {
    const external = convert(testHierarchy()).file.hierarchies[0]!;
    const bytes = w3dFile(animationChunk({ name: 'CLIP', hierarchyName: 'TESTMODEL_SKL', numFrames: 2, frameRate: 30, channels: [{ pivot: 1, type: X, firstFrame: 0, lastFrame: 1, values: [0, 1] }] }));
    const { out } = convert(bytes, 'a.w3d', (n) => (n === 'TESTMODEL_SKL' ? external : undefined));
    expect(out.animations[0]!.glb.length).toBeGreaterThan(0);
    expect(out.animations[0]!.diagnostics).toEqual([]);
  });

  it('puts two clips of one file in the same glb, sharing asset and bytes', () => {
    const bytes = w3dFile(
      testHierarchy(),
      animationChunk({ name: 'ONE', hierarchyName: 'TESTMODEL_SKL', numFrames: 2, frameRate: 30, channels: [{ pivot: 1, type: X, firstFrame: 0, lastFrame: 1, values: [0, 1] }] }),
      animationChunk({ name: 'TWO', hierarchyName: 'TESTMODEL_SKL', numFrames: 3, frameRate: 24, channels: [{ pivot: 2, type: Y, firstFrame: 0, lastFrame: 2, values: [0, 1, 2] }] }),
    );
    const { out } = convert(bytes, 'two.w3d');
    expect(out.animations.map((a) => a.clip)).toEqual(['testmodel_skl.one', 'testmodel_skl.two']);
    expect(out.animations.map((a) => a.asset)).toEqual(['anims/two.glb', 'anims/two.glb']);
    expect(out.animations[0]!.glb).toBe(out.animations[1]!.glb);
    expect(out.animations.map((a) => [a.frames, a.fps])).toEqual([[2, 30], [3, 24]]);
    const g = loadGlb(out.animations[0]!.glb);
    expect((g.json.animations as Json[]).map((x) => x.name)).toEqual(['testmodel_skl.one', 'testmodel_skl.two']);
    // with two clips the root is named after the file, not a clip
    expect(g.json.nodes[0].name).toBe('two');
  });

  it('uses the same node names as the model glb, so the viewer can retarget by name', () => {
    const dup = hierarchyChunk({ name: 'TESTMODEL_SKL', pivots: [{ name: 'ROOTTRANSFORM', parent: -1 }, { name: 'BONE', parent: 0 }, { name: 'BONE', parent: 0, translation: [1, 1, 1] }] });
    const bytes = w3dFile(dup, meshChunk({ ...RIGID }), animationChunk({ name: 'CLIP', hierarchyName: 'TESTMODEL_SKL', numFrames: 2, frameRate: 30, channels: [{ pivot: 2, type: X, firstFrame: 0, lastFrame: 1, values: [0, 1] }] }));
    const { out } = convert(bytes, 'dup.w3d');
    const a = loadGlb(out.animations[0]!.glb);
    const animTarget = (a.json.animations[0].channels[0] as Json).target.node;
    expect(a.json.nodes[animTarget].name).toBe('BONE#2');
    const modelBytes = w3dFile(dup, meshChunk({ ...RIGID }), hlodChunk({ name: 'DUP', hierarchyName: 'TESTMODEL_SKL', lods: [{ subObjects: [{ boneIndex: 2, name: 'TESTMODEL.RIGID' }] }] }));
    const model = convert(modelBytes, 'dup.w3d').out.models[0]!;
    expect(model.info.bones.map((b) => b.node)).toEqual(['ROOTTRANSFORM', 'BONE', 'BONE#2']);
  });

  it('is deterministic', () => {
    const spec = { channels: [{ pivot: 1, type: Q, firstFrame: 0, lastFrame: 3, values: new Array(4).fill([S, 0, 0, S]).flat() }] };
    expect(Array.from(anim(spec).a.glb)).toEqual(Array.from(anim(spec).a.glb));
  });

  it('flags animations salvaged from a truncated file', () => {
    const good = animationChunk({ name: 'CLIP', hierarchyName: 'TESTMODEL_SKL', numFrames: 2, frameRate: 30, channels: [{ pivot: 1, type: X, firstFrame: 0, lastFrame: 1, values: [0, 1] }] });
    const { out } = convert(w3dFile(testHierarchy(), good, Uint8Array.of(9, 9, 9, 9, 255, 255, 255, 127, 0)), 'cut.w3d');
    expect(out.animations).toHaveLength(1);
    expect(out.animations[0]!.glb.length).toBeGreaterThan(0);
    expect(out.animations[0]!.diagnostics.map((d) => d.code)).toEqual(['truncated-file']);
    expect(out.diagnostics.map((d) => d.code)).toEqual(['chunk-overrun']);
  });

  it('exercises the model fixture too (full skinned model file still converts after the animation changes)', () => {
    expect(convert(skinnedModelFile()).out.models[0]!.glb.length).toBeGreaterThan(0);
  });
});

