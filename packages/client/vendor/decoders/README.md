# Vendored decoders (DS-2)

Our own copies of the scripts and wasm modules Babylon.js 9.28 loads to read compressed models (`EXT_meshopt_compression`) and textures (`KHR_texture_basisu`, KTX2 with Basis ETC1S or UASTC).
Babylon defaults every one of these URLs to `cdn.babylonjs.com`. `packages/client/src/render/decoders.ts` points Babylon at these files instead, served by `packages/client/src/dev/decodersPlugin.ts` at `<base>decoders/` (dev server, preview, and emitted into every build). In the browser the page fetches them itself, asking again until they arrive, and hands Babylon `blob:` URLs (`src/render/decoderNet.ts`): Babylon's own loaders never recover from a dropped connection.

| File | What it is | Licence |
|---|---|---|
| `babylon.ktx2Decoder.js` | Babylon's KTX2 decoder module (runs in a worker) | Apache-2.0 |
| `ktx2Transcoders/1/msc_basis_transcoder.{js,wasm}` | Basis Universal transcoder (ETC1S and UASTC to the GPU's format) | Apache-2.0 (Binomial) |
| `ktx2Transcoders/1/uastc_*.wasm` | UASTC lite transcoders per target format | Apache-2.0 |
| `zstddec.wasm` | Zstandard decoder for supercompressed levels | BSD (Facebook) |
| `meshopt_decoder.js` | meshoptimizer decoder (geometry and animation) | MIT |

Fetched from `https://cdn.babylonjs.com/<same path>` on 2026-10-21 for Babylon 9.28.0. `SHA256SUMS` records each file; `packages/client/tests/render/decoders.test.ts` checks them.
To update: fetch the same paths for the new Babylon version, regenerate `SHA256SUMS` (`sha256  path` lines), and run the tests.

Licence texts: `licenses/` holds the full text for each of the four upstream licences (Babylon.js and Basis Universal Apache-2.0, zstd BSD, meshoptimizer MIT). `decodersPlugin.ts` emits them into every build at `decoders/licenses/`. They are not listed in `SHA256SUMS` (they are not code the game loads). `THIRD_PARTY_NOTICES.md` at the repo root names the copyright holders.
