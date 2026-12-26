# 3D model sources for an open-licence release

Research date: 2026-10-21 (all live pages read on this date unless noted). Question: where can the 122 unit models come from if the repo, the `.glb` files included, is published under an open licence and never sold by the owner? Tripo is the incumbent. Companion to `docs/licensing.md`, which this report re-checks in section 3.

Method: vendor terms, model licences and model cards were fetched as primary sources (WebFetch, or Agent Brave where the fetch was blocked with HTTP 403). Quotes are verbatim from those reads. Anything that could not be read from a primary source is marked **UNVERIFIED**. Vendor marketing is marked **(vendor claim)**. Quality statements are vendor claims; no independent benchmark was run.

Not a legal opinion. Every paid-plan route still needs one written confirmation from the vendor before release.

---

## 1. Ranked table

Ranked for Tripo-quality units (multi-view input, PBR, part segmentation, clean mesh) that can be published openly. Rank 1 is the best fit.

| # | Option | Redistributable openly? | Attribution | Restrictions | Quality notes (vendor claims unless stated) | Cost | Runs where |
|---|---|---|---|---|---|---|---|
| 1 | **Meshy, paid plan** (Pro or above) | **Yes, by ownership.** "such customers on a paid Meshy plan own their Customer Output" (ToS §3.2, "to the extent possible under applicable law") | None | No territory limit. §2.6(xi) bars using outputs to train AI "competitive with Meshy" | Multi-image to 3D (meshy-7.1 / meshy-6). Textures 2K, 4K, 8K. Ultra geometry option (`geometry_resolution` 2k/4k, +5 credits) | Credits per request: Image to 3D 20 (mesh) / 30 (2K tex) / 35 (8K). Multi-image 20 / 30. Pro plan: 1,000 monthly credits, "up to 100 assets". USD price UNVERIFIED | Cloud API. Any OS |
| 2 | **TRELLIS.2 (Microsoft), self-hosted** | **Yes, no output clause.** Model and code "released under the MIT License" | Keep the MIT notice with the code. None for outputs | None on outputs. Hardware-bound (below) | Outputs "PBR-ready" GLB: Base Color, Roughness, Metallic, Opacity. Voxel grid 512³–1536³. Single image only. Vendor says raw meshes "may occasionally contain small holes or minor topological discontinuities" | No licence fee. Needs a GPU: "at least 24GB of memory". Rented cloud GPU cost UNVERIFIED | **CUDA only.** "The code is currently tested only on Linux." CUDA 12.4 recommended. Not runnable on crichton |
| 3 | **Hyper3D Rodin, own paid plan** (not via fal) | **Probably yes, plan-dependent.** ToS §5(b): "we will not limit your use of such Output, subject to any restrictions set forth in these Agreements." Free plan commercial status not stated | None found | Free plan not stated. Plan terms "depending on your subscription plan" (§2) | Vendor: "production ready 3D models". Formats glb, usdz, fbx, obj, stl (fal listing). Multi-image support UNVERIFIED | Creator $24/mo yearly ($30 monthly). Business $96/mo yearly ($120 monthly). Per-generation price on fal $0.40 | Cloud. Any OS |
| 4 | **Stability SF3D** (local) | **Yes, with a notice.** Community Licence. Outputs not addressed in card | "Powered by Stability AI" wording in the general Community Licence text (read via a mirror, **UNVERIFIED** against stability.ai) | Revenue: card says "generating annual revenue of US $1,000,000 (or local currency equivalent) or less" | Single image in. GLB, UV-unwrapped, "delight" and roughness/metallic. Texture resolution flag (`--texture-resolution`). Props and cheap assets, not hero units | None. Model is free under the licence | **Runs on a Mac.** "Stable Fast 3D can also run on Macs via the MPS backend." 6GB VRAM. Recommends CPU if under 32GB unified memory |
| 5 | **Meshy, free plan** | **Yes. CC BY 4.0.** "makes such rights available to free plan customers under the Creative Commons Attribution 4.0 International License" | Required: "as long as the free plan customer provides appropriate credit to Meshy" | 100 monthly credits. CC BY allows commercial use | Same models as paid, but credits cap volume | 100 credits per month (pricing page) | Cloud |
| 6 | **TripoSG (VAST), self-hosted** | **Yes.** Licence "MIT" | Keep the MIT notice | None in licence | Single image in, GLB out. No PBR or texture claims on repo page. Geometry-first | None | **CUDA.** "CUDA-enabled GPU with at least 8GB VRAM" |
| 7 | **Direct3D-S2 (DreamTech), self-hosted** | **Yes.** "Direct3D-S2 is released under the MIT License." | Keep MIT notice | None in licence | OBJ output in example; no texture or PBR claim in README. Geometry-first | None | **CUDA.** 10GB at 512, about 24GB at 1024. Tested on Ubuntu 22.04 only |
| 8 | **Step1X-3D (StepFun), self-hosted** | **Probably yes.** Model metadata "apache-2.0" (HF card has no licence body) | None | None stated | Single image. Outputs textured GLB. PBR channels and resolution UNVERIFIED | None | CUDA implied, UNVERIFIED. No VRAM stated |
| 9 | **3D AI Studio, paid plan** (aggregator) | **Plausibly yes, with a caveat.** Paid "worldwide, perpetual, non-exclusive, transferable, and sublicensable license to such Output" | None | "We make no representation or warranty that the Output is free of such components or that you gain ownership over them." Aggregates other providers' models | UNVERIFIED | Credit plans UNVERIFIED | Cloud |
| 10 | **Luma Genie / Luma AI** | **Conditional.** Customer owns output, but "it can only use the Outputs for commercial purposes if the Outputs were produced during an active Subscription Term" | None | "OUTPUT OR PORTIONS THEREOF MAY BE OWNED OR CONTROLLED BY A THIRD PARTY". Services "intended for visitors located within the United States" | Genie-specific pages not read | Subscription, USD UNVERIFIED | Cloud |
| 11 | **Kaedim** | **Stated in FAQ only.** "All the 3D models that users create with Kaedim are the users' IP, given that you are subscribed to one of our plans." | None | Paid plans only. ToS §3.2 not read | Export GLB, FBX, OBJ, USD. Quality UNVERIFIED | UNVERIFIED | Cloud |
| 12 | **Sloyd** | **No, on the Starter terms.** Licence is "non-exclusive, perpetual, worldwide right to use models from the web-app". No redistribution right | None in ToU | Marketplace resale: Pro only | Parametric and procedural assets, not photo-style units | Plus about $11/mo (secondary) | Cloud |
| 13 | **Hunyuan3D 2.1 / 2.0** (Tencent) | **No, per the licence.** Territory: "THIS LICENSE AGREEMENT DOES NOT APPLY IN THE EUROPEAN UNION, UNITED KINGDOM AND SOUTH KOREA" | Required notice for distributions: "Tencent Hunyuan 3D 2.1 is licensed under the Tencent Hunyuan 3D 2.1 Community License Agreement." | Above 1 million MAU. §5(b) bars using outputs "to improve any other AI model". Output claim is favourable: "Tencent claims no rights in Outputs You generate." | Vendor claims PBR pipeline. 2.1 README: 10GB shape, 21GB texture, 29GB total. Example resolution 512 | None | Vendor says macOS, Windows, Linux. Not benchmarked on Apple Silicon |
| 14 | **Rodin / TRELLIS / other models via fal.ai** | **No, per fal's terms.** Grant is "for your own personal or internal business use" | n/a | §7: "Customer's Confidential Information includes Customer Input and Output Content generated for Customer." | Same models as above | Rodin $0.40 per generation. TRELLIS-2 $0.25 (512p), $0.30 (1024p), $0.35 (1536p) | Cloud |
| 15 | **Quaternius asset packs** (non-AI) | **Yes, with one risk.** Quaternius Asset License v1.0. No attribution. Commercial use "for personal, educational, or commercial purposes" | None | §3(a): "Redistributing Assets as standalone packs is prohibited". Publishing the files as a pack in a repo may be caught. Ask Quaternius | Low-poly. Vehicles, characters, environments | Free | n/a |
| 16 | **Kenney** (non-AI) | **Yes.** CC0 | None | None | Low-poly kits | Free | n/a |
| 17 | **Poly Haven** (non-AI) | **Yes.** CC0 covers "All assets (HDRIs, textures and 3D models)" | None | None | Realistic scanned and CC0 models: rocks, trees, props. Military vehicles unlikely | Free | n/a |
| 18 | **Sketchfab, CC0 or CC BY filter** (non-AI) | **Per asset.** CC0: "no conditions". CC BY: "Users can reuse the model commercially, but must credit the creator" | Required for CC BY | Avoid NC, ND and SA add-ons. The "Standard License" is not CC and is not an open licence | Varies widely | Free downloads | n/a |

**Excluded or unverifiable:**

- **Sparc3D**: no official open licence found. Secondary sources describe it as a subscription product. Exclude.
- **CSM**: `www.csm.ai` and `csm.ai` do not resolve (WebFetch: `getaddrinfo ENOTFOUND`; Agent Brave: `net::ERR_NAME_NOT_RESOLVED`). **UNVERIFIED**, cannot read its terms. A search returned a marketing claim that assets are "CC by 4.0"; not verified. Exclude until it resolves.
- **Hunyuan3D 2.5 / 3.x**: no open 3D weights found in the tencent organisation (165 models; front page shows only a 2mini-Turbo space). The Apache-2.0 "Hunyuan 3.0" news is about a language model. **UNVERIFIED**.
- **Pixal3D**: named in `licensing.md` as MIT. Not re-checked here.

---

## 2. Recommendation

**Best replacement for Tripo-quality units: Meshy paid plan (rank 1).** It is the only candidate with all of: multi-image input (as Tripo's multiview), textures up to 8K, and a written statement that paid customers own the output. It needs no attribution and has no territory limit. Keep the outputs inside the paid term and get one written confirmation from Meshy support, as for Tripo. Cost: about 30 credits per unit at 2K textures, so about 3,660 credits for 122 units. That is roughly four months on Pro (1,000 credits a month) or one month on Ultra (8,000 credits, per the pricing page).

**Best open-licence route with no contract on the files: TRELLIS.2 self-hosted (rank 2).** The model is MIT, the licence has no output clause, and the PBR GLB output matches what we need. Two blockers: it is single-image only, and it needs an NVIDIA GPU with at least 24GB. crichton is an Apple Silicon Mac, so this means a rented CUDA box. Cost of that box is UNVERIFIED. Output copyright is still open for any AI output (see section 4), but no vendor contract binds the files.

**Third option: Hyper3D Rodin on its own paid plan (rank 3).** Use Hyper3D's own platform, not fal. Confirm the commercial terms in writing, because the free-plan position is not stated.

**Best for props (trees, rocks, docks, buildings): Poly Haven and Kenney first, then SF3D.**

- **Poly Haven** (CC0, no attribution): realistic rocks and trees. Check that the set covers what the map needs before relying on it.
- **Kenney** (CC0, no attribution): low-poly buildings and kits. Works with the 2050 look only if the style fits.
- **SF3D** (local, runs on a Mac via MPS): generate docks, crates and similar props from a single render. Add "Powered by Stability AI" to the docs if the Community Licence applies. Check the revenue threshold for the owner.

**Do not use for the release:** Hunyuan3D 2.x (territory exclusion), Rodin or TRELLIS via fal.ai (fal's grant), Sparc3D, CSM (unreadable), free-plan Tripo output (Tripo retains all rights), Sloyd Starter output (no redistribution right).

---

## 3. Re-check of `docs/licensing.md`

| Verdict in `licensing.md` | Still holds? | What changed or what to add |
|---|---|---|
| Tripo paid: "very likely yes" for a public repo | **Yes, with the caveats stated.** Terms §5.2.2 say "Paid Users generally have all rights (including but not limited to: … distribute … authorize and license …)". The help centre table says "Sell as part of a 3D asset pack: Yes" and "Use in a commercial game (Steam, mobile, console): Yes" | The clause is hedged with "generally" and "Subject to the compliance with applicable laws … and the consent and authorization to authorize the Company". Keep the written confirmation. Terms "last updated: July 11, 2025" (read 2026-10-21). Free-credit outputs stay excluded (§5.2.1: "Tripo retains all rights") |
| Hunyuan3D-2.1 and Rodin via fal: "Don't ship" | **Yes, but the reasons differ from the doc.** | Hunyuan: the licence excludes the EU, UK and South Korea. Its output clause is favourable: "Tencent claims no rights in Outputs You generate." The licence's commercial threshold is "greater than 1 million monthly active users", which does not affect us. Rodin via fal: fal's grant is "for your own personal or internal business use", and §7 classes outputs as Customer Confidential Information. Hyper3D's own plans are a separate question (rank 3) |
| TRELLIS (MIT): "Yes" | **Yes.** MIT on model and code (read 2026-10-21) | The licence is clean. Hardware is not: CUDA only, 24GB, Linux-tested. The doc does not say this |
| Pixal3D (in the same line as TRELLIS) | **Not checked** | Re-check before relying on it |

---

## 4. What to distrust

- **Meshy's own inconsistency, resolved.** Free-plan §3.2 says "Meshy owns all right, title, and interest … in and to the Customer Output", and in the same clause grants CC BY 4.0. Read the CC BY grant as the specific licence it is. Credit line: "Meshy". Credit counts: pricing page says 100 monthly credits for Free. A third-party tracker says 300 (since July 2026) and is not an official source. Believe the primary page, and recheck before the release.
- **Meshy ToS date**: the `/cs/terms-of-use` page says "Last Updated: September 19, 2026". A search snippet said the terms were last updated March 7, 2026. Use the primary page.
- **Sloyd**: a search snippet said "Commercial use is permitted with attribution". The primary ToU has no attribution clause and no ownership clause. Primary wins.
- **SPAR3D card**: contradicts itself. The bullet says "$1,000,000 or more" while the intro says Enterprise is needed at $1,000,000 or more. SF3D says "or less". Treat thresholds as UNVERIFIED until read from Stability's own licence page.
- **Stability Community Licence text**: read via a mirror and a search snippet, not from stability.ai. Attribution wording is UNVERIFIED against the original.
- **TRELLIS.2 hardware**: secondary sources say 16GB or 24GB. Primary (HF and GitHub) says 24GB. Use 24GB.
- **Luma**: a 2023 page allowed commercial use with attribution for non-Pro accounts. The May 14, 2026 ToS limits commercial use to active subscriptions. Use the 2026 ToS.
- **Luma's territory line**: "intended for visitors located within the United States". Probably about the service, not the output. UNVERIFIED for outputs.
- **Vendor quality claims**: "production ready", "PBR-ready", "high-fidelity", "macOS supported" come from marketing or READMEs. None were benchmarked here. Run a test set of 5 units through each top candidate before committing money.
- **Free-tier outputs everywhere**: Tripo, Luma, Sloyd and Meshy treat free output differently. Meshy alone grants a CC licence on free output.
- **3D AI Studio** aggregates other providers' models. Its own terms disclaim third-party components. Trace the upstream provider before any use.
- **Hunyuan 2.x** has a conflicting Apache-2.0 header in some HF files. The LICENSE file wins, and it has the territory exclusion.
- **Sketchfab**: the CC terms were read from a help-centre search snippet, not a full fetch. The "Standard License" is not CC. Filter for CC0 and CC BY only, and read each asset's licence. Sketchfab's paid store closing is secondary-source only and UNVERIFIED.
- **Quaternius**: the QAL is not CC0. §3(a) bars redistributing assets "as standalone packs". Ask in writing before publishing the pack's files in a repo.
- **Output copyright**: none of the vendor terms promise that AI output is copyrightable. Read "owns" as "contractually owned", not "copyright held". A public licence on the files may therefore be the strongest claim available.

---

## 5. Unverified (not confirmed from a primary source)

- Hyper3D Rodin "Gen-2" as a named model (fal page says only "Rodin by Hyper3D").
- Rodin multi-image input, PBR output and texture resolution.
- Meshy PBR output and the USD price per credit.
- CSM terms (domain does not resolve).
- Kaedim ToS §3.2.
- Luma Genie terms (only general Luma ToS read).
- 3D AI Studio credit prices and third-party component list.
- Sloyd paid-plan ownership.
- TRELLIS.2 rented-GPU cost.
- TripoSR, Step1X-3D, Direct3D-S2 on Apple Silicon (not stated).
- Tripo API billing (the billing page read returned only its title).
- Hunyuan3D 2.1 on Apple Silicon. Vendor says macOS; not tested.
- Poly Haven and Kenney coverage of military vehicles or buildings.

---

## 6. Sources (read 2026-10-21 unless stated)

**Tripo**
- Terms of User Agreement, https://www.tripo3d.ai/terms (Agent Brave; "Last updated: July 11, 2025")
- How to Use Tripo Models Commercially, https://www.tripo3d.ai/help/privacy-policy/how-to-use-tripo-models-commercially (Agent Brave)
- API billing, https://platform.tripo3d.ai/docs/billing (no prices in read)

**Hunyuan**
- Hunyuan3D-2.1 licence, https://raw.githubusercontent.com/Tencent-Hunyuan/Hunyuan3D-2.1/main/LICENSE
- Hunyuan3D-2.0 licence, https://raw.githubusercontent.com/Tencent-Hunyuan/Hunyuan3D-2/main/LICENSE
- Hunyuan3D-2.1 repo, https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1
- Hunyuan3D-2.1 model card, https://huggingface.co/tencent/Hunyuan3D-2.1
- tencent organisation, https://huggingface.co/tencent

**Hyper3D / fal**
- Hyper3D terms, https://hyper3d.ai/legal/terms (no revision date shown)
- Hyper3D pricing, https://hyper3d.ai/pricing
- fal terms, https://fal.ai/terms ("Last Updated: September 8, 2026")
- fal Rodin page, https://fal.ai/models/fal-ai/hyper3d/rodin
- fal TRELLIS-2 page, https://fal.ai/models/fal-ai/trellis-2

**Microsoft TRELLIS**
- TRELLIS licence, https://raw.githubusercontent.com/microsoft/TRELLIS/main/LICENSE
- TRELLIS.2 repo, https://github.com/microsoft/TRELLIS.2
- TRELLIS.2-4B model card, https://huggingface.co/microsoft/TRELLIS.2-4B

**VAST**
- TripoSR licence, https://raw.githubusercontent.com/VAST-AI-Research/TripoSR/main/LICENSE
- TripoSR repo, https://github.com/VAST-AI-Research/TripoSR
- TripoSG licence, https://raw.githubusercontent.com/VAST-AI-Research/TripoSG/main/LICENSE
- TripoSG repo, https://github.com/VAST-AI-Research/TripoSG

**Stability**
- Stable Fast 3D model card, https://huggingface.co/stabilityai/stable-fast-3d
- Stable Fast 3D repo, https://github.com/Stability-AI/stable-fast-3d
- Stable Point Aware 3D (SPAR3D) card, https://huggingface.co/stabilityai/stable-point-aware-3d
- Stability Community Licence text: read via search mirrors (UNVERIFIED against stability.ai)

**Others**
- Direct3D-S2 repo, https://github.com/DreamTechAI/Direct3D-S2 (MIT)
- Step1X-3D card, https://huggingface.co/stepfun-ai/Step1X-3D
- Meshy terms, https://www.meshy.ai/cs/terms-of-use ("Last Updated: September 19, 2026")
- Meshy pricing, https://www.meshy.ai/pricing
- Meshy API pricing, https://docs.meshy.ai/en/api/pricing ("© 2026 Meshy LLC")
- Luma terms of service, https://lumalabs.ai/legal/tos ("Last updated: May 14, 2026")
- Luma licensing guide, https://lumalabs.ai/learning-hub/licensing (updated 05/28/2025)
- 3D AI Studio terms, https://www.3daistudio.com/AGB ("Last Modified: 19.08.2026")
- Kaedim FAQ, https://docs.kaedim3d.com/web-app/faq
- Sloyd terms, https://sloyd.ai/terms-of-use ("Last updated: 16 February 2026")
- CSM terms, https://www.csm.ai/terms-and-conditions (DNS failed; NOT READ)

**Non-AI**
- Quaternius Asset License, https://quaternius.com/license.html
- Kenney support, https://kenney.nl/support (CC0)
- Poly Haven licence, https://polyhaven.com/license (CC0)
- Sketchfab licence help, via search of help.sketchfab.com/en/articles/16152217 and related articles (snippet, not full fetch)

---

## 7. Confidence

- **High** on the licence text of Tripo, Hunyuan 2.x, TRELLIS, TripoSR, TripoSG, Direct3D-S2, Meshy (ToS, pricing), fal, Hyper3D, Quaternius, Kenney, Poly Haven, Luma ToS.
- **Medium** on SF3D attribution (mirror text), Sketchfab (snippet), 3D AI Studio (ToS read, but aggregator scope not checked), Kaedim (FAQ only).
- **Low** on anything marked UNVERIFIED. Nothing here has been tested by generating units.

**Next action:** send written confirmation questions to Meshy and Tripo support (same wording as `licensing.md` section "questions"), and run a five-unit trial on Meshy paid (2K textures) and on a rented TRELLIS.2 box before committing the 122-unit budget.
