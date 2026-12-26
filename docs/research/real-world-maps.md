# Real-world map data for 2050 maps (research, 2026-10-26)

Question (solar.io): can maps be built from real places, or real places be used to generate unique maps? The three sources he found (OpenMapTiles, Protomaps, OpenFreeMap) were checked against their own docs, licence files and the OSM/ODbL legal pages. Every source URL is listed at the end.

## The three sources

All three are OpenStreetMap underneath. None adds data OSM doesn't have, and none has terrain height.

| | OpenMapTiles | Protomaps | OpenFreeMap |
|---|---|---|---|
| What it is | A vector-tile schema plus a toolchain to build tiles from OSM | A basemap in one PMTiles file (Planetiler build, a schema adapted from Tilezen) | Free public hosting of tiles in the unmodified OpenMapTiles schema |
| Max zoom | Not stated | z15 (planet about 120 GB, vendor figure) | z14 (from its TileJSON) |
| Code licence | BSD | BSD-3 | MIT |
| Schema / design licence | CC-BY 4.0; products must visibly credit "OpenMapTiles.org" | Design CC0; schema credits Tilezen | Uses the OpenMapTiles schema (CC-BY) |
| Data licence | ODbL (OSM) | ODbL; Protomaps calls its tiles "Produced Works" (its own view, not OSMF's) | ODbL; credit "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" |
| Offline / bulk | Self-generate (needs >15 GB disk) | `pmtiles extract --bbox`; copy to your own host, don't hotlink | 3,000 tiles or 50 MB per download, at most 4 parallel requests |

What the tiles keep at their highest zoom:
- building footprints with heights;
- road classes with bridge and tunnel flags, but no road widths;
- rivers, streams and water polygons;
- land use (residential, industrial and so on);
- land cover (wood, farmland, grass, wetland);
- points of interest.

Neither schema has single trees. Raw OSM keeps every tag (`natural=tree`, `lanes`, `width`, `building:levels`), so it is the better input for a map builder.

## Better input: raw OSM extracts
- **Geofabrik:** daily `.osm.pbf` extracts by region (ODbL; credit "Data processed by Geofabrik GmbH and created by OpenStreetMap Contributors").
- **Overpass:** fine for a small area while authoring. Its usage policy forbids an app for non-OSM users that relies on the public servers, so the game must not query it from players' machines.

## Elevation
- **USGS 3DEP:** public domain ("without use restrictions"), US only, down to 1 m.
- **Copernicus GLO-30 (global 30 m):** licence NOT confirmed. The portal terms read say no redistribution and no derivative works. Blocked until the product licence is read.
- **AWS Terrain Tiles and Mapterhorn:** mixed sources, each with its own attribution; the combined licence is not stated. Check before use.
- **Scale:** an XL map is about 1 km across (4.5 world units a metre). 30 m data gives about 36 samples across the map: enough for hills and valleys, with the detail filled in by our own generator.

## ODbL and what this project may ship
Clear:
- Any use needs "© OpenStreetMap" credit; a game's credits screen or menu is acceptable.
- A rendered result (a map image, a game) is a Produced Work: credit only, no share-alike.
- A database derived from OSM and used publicly must itself be ODbL, and a machine-readable copy must be offered. Shipped map files holding real roads, buildings and rivers would very likely be this.
- Downloading OSM data on the player's machine ships no OSM data, so the tool carries no share-alike obligation. It still needs its own data host, not public Overpass.

The three ways to use it:
1. **Ship maps of real places:** they are ODbL data and need their own folder and licence notice. `docs/licensing.md` currently keeps share-alike out of the main asset folders.
2. **Generate unique maps using real places only as statistics or inspiration** (road density, block sizes, river curvature, woodland share), copying no geometry: likely outside ODbL. The grey area is "repeated and systematic" extraction, so copying or snapping to real road segments would cross it. This is the cleanest fit for an open-source game.
3. **A player-side "map my town" tool:** fine with in-game credit. A map the player then shares is an ODbL database.

Recommendation: build route 2 first. Route 1 only with a separate ODbL data folder and, ideally, an answer from the OSMF Licence Working Group. Do not ship Protomaps or OpenFreeMap tiles; use them only as references while developing.

## Prior art
- **OSM2World:** MIT. OSM to 3D models (glTF, OBJ).
- **Blosm (blender-osm):** GPL. Usable as an external tool, never vendored into the engine.
- **BlenderGIS:** licence not stated on its page.

## Not verified
- The size of a 1–2 km² extract (estimated tens of MB; the measuring tool was not run).
- The Copernicus DEM licence.
- Mapterhorn's attribution list.
- OpenFreeMap's full terms (its terms page returned 404).

## What to distrust
- Protomaps calling its tilesets Produced Works is the vendor's view, not OSMF's.
- The OSM Legal FAQ is a community wiki page and says so.
- The planet sizes are vendor or wiki figures.

## Sources
openmaptiles.org, openmaptiles.org/docs, openmaptiles.org/schema, github.com/openmaptiles/openmaptiles; protomaps.com, docs.protomaps.com (downloads, pmtiles/cli, basemaps/layers), github.com/protomaps/basemaps; openfreemap.org, openfreemap.org/quick_start, github.com/hyperknot/openfreemap, tiles.openfreemap.org/planet/latest (TileJSON); openstreetmap.org/copyright, opendatacommons.org/licenses/odbl/1-0, osmfoundation.org/wiki/Licence/Attribution_Guidelines, osmfoundation.org/wiki/Licence/Community_Guidelines, wiki.openstreetmap.org/wiki/Legal_FAQ, operations.osmfoundation.org/policies/api, dev.overpass-api.de/overpass-doc/en/preface/commons.html, download.geofabrik.de, wiki.openstreetmap.org/wiki/Planet.osm; usgs.gov/3d-elevation-program, dataspace.copernicus.eu/terms-and-conditions, registry.opendata.aws/terrain-tiles, github.com/tilezen/joerd/blob/master/docs/attribution.md, mapterhorn.com; github.com/tordanik/OSM2World, github.com/vvoovv/blender-osm, github.com/domlysz/BlenderGIS.

## US public-domain base (follow-up, 2026-10-26)
solar.io's direction: use US public-domain data as the base, and real places as a guide to how roads look in rural, suburban and city areas.

| Dataset | Licence | Resolution | Gives | Source |
|---|---|---|---|---|
| Census TIGER/Line | No copyright (17 U.S.C. 105); the Census asks to be cited. "TIGER/Line®" is a registered trademark: never use it in a product name | No stated positional accuracy | Roads by class (MTFCC S1100 primary, S1200 secondary, S1400 local, S1500 4WD, S1630 ramp, S1640 frontage), rail R1011, lakes and reservoirs. Bridges: `PASSFLG = "B"` on the All Lines (edges) layer | census.gov TIGER/Line 2025 technical documentation, ch. 1 |
| NLCD (MRLC/USGS) | USGS public domain, credit requested | 30 m (stated for tree canopy; land cover not confirmed on a primary page) | 16 classes: 21–24 developed open/low/medium/high, 41–43 forest, 81 pasture, 82 crops, 11 water, wetlands. Also impervious surface and tree canopy. Annual 1985–2025 | mrlc.gov/data, mrlc.gov/node/615, usgs.gov copyrights-and-credits |
| USGS 3DEP | "free of charge and without use restrictions" | 1/3 arc-second (about 10 m) everywhere; 1 m in patches | Bare-earth elevation, lidar (AWS `usgs-lidar-public`) | usgs.gov/3d-elevation-program, registry.opendata.aws/usgs-lidar |
| NAIP (USDA) | Public domain (data.gov); AWS says "Public Domain with Attribution" | 30–100 cm | Aerial photos, RGB+NIR, for reference and measuring. The primary USDA licence text was not retrieved | catalog.data.gov NAIP, registry.opendata.aws/naip |
| NHD / 3DHP (USGS) | USGS public domain. NHD is frozen | 1:24,000 | Rivers, streams, lakes. No stream-width field found | usgs.gov/national-hydrography, usgs.gov/3d-hydrography-program |
| Microsoft US Building Footprints | **ODbL**: keep out of shipped data | 129.6 M footprints | Building outlines | github.com/microsoft/USBuildingFootprints |
| FEMA USA Structures | Unresolved ("government works" on data.gov, CC BY 4.0 reported elsewhere) | | Building outlines | catalog.data.gov/dataset/usa-structures |

**Conclusion:**
- TIGER + NLCD + 3DEP + NHD, with NAIP for reference, can feed generated or real-place maps shipped under a permissive or CC0 licence with no share-alike.
- Credit the Census Bureau and USGS anyway.
- Building positions come from our own rules (road frontage and land class), not from footprint datasets.

**Still open:**
- NAIP's primary USDA licence text.
- FEMA's licence.
- The TNM download API parameters (not live-tested).
- River widths: derive them from geometry or elevation.
