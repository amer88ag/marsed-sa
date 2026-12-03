# Sky-guide data

| File | Source | Licence | Notice |
|---|---|---|---|
| `stars.json` | HYG Database v4.1 (David Nash / astronexus), adapted | CC BY-SA 4.0 (same licence for this adapted file) | `LICENSE-HYG.md` |
| `constellations.json` | d3-celestial constellation lines and label points (© 2015 Olaf Frohn), reformatted | BSD-3-Clause | `LICENSE-d3-celestial.txt` |

Built with `scripts/build_sky.py`. Arabic names (`config/sky-names-ar.json`) are this project's own compilation.

## Facts quoted in code

- **Meteor showers** (`src/services/sky/sky-engine.js`, `METEOR_SHOWERS`): dates of activity, solar longitude of maximum,
  radiant, velocity and ZHR for 13 showers, from the *IMO Meteor Shower Calendar 2026*, Table 5 "Working List of Visual Meteor Showers",
  International Meteor Organization, J. Rendtel (ed.), https://www.imo.net/resources/calendar/ . These are factual values,
  cited with attribution in the code, on the page and in `docs/DATA_SOURCES.md`; no text, tables or figures of the calendar are reproduced.
- **Bortle scale** limiting magnitudes: J. E. Bortle, "Introducing the Bortle Dark-Sky Scale", Sky & Telescope, Feb 2001 (factual ranges, midpoints used).
- **WMM2025** coefficients: `vendor/wmm/2025/README.md` (public domain).
