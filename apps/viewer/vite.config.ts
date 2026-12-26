import { fileURLToPath } from 'node:url';
import { defineConfig, searchForWorkspaceRoot } from 'vite';
import { devDataPlugin } from '../../packages/client/src/dev/devDataPlugin.ts';
import { decodersPlugin } from '../../packages/client/src/dev/decodersPlugin.ts';
import { audioLibraryPlugin } from './dev/audioLibraryPlugin.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

// Host and port come from the package.json scripts (port block: infra/port-registry.json).
// The dev data plugin is registered only for `vite serve` and only when GEN_ZH_DATA is set
// (decision D7). It is never part of a build.
// GEN_VIEWER_PUBLIC_HOST names the Tailscale front door (tailscale serve proxying to this loopback
// server), so other tailnet devices can use the viewer. That mode is the always-on service, not an
// editing session, so hot reload is off: its websocket cannot reach both the loopback and the tailnet
// page through one port. Unset: loopback only, hot reload on.
const publicHost = process.env.GEN_VIEWER_PUBLIC_HOST;

export default defineConfig(({ command }) => ({
  server: {
    host: '127.0.0.1',
    strictPort: true,
    // GEN_VIEWER_FS_ALLOW: extra directories (colon separated) the dev server may serve through /@fs/, e.g. a pack built outside this checkout.
    ...(process.env.GEN_VIEWER_FS_ALLOW ? { fs: { allow: [searchForWorkspaceRoot(process.cwd()), ...process.env.GEN_VIEWER_FS_ALLOW.split(':')] } } : {}),
    ...(publicHost ? { allowedHosts: [publicHost], hmr: false } : {}),
  },
  preview: { host: '127.0.0.1', strictPort: true },
  // Babylon core is one large chunk; the viewer is a local tool, not a page-weight problem.
  // two pages: the asset viewer (index.html) and the Audio Library (audio.html, docs/tools/audio-library.md)
  build: {
    target: 'es2023', sourcemap: true, chunkSizeWarningLimit: 7000,
    rollupOptions: { input: { main: fileURLToPath(new URL('index.html', import.meta.url)), audio: fileURLToPath(new URL('audio.html', import.meta.url)) } },
  },
  worker: { format: 'es' },
  // our own meshopt and KTX2 decoders (DS-2), in the dev server and the build; the audio library's catalogue, files and review
  // store (GEN_AUDIO_LIBRARY, GEN_AUDIO_REVIEW, GEN_AUDIO_CATALOG) on the dev server only
  plugins: [decodersPlugin(), ...(command === 'serve' ? [devDataPlugin(), audioLibraryPlugin(repoRoot)] : [])].filter((p) => p !== null),
}));
