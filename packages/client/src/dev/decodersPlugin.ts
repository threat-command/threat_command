// Serves the vendored decoders (packages/client/vendor/decoders: meshopt and the KTX2/Basis transcoders) at `<base>decoders/`, so the game and the viewer never ask
// cdn.babylonjs.com for them (DS-2, decision DS-D4). In the dev server and in `vite preview` it is a read-only middleware; in a build it emits the same files into the
// output's `decoders/` directory. Node-side code: it is not part of the browser bundle.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { DECODER_FILES, DECODER_LICENSE_FILES } from '../render/decoderFiles.ts';

export const DECODERS_DIR = fileURLToPath(new URL('../../vendor/decoders/', import.meta.url));

const TYPES: Record<string, string> = { js: 'text/javascript; charset=utf-8', wasm: 'application/wasm' };

export function decodersPlugin(): Plugin {
  let base = '/';
  const wanted = new Set(DECODER_FILES);
  const handler = async (req: { url?: string; method?: string }, res: { statusCode: number; setHeader(k: string, v: string): void; end(b?: Uint8Array | string): void }, next: () => void): Promise<void> => {
    const url = (req.url ?? '').split('?')[0] ?? '';
    const prefix = `${base.endsWith('/') ? base : `${base}/`}decoders/`;
    if (!url.startsWith(prefix)) return next();
    const rel = url.slice(prefix.length);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; res.end(); return; }
    // only the listed files: no directory walking, no path tricks
    if (!wanted.has(rel)) { res.statusCode = 404; res.end('not a decoder file'); return; }
    const bytes = await readFile(DECODERS_DIR + rel);
    res.statusCode = 200;
    res.setHeader('Content-Type', TYPES[rel.slice(rel.lastIndexOf('.') + 1)] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(req.method === 'HEAD' ? undefined : bytes);
  };
  return {
    name: 'gen-decoders',
    configResolved(config) { base = config.base; },
    configureServer(server) { server.middlewares.use((req, res, next) => { void handler(req, res, next); }); },
    configurePreviewServer(server) { server.middlewares.use((req, res, next) => { void handler(req, res, next); }); },
    async generateBundle() {
      for (const file of [...DECODER_FILES, ...DECODER_LICENSE_FILES]) {
        this.emitFile({ type: 'asset', fileName: `decoders/${file}`, source: await readFile(DECODERS_DIR + file) });
      }
    },
  };
}
