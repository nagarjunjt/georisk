"""SQLite persistence layer for GeoRisk — Landslide Intelligence."""

import contextlib
import json
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from .config import DB_PATH, DEFAULT_MANUAL_RAIN, DEFAULT_THRESHOLDS, DEFAULT_WEIGHTS
from .gis_engine import (
    build_grid_cells,
    compute_ahp_consistency_ratio,
    compute_bbox_and_centroid,
    compute_polygon_area_km2,
    compute_susceptibility,
    populate_dem_slopes,
    resolve_rainfall,
    synthetic_elevations,
)
from .presets import PRESET_BY_ID


def _utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class GeoRiskDatabase:
    """Thread-safe SQLite repository managing study areas, inventory, AHP config, snapshots, and alerts."""

    def __init__(self, db_path=None):
        self.db_path = Path(db_path) if db_path else DB_PATH
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._init_schema()

    @contextlib.contextmanager
    def _connect(self):
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA foreign_keys = ON;")
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _init_schema(self):
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS app_config (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    active_study_area_id TEXT,
                    weather_mode TEXT NOT NULL DEFAULT 'manual',
                    weights_json TEXT NOT NULL,
                    thresholds_json TEXT NOT NULL,
                    manual_rain_json TEXT,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS study_areas (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    source TEXT NOT NULL,
                    preset_id TEXT,
                    geojson_json TEXT NOT NULL,
                    bbox_json TEXT NOT NULL,
                    centroid_json TEXT NOT NULL,
                    area_km2 INTEGER NOT NULL,
                    dem_live INTEGER NOT NULL DEFAULT 0,
                    weather_live INTEGER NOT NULL DEFAULT 0,
                    dem_grid_json TEXT NOT NULL,
                    dem_stats_json TEXT NOT NULL,
                    live_weather_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS inventory_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    study_area_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    region TEXT NOT NULL,
                    date TEXT NOT NULL,
                    lat REAL NOT NULL,
                    lng REAL NOT NULL,
                    slope INTEGER NOT NULL,
                    rain INTEGER NOT NULL,
                    severity TEXT NOT NULL,
                    notes TEXT DEFAULT '',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (study_area_id) REFERENCES study_areas(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS analysis_snapshots (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    study_area_id TEXT NOT NULL,
                    study_area_name TEXT NOT NULL,
                    weather_mode TEXT NOT NULL,
                    rain_24h REAL NOT NULL,
                    composite_score REAL NOT NULL,
                    overall_risk TEXT NOT NULL,
                    high_risk_pct REAL NOT NULL,
                    cr REAL NOT NULL,
                    weights_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS alert_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    study_area_id TEXT NOT NULL,
                    study_area_name TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    rain_24h REAL NOT NULL,
                    composite_score REAL NOT NULL,
                    message TEXT NOT NULL,
                    acknowledged INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                """
            )

            cols = [r["name"] for r in conn.execute("PRAGMA table_info(app_config)").fetchall()]
            if "manual_rain_json" not in cols:
                conn.execute("ALTER TABLE app_config ADD COLUMN manual_rain_json TEXT")
                conn.execute(
                    "UPDATE app_config SET manual_rain_json = ?, weather_mode = 'manual' WHERE id = 1",
                    (json.dumps(DEFAULT_MANUAL_RAIN),),
                )

            cfg = conn.execute("SELECT id, manual_rain_json FROM app_config WHERE id = 1").fetchone()
            if not cfg:
                conn.execute(
                    """
                    INSERT INTO app_config (id, active_study_area_id, weather_mode, weights_json, thresholds_json, manual_rain_json, updated_at)
                    VALUES (1, NULL, 'manual', ?, ?, ?, ?)
                    """,
                    (json.dumps(DEFAULT_WEIGHTS), json.dumps(DEFAULT_THRESHOLDS), json.dumps(DEFAULT_MANUAL_RAIN), _utc_now()),
                )
            elif not cfg["manual_rain_json"]:
                conn.execute(
                    "UPDATE app_config SET manual_rain_json = ? WHERE id = 1",
                    (json.dumps(DEFAULT_MANUAL_RAIN),),
                )

    def ensure_seeded(self):
        """Seed default Kodagu study area offline if DB has no study areas yet."""
        with self._lock:
            areas = self.list_study_areas()
            if areas:
                return
            kodagu = PRESET_BY_ID["kodagu"]
            geom = kodagu["geojson"]
            spatial = compute_bbox_and_centroid(geom)
            bbox = spatial["bbox"]
            centroid = spatial["centroid"]
            area_km2 = compute_polygon_area_km2(geom)
            cells, _, _, d_lat, d_lng = build_grid_cells(geom, bbox)
            elevs = synthetic_elevations(cells, kodagu["baseElev"], kodagu["reliefScale"])
            cells, dem_stats = populate_dem_slopes(cells, elevs, centroid, d_lat, d_lng)
            live_weather = {
                "current24h": 14.2,
                "soilMoisturePct": 32.8,
                "tempC": 22.4,
                "dailyLabels": ["D-3", "D-2", "D-1", "Today", "D+1", "D+2", "D+3"],
                "dailyValues": [5.4, 9.8, 12.6, 14.2, 17.5, 11.2, 7.8],
            }
            cfg = self.get_config()
            cells, computed = compute_susceptibility(
                cells,
                dem_stats,
                area_km2,
                live_weather,
                cfg["weatherMode"],
                cfg["weights"],
                cfg["thresholds"],
                kodagu["hotspots"],
                cfg.get("manualRain"),
                preset_id="kodagu",
                centroid=centroid,
                study_area_name=kodagu["name"],
            )
            self.save_study_area(
                area_id="kodagu",
                name=kodagu["name"],
                source="Preset",
                preset_id="kodagu",
                geojson=geom,
                bbox=bbox,
                centroid=centroid,
                area_km2=area_km2,
                dem_live=False,
                weather_live=False,
                dem_grid=cells,
                dem_stats=dem_stats,
                live_weather=live_weather,
                hotspots=kodagu["hotspots"],
                set_active=True,
                computed=computed,
                weights=cfg["weights"],
                weather_mode=cfg["weatherMode"],
            )

    def get_config(self):
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM app_config WHERE id = 1").fetchone()
            manual_raw = row["manual_rain_json"] if "manual_rain_json" in row.keys() else None
            return {
                "activeStudyAreaId": row["active_study_area_id"],
                "weatherMode": row["weather_mode"],
                "weights": json.loads(row["weights_json"]),
                "thresholds": json.loads(row["thresholds_json"]),
                "manualRain": json.loads(manual_raw) if manual_raw else dict(DEFAULT_MANUAL_RAIN),
                "updatedAt": row["updated_at"],
            }

    def update_config(self, weather_mode=None, weights=None, thresholds=None, active_study_area_id=None, manual_rain=None):
        with self._lock, self._connect() as conn:
            curr = self.get_config()
            new_mode = weather_mode if weather_mode in ("manual", "demo", "live") else curr["weatherMode"]
            new_weights = weights if weights is not None else curr["weights"]
            new_thresh = thresholds if thresholds is not None else curr["thresholds"]
            new_active = active_study_area_id if active_study_area_id is not None else curr["activeStudyAreaId"]
            new_manual = manual_rain if manual_rain is not None else curr["manualRain"]

            conn.execute(
                """
                UPDATE app_config
                SET active_study_area_id = ?, weather_mode = ?, weights_json = ?, thresholds_json = ?, manual_rain_json = ?, updated_at = ?
                WHERE id = 1
                """,
                (new_active, new_mode, json.dumps(new_weights), json.dumps(new_thresh), json.dumps(new_manual), _utc_now()),
            )
        return self.get_config()

    def _row_to_study_area(self, row):
        if not row:
            return None
        return {
            "id": row["id"],
            "name": row["name"],
            "source": row["source"],
            "presetId": row["preset_id"],
            "geojson": json.loads(row["geojson_json"]),
            "bbox": json.loads(row["bbox_json"]),
            "centroid": json.loads(row["centroid_json"]),
            "areaKm2": row["area_km2"],
            "demLive": bool(row["dem_live"]),
            "weatherLive": bool(row["weather_live"]),
            "demGrid": json.loads(row["dem_grid_json"]),
            "demStats": json.loads(row["dem_stats_json"]),
            "liveWeather": json.loads(row["live_weather_json"]),
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
        }

    def list_study_areas(self):
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, name, source, preset_id, area_km2, dem_live, weather_live, dem_stats_json, updated_at
                FROM study_areas
                ORDER BY updated_at DESC
                """
            ).fetchall()
            out = []
            for r in rows:
                stats = json.loads(r["dem_stats_json"])
                out.append({
                    "id": r["id"],
                    "name": r["name"],
                    "source": r["source"],
                    "presetId": r["preset_id"],
                    "areaKm2": r["area_km2"],
                    "demLive": bool(r["dem_live"]),
                    "weatherLive": bool(r["weather_live"]),
                    "maxSlope": stats.get("maxSlope", 0),
                    "updatedAt": r["updated_at"],
                })
            return out

    def get_study_area(self, area_id):
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM study_areas WHERE id = ?", (area_id,)).fetchone()
            return self._row_to_study_area(row)

    def save_study_area(
        self,
        *,
        area_id=None,
        name,
        source,
        preset_id=None,
        geojson,
        bbox,
        centroid,
        area_km2,
        dem_live,
        weather_live,
        dem_grid,
        dem_stats,
        live_weather,
        hotspots=None,
        set_active=True,
        computed=None,
        weights=None,
        weather_mode="demo",
    ):
        now = _utc_now()
        if not area_id:
            if preset_id:
                area_id = preset_id
            else:
                area_id = f"area-{int(time.time() * 1000)}"

        with self._lock, self._connect() as conn:
            existing = conn.execute("SELECT id FROM study_areas WHERE id = ?", (area_id,)).fetchone()
            if existing:
                conn.execute(
                    """
                    UPDATE study_areas
                    SET name = ?, source = ?, preset_id = ?, geojson_json = ?, bbox_json = ?, centroid_json = ?,
                        area_km2 = ?, dem_live = ?, weather_live = ?, dem_grid_json = ?, dem_stats_json = ?,
                        live_weather_json = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        name, source, preset_id, json.dumps(geojson), json.dumps(bbox), json.dumps(centroid),
                        int(area_km2), int(bool(dem_live)), int(bool(weather_live)),
                        json.dumps(dem_grid), json.dumps(dem_stats), json.dumps(live_weather), now, area_id,
                    ),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO study_areas (
                        id, name, source, preset_id, geojson_json, bbox_json, centroid_json, area_km2,
                        dem_live, weather_live, dem_grid_json, dem_stats_json, live_weather_json,
                        created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        area_id, name, source, preset_id, json.dumps(geojson), json.dumps(bbox), json.dumps(centroid),
                        int(area_km2), int(bool(dem_live)), int(bool(weather_live)),
                        json.dumps(dem_grid), json.dumps(dem_stats), json.dumps(live_weather), now, now,
                    ),
                )

            # Seed/replace inventory only if hotspots explicitly provided & area has no existing inventory (or preset refresh)
            existing_inv_count = conn.execute(
                "SELECT COUNT(*) AS cnt FROM inventory_events WHERE study_area_id = ?", (area_id,)
            ).fetchone()["cnt"]
            if hotspots is not None and existing_inv_count == 0:
                for pt in hotspots:
                    conn.execute(
                        """
                        INSERT INTO inventory_events (study_area_id, name, region, date, lat, lng, slope, rain, severity, notes, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            area_id, pt["name"], pt["region"], pt["date"], float(pt["lat"]), float(pt["lng"]),
                            int(pt["slope"]), int(pt["rain"]), pt["severity"], pt.get("notes", ""), now,
                        ),
                    )

            if set_active:
                conn.execute(
                    "UPDATE app_config SET active_study_area_id = ?, updated_at = ? WHERE id = 1",
                    (area_id, now),
                )

            if computed and weights:
                self._record_snapshot_and_alert_conn(conn, area_id, name, weather_mode, live_weather, computed, weights)

        return self.get_study_area(area_id)

    def _record_snapshot_and_alert_conn(self, conn, area_id, area_name, weather_mode, live_weather, computed, weights, manual_rain=None):
        rain_24h = resolve_rainfall(weather_mode, manual_rain, live_weather)["current24h"]
        cr = compute_ahp_consistency_ratio(weights)
        now = _utc_now()
        conn.execute(
            """
            INSERT INTO analysis_snapshots (
                study_area_id, study_area_name, weather_mode, rain_24h, composite_score,
                overall_risk, high_risk_pct, cr, weights_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                area_id, area_name, weather_mode, float(rain_24h), float(computed["compositeScore"]),
                computed["overallRisk"], float(computed["highRiskPct"]), float(cr), json.dumps(weights), now,
            ),
        )
        # Keep snapshot table tidy (latest 50)
        conn.execute(
            "DELETE FROM analysis_snapshots WHERE id NOT IN (SELECT id FROM analysis_snapshots ORDER BY id DESC LIMIT 50)"
        )

        if computed["overallRisk"] in ("HIGH", "CRITICAL"):
            msg = (
                f"{computed['highRiskPct']}% of {area_name} is in High/Very High susceptibility "
                f"(24h Rain {rain_24h} mm, Risk Score {computed['compositeScore']:.2f})."
            )
            conn.execute(
                """
                INSERT INTO alert_logs (study_area_id, study_area_name, severity, rain_24h, composite_score, message, acknowledged, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 0, ?)
                """,
                (area_id, area_name, computed["overallRisk"], float(rain_24h), float(computed["compositeScore"]), msg, now),
            )
            conn.execute(
                "DELETE FROM alert_logs WHERE id NOT IN (SELECT id FROM alert_logs ORDER BY id DESC LIMIT 50)"
            )

    def record_snapshot_and_alert(self, area_id, area_name, weather_mode, live_weather, computed, weights, manual_rain=None):
        with self._lock, self._connect() as conn:
            self._record_snapshot_and_alert_conn(conn, area_id, area_name, weather_mode, live_weather, computed, weights, manual_rain)

    def delete_study_area(self, area_id):
        with self._lock, self._connect() as conn:
            cfg = self.get_config()
            if cfg["activeStudyAreaId"] == area_id:
                return False, "Cannot delete the currently active study area."
            cur = conn.execute("DELETE FROM study_areas WHERE id = ?", (area_id,))
            if cur.rowcount == 0:
                return False, "Study area not found."
            return True, "Deleted."

    def list_inventory(self, study_area_id):
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, study_area_id, name, region, date, lat, lng, slope, rain, severity, notes, created_at
                FROM inventory_events
                WHERE study_area_id = ?
                ORDER BY id DESC
                """,
                (study_area_id,),
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "studyAreaId": r["study_area_id"],
                    "name": r["name"],
                    "region": r["region"],
                    "date": r["date"],
                    "lat": r["lat"],
                    "lng": r["lng"],
                    "slope": r["slope"],
                    "rain": r["rain"],
                    "severity": r["severity"],
                    "notes": r["notes"] or "",
                    "createdAt": r["created_at"],
                }
                for r in rows
            ]

    def add_inventory_event(self, study_area_id, payload):
        now = _utc_now()
        today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        with self._lock, self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO inventory_events (study_area_id, name, region, date, lat, lng, slope, rain, severity, notes, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    study_area_id,
                    str(payload["name"]).strip(),
                    str(payload.get("region") or "Field Survey").strip(),
                    str(payload.get("date") or today_str),
                    float(payload["lat"]),
                    float(payload["lng"]),
                    round(float(payload["slope"])),
                    round(float(payload["rain"])),
                    str(payload.get("severity") or "High"),
                    str(payload.get("notes") or "").strip(),
                    now,
                ),
            )
            new_id = cur.lastrowid
            row = conn.execute("SELECT * FROM inventory_events WHERE id = ?", (new_id,)).fetchone()
            return {
                "id": row["id"],
                "studyAreaId": row["study_area_id"],
                "name": row["name"],
                "region": row["region"],
                "date": row["date"],
                "lat": row["lat"],
                "lng": row["lng"],
                "slope": row["slope"],
                "rain": row["rain"],
                "severity": row["severity"],
                "notes": row["notes"] or "",
                "createdAt": row["created_at"],
            }

    def update_inventory_event(self, event_id, payload):
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM inventory_events WHERE id = ?", (event_id,)).fetchone()
            if not row:
                return None
            conn.execute(
                """
                UPDATE inventory_events
                SET name = ?, region = ?, date = ?, lat = ?, lng = ?, slope = ?, rain = ?, severity = ?, notes = ?
                WHERE id = ?
                """,
                (
                    str(payload.get("name", row["name"])).strip(),
                    str(payload.get("region", row["region"])).strip(),
                    str(payload.get("date", row["date"])),
                    float(payload.get("lat", row["lat"])),
                    float(payload.get("lng", row["lng"])),
                    round(float(payload.get("slope", row["slope"]))),
                    round(float(payload.get("rain", row["rain"]))),
                    str(payload.get("severity", row["severity"])),
                    str(payload.get("notes", row["notes"] or "")).strip(),
                    event_id,
                ),
            )
            updated = conn.execute("SELECT * FROM inventory_events WHERE id = ?", (event_id,)).fetchone()
            return {
                "id": updated["id"],
                "studyAreaId": updated["study_area_id"],
                "name": updated["name"],
                "region": updated["region"],
                "date": updated["date"],
                "lat": updated["lat"],
                "lng": updated["lng"],
                "slope": updated["slope"],
                "rain": updated["rain"],
                "severity": updated["severity"],
                "notes": updated["notes"] or "",
                "createdAt": updated["created_at"],
            }

    def delete_inventory_event(self, event_id):
        with self._lock, self._connect() as conn:
            cur = conn.execute("DELETE FROM inventory_events WHERE id = ?", (event_id,))
            return cur.rowcount > 0

    def list_snapshots(self, limit=15):
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM analysis_snapshots ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "studyAreaId": r["study_area_id"],
                    "studyAreaName": r["study_area_name"],
                    "weatherMode": r["weather_mode"],
                    "rain24h": r["rain_24h"],
                    "compositeScore": r["composite_score"],
                    "overallRisk": r["overall_risk"],
                    "highRiskPct": r["high_risk_pct"],
                    "cr": r["cr"],
                    "weights": json.loads(r["weights_json"]),
                    "createdAt": r["created_at"],
                }
                for r in rows
            ]

    def list_alerts(self, limit=15):
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM alert_logs ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "studyAreaId": r["study_area_id"],
                    "studyAreaName": r["study_area_name"],
                    "severity": r["severity"],
                    "rain24h": r["rain_24h"],
                    "compositeScore": r["composite_score"],
                    "message": r["message"],
                    "acknowledged": bool(r["acknowledged"]),
                    "createdAt": r["created_at"],
                }
                for r in rows
            ]

    def acknowledge_alert(self, alert_id):
        with self._lock, self._connect() as conn:
            cur = conn.execute("UPDATE alert_logs SET acknowledged = 1 WHERE id = ?", (alert_id,))
            return cur.rowcount > 0
