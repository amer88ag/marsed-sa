#!/usr/bin/env python3
"""Build the sky-guide data files from open catalogues.

Inputs:
  --hyg    hygdata_v41.csv  HYG Database v4.1, https://github.com/astronexus/HYG-Database
           (CC BY-SA 4.0, David Nash / astronexus). The derived file is shared under the same licence.
  --lines  constellations.lines.json  d3-celestial, https://github.com/ofrohn/d3-celestial (BSD-3-Clause, Olaf Frohn)
  --cons   constellations.json        d3-celestial (label positions only; names come from config/sky-names-ar.json)

Outputs:
  data/sky/stars.json           naked-eye stars (V <= 6.5), compact column format
  data/sky/constellations.json  stick-figure lines (RA/Dec degrees), label points, Arabic + IAU names

Only catalogue values are copied; nothing is estimated here. Unknown distances in HYG
(dist = 100000 pc) become null. Pure Python, no third-party dependencies.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
from collections import Counter
from pathlib import Path

MAG_LIMIT = 6.5
PC_TO_LY = 3.26156
COLUMNS = ["hip", "name_en", "ra", "dec", "mag", "absmag", "dist_ly", "spect", "ci", "bayer", "flam", "con", "multiple", "var", "name_ar"]


def num(v, nd=None):
    if v is None or v == "":
        return None
    try:
        f = float(v)
    except ValueError:
        return None
    return round(f, nd) if nd is not None else f


def build(hyg: Path, lines: Path, cons: Path, names: Path, out: Path) -> dict:
    ar = json.loads(names.read_text(encoding="utf-8"))
    rows = list(csv.DictReader(hyg.open(encoding="utf-8")))
    # Members per multiple-star system across the whole catalogue (not only naked-eye stars).
    system_size = Counter(r["base"] for r in rows if r.get("base"))
    by_id = {r["id"]: r for r in rows}

    def merged_component(r) -> bool:
        """Secondary components that sit on top of their primary (< 1 arcmin) cannot be seen apart by eye;
        HYG lists them as separate rows, which would draw the same star twice. The primary keeps the
        multiple-system count."""
        prim = r.get("comp_primary")
        if not prim or prim == r["id"] or prim not in by_id:
            return False
        p = by_id[prim]
        import math
        ra1, d1, ra2, d2 = (math.radians(float(x)) for x in (float(r["ra"]) * 15, r["dec"], float(p["ra"]) * 15, p["dec"]))
        c = math.sin(d1) * math.sin(d2) + math.cos(d1) * math.cos(d2) * math.cos(ra1 - ra2)
        return math.degrees(math.acos(max(-1.0, min(1.0, c)))) < 1 / 60

    stars = []
    merged = 0
    for r in rows:
        if r["id"] == "0":  # the Sun
            continue
        mag = num(r["mag"])
        if mag is None or mag > MAG_LIMIT:
            continue
        if merged_component(r):
            merged += 1
            continue
        dist_pc = num(r["dist"])
        dist_ly = None if dist_pc is None or dist_pc <= 0 or dist_pc >= 100000 else round(dist_pc * PC_TO_LY, 1)
        hip = int(r["hip"]) if r["hip"] else None
        base = r.get("base") or ""
        multiple = system_size[base] if base and system_size[base] > 1 else None
        stars.append([
            hip, r["proper"] or None, round(float(r["ra"]) * 15, 4), round(float(r["dec"]), 4), mag,
            num(r["absmag"], 2), dist_ly, r["spect"] or None, num(r["ci"], 3), r["bayer"] or None,
            int(r["flam"]) if r["flam"] else None, r["con"] or None, multiple, r["var"] or None,
            ar["stars"].get(str(hip)) if hip else None,
        ])
    stars.sort(key=lambda s: s[4])
    generated = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    star_doc = {
        "schema_version": 1, "generated_at_utc": generated, "columns": COLUMNS, "mag_limit": MAG_LIMIT,
        "units": {"ra": "deg (J2000)", "dec": "deg (J2000)", "dist_ly": "light years (null = unknown in source)", "ci": "B-V"},
        "source": {"name": "HYG Database v4.1", "url": "https://github.com/astronexus/HYG-Database", "license": "CC BY-SA 4.0",
                   "attribution": "HYG Database by David Nash (astronexus), CC BY-SA 4.0; this derived subset is shared under CC BY-SA 4.0."},
        "arabic_names": "config/sky-names-ar.json",
        "count": len(stars), "merged_components": merged,
        "notes": "Secondary components within 1 arcmin of their primary are omitted (not separable by eye); the primary's 'multiple' column counts all catalogue members.",
        "stars": stars,
    }
    line_doc = json.loads(lines.read_text(encoding="utf-8"))
    con_doc = json.loads(cons.read_text(encoding="utf-8"))
    labels = {f["id"]: f for f in con_doc["features"]}
    out_cons = []
    for f in line_doc["features"]:
        cid = f["id"]
        segs = [[[round((lon + 360) % 360, 3), round(lat, 3)] for lon, lat in seg] for seg in f["geometry"]["coordinates"]]
        lab = labels.get(cid)
        pt = lab["geometry"]["coordinates"] if lab else segs[0][0]
        out_cons.append({"id": cid, "iau": lab["properties"]["name"] if lab else cid, "ar": ar["constellations"].get(cid),
                         "label": [round((pt[0] + 360) % 360, 3), round(pt[1], 3)], "lines": segs})
    cons_out = {
        "schema_version": 1, "generated_at_utc": generated,
        "source": {"name": "d3-celestial constellation lines", "url": "https://github.com/ofrohn/d3-celestial", "license": "BSD-3-Clause",
                   "attribution": "Constellation lines © 2015 Olaf Frohn (d3-celestial), BSD-3-Clause."},
        "arabic_names": "config/sky-names-ar.json", "count": len(out_cons), "constellations": out_cons,
    }
    out.mkdir(parents=True, exist_ok=True)
    (out / "stars.json").write_text(json.dumps(star_doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (out / "constellations.json").write_text(json.dumps(cons_out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return {"stars": len(stars), "merged_components": merged, "constellations": len(out_cons), "arabic_named": sum(1 for s in stars if s[-1])}


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--hyg", type=Path, required=True)
    ap.add_argument("--lines", type=Path, required=True)
    ap.add_argument("--cons", type=Path, required=True)
    ap.add_argument("--names", type=Path, default=Path("config/sky-names-ar.json"))
    ap.add_argument("--out", type=Path, default=Path("data/sky"))
    print(json.dumps(build(**vars(ap.parse_args())), ensure_ascii=False))
