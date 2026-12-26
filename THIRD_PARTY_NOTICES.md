# Third-party notices

threat_command's own licence is in `LICENSE` and `NOTICE`. The items below are not ours and keep their own licences.

## npm packages shipped in the game and viewer builds

| Package | Version | Licence | Copyright |
|---|---|---|---|
| `@babylonjs/core` | 9.28.0 | Apache-2.0 | Babylon.js contributors |
| `@babylonjs/loaders` | 9.28.0 | Apache-2.0 | Babylon.js contributors |

The licence text is in `packages/client/vendor/decoders/licenses/babylonjs-Apache-2.0.txt` and in each package's own `license.md`. The other npm packages (Vite, TypeScript, Vitest, and their dependencies) are build and test tools and are not shipped; they are MIT, Apache-2.0, BSD or ISC licensed, with MPL-2.0 for some dev-only ones. `package-lock.json` lists them.

## Vendored decoders (`packages/client/vendor/decoders`, copied into every build)

Full licence texts sit in `packages/client/vendor/decoders/licenses/` and are emitted into every build at `decoders/licenses/`.

| Files | What | Licence | Text |
|---|---|---|---|
| `babylon.ktx2Decoder.js` | Babylon.js KTX2 decoder | Apache-2.0 | `licenses/babylonjs-Apache-2.0.txt` |
| `ktx2Transcoders/1/msc_basis_transcoder.{js,wasm}`, `ktx2Transcoders/1/uastc_*.wasm` | Basis Universal transcoder (Binomial LLC) | Apache-2.0 | `licenses/basis-universal-Apache-2.0.txt` |
| `zstddec.wasm` | Zstandard decoder, Copyright (c) Meta Platforms, Inc. and affiliates | BSD | `licenses/zstd-BSD.txt` |
| `meshopt_decoder.js` | meshoptimizer decoder, Copyright (C) 2016-2024 Arseny Kapoulkine | MIT | `licenses/meshoptimizer-MIT.txt` |

## Fonts (SIL Open Font License 1.1)

The fonts are unmodified Latin subsets. Each folder holds `OFL.txt` with the licence text.

| Font | Files | Copyright | Reserved Font Name |
|---|---|---|---|
| Archivo | `apps/game/src/ui/theme2050/fonts/archivo-latin.woff2` | Copyright 2020 The Archivo Project Authors (https://github.com/Omnibus-Type/Archivo) | none declared |
| Oxanium | `apps/game/src/mod/fonts/oxanium-latin.woff2` | Copyright 2019 The Oxanium Project Authors (https://github.com/sevmeyer/oxanium) | none declared |
| IBM Plex Sans, IBM Plex Mono | `apps/game/src/mod/fonts/ibm-plex-*.woff2` | Copyright 2017 IBM Corp. | "Plex" |

## Audio (`content/packs/u2050-audio`)

Weapon and death sounds are procedural layers of ours mixed with recordings from the packs below. Per-event lists are in `content/packs/u2050-audio/CREDITS.md`.

### Creative Commons Attribution 4.0 (CC BY 4.0)

Licence: https://creativecommons.org/licenses/by/4.0/ (legal code: https://creativecommons.org/licenses/by/4.0/legalcode).

- **Retro Mecha SFX** by Helton Yan, https://heltonyan.itch.io/retro-mecha-sfx. Licensed CC BY 4.0. Changes made: trimmed, re-pitched and mixed with synthesised layers. Used in the weapon sounds listed in `CREDITS.md`.
- **Sci-Fi Pack Vol 1** by JC Sounds, https://opengameart.org/content/jc-sounds-sci-fi-pack-vol-1. Licensed CC BY 4.0. Changes made: trimmed, re-pitched and mixed with synthesised layers. Used in Ability_SplicerDisableBuilding, RailBatteryWeapon, SabreWeapon and VigilWeapon.

Both are provided as is, without warranties of any kind, as stated in section 5 of the CC BY 4.0 legal code. These two items stay CC BY 4.0; our asset licence does not replace it, and CC BY 4.0 permits commercial use.

### CC0 1.0 (public domain dedication; no credit required, kept as a courtesy)

Licence: https://creativecommons.org/publicdomain/zero/1.0/

- Kenney (kenney.nl): Sci-fi Sounds, Impact Sounds, Interface Sounds, UI Audio. https://kenney.nl/assets
- Lentikula: Sci-Fi Weapon Shots SFX. https://lentikula.itch.io/sci-fi-weapon-shots-sfx-freecc0
- The Free Firearm Sound Library, by Ben Jaszczak, Brian Nelson, Kevin Heras and Matthew Nanney. https://opengameart.org/content/the-free-firearm-sound-library
- Music: T&T Free Cyberpunk Pack and T&T Free Cyberpunk Pack 2 by Alexander Ehlers (tricksntraps). https://opengameart.org/content/t-t-free-cyberpunk-pack and https://opengameart.org/content/t-t-free-cyberpunk-pack-2

## Textures (CC0 1.0)

ambientCG (terrain, road and prop textures) and Poly Haven (HDR sky and scans). Both publish their assets under CC0 1.0. No credit is required.

## Voices

Original lines, generated with Qwen3-TTS (Apache-2.0 model).
