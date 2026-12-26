// Packs one glb for shipping: meshopt geometry, textures moved OUT of the file into content-named KTX2 files (plan 12.1 "Pack layout for shipping"), so a unit's LOD1, damaged
// and wreck models point at one copy of each texture.
//
//   in:  a glb with JPEG/PNG images embedded (what the unit build writes)
//   out: a glb whose images are `../textures/<sha256-16>.ktx2` (or the untouched source image for codec `source`), plus those texture files
//
// gltfpack does the work (build-time tool, tools.json). Three things make the result reproducible and shareable:
//   * every encoded texture goes through a cache keyed by (source image, class, codec, quality, size cap, gltfpack version): UASTC encoding is not byte-stable across thread
//     counts, so "encode again" would give a new hash; the cache gives the same bytes, and a release only changes the files whose source or setting changed;
//   * the finished model is cached by (model bytes, settings), so an unchanged unit costs nothing on the next release;
//   * the texture name is the first 16 hex of the file's own SHA-256, so identical textures are one file whoever references them.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TextureClass } from './glb';
import { embeddedImage, imageClasses, parseGlb, sha256, writeGlb } from './glb';
import type { Gltf } from './glb';
import type { TextureCodec } from './config';
import { CLASSES } from './config';
import { KTX2_ZSTD_LEVEL, recompressKtx2 } from './recompress';

export interface ModelSettings {
  settings: Record<TextureClass, { codec: TextureCodec; quality: number }>;
  /** Longest texture side in pixels; 0 keeps the size. */
  maxSize: number;
  /** How deep the shipped model sits under the pack root (`models/x.glb` 1, `models/prop/x.glb` 2): its images name `../` that many times + `textures/<h16>`. Default 1. */
  depth?: number;
}

/** The image URI of a shipped texture from a model `depth` folders below the pack root. */
export const textureUri = (name: string, depth = 1): string => `${'../'.repeat(Math.max(1, depth))}textures/${name}`;

export interface PackedModel {
  glb: Uint8Array;
  /** Logical path ('textures/<h16>.ktx2') to bytes. */
  textures: Map<string, Uint8Array>;
  /** How the model was made, for the report. */
  info: { fromCache: boolean; gltfpackMs: number; textureCodecs: Record<TextureClass, TextureCodec>; sourceBytes: number };
}

export interface PackerEnv {
  gltfpack: string;
  gltfpackVersion: string;
  /** Cache root (`<out>/.cache`). */
  cacheDir: string;
  /** Threads one gltfpack uses for texture encoding (-tj). */
  threads: number;
}

/** Bumped when this file's output for the same inputs changes (flags, naming), so old cache entries are not reused. */
const PACKER_REV = 'p1';

/** gltfpack's flags for one model. Exported so a test can read them without running anything. */
export function gltfpackArgs(input: string, output: string, ms: ModelSettings, threads: number): string[] {
  // -cc meshopt with the higher ratio; -kn/-km/-ke keep the named nodes the engine drives (TURRET, BARREL ...), the material names and the `extras.gen` flags;
  // -vtf keeps UVs as floats, because the team-colour mask is a second texture sampled with the model's UVs and must not need a KHR_texture_transform.
  const args = ['-i', input, '-o', output, '-cc', '-kn', '-km', '-ke', '-vtf', '-tj', String(threads)];
  const by = (codec: TextureCodec): TextureClass[] => CLASSES.filter((c) => ms.settings[c].codec === codec);
  const etc1s = by('etc1s');
  const uastc = by('uastc');
  if (etc1s.length > 0) args.push('-tc', etc1s.join(','));
  if (uastc.length > 0) args.push('-tu', uastc.join(','));
  for (const c of CLASSES) {
    const s = ms.settings[c];
    if (s.codec !== 'source') args.push('-tq', c, String(s.quality));
  }
  if (ms.maxSize > 0) args.push('-tl', String(ms.maxSize));
  return args;
}

function run(cmd: string, args: string[], cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d: Buffer) => { err += d.toString(); });
    p.stdout.on('data', () => {});
    p.on('error', reject);
    p.on('close', (code) => { if (code === 0) resolve(); else reject(new Error(`${cmd} exited ${code}: ${err.trim().slice(0, 600)}`)); });
  });
}

const extOf = (mime: string | undefined): string => (mime === 'image/png' ? 'png' : 'jpg');

export async function packModel(env: PackerEnv, input: Uint8Array, ms: ModelSettings): Promise<PackedModel> {
  const glb = parseGlb(input);
  const images = glb.json.images ?? [];
  const classes = imageClasses(glb.json);
  const codecOf = (i: number): TextureCodec => ms.settings[classes.get(i) ?? 'color'].codec;
  const used = new Set(images.map((_, i) => classes.get(i) ?? 'color'));
  const codecs = Object.fromEntries(CLASSES.map((c) => [c, ms.settings[c].codec])) as Record<TextureClass, TextureCodec>;

  const depth = ms.depth ?? 1;
  // the depth is part of the key only off its default, so the cache of every unit model shipped before stays valid
  const key = sha256(JSON.stringify([PACKER_REV, `zstd${KTX2_ZSTD_LEVEL}`, env.gltfpackVersion, sha256(input), [...used].sort().map((c) => [c, ms.settings[c]]), ms.maxSize, ...(depth !== 1 ? [depth] : [])]));
  const modelCache = join(env.cacheDir, 'models', `${key}.json`);
  const texCache = join(env.cacheDir, 'tex');
  mkdirSync(join(env.cacheDir, 'models'), { recursive: true });
  mkdirSync(texCache, { recursive: true });
  if (existsSync(modelCache)) {
    const rec = JSON.parse(readFileSync(modelCache, 'utf8')) as { glb: string; textures: string[] };
    if (existsSync(join(env.cacheDir, 'models', rec.glb)) && rec.textures.every((t) => existsSync(join(texCache, t)))) {
      return {
        glb: new Uint8Array(readFileSync(join(env.cacheDir, 'models', rec.glb))),
        textures: new Map(rec.textures.map((t) => [`textures/${t}`, new Uint8Array(readFileSync(join(texCache, t)))])),
        info: { fromCache: true, gltfpackMs: 0, textureCodecs: codecs, sourceBytes: input.length },
      };
    }
  }

  const anySource = images.some((_, i) => codecOf(i) === 'source');
  const anyPacked = images.some((_, i) => codecOf(i) !== 'source');
  if (anySource && anyPacked) throw new Error(`a model cannot mix codec "source" with KTX2 codecs (classes in use: ${[...used].map((c) => `${c}=${ms.settings[c].codec}`).join(', ')})`);

  const work = mkdtempSync(join(tmpdir(), 'ship-'));
  try {
    // 1. the glb as a .gltf with its images as files named by content, so the encoder's output names tell us which source each texture came from
    const json: Gltf = JSON.parse(JSON.stringify(glb.json)) as Gltf;
    const srcHashes: string[] = [];
    images.forEach((im, i) => {
      const bytes = embeddedImage(glb, im);
      const h = sha256(bytes);
      srcHashes.push(h);
      const stem = `${h.slice(0, 12)}_${classes.get(i) ?? 'color'}`;
      writeFileSync(join(work, `${stem}.${extOf(im.mimeType)}`), bytes);
      const target = json.images?.[i];
      if (target !== undefined) { target.uri = `${stem}.${extOf(im.mimeType)}`; delete target.bufferView; delete target.mimeType; }
    });
    if (glb.bin !== null && json.buffers?.[0] !== undefined) { writeFileSync(join(work, 'in.bin'), glb.bin); json.buffers[0].uri = 'in.bin'; }
    writeFileSync(join(work, 'in.gltf'), JSON.stringify(json));

    // 2. gltfpack (codec `source` everywhere: geometry only, the images stay as the files we wrote)
    const t0 = Date.now();
    const args = gltfpackArgs('in.gltf', 'out.gltf', ms, env.threads);
    if (!anyPacked) args.push('-tr');
    await run(env.gltfpack, args, work);
    const gltfpackMs = Date.now() - t0;

    // 3. move the textures out of the work directory into content-named files
    const out = JSON.parse(readFileSync(join(work, 'out.gltf'), 'utf8')) as Gltf;
    const bin = existsSync(join(work, 'out.bin')) ? new Uint8Array(readFileSync(join(work, 'out.bin'))) : null;
    const textures = new Map<string, Uint8Array>();
    const outImages = out.images ?? [];
    for (const [i, im] of outImages.entries()) {
      const uri = im.uri;
      if (uri === undefined) throw new Error(`gltfpack wrote image ${i} without a file`);
      const cls = classes.get(i) ?? 'color';
      let bytes = new Uint8Array(readFileSync(join(work, decodeURIComponent(uri))));
      const ext = uri.slice(uri.lastIndexOf('.') + 1);
      if (ext === 'ktx2') {
        const s = ms.settings[cls];
        const cacheKey = sha256(JSON.stringify([PACKER_REV, env.gltfpackVersion, srcHashes[i], cls, s.codec, s.quality, ms.maxSize]));
        const cached = join(env.cacheDir, 'enc', cacheKey);
        mkdirSync(join(env.cacheDir, 'enc'), { recursive: true });
        if (existsSync(cached)) bytes = new Uint8Array(readFileSync(cached));
        else writeFileSync(cached, bytes);
        // the encoder's cache holds its own output; what ships is that, packed smaller
        bytes = new Uint8Array(await recompressKtx2(bytes));
      }
      const name = `${sha256(bytes).slice(0, 16)}.${ext}`;
      writeFileSync(join(texCache, name), bytes);
      textures.set(`textures/${name}`, bytes);
      im.uri = textureUri(name, depth);
    }
    if (out.buffers?.[0] !== undefined) delete out.buffers[0].uri;
    // the one real buffer is the binary chunk; the other, if any, is meshopt's virtual fallback buffer (no data, nothing to store)
    for (const b of (out.buffers ?? []).slice(1)) {
      if (b.uri !== undefined) throw new Error('gltfpack wrote a second buffer with data; the ship step expects one binary chunk');
    }
    const packed = writeGlb(out, bin);

    const glbName = `${key}.glb`;
    writeFileSync(join(env.cacheDir, 'models', glbName), packed);
    writeFileSync(modelCache, JSON.stringify({ glb: glbName, textures: [...textures.keys()].map((p) => p.slice('textures/'.length)) }));
    return { glb: packed, textures, info: { fromCache: false, gltfpackMs, textureCodecs: codecs, sourceBytes: input.length } };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
