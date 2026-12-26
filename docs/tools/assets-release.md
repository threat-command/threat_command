# 2050 asset release

The 2050 art and sound (about 10.3 GB for one release) is downloaded separately, not kept in git. The public copy is the hosted game's content directory: `assets:publish` puts a release there and `assets:fetch` reads it. `pack` and `upload` build and store the same release as archives, for a host that wants a few large files.

## Commands

```sh
npm run assets:fetch                          # download into packs/2050-dist and verify (--dest, --base, TC_ASSETS_URL)
npm run assets:publish -- --remote <target>   # put the current release in object storage, in the game's layout (needs rclone)
npm run assets:pack -- --out <dir>            # build the archives from packs/2050-dist
npm run assets:upload -- --from <dir> --bucket <name>   # put a built release into Cloudflare R2
```

- `publish` sends only the files the current `index.json` names, plus `indexes/<version>.json`, `LICENSE-ASSETS` and `index.json` (last). `--remote` (or `TC_ASSETS_REMOTE`) is an rclone target such as `r2:<bucket>/__gen/content`; an `r2:` target takes the keys below from the environment. It checks every source file against its hash and runs the EA gate, lists the whole bucket, then uploads and downloads every file again to compare SHA-256. It never deletes, sets no ACL and makes nothing public. It refuses to take the bucket over 10e9 bytes without `--allow-over-free-tier`. `--dry-run` stops before uploading; `--stage <dir>` (same volume as the source) stages outside the source's folder.
- `pack` reads a content directory (the output of `npm run ship`: `index.json` and `c/<sha256>`). It reads only the files the current `index.json` names, never the whole store. `--src` changes the input, `--license` the licence file, `--no-fingerprint` skips the install byte check (see below).
- `fetch` reads either layout, told apart by the base's `index.json`. From a content directory (the default) it downloads each file the index names that is not there yet, checks it against its SHA-256 and size, and writes `index.json` last; what follows about archives applies to an archive release.
- `fetch` defaults the destination to `packs/2050-dist`, the folder the dev server reads. `--cache` (default `<dest>/.downloads`) holds downloads while they are checked. Archives are deleted after they are applied unless `--keep-archives` is given.
- `upload` needs `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_R2_ACCESS_KEY_ID` and `CLOUDFLARE_R2_SECRET_ACCESS_KEY` in the environment, and refuses without them. It never prints them and never sets an ACL or public access. The bucket is decided in Cloudflare.
- `upload` keeps **one release** in the bucket (the R2 free tier is 10 GB; going over means paying). It lists the whole bucket first and refuses, with no PUT or DELETE, if the total after upload (bytes that stay + the new release) would exceed 10e9 bytes (decimal). It then deletes every object under the game's top-level key (e.g. `2050/`) that is not a file of the new release, logging each one; objects outside that key count toward the cap but are never deleted. Ordering: if the old and new releases fit together, it uploads first (index.json last) and deletes afterwards; if not (the normal case at about 9 GB), it deletes the old release first, then uploads. A failed upload in that case leaves no complete release in the bucket, so run it again.

## What a release contains

| File | Holds |
|---|---|
| `<pack>.tar`, or `<pack>-1.tar`, `<pack>-2.tar`, ... | The blobs one pack needs. A pack over 1.5 GiB of blob bytes is split by group (a unit's art, its close-ups, its sounds), so every archive stays well under the 2 GiB per-file limit. |
| `content-index.tar` | `index.json` (the content index the game reads) and `report.json`. Applied last, so the index appears only once every blob is in place. |
| `SHA256SUMS` | `sha256  name` for every archive. |
| `index.json` | The release: game, version, the archive list with sizes and SHA-256, and pack to archive names. |

Each archive is plain USTAR (no compression: the blobs are already KTX2, GLB and Ogg). It starts with `PROVENANCE.json`, which lists every entry with its SHA-256 and size, then `LICENSE-ASSETS`, then the files. Only the current version is published; the older builds in the store are not.

Unpacked, an archive gives the same layout as `packs/2050-dist`: `index.json`, `report.json`, `LICENSE-ASSETS` and `c/<sha256>`. The dev server serves it with `GEN_CONTENT_DIR=<dest>`.

## Checks

`pack` checks, before it writes an archive:

1. Every blob hashes to its name and has the size the index gives. One bad blob stops the run.
2. Each archive's files are staged as hard links and `scripts/release/check-no-ea-data` runs over that folder. The fingerprint against an install needs `GEN_ZH_DATA`; without it the run stops unless `--no-fingerprint` is given. The archive is written from the same staged files the gate read.
3. The archive is under 2 GiB.

`fetch` checks, in order:

1. `index.json` and `SHA256SUMS` agree on every archive's SHA-256.
2. Each archive's SHA-256 matches before any of it is read. A download that does not match is deleted and the run stops with `ArchiveIntegrityError`.
3. Every entry matches its `PROVENANCE.json` entry (SHA-256 and size). A blob's name must be its SHA-256.
4. At the end, the installed `index.json` names this version, and every indexed blob is present at its indexed size.

A failed check writes nothing the game would read: `index.json` appears only after the last archive is applied. Re-running skips archives already applied (recorded in `.assets-state.json`), and resumes a partial download with an HTTP Range request. A cached archive that no longer matches is downloaded again.

What the checks do not prove: they confirm the bytes are the ones the release named. Nothing signs the release, so a host that can change `index.json` and `SHA256SUMS` together can change content. Signing is a later step.

## Licence

`LICENSE-ASSETS` at the repository root is shipped in every archive when it exists. Until it does, `pack` writes a placeholder that says so and records `"source": "placeholder"` in the release index. A release with the placeholder is not for publication.

## Configuration

| Variable or flag | Used by | Meaning |
|---|---|---|
| `TC_ASSETS_URL`, `--base` | fetch | The directory the release is served from. Default `https://threat-command.com/__gen/content/`. |
| `TC_ASSETS_REMOTE`, `--remote` | publish | The rclone target. |
| `TC_ASSETS_BUCKET`, `--bucket` | upload | The R2 bucket name. |
| `GEN_ZH_DATA` | pack | The install whose bytes the gate also checks against. |

Downloads go to `packs/2050-dist`, which is gitignored.

## Status

- Pack, fetch and the archive format are covered by unit and end-to-end tests in `tools/assets/tests`, including a flipped byte in a downloaded archive, a damaged entry under a valid archive checksum, and a Range resume.
- `publish` and the content-directory `fetch` are tested through real rclone into a local folder.
- The default address answers only once the public site is up.
- The R2 upload is **UNTESTED against Cloudflare R2**. The request signing is checked against the S3 documentation's example, and the request shape against a mock. The first real upload is the test.
