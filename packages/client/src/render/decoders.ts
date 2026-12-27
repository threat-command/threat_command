// Our own copies of the decoders that read compressed models and textures (docs/plans/two-paths.md work package DS-2, decision DS-D4).
//
// Babylon's glTF loader decodes `EXT_meshopt_compression` geometry with a meshopt script, and `KHR_texture_basisu` (KTX2) textures with a transcoder
// script plus seven wasm modules. Every one of those URLs defaults to cdn.babylonjs.com. A game that must keep working in twenty years, and that promises
// the player's browser talks to its own origin only, cannot depend on that host. The files are vendored in `packages/client/vendor/decoders`
// (provenance and checksums: README.md there), served at `<base>decoders/` by `decodersPlugin` (dev server and build), and this module points Babylon at them.
//
// Three layers, so a missed key cannot send a request abroad:
//   1. every `KhronosTextureContainer2.URLConfig` key and the meshopt decoder URL are set to our origin;
//   2. `Tools.ScriptBaseUrl` is set, which rewrites any URL that still starts with Babylon's CDN (the transcoder's own built-in defaults);
//   3. `Tools.ScriptPreprocessUrl` is a guard: a script or wasm URL on another origin throws instead of loading.
import { KhronosTextureContainer2, MeshoptCompression, Tools } from '@babylonjs/core';
import { ForeignOriginError, isSameOrigin, pageOrigin } from '../content/origin';
import { DECODER_FILES, KTX2_DECODER_FILES, MESHOPT_DECODER_FILE } from './decoderFiles';
import { installDecoderLoaders } from './decoderNet';

export { DECODER_FILES, KTX2_DECODER_FILES, MESHOPT_DECODER_FILE };

export interface DecoderUrls {
  /** The absolute directory URL the files are served from (ends with '/'). */
  readonly base: string;
  readonly ktx2: Readonly<Record<keyof typeof KTX2_DECODER_FILES, string>>;
  readonly meshopt: string;
}

/** `base` is the decoders directory as a URL (absolute, or absolute-path against `page`); returns every URL the decoders will request. */
export function decoderUrls(base: string, page = 'http://localhost/'): DecoderUrls {
  const dir = new URL(base.endsWith('/') ? base : `${base}/`, page).href;
  const at = (file: string): string => new URL(file, dir).href;
  const ktx2 = Object.fromEntries(Object.entries(KTX2_DECODER_FILES).map(([k, f]) => [k, at(f)])) as DecoderUrls['ktx2'];
  return { base: dir, ktx2, meshopt: at(MESHOPT_DECODER_FILE) };
}

export { ForeignOriginError, isSameOrigin };

export interface ConfigureOptions {
  /** The decoders directory; default `<Vite base>decoders/` against the page. */
  base?: string;
  /** The origin the page runs on; default `location.origin`. */
  origin?: string;
}

let configured: DecoderUrls | null = null;

function defaultBase(): string {
  const viteBase = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return `${viteBase.endsWith('/') ? viteBase : `${viteBase}/`}decoders/`;
}

/**
 * Points Babylon's meshopt and KTX2 decoders at our own origin. Safe to call before every model load: the first call configures, the rest return the
 * same answer. Call it again with other options (a test does) and the new options win.
 */
export function configureDecoders(options: ConfigureOptions = {}): DecoderUrls {
  const origin = options.origin ?? pageOrigin();
  const urls = decoderUrls(options.base ?? defaultBase(), origin + '/');
  if (configured !== null && options.base === undefined && options.origin === undefined) return configured;

  const cfg = KhronosTextureContainer2.URLConfig as unknown as Record<string, string | null>;
  for (const [key, url] of Object.entries(urls.ktx2)) cfg[key] = url;
  MeshoptCompression.Configuration.decoder = { url: urls.meshopt };
  // anything of Babylon's that still names its CDN (the transcoder's built-in defaults) is rewritten to our directory
  Tools.ScriptBaseUrl = urls.base.slice(0, -1);
  Tools.ScriptPreprocessUrl = (url: string): string => {
    if (!isSameOrigin(url, origin)) throw new ForeignOriginError(url, origin);
    return url;
  };
  installDecoderLoaders(urls.ktx2, urls.meshopt);
  configured = urls;
  return urls;
}

/** The media type a blob URL for a pack file needs, so Babylon picks the right texture loader (a blob URL has no extension to go by). */
export function textureMimeOfPath(path: string): string {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  if (ext === 'ktx2') return 'image/ktx2';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  return 'image/png';
}

/** The state of the last `configureDecoders` call (a test and `?debug` read it); null before the first. */
export function decodersConfigured(): DecoderUrls | null { return configured; }
