# Assets and their licences

The code is GPL-3.0-or-later (`LICENSE`). Content is licensed by directory, as below. The asset licence is **CC BY-NC-SA 4.0**: free to share and adapt, non-commercial, share-alike. Full text in `LICENSE-ASSETS`.

## Directory map

| Path | Licence |
|---|---|
| `content/packs/u2050-*` | CC BY-NC-SA 4.0 |
| `content/world/u2050` | CC BY-NC-SA 4.0 |
| `content/games/2050.json` | CC BY-NC-SA 4.0 |
| `docs/skins/2050` | CC BY-NC-SA 4.0 |
| The 2050 asset packs downloaded separately (`npm run assets:fetch`) | CC BY-NC-SA 4.0 |
| Third-party items inside the above (music, sound effects, fonts, decoders, textures) | Their own licences, listed in `THIRD_PARTY_NOTICES.md` |
| Program code everywhere else | GPL-3.0-or-later (`LICENSE`, `NOTICE`) |

Third-party items keep their licences. Some are CC0, two sound packs are CC BY 4.0 and stay CC BY 4.0, fonts are SIL OFL 1.1, and the decoders are Apache-2.0, BSD or MIT. Where one of these sits inside a covered directory, the covered licence does not replace it.

Nothing from Electronic Arts is in this repository or in the 2050 packs. Zero Hour is played from your own install.

Every asset has a source, author and licence recorded in the provenance manifest, `release/provenance.json` (rebuilt with `node scripts/release/gen-provenance.mjs`; the release preflight fails on an asset without an entry).

## Non-commercial FAQ

**What does "non-commercial" mean here?** You may not sell the 2050 assets, or use them in a way that is mainly aimed at commercial advantage or money.

**Can I accept donations or tips?** Yes. Running a fork or a server and accepting voluntary donations or tips is allowed, as long as nothing is sold or paywalled: no price, no subscription, no ads-for-access, no perks or content locked behind payment. Free for everyone, with a tip jar, is fine.

**Can I run a server or host a tournament?** Yes, if it is free to take part. A paid entry or a paid tier is not allowed.

**Can I make and share my own maps, mods and art with the 2050 assets?** Yes. Share them under CC BY-NC-SA 4.0 (the share-alike part), credit threat_command, and say what you changed.

**Can I use the assets in a commercial game?** Not under this licence. Contact us for a separate licence.

**Does this affect the code?** No. The code is GPL-3.0-or-later; you may use and sell it under those terms. Only the 2050 assets above carry the non-commercial limit.

**Is this "open source"?** The code is. The assets are free to share and adapt, but the non-commercial term means they do not meet the open-source definition, so we do not call them that.

This FAQ explains the intent in plain words. If it differs from `LICENSE-ASSETS`, the licence text decides.
