// DS-2: the meshopt and KTX2 decoders come from our own origin, never from cdn.babylonjs.com (decision DS-D4). Each test names the way a request could still leave.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative as nodeRelative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KhronosTextureContainer2, MeshoptCompression, Tools } from '@babylonjs/core';
import { describe, expect, it } from 'vitest';
import { DECODER_FILES, DECODER_LICENSE_FILES, KTX2_DECODER_FILES } from '../../src/render/decoderFiles';
import { ForeignOriginError, configureDecoders, decoderUrls, isSameOrigin, textureMimeOfPath } from '../../src/render/decoders';
/** Repo-relative path with `/` separators on every OS. */
const relative = (from: string, to: string): string => nodeRelative(from, to).split(sep).join('/');

const ORIGIN = 'http://127.0.0.1:7110';
const VENDOR = fileURLToPath(new URL('../../vendor/decoders/', import.meta.url));
const REPO = fileURLToPath(new URL('../../../../', import.meta.url));

describe('decoders: the vendored files', () => {
  it('every file the config names is on disk and matches SHA256SUMS', () => {
    const sums = new Map(readFileSync(join(VENDOR, 'SHA256SUMS'), 'utf8').trim().split('\n').map((l) => { const [h, p] = l.split(/\s+/); return [p ?? '', h ?? '']; }));
    expect(DECODER_FILES.length).toBe(11);
    for (const f of DECODER_FILES) {
      expect(existsSync(join(VENDOR, f)), `${f} is not vendored`).toBe(true);
      expect(createHash('sha256').update(readFileSync(join(VENDOR, f))).digest('hex'), `${f} differs from SHA256SUMS`).toBe(sums.get(f));
    }
  });

  it('the vendored directory holds no file the config does not serve (so nothing is vendored and forgotten)', () => {
    const found: string[] = [];
    const walk = (d: string): void => { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) walk(p); else found.push(relative(VENDOR, p)); } };
    walk(VENDOR);
    expect(found.filter((f) => f !== 'README.md' && f !== 'SHA256SUMS' && !DECODER_FILES.includes(f) && !DECODER_LICENSE_FILES.includes(f))).toEqual([]);
    for (const f of DECODER_LICENSE_FILES) expect(existsSync(join(VENDOR, f)), `${f} is missing`).toBe(true);
  });

  it('every address the vendored KTX2 decoder hard-codes is one the config redirects, and lands on a vendored file', () => {
    const js = readFileSync(join(VENDOR, 'babylon.ktx2Decoder.js'), 'utf8') + readFileSync(join(VENDOR, 'ktx2Transcoders/1/msc_basis_transcoder.js'), 'utf8');
    const urls = [...new Set(js.match(/https?:\/\/[^"'\s)\\]+/g) ?? [])].filter((u) => !/w3\.org|github\.com|emscripten|webassembly\.org|khronos\.org/.test(u));
    expect(urls.length).toBeGreaterThan(5); // the scan finds the defaults (a scan that finds none proves nothing)
    for (const u of urls) {
      if (u === 'https://cdn.babylonjs.com') continue; // the base itself, rewritten by Tools.ScriptBaseUrl
      expect(u.startsWith('https://cdn.babylonjs.com/'), `${u} is not a Babylon CDN default; add it to the config`).toBe(true);
      const local = u.slice('https://cdn.babylonjs.com/'.length);
      expect(existsSync(join(VENDOR, local)), `the default ${u} has no vendored copy at ${local}`).toBe(true);
    }
  });
});

describe('decoders: configureDecoders points Babylon at our origin', () => {
  it('sets every KTX2 URLConfig key, the meshopt URL and the script base, all on our origin', () => {
    configureDecoders({ base: `${ORIGIN}/decoders/`, origin: ORIGIN });
    const cfg = KhronosTextureContainer2.URLConfig as unknown as Record<string, string | null>;
    expect(Object.keys(cfg).sort()).toEqual(Object.keys(KTX2_DECODER_FILES).sort());
    for (const [key, url] of Object.entries(cfg)) {
      expect(url, `URLConfig.${key} is not set`).toBeTruthy();
      expect(isSameOrigin(url as string, ORIGIN), `URLConfig.${key} = ${url} is on another origin`).toBe(true);
    }
    expect(MeshoptCompression.Configuration.decoder.url).toBe(`${ORIGIN}/decoders/meshopt_decoder.js`);
    expect(isSameOrigin(MeshoptCompression.Configuration.decoder.url, ORIGIN)).toBe(true);
  });

  it('a URL that still names Babylon\'s CDN is rewritten to our directory, and one on another host is refused', () => {
    configureDecoders({ base: `${ORIGIN}/decoders/`, origin: ORIGIN });
    expect(Tools.GetBabylonScriptURL('https://cdn.babylonjs.com/ktx2Transcoders/1/uastc_bc7.wasm')).toBe(`${ORIGIN}/decoders/ktx2Transcoders/1/uastc_bc7.wasm`);
    expect(Tools.GetBabylonScriptURL('https://cdn.babylonjs.com/zstddec.wasm')).toBe(`${ORIGIN}/decoders/zstddec.wasm`);
    expect(() => Tools.GetBabylonScriptURL('https://example.invalid/evil.js')).toThrow(ForeignOriginError);
    expect(() => Tools.GetBabylonScriptURL(`${ORIGIN}/decoders/meshopt_decoder.js`)).not.toThrow();
  });

  it('decoderUrls resolves a path-absolute base against the page and reaches every vendored file', () => {
    const u = decoderUrls('/decoders/', `${ORIGIN}/`);
    expect(u.base).toBe(`${ORIGIN}/decoders/`);
    expect(Object.keys(u.ktx2).length).toBe(Object.keys(KTX2_DECODER_FILES).length);
    for (const url of [...Object.values(u.ktx2), u.meshopt]) {
      expect(isSameOrigin(url, ORIGIN)).toBe(true);
      expect(existsSync(join(VENDOR, url.slice(u.base.length)))).toBe(true);
    }
  });

  it('isSameOrigin tells a foreign host, a lookalike port and a protocol-relative URL from ours', () => {
    expect(isSameOrigin('/decoders/a.js', ORIGIN)).toBe(true);
    expect(isSameOrigin('https://cdn.babylonjs.com/a.js', ORIGIN)).toBe(false);
    expect(isSameOrigin('http://127.0.0.1:7111/a.js', ORIGIN)).toBe(false);
    expect(isSameOrigin('//cdn.babylonjs.com/a.js', ORIGIN)).toBe(false);
  });

  it('a blob URL for a pack file gets the media type its extension needs', () => {
    expect(textureMimeOfPath('textures/a.ktx2')).toBe('image/ktx2');
    expect(textureMimeOfPath('textures/a.png')).toBe('image/png');
    expect(textureMimeOfPath('textures/a.jpg')).toBe('image/jpeg');
  });
});

describe('decoders: no third-party origin in what the game loads', () => {
  /** Third-party hosts a page could pull code or data from. */
  const FOREIGN = /(?:https?:)?\/\/(?:cdn\.babylonjs\.com|preview\.babylonjs\.com|[\w.-]*unpkg\.com|[\w.-]*jsdelivr\.net|[\w.-]*googleapis\.com|[\w.-]*gstatic\.com|[\w.-]*cloudflare\.com|[\w.-]*cdnjs)/;

  function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = join(dir, e.name);
      if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'vendor' || e.name === 'dist' ? [] : sources(p);
      return /\.(ts|html|css)$/.test(e.name) ? [p] : [];
    });
  }
  const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1').replace(/<!--[\s\S]*?-->/g, '');

  it('no source file of the client, the game or the viewer names a CDN or another host outside a comment', () => {
    const files = ['packages/client/src', 'apps/game/src', 'apps/game/index.html', 'apps/viewer/src', 'apps/viewer/index.html'].flatMap((p) => (statSync(join(REPO, p)).isDirectory() ? sources(join(REPO, p)) : [join(REPO, p)]));
    expect(files.length).toBeGreaterThan(100);
    const hits = files.filter((f) => FOREIGN.test(strip(readFileSync(f, 'utf8')))).map((f) => relative(REPO, f));
    // decoders.ts names the CDN only inside the guard's explanation; the scanner above strips comments, so a code literal would show here
    expect(hits).toEqual([]);
  });

  it('the scanner sees a CDN literal in code', () => {
    expect(FOREIGN.test(strip("const u = 'https://cdn.babylonjs.com/x.js';"))).toBe(true);
    expect(FOREIGN.test(strip('// https://cdn.babylonjs.com/x.js is not used'))).toBe(false);
  });
});
