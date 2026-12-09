"""GeoRisk full-stack REST API and static file HTTP server."""

import json
import mimetypes
import re
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .config import (
    DEFAULT_HOST,
    DEFAULT_MANUAL_RAIN,
    DEFAULT_PORT,
    DEFAULT_THRESHOLDS,
    DEFAULT_WEIGHTS,
    FACTOR_KEYS,
    FRONTEND_DIR,
    MONSOON_DEMO_RAIN,
    SOIL_PRESETS,
)
from .db import GeoRiskDatabase
from .exporters import build_geojson_export, build_inventory_csv, build_json_report, slugify
from .external_apis import fetch_copernicus_dem, fetch_live_weather, geocode_nominatim
from .gis_engine import (
    build_grid_cells,
    compute_ahp_consistency_ratio,
    compute_bbox_and_centroid,
    compute_polygon_area_km2,
    compute_susceptibility,
    generate_dem_hotspots,
    inspect_point,
    normalize_geojson_geometry,
    populate_dem_slopes,
    resolve_rainfall,
    synthetic_elevations,
)
from .presets import PRESET_BY_ID, STUDY_AREA_PRESETS, create_circle_geojson


class GeoRiskService:
    """Application service coordinating GIS engine, offline/external feeds, and SQLite repository."""

    def __init__(self, db: GeoRiskDatabase, allow_external_network=False):
        self.db = db
        self.allow_external_network = allow_external_network
        self.db.ensure_seeded()

    def _compute_for_area(self, area, cfg):
        inventory = self.db.list_inventory(area["id"])
        updated_grid, computed = compute_susceptibility(
            area["demGrid"],
            area["demStats"],
            area["areaKm2"],
            area["liveWeather"],
            cfg["weatherMode"],
            cfg["weights"],
            cfg["thresholds"],
            inventory,
            cfg.get("manualRain"),
            preset_id=area.get("presetId"),
            centroid=area.get("centroid"),
            study_area_name=area.get("name", ""),
        )
        area["demGrid"] = updated_grid
        return area, inventory, computed

    def _recompute_active_and_log(self, cfg):
        area = self.db.get_study_area(cfg["activeStudyAreaId"])
        if not area:
            raise ValueError("No active study area found.")
        area, inventory, computed = self._compute_for_area(area, cfg)
        self.db.record_snapshot_and_alert(
            area["id"],
            area["name"],
            cfg["weatherMode"],
            area["liveWeather"],
            computed,
            cfg["weights"],
            cfg.get("manualRain"),
        )
        return {
            "config": cfg,
            "cr": compute_ahp_consistency_ratio(cfg["weights"]),
            "studyArea": area,
            "inventory": inventory,
            "computed": computed,
            "snapshots": self.db.list_snapshots(12),
            "alerts": self.db.list_alerts(12),
        }

    def get_bootstrap_payload(self):
        cfg = self.db.get_config()
        active_id = cfg.get("activeStudyAreaId") or "kodagu"
        area = self.db.get_study_area(active_id)
        if not area:
            self.db.ensure_seeded()
            cfg = self.db.get_config()
            area = self.db.get_study_area(cfg["activeStudyAreaId"])

        # Upgrade legacy 5x5 grids to 8x8 offline on startup so multi-point & 3D views have full density
        if area and len(area.get("demGrid") or []) < 64 and not area.get("demLive"):
            preset = PRESET_BY_ID.get(area.get("presetId"))
            base_elev = preset["baseElev"] if preset else 750
            relief_scale = preset["reliefScale"] if preset else 650
            cells, _, _, d_lat, d_lng = build_grid_cells(area["geojson"], area["bbox"])
            elevs = synthetic_elevations(cells, base_elev, relief_scale)
            cells, dem_stats = populate_dem_slopes(cells, elevs, area["centroid"], d_lat, d_lng)
            area = self.db.save_study_area(
                area_id=area["id"],
                name=area["name"],
                source=area["source"],
                preset_id=area.get("presetId"),
                geojson=area["geojson"],
                bbox=area["bbox"],
                centroid=area["centroid"],
                area_km2=area["areaKm2"],
                dem_live=False,
                weather_live=area.get("weatherLive", False),
                dem_grid=cells,
                dem_stats=dem_stats,
                live_weather=area["liveWeather"],
                set_active=True,
            )

        area, inventory, computed = self._compute_for_area(area, cfg)
        presets_summary = [
            {
                "id": p["id"],
                "name": p["name"],
                "shortLabel": p["shortLabel"],
                "region": p["region"],
            }
            for p in STUDY_AREA_PRESETS
        ]
        return {
            "config": cfg,
            "cr": compute_ahp_consistency_ratio(cfg["weights"]),
            "demoRain": MONSOON_DEMO_RAIN,
            "allowExternalNetwork": self.allow_external_network,
            "presets": presets_summary,
            "studyArea": area,
            "inventory": inventory,
            "computed": computed,
            "savedStudyAreas": self.db.list_study_areas(),
            "snapshots": self.db.list_snapshots(12),
            "alerts": self.db.list_alerts(12),
        }

    def analyze_study_area(self, payload):
        preset_id = payload.get("presetId")
        preset = PRESET_BY_ID.get(preset_id) if preset_id else None

        if preset:
            name = preset["name"]
            source = "Preset"
            raw_geom = preset["geojson"]
            base_elev = preset["baseElev"]
            relief_scale = preset["reliefScale"]
            preset_hotspots = preset["hotspots"]
            area_id = preset["id"]
        else:
            name = (payload.get("name") or "Custom Study Area").strip()
            source = (payload.get("source") or "Custom").strip()
            raw_geom = payload.get("geojson")
            if not raw_geom and payload.get("lat") is not None and payload.get("lng") is not None:
                radius = float(payload.get("radiusKm") or 12)
                raw_geom = create_circle_geojson(float(payload["lat"]), float(payload["lng"]), radius, 32)
            base_elev = float(payload.get("baseElev") or 750)
            relief_scale = float(payload.get("reliefScale") or 650)
            preset_hotspots = payload.get("hotspots")
            area_id = payload.get("id")

        geom = normalize_geojson_geometry(raw_geom)
        if not geom:
            raise ValueError("Invalid GeoJSON geometry — provide a Polygon, MultiPolygon, or FeatureCollection.")

        spatial = compute_bbox_and_centroid(geom)
        bbox = spatial["bbox"]
        centroid = spatial["centroid"]
        area_km2 = compute_polygon_area_km2(geom)
        cells, sample_lats, sample_lngs, d_lat, d_lng = build_grid_cells(geom, bbox)

        if self.allow_external_network:
            elevs, dem_live = fetch_copernicus_dem(sample_lats, sample_lngs)
            live_weather, weather_live = fetch_live_weather(centroid[0], centroid[1])
        else:
            elevs, dem_live = None, False
            live_weather, weather_live = (
                {
                    "current24h": 16.4,
                    "soilMoisturePct": 33.5,
                    "tempC": 22.8,
                    "dailyLabels": ["D-3", "D-2", "D-1", "Today", "D+1", "D+2", "D+3"],
                    "dailyValues": [6.2, 11.4, 14.8, 16.4, 19.0, 12.5, 8.0],
                },
                False,
            )

        if not dem_live or not elevs:
            elevs = synthetic_elevations(cells, base_elev, relief_scale)

        cells, dem_stats = populate_dem_slopes(cells, elevs, centroid, d_lat, d_lng)
        cfg = self.db.get_config()
        rain_for_hotspots = resolve_rainfall(cfg["weatherMode"], cfg.get("manualRain"), live_weather)

        # Compute initial susceptibility so DEM hotspots can rank by LSI if not a preset
        cells, computed = compute_susceptibility(
            cells,
            dem_stats,
            area_km2,
            live_weather,
            cfg["weatherMode"],
            cfg["weights"],
            cfg["thresholds"],
            None,
            cfg.get("manualRain"),
            preset_id=preset_id,
            centroid=centroid,
            study_area_name=name,
        )

        hotspots = preset_hotspots
        if hotspots is None:
            hotspots = generate_dem_hotspots(name, cells, rain_for_hotspots)

        # Persist study area & initial hotspots (if none exist yet), then compute against true DB inventory
        saved = self.db.save_study_area(
            area_id=area_id,
            name=name,
            source=source,
            preset_id=preset_id,
            geojson=geom,
            bbox=bbox,
            centroid=centroid,
            area_km2=area_km2,
            dem_live=dem_live,
            weather_live=weather_live,
            dem_grid=cells,
            dem_stats=dem_stats,
            live_weather=live_weather,
            hotspots=hotspots,
            set_active=True,
            computed=None,
            weights=cfg["weights"],
            weather_mode=cfg["weatherMode"],
        )

        saved, inventory, computed = self._compute_for_area(saved, cfg)
        self.db.record_snapshot_and_alert(
            saved["id"], saved["name"], cfg["weatherMode"], saved["liveWeather"], computed, cfg["weights"], cfg.get("manualRain")
        )
        return {
            "config": cfg,
            "cr": compute_ahp_consistency_ratio(cfg["weights"]),
            "studyArea": saved,
            "inventory": inventory,
            "computed": computed,
            "savedStudyAreas": self.db.list_study_areas(),
            "snapshots": self.db.list_snapshots(12),
            "alerts": self.db.list_alerts(12),
        }

    def activate_study_area(self, area_id):
        area = self.db.get_study_area(area_id)
        if not area:
            return None
        cfg = self.db.update_config(active_study_area_id=area_id)
        area, inventory, computed = self._compute_for_area(area, cfg)
        return {
            "config": cfg,
            "cr": compute_ahp_consistency_ratio(cfg["weights"]),
            "studyArea": area,
            "inventory": inventory,
            "computed": computed,
            "savedStudyAreas": self.db.list_study_areas(),
            "snapshots": self.db.list_snapshots(12),
            "alerts": self.db.list_alerts(12),
        }

    def update_ahp_config(self, payload):
        cfg = self.db.get_config()
        raw_weights = payload.get("weights") or cfg["weights"]
        cleaned_weights = {}
        for k in FACTOR_KEYS:
            cleaned_weights[k] = max(0.01, float(raw_weights.get(k, DEFAULT_WEIGHTS[k])))
        total = sum(cleaned_weights.values()) or 1.0
        # Normalize to sum 1.00 cleanly without overshoot
        normalized = {k: round(max(0.01, cleaned_weights[k] / total), 2) for k in FACTOR_KEYS}
        diff = round(1.0 - sum(normalized.values()), 2)
        if diff != 0.0:
            max_key = max(FACTOR_KEYS, key=lambda k: normalized[k])
            normalized[max_key] = round(max(0.01, normalized[max_key] + diff), 2)
        cleaned_weights = normalized

        raw_thresh = payload.get("thresholds") or cfg["thresholds"]
        cleaned_thresh = {
            "rainMm": float(raw_thresh.get("rainMm", DEFAULT_THRESHOLDS["rainMm"])),
            "riskScore": float(raw_thresh.get("riskScore", DEFAULT_THRESHOLDS["riskScore"])),
        }

        cfg = self.db.update_config(weights=cleaned_weights, thresholds=cleaned_thresh)
        return self._recompute_active_and_log(cfg)

    def update_manual_rainfall(self, payload):
        """Persist user-fed rainfall & soil type, switch to manual mode, and recompute weighted risk & positions."""
        if payload.get("current24h") in (None, ""):
            raise ValueError("Missing required field: current24h (24h rainfall in mm).")
        current_24h = round(max(0.0, min(1000.0, float(payload["current24h"]))), 1)

        if payload.get("soilMoisturePct") not in (None, ""):
            soil_pct = round(max(0.0, min(100.0, float(payload["soilMoisturePct"]))), 1)
        elif current_24h <= 0.0:
            soil_pct = 15.0
        else:
            soil_pct = round(min(85.0, max(15.0, 20.0 + current_24h * 0.28)), 1)

        curr_cfg = self.db.get_config()
        curr_soil_type = (curr_cfg.get("manualRain") or {}).get("soilType", "auto")
        soil_type = payload.get("soilType") or curr_soil_type
        if soil_type != "auto" and soil_type not in SOIL_PRESETS:
            raise ValueError(f"Unsupported soilType '{soil_type}'. Must be 'auto' or one of {list(SOIL_PRESETS)}.")

        temp_c = round(float(payload.get("tempC") if payload.get("tempC") not in (None, "") else 22.0), 1)
        raw_daily = payload.get("dailyValues")
        if isinstance(raw_daily, list) and len(raw_daily) == 7:
            daily_vals = [round(max(0.0, float(v)), 1) for v in raw_daily]
        else:
            profile = [0.50, 0.72, 0.90, 1.00, 1.08, 0.82, 0.60]
            daily_vals = [round(current_24h * factor, 1) for factor in profile]

        manual_rain = {
            "current24h": current_24h,
            "soilMoisturePct": soil_pct,
            "soilType": soil_type,
            "tempC": temp_c,
            "dailyLabels": list(DEFAULT_MANUAL_RAIN["dailyLabels"]),
            "dailyValues": daily_vals,
            "source": "User Input",
        }
        cfg = self.db.update_config(weather_mode="manual", manual_rain=manual_rain)
        return self._recompute_active_and_log(cfg)

    def set_weather_mode(self, mode):
        if mode == "auto":
            mode = "live"
        if mode not in ("manual", "demo", "live"):
            raise ValueError("weatherMode must be 'manual', 'auto', 'demo', or 'live'.")
        if mode == "live" and not self.allow_external_network:
            mode = "manual"
        cfg = self.db.update_config(weather_mode=mode)
        if mode == "live" and self.allow_external_network:
            area = self.db.get_study_area(cfg["activeStudyAreaId"])
            if area:
                live_weather, weather_live = fetch_live_weather(area["centroid"][0], area["centroid"][1])
                self.db.save_study_area(
                    area_id=area["id"],
                    name=area["name"],
                    source=area["source"],
                    preset_id=area.get("presetId"),
                    geojson=area["geojson"],
                    bbox=area["bbox"],
                    centroid=area["centroid"],
                    area_km2=area["areaKm2"],
                    dem_live=area.get("demLive", False),
                    weather_live=weather_live,
                    dem_grid=area["demGrid"],
                    dem_stats=area["demStats"],
                    live_weather=live_weather,
                    set_active=True,
                )
        return self._recompute_active_and_log(cfg)


def make_handler(service: GeoRiskService, frontend_dir: Path = FRONTEND_DIR):
    """Create a BaseHTTPRequestHandler bound to the GeoRiskService instance."""

    class GeoRiskHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format, *args):
            # Clean concise console log
            print(f"[GeoRisk API] {self.address_string()} - {format % args}")

        def _send_json(self, status_code, data):
            body = json.dumps(data).encode("utf-8")
            self.send_response(status_code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()
            self.wfile.write(body)

        def _send_download(self, status_code, content, content_type, filename):
            body = content.encode("utf-8")
            self.send_response(status_code)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _read_json_body(self):
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0:
                return {}
            raw = self.rfile.read(length).decode("utf-8")
            return json.loads(raw) if raw.strip() else {}

        def _serve_static(self, url_path):
            clean = urllib.parse.unquote(url_path.split("?", 1)[0])
            if clean == "/":
                clean = "/index.html"
            target = (frontend_dir / clean.lstrip("/")).resolve()
            root = frontend_dir.resolve()
            if not target.is_relative_to(root) or not target.is_file():
                self._send_json(404, {"error": "Not found"})
                return
            mime, _ = mimetypes.guess_type(str(target))
            if target.suffix == ".js":
                mime = "application/javascript; charset=utf-8"
            elif target.suffix == ".css":
                mime = "text/css; charset=utf-8"
            elif target.suffix == ".html":
                mime = "text/html; charset=utf-8"
            content = target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", mime or "application/octet-stream")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def do_OPTIONS(self):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path
            qs = urllib.parse.parse_qs(parsed.query)

            try:
                if path == "/api/health":
                    self._send_json(200, {"status": "ok", "database": "sqlite", "service": "GeoRisk Full-Stack"})
                    return

                if path == "/api/bootstrap":
                    self._send_json(200, service.get_bootstrap_payload())
                    return

                if path == "/api/geocode":
                    q = (qs.get("q") or [""])[0]
                    if service.allow_external_network:
                        self._send_json(200, geocode_nominatim(q))
                    else:
                        q_low = q.lower()
                        matches = [
                            {"id": p["id"], "name": p["name"], "region": p["region"]}
                            for p in STUDY_AREA_PRESETS
                            if q_low in p["name"].lower() or q_low in p["region"].lower()
                        ]
                        self._send_json(200, {"results": [], "live": False, "fallbackPresets": matches})
                    return

                if path == "/api/study-areas":
                    self._send_json(200, {"studyAreas": service.db.list_study_areas()})
                    return

                m_sa = re.fullmatch(r"/api/study-areas/([^/]+)", path)
                if m_sa:
                    res = service.activate_study_area(urllib.parse.unquote(m_sa.group(1)))
                    if not res:
                        self._send_json(404, {"error": "Study area not found"})
                        return
                    self._send_json(200, res)
                    return

                if path == "/api/inventory":
                    cfg = service.db.get_config()
                    area_id = (qs.get("study_area_id") or [cfg["activeStudyAreaId"]])[0]
                    self._send_json(200, {"inventory": service.db.list_inventory(area_id)})
                    return

                if path == "/api/point-inspect":
                    lat = float((qs.get("lat") or ["0"])[0])
                    lng = float((qs.get("lng") or ["0"])[0])
                    cfg = service.db.get_config()
                    area = service.db.get_study_area(cfg["activeStudyAreaId"])
                    if not area:
                        self._send_json(404, {"error": "No active study area"})
                        return
                    area, _, _ = service._compute_for_area(area, cfg)
                    info = inspect_point(lat, lng, area["demGrid"], area["name"])
                    if not info:
                        self._send_json(404, {"error": "No active DEM grid"})
                        return
                    self._send_json(200, info)
                    return

                if path == "/api/snapshots":
                    self._send_json(200, {"snapshots": service.db.list_snapshots(20)})
                    return

                if path == "/api/alerts":
                    self._send_json(200, {"alerts": service.db.list_alerts(20)})
                    return

                m_exp = re.fullmatch(r"/api/export/([^/]+)/(geojson|csv|json)", path)
                if m_exp:
                    area_id = urllib.parse.unquote(m_exp.group(1))
                    fmt = m_exp.group(2)
                    area = service.db.get_study_area(area_id)
                    if not area:
                        self._send_json(404, {"error": "Study area not found"})
                        return
                    cfg = service.db.get_config()
                    area, inventory, computed = service._compute_for_area(area, cfg)
                    slug = slugify(area["name"])
                    if fmt == "geojson":
                        self._send_download(200, build_geojson_export(area, computed), "application/geo+json; charset=utf-8", f"georisk_{slug}.geojson")
                    elif fmt == "csv":
                        self._send_download(200, build_inventory_csv(inventory), "text/csv; charset=utf-8", f"georisk_inventory_{slug}.csv")
                    else:
                        self._send_download(200, build_json_report(area, cfg, computed, inventory), "application/json; charset=utf-8", f"georisk_report_{slug}.json")
                    return

                if path.startswith("/api/"):
                    self._send_json(404, {"error": "API endpoint not found"})
                    return

                self._serve_static(path)
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            except Exception as exc:
                self._send_json(500, {"error": f"Server error: {exc}"})

        def do_POST(self):
            path = urllib.parse.urlparse(self.path).path
            try:
                body = self._read_json_body()

                if path == "/api/study-areas/analyze":
                    res = service.analyze_study_area(body)
                    self._send_json(200, res)
                    return

                m_act = re.fullmatch(r"/api/study-areas/([^/]+)/activate", path)
                if m_act:
                    res = service.activate_study_area(urllib.parse.unquote(m_act.group(1)))
                    if not res:
                        self._send_json(404, {"error": "Study area not found"})
                        return
                    self._send_json(200, res)
                    return

                if path == "/api/inventory":
                    cfg = service.db.get_config()
                    area_id = body.get("studyAreaId") or cfg["activeStudyAreaId"]
                    area = service.db.get_study_area(area_id)
                    if not area:
                        self._send_json(404, {"error": "Study area not found"})
                        return
                    for req_field in ("name", "lat", "lng", "slope", "rain"):
                        if body.get(req_field) in (None, ""):
                            raise ValueError(f"Missing required field: {req_field}")
                    created = service.db.add_inventory_event(area_id, body)
                    area, inventory, computed = service._compute_for_area(area, cfg)
                    self._send_json(201, {"item": created, "inventory": inventory, "computed": computed})
                    return

                m_ack = re.fullmatch(r"/api/alerts/(\d+)/ack", path)
                if m_ack:
                    ok = service.db.acknowledge_alert(int(m_ack.group(1)))
                    if not ok:
                        self._send_json(404, {"error": "Alert not found"})
                        return
                    self._send_json(200, {"alerts": service.db.list_alerts(12)})
                    return

                self._send_json(404, {"error": "API endpoint not found"})
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            except Exception as exc:
                self._send_json(500, {"error": f"Server error: {exc}"})

        def do_PUT(self):
            path = urllib.parse.urlparse(self.path).path
            try:
                body = self._read_json_body()

                if path == "/api/config/ahp":
                    res = service.update_ahp_config(body)
                    self._send_json(200, res)
                    return

                if path == "/api/config/rainfall":
                    res = service.update_manual_rainfall(body)
                    self._send_json(200, res)
                    return

                if path == "/api/config/weather-mode":
                    res = service.set_weather_mode(body.get("weatherMode"))
                    self._send_json(200, res)
                    return

                m_inv = re.fullmatch(r"/api/inventory/(\d+)", path)
                if m_inv:
                    updated = service.db.update_inventory_event(int(m_inv.group(1)), body)
                    if not updated:
                        self._send_json(404, {"error": "Inventory record not found"})
                        return
                    cfg = service.db.get_config()
                    area = service.db.get_study_area(updated["studyAreaId"])
                    area, inventory, computed = service._compute_for_area(area, cfg)
                    self._send_json(200, {"item": updated, "inventory": inventory, "computed": computed})
                    return

                self._send_json(404, {"error": "API endpoint not found"})
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            except Exception as exc:
                self._send_json(500, {"error": f"Server error: {exc}"})

        def do_DELETE(self):
            path = urllib.parse.urlparse(self.path).path
            try:
                m_inv = re.fullmatch(r"/api/inventory/(\d+)", path)
                if m_inv:
                    ok = service.db.delete_inventory_event(int(m_inv.group(1)))
                    if not ok:
                        self._send_json(404, {"error": "Inventory record not found"})
                        return
                    cfg = service.db.get_config()
                    area = service.db.get_study_area(cfg["activeStudyAreaId"])
                    area, inventory, computed = service._compute_for_area(area, cfg)
                    self._send_json(200, {"deleted": True, "inventory": inventory, "computed": computed})
                    return

                m_sa = re.fullmatch(r"/api/study-areas/([^/]+)", path)
                if m_sa:
                    ok, msg = service.db.delete_study_area(urllib.parse.unquote(m_sa.group(1)))
                    if not ok:
                        self._send_json(400, {"error": msg})
                        return
                    self._send_json(200, {"deleted": True, "savedStudyAreas": service.db.list_study_areas()})
                    return

                self._send_json(404, {"error": "API endpoint not found"})
            except Exception as exc:
                self._send_json(500, {"error": f"Server error: {exc}"})

    return GeoRiskHandler


def run_server(host=DEFAULT_HOST, port=DEFAULT_PORT, allow_external_network=True):
    db = GeoRiskDatabase()
    service = GeoRiskService(db=db, allow_external_network=allow_external_network)
    server = ThreadingHTTPServer((host, port), make_handler(service))
    mode_tag = "Global Search + Manual/Auto Rainfall" if allow_external_network else "Offline Only"
    print(f"GeoRisk Full-Stack Server ({mode_tag}) listening at http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down GeoRisk server...")
    finally:
        server.server_close()
