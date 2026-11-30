#!/usr/bin/env python3
"""Extract CHIRPS v3 RNL daily values for Saudi city points from public COGs."""
from __future__ import annotations
import argparse, datetime as dt, json, math
from pathlib import Path
from urllib.parse import urlsplit

COLLECTION_URL = "https://data.source.coop/wfp/chirps-rnl-daily/collection.geoparquet"
SOURCE_URL = "https://www.chc.ucsb.edu/data/chirps3"
SAUDI_BBOX = [34.0, 16.0, 56.0, 33.0]
CITIES = {
    "riyadh": {"name": "الرياض", "lat": 24.7136, "lon": 46.6753},
    "abha": {"name": "أبها", "lat": 18.2164, "lon": 42.5053},
    "jeddah": {"name": "جدة", "lat": 21.4858, "lon": 39.1925},
    "dammam": {"name": "الدمام", "lat": 26.4207, "lon": 50.0888},
    "tabuk": {"name": "تبوك", "lat": 28.3838, "lon": 36.5550},
    "hail": {"name": "حائل", "lat": 27.5114, "lon": 41.7208},
    "buraidah": {"name": "بريدة", "lat": 26.3260, "lon": 43.9750},
    "madinah": {"name": "المدينة المنورة", "lat": 24.5247, "lon": 39.5692},
    "makkah": {"name": "مكة المكرمة", "lat": 21.3891, "lon": 39.8579},
    "jazan": {"name": "جازان", "lat": 16.8892, "lon": 42.5511},
    "najran": {"name": "نجران", "lat": 17.5650, "lon": 44.2289},
    "arar": {"name": "عرعر", "lat": 30.9753, "lon": 41.0381},
    "sakaka": {"name": "سكاكا", "lat": 29.9697, "lon": 40.2064},
}

def parse_date_range(start, end, max_days=366):
    first, last = dt.date.fromisoformat(start), dt.date.fromisoformat(end)
    if last < first: raise ValueError("end date must be on or after start date")
    count = (last-first).days+1
    if count > max_days or count > 366: raise ValueError("extract at most 366 days per run; use annual batches")
    if last >= dt.date.today(): raise ValueError("CHIRPS final data dates must be in the past")
    if first < dt.date(1981,1,1): raise ValueError("CHIRPS v3 RNL historical coverage starts in 1981")
    return [first+dt.timedelta(days=i) for i in range(count)]

def item_date(item):
    value=item.get("properties",{}).get("datetime") or item.get("datetime")
    if not value: raise ValueError("STAC item has no datetime")
    return dt.datetime.fromisoformat(value.replace("Z","+00:00")).date().isoformat()

def asset_href(item):
    assets=item.get("assets") or {}
    candidates=[a.get("href","") for a in assets.values() if isinstance(a,dict)]
    href=next((v for v in candidates if urlsplit(v).path.lower().endswith((".tif",".tiff"))),None)
    if not href or not href.startswith("https://"): raise ValueError("STAC item has no public HTTPS GeoTIFF asset")
    return href

def clean_value(value):
    try:
        import numpy as np
        if np.ma.is_masked(value): return None
    except ImportError: pass
    try: number=float(value)
    except (TypeError,ValueError): return None
    if not math.isfinite(number) or number < 0 or number == -9999: return None
    return round(number,2)

def search_items(start,end):
    try: import rustac
    except ImportError as exc: raise RuntimeError("Install rustac to query the CHIRPS RNL STAC GeoParquet index") from exc
    return rustac.search_sync(COLLECTION_URL,bbox=SAUDI_BBOX,datetime=f"{start}/{end}")

def extract_dataset(start,end,searcher=None,opener=None):
    days=parse_date_range(start,end)
    if searcher is None: searcher=search_items
    if opener is None:
        try: import rasterio
        except ImportError as exc: raise RuntimeError("Install rasterio to read remote CHIRPS COG assets") from exc
        opener=rasterio.open
    items=searcher(days[0].isoformat(),days[-1].isoformat())
    by_date={}
    for item in items:
        date=item_date(item)
        if date in by_date: raise ValueError(f"Duplicate CHIRPS RNL item for {date}")
        by_date[date]=item
    records={city_id:[] for city_id in CITIES}
    for day in days:
        key=day.isoformat()
        values={city_id:None for city_id in CITIES}
        item=by_date.get(key)
        if item is not None:
            href=asset_href(item)
            with opener(href) as dataset:
                if dataset.count < 1: raise ValueError(f"No raster band in CHIRPS asset for {key}")
                if dataset.crs is None: raise ValueError(f"Missing CRS in CHIRPS asset for {key}")
                bounds = dataset.bounds
                if not all(math.isfinite(float(v)) for v in (bounds.left, bounds.bottom, bounds.right, bounds.top)):
                    raise ValueError(f"Invalid raster bounds in CHIRPS asset for {key}")
                if bounds.left >= bounds.right or bounds.bottom >= bounds.top:
                    raise ValueError(f"Invalid raster extent in CHIRPS asset for {key}")
                try:
                    from rasterio.warp import transform as transform_coordinates
                except ImportError as exc:
                    raise RuntimeError("Install rasterio with warp support to transform city coordinates") from exc
                city_ids = list(CITIES)
                lons = [CITIES[city_id]["lon"] for city_id in city_ids]
                lats = [CITIES[city_id]["lat"] for city_id in city_ids]
                xs, ys = transform_coordinates("EPSG:4326", dataset.crs, lons, lats)
                values = {city_id: None for city_id in city_ids}
                sample_coords = []
                sample_ids = []
                for city_id, x, y in zip(city_ids, xs, ys):
                    if bounds.left <= x < bounds.right and bounds.bottom < y <= bounds.top:
                        sample_ids.append(city_id)
                        sample_coords.append((x, y))
                samples = list(dataset.sample(sample_coords, indexes=1, masked=True)) if sample_coords else []
                if len(samples) != len(sample_ids):
                    raise ValueError(f"Incomplete city samples for {key}")
                for city_id, sample in zip(sample_ids, samples):
                    values[city_id] = clean_value(sample[0])
        for city_id in CITIES: records[city_id].append({"date":key,"precipitation_mm":values[city_id]})
    if not any(row["precipitation_mm"] is not None for rows in records.values() for row in rows):
        raise RuntimeError("No valid Saudi city pixels found; refusing to emit an empty archive")
    return {
      "schema_version":1,"source":"CHIRPS v3 DAILY RNL FINAL via WFP Source Cooperative COG",
      "date_range":{"start":days[0].isoformat(),"end":days[-1].isoformat(),"days":len(days)},
      "source_url":SOURCE_URL,"distribution_url":COLLECTION_URL,"units":"mm/day",
      "products":{"rnl":"daily final; pentad totals disaggregated using ECMWF ERA5"},
      "spatial_sampling":"nearest grid cell at city coordinates; not city-area mean",
      "date_semantics":"daily labels assigned during pentad disaggregation; not a uniform station observation window",
      "generated_at_utc":dt.datetime.now(dt.timezone.utc).isoformat(),"cities":CITIES,"series":{"rnl":records},
      "provenance":{"producer":"Climate Hazards Center, UCSB","distribution_processor":"WFP Humanitarian Data Cube",
        "host":"Source Cooperative","license":"CC BY 4.0",
        "attribution":"CHIRPS v3, Climate Hazards Center, UCSB; distributed by WFP Source Cooperative",
        "limitations":["RNL gridded estimate, not a rain-gauge observation","nearest grid cell, not a city-area average"]}
    }


def _validated_rows(payload):
    if payload.get("schema_version") != 1 or payload.get("units") != "mm/day":
        raise ValueError("Unsupported CHIRPS archive schema or units")
    if payload.get("cities") != CITIES:
        raise ValueError("CHIRPS archive city definitions do not match")
    series = payload.get("series")
    if not isinstance(series, dict) or not series:
        raise ValueError("CHIRPS archive has no product series")
    indexed = {}
    for product, city_rows in series.items():
        if not isinstance(city_rows, dict) or set(city_rows) != set(CITIES):
            raise ValueError(f"Invalid city coverage for product {product}")
        indexed[product] = {}
        for city_id, rows in city_rows.items():
            if not isinstance(rows, list):
                raise ValueError(f"Invalid rows for {product}/{city_id}")
            by_date = {}
            for row in rows:
                if not isinstance(row, dict) or not isinstance(row.get("date"), str):
                    raise ValueError(f"Invalid dated row for {product}/{city_id}")
                try:
                    date = dt.date.fromisoformat(row["date"])
                except ValueError as exc:
                    raise ValueError(f"Invalid date {row.get('date')}") from exc
                if date.isoformat() != row["date"]:
                    raise ValueError(f"Non-canonical date {row['date']}")
                if row["date"] in by_date:
                    raise ValueError(f"Duplicate date {row['date']} for {product}/{city_id}")
                value = row.get("precipitation_mm")
                if value is not None:
                    number = float(value)
                    if not math.isfinite(number) or number < 0:
                        raise ValueError(f"Invalid precipitation value for {product}/{city_id}/{row['date']}")
                    value = round(number, 2)
                by_date[row["date"]] = {"date": row["date"], "precipitation_mm": value}
            indexed[product][city_id] = by_date
        city_date_sets = [set(indexed[product][city_id]) for city_id in CITIES]
        if city_date_sets and any(dates != city_date_sets[0] for dates in city_date_sets[1:]):
            raise ValueError(f"Inconsistent date coverage across cities for product {product}")
        dates = sorted(city_date_sets[0]) if city_date_sets else []
        for previous, current in zip(dates, dates[1:]):
            if (dt.date.fromisoformat(current) - dt.date.fromisoformat(previous)).days != 1:
                raise ValueError(f"Non-contiguous daily archive for product {product}: gap after {previous}")
    return indexed


def merge_datasets(existing, incoming):
    """Merge daily products without overwriting valid values or hiding conflicts."""
    old = _validated_rows(existing)
    new = _validated_rows(incoming)
    if set(old) != set(new):
        raise ValueError("CHIRPS product sets differ; refusing to merge")
    merged = {"schema_version": 1, "source": incoming.get("source"),
        "source_url": incoming.get("source_url"), "distribution_url": incoming.get("distribution_url"),
        "units": "mm/day", "products": incoming.get("products"),
        "spatial_sampling": incoming.get("spatial_sampling"),
        "date_semantics": incoming.get("date_semantics"),
        "generated_at_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "cities": CITIES, "series": {}, "provenance": incoming.get("provenance")}
    all_dates = set()
    for product in sorted(old):
        merged["series"][product] = {}
        for city_id in CITIES:
            combined = dict(old[product][city_id])
            for date, row in new[product][city_id].items():
                if date in combined:
                    old_value = combined[date]["precipitation_mm"]
                    new_value = row["precipitation_mm"]
                    if old_value is not None and new_value is not None and old_value != new_value:
                        raise ValueError(f"Conflicting CHIRPS values for {product}/{city_id}/{date}")
                    if old_value is None and new_value is not None:
                        combined[date] = row
                else:
                    combined[date] = row
            merged["series"][product][city_id] = [combined[d] for d in sorted(combined)]
            all_dates.update(combined)
    if not all_dates:
        raise ValueError("Refusing to create an empty CHIRPS archive")
    merged["date_range"] = {"start": min(all_dates), "end": max(all_dates), "days": (dt.date.fromisoformat(max(all_dates)) - dt.date.fromisoformat(min(all_dates))).days + 1}
    return merged


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start",required=True); parser.add_argument("--end",required=True)
    parser.add_argument("--output",default="data/chirps_rnl_history.json")
    parser.add_argument("--append",action="store_true",help="safely merge into an existing archive")
    args=parser.parse_args(); payload=extract_dataset(args.start,args.end)
    output=Path(args.output); output.parent.mkdir(parents=True,exist_ok=True)
    if args.append and output.exists():
        existing=json.loads(output.read_text(encoding="utf-8"))
        payload=merge_datasets(existing,payload)
    temporary=output.with_suffix(output.suffix+".tmp")
    temporary.write_text(json.dumps(payload,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
    temporary.replace(output)
    print(f"Wrote {output}: {payload['date_range']['days']} unique days, {len(CITIES)} Saudi city points")

if __name__=="__main__": main()
