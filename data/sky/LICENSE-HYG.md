# HYG Database — licence and attribution

`data/sky/stars.json` is an **adapted work** of the HYG Database v4.1 by David Nash (astronexus).

- Original: HYG Database v4.1, file `hyg/CURRENT/hygdata_v41.csv`, from the archive repository
  https://github.com/astronexus/HYG-Database (the project now lives at https://codeberg.org/astronexus/hyg).
- Licence of the original and of this adapted file: **Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)**,
  https://creativecommons.org/licenses/by-sa/4.0/
- Attribution: "HYG Database by David Nash (astronexus), CC BY-SA 4.0".

## Changes made (as required by CC BY-SA 4.0)

Produced by `scripts/build_sky.py`:
- kept only stars with apparent magnitude V ≤ 6.5 and removed the Sun;
- removed secondary components lying within 1 arcminute of their primary (not separable by eye); the primary keeps a count of system members;
- right ascension converted from hours to degrees; distance converted from parsecs to light years (unknown distances, 100000 pc in HYG, set to null);
- kept the columns: hip, proper, ra, dec, mag, absmag, dist, spect, ci, bayer, flam, con, var; added a count of multiple-system members and an Arabic name column (from `config/sky-names-ar.json`, our own work);
- values rounded (positions to 1e-4°, distances to 0.1 ly, absolute magnitude to 0.01, B−V to 0.001).

No warranty is given by the licensor. This notice applies to `data/sky/stars.json` only.
