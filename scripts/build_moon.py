#!/usr/bin/env python3
"""Build the moon-explorer feature list from the IAU/USGS Gazetteer of Planetary Nomenclature.

Input:
  --dbf  MOON_nomenclature_center_pts.dbf  (USGS Astrogeology export of the IAU Gazetteer of Planetary
         Nomenclature, https://planetarynames.wr.usgs.gov/ — U.S. Government work, public domain).
Output:
  data/moon/features.json  named features (lettered "satellite" craters excluded), compact columns.

Longitudes are converted from 0–360° E to −180…180° E. Only gazetteer values are copied.
Pure Python (reads dBase III directly), no third-party dependencies.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import struct
from pathlib import Path

COLUMNS = ["name", "code", "lat", "lon", "diam_km", "origin", "id", "approved"]


def read_dbf(path: Path) -> list[dict]:
    raw = path.read_bytes()
    n, header_len, rec_len = struct.unpack("<IHH", raw[4:12])
    fields, off = [], 32
    while raw[off] != 0x0D:
        d = raw[off:off + 32]
        fields.append((d[:11].split(b"\0")[0].decode(), d[16]))
        off += 32
    rows = []
    for i in range(n):
        rec = raw[header_len + i * rec_len: header_len + (i + 1) * rec_len]
        if rec[:1] == b"*":  # deleted record
            continue
        pos, r = 1, {}
        for name, length in fields:
            r[name] = rec[pos:pos + length].decode("utf-8", "replace").strip()
            pos += length
        rows.append(r)
    return rows


def build(dbf: Path, out: Path) -> dict:
    rows = read_dbf(dbf)
    feats = []
    for r in rows:
        if r["type"] == "Satellite Feature" or not r["code"]:
            continue
        lon = float(r["center_lon"])
        lon = lon - 360 if lon > 180 else lon
        fid = r["link"].rstrip("/").split("/")[-1] if r.get("link") else None
        feats.append([r["name"] or r["clean_name"], r["code"], round(float(r["center_lat"]), 4), round(lon, 4),
                      round(float(r["diameter"]), 2) if r["diameter"] else None, (r["origin"] or "")[:200] or None,
                      int(fid) if fid and fid.isdigit() else None, (r["approvaldt"] or "")[:10] or None])
    feats.sort(key=lambda f: -(f[4] or 0))
    doc = {
        "schema_version": 1, "generated_at_utc": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "columns": COLUMNS, "units": {"lat": "deg (planetocentric)", "lon": "deg east, −180…180", "diam_km": "km"},
        "source": {"name": "Gazetteer of Planetary Nomenclature (IAU WGPSN / USGS Astrogeology)", "url": "https://planetarynames.wr.usgs.gov/",
                   "license": "Public domain (U.S. Government work)", "attribution": "IAU Working Group for Planetary System Nomenclature; USGS Astrogeology Science Center",
                   "export": dbf.name, "export_records": len(rows)},
        "excluded": "Lettered satellite features (e.g. 'Marco Polo P').",
        "count": len(feats), "features": feats,
    }
    out.mkdir(parents=True, exist_ok=True)
    (out / "features.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return {"records": len(rows), "features": len(feats)}


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dbf", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=Path("data/moon"))
    print(json.dumps(build(**vars(ap.parse_args()))))
