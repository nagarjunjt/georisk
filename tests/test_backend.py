"""Unit and HTTP API integration tests for GeoRisk full-stack backend."""

import json
import tempfile
import threading
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

from backend.config import DEFAULT_WEIGHTS
from backend.db import GeoRiskDatabase
from backend.gis_engine import compute_ahp_consistency_ratio, compute_polygon_area_km2, compute_susceptibility
from backend.presets import create_circle_geojson
from backend.server import GeoRiskService, make_handler


class GeoRiskBackendTestCase(unittest.TestCase):
    """Tests GIS calculations, SQLite persistence, and all REST API routes."""

    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmpdir.name) / "test_georisk.db"
        self.db = GeoRiskDatabase(db_path=self.db_path)
        self.service = GeoRiskService(db=self.db, allow_external_network=False)
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(self.service))
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.tmpdir.cleanup()

    def _request(self, method, path, body=None):
        url = f"http://127.0.0.1:{self.port}{path}"
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {"Content-Type": "application/json"} if body is not None else {}
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=5) as resp:
            raw = resp.read().decode("utf-8")
            ctype = resp.headers.get("Content-Type", "")
            return resp.status, ctype, json.loads(raw) if "application/json" in ctype else raw

    def test_ahp_consistency_and_polygon_area(self):
        cr = compute_ahp_consistency_ratio(DEFAULT_WEIGHTS)
        self.assertLess(cr, 0.10)
        circle = create_circle_geojson(12.355, 75.735, 10, sides=32)
        area = compute_polygon_area_km2(circle)
        self.assertGreater(area, 280)
        self.assertLess(area, 340)

    def test_health_and_bootstrap(self):
        status, _, health = self._request("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertEqual(health["status"], "ok")

        status, _, boot = self._request("GET", "/api/bootstrap")
        self.assertEqual(status, 200)
        self.assertEqual(boot["studyArea"]["id"], "kodagu")
        self.assertEqual(len(boot["studyArea"]["demGrid"]), 64)
        self.assertEqual(len(boot["inventory"]), 12)
        self.assertEqual(len(boot["presets"]), 8)

    def test_analyze_preset_and_custom_buffer_and_switch(self):
        status, _, wayanad = self._request("POST", "/api/study-areas/analyze", {"presetId": "wayanad"})
        self.assertEqual(status, 200)
        self.assertEqual(wayanad["studyArea"]["id"], "wayanad")
        self.assertEqual(len(wayanad["inventory"]), 5)

        status, _, custom = self._request(
            "POST",
            "/api/study-areas/analyze",
            {"name": "Shiradi Ghat", "source": "Coords & Radius", "lat": 12.825, "lng": 75.605, "radiusKm": 12},
        )
        self.assertEqual(status, 200)
        custom_id = custom["studyArea"]["id"]
        self.assertGreaterEqual(len(custom["inventory"]), 1)
        self.assertLessEqual(len(custom["inventory"]), 12)

        # Reactivate Kodagu and delete custom area
        status, _, reactivated = self._request("POST", "/api/study-areas/kodagu/activate")
        self.assertEqual(status, 200)
        self.assertEqual(reactivated["studyArea"]["id"], "kodagu")

        status, _, deleted = self._request("DELETE", f"/api/study-areas/{custom_id}")
        self.assertEqual(status, 200)
        self.assertTrue(deleted["deleted"])

    def test_inventory_crud_and_persistence(self):
        # Create
        status, _, created = self._request(
            "POST",
            "/api/inventory",
            {
                "name": "Test Ghat Tension Crack",
                "region": "Field Survey",
                "lat": 12.45,
                "lng": 75.68,
                "slope": 37,
                "rain": 110,
                "severity": "Very High",
            },
        )
        self.assertEqual(status, 201)
        new_id = created["item"]["id"]
        self.assertEqual(len(created["inventory"]), 13)

        # Update
        status, _, updated = self._request(
            "PUT",
            f"/api/inventory/{new_id}",
            {"severity": "High", "slope": 33},
        )
        self.assertEqual(status, 200)
        self.assertEqual(updated["item"]["severity"], "High")
        self.assertEqual(updated["item"]["slope"], 33)

        # Delete
        status, _, deleted = self._request("DELETE", f"/api/inventory/{new_id}")
        self.assertEqual(status, 200)
        self.assertEqual(len(deleted["inventory"]), 12)

    def test_ahp_config_weather_mode_inspect_and_exports(self):
        # Update AHP weights
        status, _, ahp_res = self._request(
            "PUT",
            "/api/config/ahp",
            {
                "weights": {"slope": 0.40, "rainfall": 0.25, "lulc": 0.10, "geology": 0.10, "soil": 0.10, "drainage": 0.05},
                "thresholds": {"rainMm": 55, "riskScore": 0.65},
            },
        )
        self.assertEqual(status, 200)
        self.assertEqual(ahp_res["config"]["weights"]["slope"], 0.40)

        # Switch weather mode (forced to manual when external network is disabled)
        status, _, wx_res = self._request("PUT", "/api/config/weather-mode", {"weatherMode": "live"})
        self.assertEqual(status, 200)
        self.assertEqual(wx_res["config"]["weatherMode"], "manual")

        # Auto-detect soil mode should resolve Kodagu to 'laterite' and Joshimath to 'sandy'
        status, _, auto_rain = self._request(
            "PUT",
            "/api/config/rainfall",
            {"current24h": 110.0, "soilType": "auto"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(auto_rain["computed"]["soilMode"], "auto")
        self.assertEqual(auto_rain["computed"]["soilType"], "laterite")

        status, _, joshimath = self._request("POST", "/api/study-areas/analyze", {"presetId": "joshimath"})
        self.assertEqual(status, 200)
        self.assertEqual(joshimath["computed"]["soilMode"], "auto")
        self.assertEqual(joshimath["computed"]["soilType"], "sandy")

        # Reactivate kodagu for subsequent assertions
        self._request("POST", "/api/study-areas/kodagu/activate")

        # Feed custom manual rainfall data & soil override and verify weighted average, Fs, tipping rain, and position
        status, _, rain_res = self._request(
            "PUT",
            "/api/config/rainfall",
            {"current24h": 135.0, "soilMoisturePct": 58.0, "soilType": "clay"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(rain_res["config"]["weatherMode"], "manual")
        self.assertEqual(rain_res["config"]["manualRain"]["current24h"], 135.0)
        self.assertEqual(rain_res["config"]["manualRain"]["soilType"], "clay")
        self.assertEqual(rain_res["computed"]["soilMode"], "manual")
        self.assertEqual(rain_res["computed"]["soilType"], "clay")
        self.assertIn("meanLsi", rain_res["computed"])
        peak = rain_res["computed"]["peakRiskPosition"]
        self.assertIsNotNone(peak)
        self.assertIn("cellId", peak)
        self.assertIn("lat", peak)
        self.assertIn("lng", peak)
        self.assertIn("factorOfSafety", peak)
        self.assertIn("fsStatus", peak)
        self.assertIn("tippingRainMm", peak)
        positions = rain_res["computed"]["riskPositions"]
        self.assertGreater(len(positions), 0)
        self.assertEqual(positions[0]["lsi"], peak["lsi"])
        self.assertGreaterEqual(positions[0]["lsi"], positions[-1]["lsi"])

        # Point inspect
        status, _, pt = self._request("GET", "/api/point-inspect?lat=12.45&lng=75.70")
        self.assertEqual(status, 200)
        self.assertIn("lsi", pt)
        self.assertIn("slope", pt)

        # Exports
        status, _, geojson_raw = self._request("GET", "/api/export/kodagu/geojson")
        self.assertEqual(status, 200)
        fc = json.loads(geojson_raw)
        self.assertEqual(fc["type"], "FeatureCollection")
        self.assertGreater(len(fc["features"]), 1)

        status, _, csv_raw = self._request("GET", "/api/export/kodagu/csv")
        self.assertEqual(status, 200)
        self.assertIn("Slope_Deg", csv_raw)

        status, _, rep = self._request("GET", "/api/export/kodagu/json")
        self.assertEqual(status, 200)
        self.assertEqual(rep["studyArea"]["id"], "kodagu")

    def test_static_frontend_served(self):
        status, ctype, html = self._request("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn("text/html", ctype)
        self.assertIn("GeoRisk", html)

        status, ctype, js = self._request("GET", "/js/app.js")
        self.assertEqual(status, 200)
        self.assertIn("javascript", ctype)
        self.assertIn("bootstrap", js)

        status, ctype, css = self._request("GET", "/css/styles.css")
        self.assertEqual(status, 200)
        self.assertIn("text/css", ctype)

    def test_ahp_normalization_and_decimal_inventory(self):
        # Uneven weights should still normalize cleanly to 1.00
        status, _, ahp_res = self._request(
            "PUT",
            "/api/config/ahp",
            {"weights": {"slope": 0.33, "rainfall": 0.33, "lulc": 0.33, "geology": 0.33, "soil": 0.33, "drainage": 0.33}},
        )
        self.assertEqual(status, 200)
        total_w = round(sum(ahp_res["config"]["weights"].values()), 2)
        self.assertEqual(total_w, 1.00)

        # Decimal slope/rain should round cleanly instead of failing int()
        status, _, created = self._request(
            "POST",
            "/api/inventory",
            {"name": "Decimal Slope Test", "lat": 12.40, "lng": 75.70, "slope": "34.6", "rain": "95.4"},
        )
        self.assertEqual(status, 201)
        self.assertEqual(created["item"]["slope"], 35)
        self.assertEqual(created["item"]["rain"], 95)

    def test_slope_30_flat_and_water_low_only_rules(self):
        # 1. Steep (>30 deg) vs <=30 deg vs flat vs water cells
        cells = [
            {"id": 0, "row": 0, "col": 0, "lat": 12.40, "lng": 75.70, "elev": 1200, "slope": 38.0, "convergence": 40.0, "inside": True, "bounds": [[12.3, 75.6], [12.4, 75.7]]},
            {"id": 1, "row": 0, "col": 1, "lat": 12.40, "lng": 75.80, "elev": 900, "slope": 28.5, "convergence": 20.0, "inside": True, "bounds": [[12.3, 75.7], [12.4, 75.8]]},
            {"id": 2, "row": 1, "col": 0, "lat": 12.50, "lng": 75.70, "elev": 600, "slope": 2.5, "convergence": 0.0, "inside": True, "bounds": [[12.4, 75.6], [12.5, 75.7]]},
            {"id": 3, "row": 1, "col": 1, "lat": 12.50, "lng": 75.80, "elev": 0, "slope": 1.0, "convergence": 15.0, "inside": True, "bounds": [[12.4, 75.7], [12.5, 75.8]]},
        ]
        dem_stats = {"minElev": 0, "maxElev": 1200, "meanElev": 675, "meanSlope": 17.5, "maxSlope": 38.0}
        updated, computed = compute_susceptibility(
            cells,
            dem_stats,
            100,
            {"current24h": 130.0, "soilMoisturePct": 58.0},
            "manual",
            DEFAULT_WEIGHTS,
            {"rainMm": 65.0, "riskScore": 0.70},
            manual_rain={"current24h": 130.0, "soilMoisturePct": 58.0, "soilType": "auto"},
            study_area_name="Test Slope & Water Region",
        )
        self.assertIn(updated[0]["riskClass"], ("High", "Very High"))  # slope 38 > 30
        self.assertEqual(updated[1]["riskClass"], "Low")               # slope 28.5 <= 30
        self.assertEqual(updated[2]["riskClass"], "Low")               # flat slope 2.5
        self.assertTrue(updated[2]["isFlat"])
        self.assertEqual(updated[3]["riskClass"], "Low")               # water elev 0
        self.assertTrue(updated[3]["isWater"])
        self.assertEqual(computed["peakRiskPosition"]["cellId"], "R1·C1")

        # 2. All-flat / all-water study area must report overallRisk == 'LOW'
        flat_cells = [
            {"id": 0, "row": 0, "col": 0, "lat": 19.70, "lng": 85.30, "elev": 1, "slope": 1.2, "convergence": 12.0, "inside": True, "bounds": [[19.6, 85.2], [19.7, 85.3]]},
            {"id": 1, "row": 0, "col": 1, "lat": 19.70, "lng": 85.40, "elev": 4, "slope": 3.5, "convergence": 2.0, "inside": True, "bounds": [[19.6, 85.3], [19.7, 85.4]]},
        ]
        _, flat_comp = compute_susceptibility(
            flat_cells,
            {"minElev": 1, "maxElev": 4, "meanElev": 2, "meanSlope": 2.4, "maxSlope": 3.5},
            50,
            {"current24h": 120.0, "soilMoisturePct": 50.0},
            "manual",
            DEFAULT_WEIGHTS,
            {"rainMm": 65.0, "riskScore": 0.70},
            manual_rain={"current24h": 120.0, "soilMoisturePct": 50.0, "soilType": "auto"},
            study_area_name="Chilika Lake",
        )
        self.assertEqual(flat_comp["overallRisk"], "LOW")
        self.assertEqual(flat_comp["highRiskPct"], 0.0)

    def test_zero_mm_rainfall_and_rainfall_dependence(self):
        # Steep terrain presets must show LOW overall risk and 0% high risk at 0 mm rainfall
        for pid in ("kodagu", "wayanad", "joshimath", "idukki"):
            status, _, _ = self._request("POST", "/api/study-areas/analyze", {"presetId": pid})
            self.assertEqual(status, 200)

            status, _, zero_res = self._request(
                "PUT",
                "/api/config/rainfall",
                {"current24h": 0.0, "soilType": "auto"},
            )
            self.assertEqual(status, 200)
            comp = zero_res["computed"]
            self.assertEqual(comp["overallRisk"], "LOW")
            self.assertEqual(comp["highRiskPct"], 0.0)
            self.assertEqual(comp["compositeScore"], 0.0)
            self.assertEqual(comp["maxLsi"], 1.0)
            self.assertEqual(comp["cellCountByClass"]["Moderate"], 0)
            self.assertEqual(comp["cellCountByClass"]["High"], 0)
            self.assertEqual(comp["cellCountByClass"]["Very High"], 0)

        # Even if stale soil moisture is sent alongside 0 mm rain, risk remains LOW
        status, _, zero_stale = self._request(
            "PUT",
            "/api/config/rainfall",
            {"current24h": 0.0, "soilMoisturePct": 44.5, "soilType": "auto"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(zero_stale["computed"]["overallRisk"], "LOW")
        self.assertEqual(zero_stale["computed"]["highRiskPct"], 0.0)

        # Risk increases monotonically with feedable rainfall on steep terrain (idukki)
        status, _, light = self._request("PUT", "/api/config/rainfall", {"current24h": 20.0, "soilType": "auto"})
        self.assertEqual(status, 200)
        status, _, heavy = self._request("PUT", "/api/config/rainfall", {"current24h": 86.0, "soilType": "auto"})
        self.assertEqual(status, 200)
        self.assertLess(zero_stale["computed"]["compositeScore"], light["computed"]["compositeScore"])
        self.assertLess(light["computed"]["compositeScore"], heavy["computed"]["compositeScore"])
        self.assertGreater(heavy["computed"]["highRiskPct"], 0.0)
        self.assertIn(heavy["computed"]["overallRisk"], ("HIGH", "CRITICAL"))


if __name__ == "__main__":
    unittest.main()
