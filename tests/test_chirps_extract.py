import datetime as dt
import unittest
from unittest.mock import MagicMock, patch
import urllib.error

from scripts.chirps_extract import CITIES, date_range, file_url, build_dataset, clean_precipitation, download, merge_datasets


class ChirpsExtractTests(unittest.TestCase):
    def test_city_registry_has_saudi_coordinates(self):
        self.assertGreaterEqual(len(CITIES), 13)
        for city in CITIES.values():
            self.assertGreaterEqual(city["lat"], 16)
            self.assertLessEqual(city["lat"], 33)
            self.assertGreaterEqual(city["lon"], 34)
            self.assertLessEqual(city["lon"], 56)

    def test_url_uses_documented_daily_sat_final_pattern(self):
        self.assertEqual(
            file_url(dt.date(2026, 1, 2), "sat"),
            "https://data.chc.ucsb.edu/products/CHIRPS/v3.0/daily/final/sat/2026/chirps-v3.0.sat.2026.01.02.tif",
        )
        self.assertEqual(
            file_url(dt.date(2026, 1, 2), "rnl"),
            "https://data.chc.ucsb.edu/products/CHIRPS/v3.0/daily/final/rnl/2026/chirps-v3.0.rnl.2026.01.02.tif",
        )
        with self.assertRaises(ValueError):
            file_url(dt.date(2026, 1, 2), "other")

    def test_date_range_rejects_future_and_large_ranges(self):
        with self.assertRaises(ValueError):
            date_range("2026-01-01", "2026-01-20", max_days=14)
        with self.assertRaises(ValueError):
            date_range("2099-01-01", "2099-01-01")


    def test_extract_values_rejects_raster_without_crs(self):
        import sys
        from types import SimpleNamespace
        from unittest.mock import patch
        from scripts import chirps_extract

        dataset = MagicMock()
        dataset.__enter__.return_value = dataset
        dataset.count = 1
        dataset.width = 100
        dataset.height = 100
        dataset.crs = None
        rasterio = MagicMock()
        rasterio.open.return_value = dataset
        warp = SimpleNamespace(transform=lambda *args: ([], []))
        with patch.dict(sys.modules, {"rasterio": rasterio, "rasterio.warp": warp}):
            with self.assertRaisesRegex(ValueError, "CRS is missing"):
                chirps_extract.extract_values("sample.tif")

    def test_extract_values_transforms_wgs84_and_skips_points_outside_raster(self):
        import sys
        from types import SimpleNamespace
        from unittest.mock import patch
        from scripts import chirps_extract

        dataset = MagicMock()
        dataset.__enter__.return_value = dataset
        dataset.count = 1
        dataset.width = 100
        dataset.height = 100
        dataset.crs = "EPSG:3857"
        dataset.bounds = SimpleNamespace(left=0, bottom=0, right=1000, top=1000)
        dataset.sample.return_value = iter([[1.25]])
        rasterio = MagicMock()
        rasterio.open.return_value = dataset
        transformed = []
        def transform(src, dst, lons, lats):
            transformed.append((src, dst, lons, lats))
            return ([500, 2000], [500, 2000])
        warp = SimpleNamespace(transform=transform)

        with patch.dict(sys.modules, {"rasterio": rasterio, "rasterio.warp": warp}), \
             patch.object(chirps_extract, "CITIES", {
                 "inside": {"name": "داخل", "lat": 20, "lon": 40},
                 "outside": {"name": "خارج", "lat": 21, "lon": 41},
             }):
            result = chirps_extract.extract_values("sample.tif")

        self.assertEqual(transformed[0][0:2], ("EPSG:4326", "EPSG:3857"))
        self.assertEqual(result, {"inside": 1.25, "outside": None})
        dataset.sample.assert_called_once_with([(500, 500)], indexes=1, masked=True)


    def test_merge_datasets_keeps_prior_dates_and_fills_missing_values(self):
        def fake_download(url, path):
            path.write_bytes(b"fake raster")
        def values(value):
            return lambda path: {key: value for key in CITIES}
        first = build_dataset([dt.date(2026, 1, 1)], fake_download, values(1.0))
        second = build_dataset([dt.date(2026, 1, 2)], fake_download, values(2.0))
        merged = merge_datasets(first, second)
        self.assertEqual(merged["date_range"], {"start": "2026-01-01", "end": "2026-01-02", "days": 2})
        self.assertEqual(
            [row["precipitation_mm"] for row in merged["series"]["sat"]["abha"]],
            [1.0, 2.0],
        )

    def test_merge_datasets_does_not_erase_valid_values_with_missing_cells(self):
        def fake_download(url, path):
            path.write_bytes(b"fake raster")
        complete = build_dataset([dt.date(2026, 1, 1)], fake_download,
                                 lambda path: {key: 1.0 for key in CITIES})
        missing = build_dataset([dt.date(2026, 1, 1)], fake_download,
                                lambda path: {key: None if key == "abha" else 1.0 for key in CITIES})
        merged = merge_datasets(complete, missing)
        self.assertEqual(merged["series"]["sat"]["abha"][0]["precipitation_mm"], 1.0)

    def test_merge_datasets_rejects_conflicting_non_missing_values(self):
        def fake_download(url, path):
            path.write_bytes(b"fake raster")
        first = build_dataset([dt.date(2026, 1, 1)], fake_download,
                              lambda path: {key: 1.0 for key in CITIES})
        second = build_dataset([dt.date(2026, 1, 1)], fake_download,
                               lambda path: {key: 2.0 for key in CITIES})
        with self.assertRaisesRegex(ValueError, "Conflicting SAT value"):
            merge_datasets(first, second)

    def test_build_dataset_records_values_and_provenance(self):
        days = [dt.date(2026, 1, 1)]
        def fake_download(url, path):
            path.write_bytes(b"fake raster")
        def fake_extract(path):
            return {key: 2.5 for key in CITIES}
        calls = []
        def recording_download(url, path):
            calls.append(url)
            fake_download(url, path)
        result = build_dataset(days, recording_download, fake_extract)
        self.assertEqual(result["schema_version"], 1)
        self.assertEqual(result["units"], "mm/day")
        self.assertIn("not city-area mean", result["spatial_sampling"])
        self.assertEqual(len(calls), 2, "both SAT and RNL are extracted")
        self.assertIn("/sat/", calls[0])
        self.assertIn("/rnl/", calls[1])
        self.assertEqual(result["series"]["sat"]["abha"][0]["precipitation_mm"], 2.5)
        self.assertEqual(result["series"]["rnl"]["abha"][0]["precipitation_mm"], 2.5)
        self.assertEqual(result["series"]["sat"]["abha"][0]["date"], "2026-01-01")

    def test_invalid_precipitation_values_become_missing(self):
        self.assertIsNone(clean_precipitation(-9999))
        self.assertIsNone(clean_precipitation(float("nan")))
        self.assertIsNone(clean_precipitation(float("inf")))
        self.assertIsNone(clean_precipitation(None))
        self.assertEqual(clean_precipitation(0), 0.0)
        self.assertEqual(clean_precipitation(1.236), 1.24)

    def test_all_missing_product_is_rejected(self):
        days = [dt.date(2026, 1, 1)]
        def fake_download(url, path):
            path.write_bytes(b"fake raster")
        def missing_values(path):
            return {key: None for key in CITIES}
        with self.assertRaisesRegex(RuntimeError, "No valid SAT pixels"):
            build_dataset(days, fake_download, missing_values)

    def test_download_retries_rate_limit_with_backoff(self):
        response = MagicMock()
        response.__enter__.return_value = response
        response.__exit__.return_value = False
        response.read.side_effect = [b"raster", b""]
        rate_limit = urllib.error.HTTPError(
            "https://example.test/data.tif", 429, "Too Many Requests",
            {"Retry-After": "2"}, None
        )
        with patch("scripts.chirps_extract.urllib.request.urlopen", side_effect=[rate_limit, response]) as open_url, \
             patch("scripts.chirps_extract.time.sleep") as sleep:
            from pathlib import Path
            import tempfile
            with tempfile.TemporaryDirectory() as folder:
                target = Path(folder) / "sample.tif"
                download("https://example.test/data.tif", target, max_attempts=2)
                self.assertEqual(target.read_bytes(), b"raster")
            self.assertEqual(open_url.call_count, 2)
            sleep.assert_any_call(2)


    def test_download_retries_network_timeout_and_cleans_partial_file(self):
        from pathlib import Path
        import tempfile
        response = MagicMock()
        response.__enter__.return_value = response
        response.__exit__.return_value = False
        response.read.side_effect = [b"raster", b""]
        with patch("scripts.chirps_extract.urllib.request.urlopen", side_effect=[TimeoutError("socket timed out"), response]) as open_url, \
             patch("scripts.chirps_extract.time.sleep") as sleep:
            with tempfile.TemporaryDirectory() as folder:
                target = Path(folder) / "sample.tif"
                target.write_bytes(b"partial previous attempt")
                download("https://example.test/data.tif", target, max_attempts=2)
                self.assertEqual(target.read_bytes(), b"raster")
            self.assertEqual(open_url.call_count, 2)
            sleep.assert_any_call(2)

    def test_download_retries_url_error(self):
        from pathlib import Path
        import tempfile
        response = MagicMock()
        response.__enter__.return_value = response
        response.__exit__.return_value = False
        response.read.side_effect = [b"raster", b""]
        failure = urllib.error.URLError("temporary DNS failure")
        with patch("scripts.chirps_extract.urllib.request.urlopen", side_effect=[failure, response]) as open_url, \
             patch("scripts.chirps_extract.time.sleep"):
            with tempfile.TemporaryDirectory() as folder:
                target = Path(folder) / "sample.tif"
                download("https://example.test/data.tif", target, max_attempts=2)
                self.assertEqual(target.read_bytes(), b"raster")
            self.assertEqual(open_url.call_count, 2)

if __name__ == "__main__":
    unittest.main()


class CityRegistryLinkTest(unittest.TestCase):
    def test_cities_come_from_unified_registry(self):
        import json
        from pathlib import Path
        from scripts.chirps_extract import load_cities
        registry = json.loads(Path("config/cities.json").read_text(encoding="utf-8"))
        expected = {c["id"]: {"name": c["name_ar"], "lat": c["lat"], "lon": c["lon"]}
                    for c in registry["cities"] if "chirps" in c["groups"]}
        self.assertEqual(CITIES, expected)
        self.assertEqual(load_cities(), expected)
