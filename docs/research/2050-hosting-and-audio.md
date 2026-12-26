# 2050 content-pack hosting and audio licensing

Research date: 2026-10-21. Time-boxed (30 min). Every price and clause below was read from the cited URL on that date unless marked **unverified**. Summarising fetchers paraphrase, so quoted fragments should be re-checked against the live page before anything is shipped.

## Summary

- **Hosting:** Cloudflare R2 (custom domain) is the recommended primary: about $0 at 2.5 GB and 100 to 1,000 downloads/month, zero egress, and CORS documented for custom domains. It still needs a one-time curl test with a real bucket because I had no account. Hugging Face dataset repos are the verified fallback (CORS, Range and preflight all pass), with a policy risk. GitHub Releases and GitHub Pages cannot serve browser downloads, and Git LFS costs about $25 to $250/month at these volumes.
- **Audio:** The Sonniss Sci-Fi Combat pack and the GDC bundles both prohibit shipping the files as sound effects, including in a repository or as a separate download. **Not OK** for the GPL repo. Use CC0 (Kenney, Freesound CC0, OpenGameArt CC0) and CC-BY sources with a credits file. Do not use AI-generated music or SFX without a per-tier check.

---

## Q1. Where to host the binary packs

### Requirements check
The browser runs on another origin, so each host must return `Access-Control-Allow-Origin` and honour `Range`. Dev pulls must also work from `curl`.

### Empirical tests (curl, 2026-10-21)

Origin sent: `https://example-game.org`. Range `bytes=0-99`.

| Host | Result |
|---|---|
| **GitHub release asset** `github.com/cli/cli/releases/download/v2.60.0/gh_2.60.0_macOS_arm64.zip` | 302 to `release-assets.githubusercontent.com` (no ACAO header). Final signed URL returns 206 with `accept-ranges: bytes` but **no `access-control-allow-origin`**. Preflight OPTIONS returns 404 on github.com and 405 on the final host. **Browser cross-origin fetch fails.** |
| `raw.githubusercontent.com/cli/cli/v2.60.0/README.md` | `access-control-allow-origin: *`, `accept-ranges: bytes` (small text file, not LFS) |
| `cdn.jsdelivr.net/gh/cli/cli@v2.60.0/README.md` | `access-control-allow-origin: *`, `accept-ranges: bytes` |
| `cdn.jsdelivr.net/npm/react@18.3.1/package.json` | ACAO `*`, 206 for `Range` |
| `unpkg.com/react@18.3.1/package.json` | ACAO `*` |
| `octocat.github.io/` (GitHub Pages) | ACAO `*`, `accept-ranges: bytes` |
| `huggingface.co/gpt2/resolve/main/model.safetensors` (548 MB) | 302 to `us.aws.cdn.hf.co`. Final host: **206**, `content-range: bytes 0-99/548105171`, ACAO `*`. Preflight 200 with `access-control-allow-methods/headers: *`. Origin is echoed on the first hop. |
| `archive.org/download/testmp3testfile/mpthreetest.mp3` (test item) | 302 to `dn710807.ca.archive.org`, final **206**, ACAO `*`, `accept-ranges: bytes` |
| Git LFS object via `media.githubusercontent.com` | **Not tested.** My probe path was not an LFS object (404). |
| R2, B2, Google Drive, MEGA | **Not tested.** No bucket or public file was available. Results are from docs only. |

### Per-host findings

**GitHub repo + Git LFS**
- Free quota (Free and Pro): 10 GiB storage and 10 GiB bandwidth. Source: https://docs.github.com/en/billing/managing-billing-for-git-large-file-storage/about-billing-for-git-large-file-storage (read 2026-10-21). Quote: "Your free quota resets at the start of each billing cycle."
- Paid: "$5 per month for 50 GB bandwidth and 50 GB of storage" per data pack. Source: https://github.com/pricing (read 2026-10-21).
- File limit: "GitHub blocks files larger than 100 MiB." Recommended repo size: "ideally less than 1 GB, and less than 5 GB is strongly recommended." Source: https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github
- CORS: LFS objects are served from `media.githubusercontent.com`. Not tested, so **CORS unverified**.
- Verdict: **Not recommended.** Git bloat, pricing, and an unverified CORS story.

**GitHub Releases**
- "Each file included in a release must be under 2 GiB." "Up to 1000 release assets may be associated with a single release." "There is no limit on the total size of a release, nor bandwidth usage." Source: https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases (read 2026-10-21).
- **No CORS on any hop** (see table). Usable for `curl`/`deploy-dev.sh` pulls, not for the browser.
- Verdict: good dev/archive mirror with a SHA-256 manifest. **Not usable as the browser source.**

**GitHub Pages**
- "GitHub Pages source repositories have a recommended limit of 1 GB." "Published GitHub Pages sites may be no larger than 1 GB." Soft bandwidth: "100 GB per month." Source: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- Verdict: **Not viable** for 2.2 GB, and 100 downloads/month (250 GB) exceeds the soft limit.

**MEGA**
- MEGA's terms (https://mega.io/terms, read via curl 2026-10-21) say: "If you are on any plan that does not include a limit as to data storage or transmission, your use of our services must be fair, reasonable and not excessive." It also says MEGA "may at its discretion impose limits or restrictions on: … Bandwidth usage in respect of any account." And it bars "use any software or device which may hinder the services."
- I found no explicit hotlinking or embedding clause in the text. MEGA's file links are client-side-decrypted and not a plain static HTTP URL. **CORS unverified.** I could not test a MEGA download with curl.
- Verdict: **Not recommended.** Discretionary bandwidth limits and no stable direct URL.

**Google Drive**
- Official page (https://support.google.com/drive/answer/37603, read 2026-10-21) gives max file size "Up to 5 TB" but no download-quota or virus-scan text, so those were not verified against Google's own pages.
- Third-party sources (search snippets only) describe a 24-hour lock when a public file is widely downloaded. **Unverified.**
- Verdict: **Not recommended.** No stable public URL or CORS.

**Cloudflare R2**
- Pricing (https://developers.cloudflare.com/r2/pricing/, last updated Oct 1, 2026): free tier "10 GB-month / month", "1 million requests / month" Class A, "10 million requests / month" Class B. Standard storage "$0.015 / GB-month". "There are no charges for egress bandwidth for any storage class."
- CORS (https://developers.cloudflare.com/r2/buckets/cors/): "AllowedOrigins", "AllowedMethods", "AllowedHeaders", "ExposeHeaders". On custom domains: "Custom domains connected to an R2 bucket with a CORS policy automatically return CORS response headers for cross-origin requests." The page does not mention Range support explicitly. Range is generally honoured by R2, but I did not verify it.
- **Infra note:** the solar.io infra rules say "no public application exposure through Cloudflare" for apps. Serving static public OSS assets is a different question, but this needs solar.io's sign-off.
- Verdict: **Recommended primary.** Needs a one-off curl test (Origin, Range, preflight) on a real bucket.

**Backblaze B2**
- Not the same product as Backblaze Personal Backup (the consumer backup subscription solar.io already pays for). B2 is a separate bucket service with an API.
- Pricing (https://www.backblaze.com/cloud-storage/pricing, read 2026-10-21): "Starts at $6.95 / TB / mo"; "First 10GB storage is always free"; free egress up to 3x average monthly storage; "overage is billed at $0.01 per GB." B2 has a Cloudflare Bandwidth Alliance: "unlimited free egress when downloading to or through partner content delivery networks (CDNs)."
- CORS (https://www.backblaze.com/docs/cloud-storage-cross-origin-resource-sharing-rules): rules have `allowedOrigins`, `allowedOperations`, `allowedHeaders`, `exposeHeaders`. Their example "allows downloads, including range requests, from any HTTPS origin."
- Verdict: **Good fallback** with contract-level pricing. Direct egress is $0.01/GB over the free allowance. Route through Cloudflare for free egress.

**Hugging Face Hub (datasets)**
- Storage plans (https://huggingface.co/docs/hub/storage-limits, read 2026-10-21): free public storage is "Best-effort". "Beyond the first few gigabytes, please use this resource responsibly by uploading content that offers genuine value to other users." PRO: "Up to 10TB included". Per-file hard limit 500 GB; "chunks <200GB" recommended. Public add-on "$12/TB/month". PRO plan price not read.
- CORS and Range: verified (see table).
- Versioning: git revisions. A commit-hash URL `/datasets/<org>/<repo>/resolve/<sha>/<file>` gives immutable URLs.
- Verdict: **Recommended fallback** and possibly a valid primary for a small volume. Policy risk: the page asks that uploads be "as useful to the community as possible" and requires a dataset card for large datasets.
- Bandwidth quota for downloads: not stated on that page. **Unknown.**

**Internet Archive**
- The test item returned ACAO `*` and 206. The IA terms page (`archive.org/about/terms.php`) gave no usable text through the fetcher, so bulk-download policy is **unverified**.
- Verdict: possible archival mirror. Not the primary.

**jsDelivr / unpkg (npm)**
- CORS and Range verified on npm and GitHub paths. Per-file size caps: the jsDelivr doc page I could read lacked the limits section. Search snippets gave conflicting numbers (20 MB vs 50 MB GitHub; 50, 100 or 150 MB npm). **Unverified; do not rely on them.**
- Verdict: **Not for the packs.** Good for small manifests or a JS shim.

### Costs at 2.5 GB full pack, 100 and 1,000 downloads/month

Assumptions: storage 2.5 GB; 2.5 GB per full download; request counts well under free limits; growth ignored.

| Host | 100 downloads (250 GB out) | 1,000 downloads (2,500 GB out) | Notes |
|---|---|---|---|
| **R2 (custom domain)** | $0 | $0 | Storage under the 10 GB free tier; egress free. |
| **B2 direct** | about $2.43 | about $24.93 | (250 − 7.5) × $0.01 and (2,500 − 7.5) × $0.01. Free allowance is 3× average storage. |
| **B2 via Cloudflare** | about $0 | about $0 | Bandwidth Alliance egress. Needs the CDN in front. |
| **HF Hub (public)** | $0 (best-effort) | $0 (best-effort) | No published download quota found. Policy risk. |
| **GitHub LFS** | about $25 (5 packs of 50 GB) | about $250 (50 packs) | Storage fine. Browser CORS unverified. |
| **GitHub Releases** | $0 | $0 | No CORS for browsers. Good for curl pulls. |
| **GitHub Pages** | not viable | not viable | 1 GB site cap; 100 GB soft bandwidth. |
| **IA** | $0 (policy unverified) | $0 (policy unverified) | CORS verified on a test item. |
| **MEGA, Drive** | not recommended | not recommended | Discretionary limits; no stable CORS URL. |

### Recommendation
- **Primary:** Cloudflare R2 with a custom domain (for example `assets.<domain>`). Set a CORS policy with `AllowedOrigins` for the game origin(s), `AllowedMethods: GET, HEAD`, `AllowedHeaders: range`, `ExposeHeaders: Content-Length, Content-Range, Accept-Ranges, ETag`. **First step:** run the same three curl tests as above (GET with Origin, Range 206, OPTIONS preflight) before committing.
- **Fallback:** Hugging Face dataset repo with commit-pinned URLs (verified CORS and Range). It is free but best-effort, and the policy asks for community-useful content.
- **Dev pull (`deploy-dev.sh`):** use an S3-compatible client (`rclone` or `aws s3 sync`) against R2, or `curl` against the fallback. Keep a `manifest.json` with SHA-256 and size in the GPL repo, not the binaries. A GitHub Release can mirror the same files for `curl` pulls.
- **Versioning:** version prefixes in the bucket path (`/v2050-1.2.0/…`), with the manifest pinning each file's hash.

---

## Q2. Sound effects and music licensing for an open-source game

### Sonniss Sci-Fi Combat Systems pack (paid)
- Price: $129.00, "Royalty free forever" (https://sonniss.com/sound-effects/sci-fi-combat-systems-sound-effects-pack/, read 2026-10-21).
- Licence: https://sonniss.com/license/ (read 2026-10-21, summarising fetch, so verify quotes against the live page).
  - Grant: use "on an unlimited number of projects for the entirety of their life time"; synchronisation in "games, films, television, and interactive projects" when the licensee is involved.
  - Restrictions: "may not sell any of the sound effects libraries"; "does not allow you to upload the sound effects to a network-drive, server"; "may not make copies of unsynchronized sounds" beyond one local drive and one backup; "may not assign, sell, license or sub-license the licensed sound effects."
  - AI: "expressly prohibited from using any sound effects licensed under this Agreement" for AI training.
  - Attribution: not required.
- **Verdict: NOT OK** in the GPL repo. Uploading to a repo or server, or distributing the files so anyone can extract them, is outside the licence. A separate non-redistributable download is also not workable: a browser game must download the files, so anyone can save them.


> **Correction after checking the live licence (2026-10-21, orchestrator).** https://sonniss.com/license/ Rights Granted (e): "Licensee may distribute and publicly perform a reproduction of anything contained within the sound effects libraries" when synchronised within the licensee's project. So the Sci-Fi Combat pack may ship **inside the built game** (the 2050 audio pack the game loads), as `docs/licensing.md` already says for the GDC bundle. What it may not do is sit in the public git repo as raw or layered files, because the repo licence would sub-license them (Restrictions c). The "a browser download is extractable, so it does not help" verdict above is too strict: every shipped game's sounds can be extracted, and the licence permits shipping them synchronised. For an asset licence that covers the repo too, ask Sonniss for a custom licence or commission sounds with a CC0 or CC-BY release.

### Sonniss GDC Game Audio Bundles (free)
- Licence: https://sonniss.com/gdc-bundle-license/. **Version 2.0, "effective 27 August 2026."** Files downloaded earlier are governed by the version published on the day of download (archive: https://sonniss.com/gdc-bundle-license/previous-versions/). Read 2026-10-21.
- Grant: "a worldwide, non-exclusive, royalty-free license to use all or any of the sound effects"; "Licensee may use and modify the licensed sound effects for personal and commercial projects."
- Restriction (c): "Licensee may not distribute, publish, sub-license or otherwise supply the sound effects as sound effects" and this applies "whether they are supplied on their own or as part of a sound effects library, sample pack, asset pack." It also "applies whether the sound effects are unmodified, modified or re-designed."
- Carve-out: "This does not restrict the Licensee's finished projects, which may be shared, published and sold in the normal way." Torrents are allowed only for Sonniss-published torrents.
- AI: "Use for AI/ML training is strictly prohibited" (FAQ, https://sonniss.com/gameaudiogdc, read 2026-10-21).
- **Verdict: NOT OK** in the GPL repo. The only route is the finished game, and a browser game's audio files are extractable. This is the same conclusion as the paid pack, so the free bundle does not change the answer. The "finished project" carve-out is the only argument for shipping, and it does not cover raw files served to every browser.

### Pixabay Content License (free)
- Summary (https://pixabay.com/service/license-summary/, read 2026-10-21): free to use, "without having to attribute the author"; can "modify or adapt Content into new works."
- Not allowed: "You cannot sell or distribute Content (either in digital or physical form) on a Standalone basis." Standalone means "where no creative effort has been applied to the Content" and "it remains in substantially the same form."
- **Verdict:** raw Pixabay SFX in the repo is **NOT OK**. Usable inside the game after creative editing or mixing, which is a judgement call.

### Freesound (per-sound licence)
- FAQ (https://freesound.org/help/faq/, read 2026-10-21): CC0 — "You could even sell the sound… but you can't claim you are the author!" CC-BY — "you should always mention the original creators." CC-BY-NC — "you can't earn any money." Sampling+ — "being removed by creative commons."
- **Verdict:**
  - CC0: **OK** in repo, no attribution.
  - CC-BY: **OK** in repo with a credits file.
  - CC-BY-NC: **NOT OK** in a GPL-3.0 repo. GPLv3 §10 says "You may not impose any further restrictions on the exercise of the rights granted or affirmed under this License." A non-commercial clause is a further restriction.
  - Sampling+: NOT OK (deprecated).
  - Check each file's licence.

### Kenney (CC0)
- https://kenney.nl/support (read 2026-10-21): "all game assets on the asset pages are public domain licensed (CC0)"; "Attribution is not required." Do not use the Kenney logo.
- **Verdict: OK** in repo. Verify the specific audio pack page, since I read the general support page.

### OpenGameArt (per-asset)
- FAQ (https://opengameart.org/content/faq, read 2026-10-21): CC0 "commercial use is ok… without asking, crediting or notifying the creating artist." CC-BY "credit the original artist." CC-BY-SA "you must distribute them under the same license." On GPL: "you should assume that all work contained on OpenGameArt requires [attribution]." Also: "You must follow only one of the licenses."
- **Verdict:** per asset. CC0 and CC-BY: **OK** in repo with credits. CC-BY-SA: check compatibility with GPLv3 before shipping; not verified. Any NC or no-derivative licence: NOT OK.

### Kevin MacLeod / Incompetech (music)
- Licence: "Licensed under Creative Commons: By Attribution 4.0." "Be sure to credit me." Games: "Probably. Be sure to credit me or purchase a license." (https://incompetech.com/music/royalty-free/, read 2026-10-21; the FAQ page was partly readable).
- CC BY 4.0 grant: "reproduce and Share the Licensed Material, in whole or in part" (https://creativecommons.org/licenses/by/4.0/legalcode.en). Attribution applies to shares. No downstream restriction: "You may not offer or impose any additional or different terms or conditions" (2(a)(5)(B)).
- GPLv3 §7(b) allows "requiring preservation of specified reasonable legal notices or author attributions" (https://www.gnu.org/licenses/gpl-3.0.txt, read 2026-10-21). So a CC-BY attribution inside a GPL repo is allowed.
- **Verdict: OK** in repo with a credits file. Price: free with credit. Commercial no-credit licence: not read.

### CC0 (general)
- CC0 "Affirmer hereby overtly, fully, permanently, irrevocably and unconditionally waives" the rights (https://creativecommons.org/publicdomain/zero/1.0/legalcode.en, read 2026-10-21). No attribution required.

### AI music and SFX services

- **Suno** (https://suno.com/terms, read 2026-10-21; effective Sept 3, 2026): free and Basic outputs "only use such Outputs for your lawful, personal and non-commercial purposes." Pro and Premier: "Suno hereby assigns to you all of its right, title and interest in and to any Output owned by Suno… subject to these Terms… including any applicable commercial use restrictions," and "Suno makes no representation or warranty to you that any copyright will vest in any Output." Standalone audio: "Obtaining a copy of an Output by any means other than a download channel made available by Suno is prohibited." **Verdict: NOT OK** for the repo, on any tier. Ownership is uncertain and redistribution is restricted.
- **Stable Audio / Stability AI** (https://stability.ai/terms-of-service, read 2026-10-21, effective Sept 30, 2026): "So as between Stability and you, you own the Output (to the extent permitted by applicable law)." The Community Licence (which governs plan-level commercial rights) was not fetched. **Verdict: conditional.** Needs the Community Licence read before use. Stable Audio Open weights are a separate question.
- **ElevenLabs** (https://elevenlabs.io/terms-of-use, read 2026-10-21): "you retain all rights in and to your Output." Free users: "you may only use the Services for non-commercial purposes." Paid: "you may use the Services for commercial purposes." "you are permitted to use such Output outside of the Services… subject to these Terms and our Prohibited Use Policy." **Verdict:** paid tier is **conditional OK** (no explicit open-source clause found; check the Prohibited Use Policy). Free tier is **NOT OK** for a GPL repo (non-commercial restriction is a further restriction under GPLv3 §10).
- **Udio**: terms page did not render (login page only). **Unverified.** Do not use until read.

### Libraries I could not verify
- Zapsplat (403), Epidemic Sound (404), BOOM Library (404), Soundly (404), Humble Bundle (blocked), 99Sounds, Artlist: **not read.** Do not treat as OK for the repo until the licence is read directly.

### Recommended shopping list (for the open-source repo)

1. **Kenney audio packs (CC0)**: UI clicks, buttons, some sci-fi UI. Verify each pack page. Free.
2. **Freesound, filtered to CC0 (and CC-BY with a credits file)**: weapons, explosions, vehicles, engines. Free. Check each file's licence. Log the URL and licence in `CREDITS.md`.
3. **OpenGameArt, filtered to CC0 and CC-BY**: sound and music, per asset. Free.
4. **Kevin MacLeod / Incompetech (CC BY 4.0)**: music. Free with credit.
5. **Commission a sound designer, with a written CC0 dedication or CC-BY release** for the sci-fi weapons, plasma, and explosions. This is the only route I found that gives a clean repo-compatible licence for the core weapons set. Price depends on the artist; not researched.
6. **Ask Sonniss and BOOM directly** whether a written open-source redistribution licence exists. I found no public clause that allows it.

**Do not use:** Sonniss (paid or GDC), Pixabay raw files, CC-BY-NC, Suno/Udio outputs, free-tier ElevenLabs outputs in the repo.

---

## What to distrust
- Sonniss `/license/` quotes came through a summarising fetcher. Re-read the page before relying on them.
- Hosting CORS results for R2 and B2 are documentation-based only. I did not test them.
- GitHub LFS CORS is untested. The price arithmetic assumes data packs stack and that rounding is up.
- HF bandwidth quota: not published on the storage page. Treat as unknown.
- Per-file size caps for jsDelivr: conflicting search snippets; not verified.

## Sources (read 2026-10-21)
- https://docs.github.com/en/billing/managing-billing-for-git-large-file-storage/about-billing-for-git-large-file-storage
- https://github.com/pricing
- https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases
- https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github
- https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- https://mega.io/terms (curl)
- https://support.google.com/drive/answer/37603
- https://developers.cloudflare.com/r2/pricing/
- https://developers.cloudflare.com/r2/buckets/cors/
- https://www.backblaze.com/cloud-storage/pricing
- https://www.backblaze.com/docs/cloud-storage-cross-origin-resource-sharing-rules
- https://huggingface.co/docs/hub/storage-limits
- https://www.jsdelivr.com/documentation (limits section not present)
- https://sonniss.com/sound-effects/sci-fi-combat-systems-sound-effects-pack/
- https://sonniss.com/license/
- https://sonniss.com/gdc-bundle-license/
- https://sonniss.com/gameaudiogdc
- https://pixabay.com/service/license-summary/
- https://freesound.org/help/faq/
- https://kenney.nl/support
- https://opengameart.org/content/faq
- https://incompetech.com/music/royalty-free/
- https://creativecommons.org/licenses/by/4.0/legalcode.en
- https://creativecommons.org/publicdomain/zero/1.0/legalcode.en
- https://www.gnu.org/licenses/gpl-3.0.txt
- https://suno.com/terms
- https://stability.ai/terms-of-service
- https://elevenlabs.io/terms-of-use
