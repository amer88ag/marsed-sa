# Lunar reference data

| File | Source | Licence | SHA-256 |
|---|---|---|---|
| `lroc_color_poles_2k.jpg` (2048×1024) | NASA Scientific Visualization Studio, *CGI Moon Kit* (LRO LROC WAC colour mosaic with polar fill), copied unmodified from NASA's own repository `nasa/virgo` (Git LFS object, hash matches its LFS pointer) | Public domain (NASA) — credit: NASA's Scientific Visualization Studio | `4dcf81e6965fcdbc9026aa24df50bfab1303bdd4550080b96260976fbe17cbeb` |
| `lroc_color_poles_4k.jpg` (4096×2048) | Same, 4k version (loaded only when zooming in) | Public domain (NASA) | `cbefba7dbf045b0d0867604b354fdbf317692747263af131edf21b52bb2c2df4` |
| `features.json` | IAU/USGS Gazetteer of Planetary Nomenclature, export `MOON_nomenclature_center_pts` (2026-06-06), built by `scripts/build_moon.py` | Public domain (U.S. Government work) | — |

The map is a **reference mosaic** (equirectangular, 0° longitude at the centre, north up), not a photograph of the Moon tonight.
Landing sites: `config/moon-landings.json` (NASA NSSDCA). Arabic names: `config/moon-names-ar.json`.
