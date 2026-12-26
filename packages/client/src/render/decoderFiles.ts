// The vendored decoder files (packages/client/vendor/decoders), kept apart from decoders.ts so the Vite plugin can name them without loading Babylon.

/** The URLConfig keys of Babylon's KTX2 container and the vendored file each one is served from, relative to the decoders directory. */
export const KTX2_DECODER_FILES = {
  jsDecoderModule: 'babylon.ktx2Decoder.js',
  wasmUASTCToASTC: 'ktx2Transcoders/1/uastc_astc.wasm',
  wasmUASTCToBC7: 'ktx2Transcoders/1/uastc_bc7.wasm',
  wasmUASTCToRGBA_UNORM: 'ktx2Transcoders/1/uastc_rgba8_unorm_v2.wasm',
  wasmUASTCToRGBA_SRGB: 'ktx2Transcoders/1/uastc_rgba8_srgb_v2.wasm',
  wasmUASTCToR8_UNORM: 'ktx2Transcoders/1/uastc_r8_unorm.wasm',
  wasmUASTCToRG8_UNORM: 'ktx2Transcoders/1/uastc_rg8_unorm.wasm',
  jsMSCTranscoder: 'ktx2Transcoders/1/msc_basis_transcoder.js',
  wasmMSCTranscoder: 'ktx2Transcoders/1/msc_basis_transcoder.wasm',
  wasmZSTDDecoder: 'zstddec.wasm',
} as const;

export const MESHOPT_DECODER_FILE = 'meshopt_decoder.js';

/** Every file the decoders need, as paths below the decoders directory (the plugin serves and emits exactly these). */
export const DECODER_FILES: readonly string[] = [...Object.values(KTX2_DECODER_FILES), MESHOPT_DECODER_FILE].sort();


/** The licence texts of the vendored decoders (Apache-2.0 and BSD and MIT require them to travel with the files). The plugin emits them into the build next to the decoders; nothing loads them at run time. */
export const DECODER_LICENSE_FILES: readonly string[] = [
  'licenses/babylonjs-Apache-2.0.txt',
  'licenses/basis-universal-Apache-2.0.txt',
  'licenses/meshoptimizer-MIT.txt',
  'licenses/zstd-BSD.txt',
];
