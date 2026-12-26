# Audio Library

A page of the viewer for sorting the sound library: listen, rate 1 to 5, favourite, and move sounds between categories, quickly,
across 2,000 to 3,000 voice takes and sound effects. Claude's own rating sits in its own column next to solar.io's. The look follows
Generals Forge (the C&C mod editor in `C-C_ZH_mod/apps/web`): dark console, amber accent, dense table, Forge's tokens.

- URL: `/audio.html` on the viewer. On crichton: `https://<host>:7101/audio.html` (tailnet, phones too) or
  `http://127.0.0.1:7100/audio.html`. `?fixture=1` opens the synthetic demo catalogue.
- Code: `apps/viewer/audio.html`, `apps/viewer/src/audio/` (page), `apps/viewer/dev/audioLibraryPlugin.ts` (dev-server endpoints).
- Tests: `apps/viewer/tests/audioLibraryPlugin.test.ts`, `audioModel.test.ts`, `audioStore.test.ts`.

## Using it

The sidebar splits **Voice** (faction, then unit) from **Sound effects** (category, then subcategory). The chips under the search box
refine one level further: line type (select, move, attack, create) for voices, subcategory inside a category. **Filters** opens the
rest: your rating (including Unrated), Claude's rating, licence (shippable or not), favourites, moved by you, source.

Keys (library and triage):

| Key | Does |
|---|---|
| ↑ ↓ or J K | move; plays the sound when Autoplay is on |
| Space | play / stop |
| 1 to 5 | rate (the same number again clears); moves on when "Next after rating" is on |
| 0, Backspace | clear the rating |
| Enter | agree with Claude: take its rating |
| F | favourite |
| C | category picker (type to filter, ↑↓, Enter) |
| S, → | skip to the next |
| X (Shift for a range) | select for bulk edit |
| U | unrated only |
| T | Triage view |
| I | Inspect panel |
| / | search |
| ⌘Z / Ctrl+Z | undo the last change |

**Triage** (T or the header button) takes the unrated sounds of the current view one at a time, with progress ("412 / 1,903
rated in Weapons · Energy"), Claude's reason, Up next, and More like this (the item's `similar` list, each with its own rating pips,
to rate a cluster). Skipped sounds go to the end of the queue. **Bulk edit**: tick rows (Shift for a range), then rate, move,
favourite or clear them together. **Export** downloads the catalogue with your review merged in (`gen.audio-library-reviewed/1`).
Every change is saved at once; the status bar shows Saved, Saving or Not saved (with Retry).

**For review.** The audio agent can hand solar.io a list of sounds to listen to, in groups, each with a question. When
`content/audio-library/review-requests.json` has groups, a **For review** section tops the sidebar: **All for review** and one entry
per group, each with "reviewed / total". A sound is *reviewed* when solar.io has given it a rating, a favourite or a note (`isReviewed` in
`model.ts`; a category move alone does not count). Selecting a group shows its sounds in the group's own order (not re-sorted until
a column header is clicked) under a banner with the group's title, its question, the progress and a **Not yet reviewed** switch;
**Leave** goes back to the library. Each sound's request note shows under its name (a line of its own on phones) and, with the
group's question, in Inspect and on the triage card. **Filters › For review** (Requested only, then Not yet reviewed) combines the
requested sounds with every other filter. A place in the sidebar tree (Library, Favourites, a category) leaves the review view; the
chips and the Filters panel combine with it. **Triage** (T) in a group walks that group's not-yet-reviewed sounds in group order,
with "reviewed" progress. A sound may be in several groups; "All for review" lists it once. The page never writes the requests file.

## The catalogue (`tools/audio/library.py`)

`content/audio-library/catalog.json` is generated, never hand-edited. Rebuild it after adding a pack (about 10 minutes on crichton's GPU):

    $GEN_ASSETS_ROOT/threat-command-audio/.venv-mlx/bin/python tools/audio/library.py

- **Sources:** `SOURCES` in the script. Each is a folder under `$GEN_ASSETS_ROOT` with its licence, credit and URL. Only open-licence packs are listed: no Sonniss, no Zero Hour. Shipped 2050 voice takes are `<event>/<event>_<n>.wav`; the `.m4a` beside each is a preview copy and is skipped.
- **Category:** decided in this order:
  1. Our own sounds are filed by what made them: the weapon recipe in `docs/skins/2050/sfx.json`, the death pool, or the voice line's script.
  2. Otherwise a name in the file, its folder or the pack's own description (`KEYWORDS`; the firearm library's master sheet counts) names candidates. CLAP (`laion/larger_clap_general`, one sentence per subcategory) picks among them.
  3. With no name to go on, CLAP decides alone.
  A pack author's name outranks the model: CLAP alone filed Helton Yan's footsteps as "teleport" and Kenney's doors as "charge-up".
- **Claude's rating:** Claude cannot listen, so it starts from 5 and loses points for measured faults:
  - clipping, an audible noise floor, a cut-off tail, dead air, low bandwidth or a DC offset;
  - for a sound filed by recipe or by CLAP alone, the classifier not hearing it as its category;
  - near-identical CLAP embeddings with a sound of another family (our weapon takes; "sounds almost the same as …").
  The reason on hover lists what was measured.
- **Similar:** the six nearest sounds of the same kind by CLAP embedding (cosine).

## Environment

| Variable | Default | What |
|---|---|---|
| `GEN_AUDIO_LIBRARY` | `~/threat-command-assets` | Library root the sound files are served from, read-only |
| `GEN_ASSETS_ROOT` | `~/threat-command-assets` | Where the audio tools under `tools/audio/` look for the outside-git asset library (their default for `GEN_AUDIO_LIBRARY` and the sound-library folders) |
| `GEN_AUDIO_REVIEW` | `~/Library/Application Support/generals-engine/audio-review.json` | solar.io's review file (read and written) |
| `GEN_AUDIO_CATALOG` | `<repo>/content/audio-library/catalog.json` | The catalogue |
| `GEN_AUDIO_REQUESTS` | `<repo>/content/audio-library/review-requests.json` | The review requests (read-only; edited by the audio agent) |

`scripts/viewer-service.sh` exports the first two. A review file inside the repo checkout or inside `GEN_ZH_DATA` /
`GEN_GENERALS_DATA` turns writes off (503 and a log line) instead of stopping the viewer. QA servers use a port in 7120 to 7139 and
point `GEN_AUDIO_REVIEW` at a scratch file. A synthetic library to QA with (catalogue plus WAVs, no third-party audio):
`npx tsx apps/viewer/tests/fixtures/audioLibraryFixture.ts qa 2847 <scratch dir>`, then `GEN_AUDIO_LIBRARY=<dir>/lib
GEN_AUDIO_CATALOG=<dir>/catalog.json`, and `GEN_AUDIO_REQUESTS=<scratch requests file>` for the For review section (`?fixture=1` has
its own demo requests, `apps/viewer/tests/fixtures/audio-review-requests.json`).

## Endpoints (dev server only)

| Request | Answer |
|---|---|
| `GET /__audio/status` | `{library, catalog, review: {path, writable, error}, requests: {path, exists}}` |
| `GET /__audio/catalog` (`?fixture=1`) | the catalogue (gzip when asked); 404 `{error:"missing"}` when not generated yet |
| `GET /__audio/lib/<path>` | a sound file: `.wav .ogg .mp3 .flac .m4a .opus` only, Range and HEAD; `..`, absolute paths, encoded separators and symlinks out of the root are refused |
| `GET /__audio/requests` (`?fixture=1`) | the review requests as written; an empty `{format, groups: []}` when the file is missing; 409 when it is not a JSON object. No write endpoint (POST, PUT and DELETE get 405) |
| `GET /__audio/review` | the review document (an empty one when the file does not exist) |
| `PUT /__audio/review/<id>` | merge one item's fields; `null` clears a field |
| `POST /__audio/review/bulk` | `{ids: [...], patch: {...}}`, one patch for many items |

Writes need `X-Gen-Audio-Write: 1` and an `Origin` naming the request's host (CSRF), are serialised, read the file fresh, and
replace it atomically (temp file and rename; the previous version kept as `<file>.prev`). A file that is not a review document is
never overwritten (409). Hosts: loopback plus `GEN_VIEWER_PUBLIC_HOST`.

## Formats

**Catalogue** `gen.audio-library/1` (read-only, generated separately):

```jsonc
{
  "format": "gen.audio-library/1", "generated": "2026-10-22T…Z",
  "sources": [{ "id": "kenney-scifi", "name": "Kenney Sci-fi Sounds", "url": "…", "licence": "CC0", "credit": null, "shippable": true }],
  "categories": [{ "id": "weapon-energy", "label": "Weapons · Energy", "kind": "sfx", "subcategories": [{ "id": "laser", "label": "Laser" }] }],
  "items": [{
    "id": "kenney-scifi/laserLarge_000", "source": "kenney-scifi", "path": "sound-library/kenney/…/laserLarge_000.ogg",
    "kind": "sfx", "category": "weapon-energy", "subcategory": "laser", "tags": ["laser", "short"],
    "duration": 0.61, "sampleRate": 44100, "channels": 1, "peakDb": -1.2, "loudnessDb": -18.4, "loop": false,
    "waveform": [0.02, 0.4],                       // 64 peaks, 0..1
    "ai": { "rating": 4, "reason": "…", "confidence": 0.71, "labels": [{ "label": "laser blast", "score": 0.62 }] },
    "similar": ["kenney-scifi/laserLarge_001"],     // up to 6
    "voice": { "faction": "Argent", "unit": "Sabre", "line": "select", "text": "Sabre online.", "take": 2 }  // voices only
  }]
}
```

The page reads it tolerantly: items without an id or path are skipped (and counted in a notice), duplicates keep the first,
categories and sources that items name but the catalogue does not list are added, missing fields stay empty.

**Review** `gen.audio-review/1` (solar.io's, read and written by the page):

```json
{ "format": "gen.audio-review/1", "items": { "<id>": { "rating": 4, "favorite": true, "category": "weapon-gun", "subcategory": "rifle", "note": "…", "updated": "2026-10-22T…Z" } } }
```

An entry holds only what solar.io changed. `favorite: false`, an empty note and a move back to the catalogue category are stored as
absent; an entry with nothing left is removed.

**Review requests** `gen.audio-review-requests/1` (written by the audio agent, by hand or by script; read-only for the page):

```jsonc
{ "format": "gen.audio-review-requests/1", "updated": "2026-10-25",
  "groups": [{ "id": "rockets", "title": "Rockets and missiles (reworked)", "note": "Do these read as rockets? Rate each 1-5.",
               "items": [{ "id": "tc-sfx/LancerWeapon/LancerWeapon_1", "note": "missile; CLAP rank for 'rocket' 21/95" }] }] }
```

Item ids are catalogue item ids; the order of `items` is the order shown. The page reads it tolerantly: unknown ids are skipped and
counted in a notice, a repeated sound in one group keeps its first place, a group without an id, with a repeated id or with no known
sound is skipped (counted), a missing title becomes the id. A sound may appear in several groups.

A group may carry `since` (an ISO time) when it re-requests sounds that were rebuilt under the same id: solar.io's review of such a
sound counts as reviewed only when its `updated` is at or after `since`, since an older rating was of the old sound
(`Library.reviewed` in `model.ts`, used by the progress counts, Not yet reviewed and the review triage).

**Export** `gen.audio-library-reviewed/1`: the catalogue's sources, categories and items, each item with its effective `category` and
`subcategory`, the catalogue's own as `catalogCategory` / `catalogSubcategory`, and `sam: {rating, favorite, note, recategorised, updated}`.
