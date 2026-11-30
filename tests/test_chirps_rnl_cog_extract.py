import datetime as dt
import importlib.util
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "chirps_rnl_cog_extract.py"
SPEC = importlib.util.spec_from_file_location("chirps_rnl_cog_extract", MODULE_PATH)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)

class FakeRaster:
    count = 1
    crs = "EPSG:4326"
    bounds = type("Bounds", (), {"left": 30, "bottom": 10, "right": 60, "top": 40})()
    def __enter__(self): return self
    def __exit__(self, *_): return False
    def sample(self, coordinates, indexes=1, masked=True):
        assert indexes == 1 and masked is True
        return iter([[0.25] for _ in coordinates])

class ChirpsRnlCogExtractTests(unittest.TestCase):
    def test_saudi_search_extent_covers_all_configured_city_points(self):
        west, south, east, north = MODULE.SAUDI_BBOX
        for city in MODULE.CITIES.values():
            self.assertGreaterEqual(city["lon"], west)
            self.assertLessEqual(city["lon"], east)
            self.assertGreaterEqual(city["lat"], south)
            self.assertLessEqual(city["lat"], north)

    def test_date_range_is_bounded_and_supported(self):
        self.assertEqual(len(MODULE.parse_date_range("2024-01-01","2024-12-31")),366)
        with self.assertRaises(ValueError): MODULE.parse_date_range("2024-01-01","2025-01-01")
        with self.assertRaises(ValueError): MODULE.parse_date_range("1980-12-31","1981-01-02")
    def test_reversed_and_future_ranges_are_rejected(self):
        with self.assertRaises(ValueError): MODULE.parse_date_range("2024-02-01","2024-01-01")
        future=(dt.date.today()+dt.timedelta(days=1)).isoformat()
        with self.assertRaises(ValueError): MODULE.parse_date_range(future,future)
    def test_stac_item_metadata_and_asset_are_required(self):
        item={"properties":{"datetime":"2024-01-01T00:00:00Z"},"assets":{"data":{"href":"https://data.example/rain.tif"}}}
        self.assertEqual(MODULE.item_date(item),"2024-01-01")
        self.assertEqual(MODULE.asset_href(item),"https://data.example/rain.tif")
        signed = {"assets": {"data": {"href": "https://data.example/rain.tif?token=temporary"}}}
        self.assertEqual(MODULE.asset_href(signed), "https://data.example/rain.tif?token=temporary")
        with self.assertRaises(ValueError): MODULE.asset_href({"assets":{"data":{"href":"http://example/rain.tif"}}})
    def test_extracts_city_points_and_keeps_missing_dates_null(self):
        item={"properties":{"datetime":"2024-01-01T00:00:00Z"},"assets":{"data":{"href":"https://data.example/one.tif"}}}
        calls=[]
        import sys
        from types import ModuleType
        from unittest.mock import patch
        rasterio_package = ModuleType("rasterio")
        rasterio_package.__path__ = []
        warp_module = ModuleType("rasterio.warp")
        warp_module.transform = lambda src, dst, lons, lats: (lons, lats)
        with patch.dict(sys.modules, {"rasterio": rasterio_package, "rasterio.warp": warp_module}):
            payload=MODULE.extract_dataset("2024-01-01","2024-01-02",
                searcher=lambda start,end:(calls.append((start,end)) or [item]),opener=lambda _:FakeRaster())
        self.assertEqual(calls,[("2024-01-01","2024-01-02")])
        self.assertEqual(payload["date_range"]["days"],2)
        self.assertEqual(set(payload["series"]),{"rnl"})
        for rows in payload["series"]["rnl"].values():
            self.assertEqual(rows[0]["precipitation_mm"],0.25)
            self.assertIsNone(rows[1]["precipitation_mm"])
    def test_duplicate_items_and_empty_data_are_rejected(self):
        item={"properties":{"datetime":"2024-01-01T00:00:00Z"},"assets":{"data":{"href":"https://data.example/one.tif"}}}
        with self.assertRaisesRegex(ValueError,"Duplicate"):
            MODULE.extract_dataset("2024-01-01","2024-01-01",searcher=lambda *_:[item,item],opener=lambda _:FakeRaster())
        with self.assertRaisesRegex(RuntimeError,"No valid"):
            MODULE.extract_dataset("2024-01-01","2024-01-01",searcher=lambda *_:[],opener=lambda _:FakeRaster())

    def test_rejects_raster_without_crs_and_transforms_city_coordinates(self):
        item={"properties":{"datetime":"2024-01-01T00:00:00Z"},"assets":{"data":{"href":"https://data.example/one.tif"}}}
        class ProjectedRaster(FakeRaster):
            crs = "EPSG:3857"
            bounds = type("Bounds", (), {"left": 0, "bottom": 0, "right": 1000, "top": 1000})()
            def sample(self, coordinates, indexes=1, masked=True):
                self.sampled = coordinates
                return iter([[0.75] for _ in coordinates])
        raster=ProjectedRaster()
        calls=[]
        def transform(src,dst,lons,lats):
            calls.append((src,dst,lons,lats))
            return ([500]*len(lons),[500]*len(lats))
        import sys
        from types import ModuleType, SimpleNamespace
        from unittest.mock import patch
        rasterio_package = ModuleType("rasterio")
        rasterio_package.__path__ = []
        warp_module = ModuleType("rasterio.warp")
        warp_module.transform = transform
        with patch.dict(sys.modules,{"rasterio":rasterio_package,"rasterio.warp":warp_module}):
            payload=MODULE.extract_dataset("2024-01-01","2024-01-01",searcher=lambda *_:[item],opener=lambda _:raster)
        self.assertEqual(calls[0][0:2],("EPSG:4326","EPSG:3857"))
        self.assertEqual(raster.sampled,[(500,500)]*13)
        self.assertEqual(payload["series"]["rnl"]["abha"][0]["precipitation_mm"],0.75)

    def test_points_outside_raster_remain_null_without_sampling_wrong_pixels(self):
        item={"properties":{"datetime":"2024-01-01T00:00:00Z"},"assets":{"data":{"href":"https://data.example/one.tif"}}}
        class PartialRaster(FakeRaster):
            bounds = type("Bounds", (), {"left": 46, "bottom": 24, "right": 47, "top": 25})()
            def sample(self, coordinates, indexes=1, masked=True):
                self.sampled = list(coordinates)
                return iter([[1.5] for _ in coordinates])
        raster=PartialRaster()
        import sys
        from types import ModuleType
        from unittest.mock import patch
        rasterio_package=ModuleType("rasterio")
        rasterio_package.__path__=[]
        warp_module=ModuleType("rasterio.warp")
        def transform(src,dst,lons,lats):
            return ([46.5]+[0]*(len(lons)-1),[24.5]+[0]*(len(lats)-1))
        warp_module.transform=transform
        with patch.dict(sys.modules,{"rasterio":rasterio_package,"rasterio.warp":warp_module}):
            payload=MODULE.extract_dataset("2024-01-01","2024-01-01",searcher=lambda *_:[item],opener=lambda _:raster)
        self.assertEqual(raster.sampled,[(46.5,24.5)])
        self.assertEqual(payload["series"]["rnl"]["riyadh"][0]["precipitation_mm"],1.5)
        for city_id in list(MODULE.CITIES)[1:]:
            self.assertIsNone(payload["series"]["rnl"][city_id][0]["precipitation_mm"])

    def _archive(self, dates, value):
        return {
            "schema_version": 1, "units": "mm/day", "cities": MODULE.CITIES,
            "source": "CHIRPS v3 DAILY RNL FINAL", "products": {"rnl": "daily final"},
            "series": {"rnl": {city_id: [
                {"date": date, "precipitation_mm": value}
                for date in dates
            ] for city_id in MODULE.CITIES}}
        }

    def test_archive_merge_appends_dates_and_preserves_existing_values(self):
        old=self._archive(["2024-01-01"],0.5)
        new=self._archive(["2024-01-02"],0.0)
        merged=MODULE.merge_datasets(old,new)
        rows=merged["series"]["rnl"]["abha"]
        self.assertEqual(rows,[
            {"date":"2024-01-01","precipitation_mm":0.5},
            {"date":"2024-01-02","precipitation_mm":0.0}
        ])
        self.assertEqual(merged["date_range"],{"start":"2024-01-01","end":"2024-01-02","days":2})

    def test_archive_merge_fills_missing_but_never_overwrites_valid_value(self):
        old=self._archive(["2024-01-01"],None)
        new=self._archive(["2024-01-01"],0.75)
        self.assertEqual(MODULE.merge_datasets(old,new)["series"]["rnl"]["abha"][0]["precipitation_mm"],0.75)
        old=self._archive(["2024-01-01"],0.5)
        new=self._archive(["2024-01-01"],None)
        self.assertEqual(MODULE.merge_datasets(old,new)["series"]["rnl"]["abha"][0]["precipitation_mm"],0.5)

    def test_archive_merge_rejects_missing_calendar_days(self):
        old=self._archive(["2024-01-01","2024-01-03"],0.5)
        new=self._archive(["2024-01-04"],0.25)
        with self.assertRaisesRegex(ValueError,"Non-contiguous daily archive"):
            MODULE.merge_datasets(old,new)

    def test_archive_merge_rejects_inconsistent_date_coverage_between_cities(self):
        old=self._archive(["2024-01-01"],0.5)
        old["series"]["rnl"]["abha"].append({"date":"2024-01-02","precipitation_mm":0.1})
        with self.assertRaisesRegex(ValueError,"Inconsistent date coverage"):
            MODULE.merge_datasets(old,self._archive(["2024-01-03"],0.25))

    def test_archive_merge_rejects_conflicting_valid_values(self):
        old=self._archive(["2024-01-01"],0.5)
        new=self._archive(["2024-01-01"],0.75)
        with self.assertRaisesRegex(ValueError,"Conflicting"):
            MODULE.merge_datasets(old,new)

    def test_archive_merge_rejects_duplicate_dates_and_incompatible_city_schema(self):
        old=self._archive(["2024-01-01"],0.5)
        duplicate=self._archive(["2024-01-01","2024-01-01"],0.5)
        with self.assertRaisesRegex(ValueError,"Duplicate"):
            MODULE.merge_datasets(old,duplicate)
        wrong=self._archive(["2024-01-02"],0.5)
        wrong["cities"]={"other":{"name":"مدينة","lat":0,"lon":0}}
        with self.assertRaisesRegex(ValueError,"city definitions"):
            MODULE.merge_datasets(old,wrong)

    def test_rejects_raster_missing_crs(self):
        item={"properties":{"datetime":"2024-01-01T00:00:00Z"},"assets":{"data":{"href":"https://data.example/one.tif"}}}
        class NoCrsRaster(FakeRaster):
            crs=None
        with self.assertRaisesRegex(ValueError,"Missing CRS"):
            MODULE.extract_dataset("2024-01-01","2024-01-01",searcher=lambda *_:[item],opener=lambda _:NoCrsRaster())

if __name__ == "__main__": unittest.main()
