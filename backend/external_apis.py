"""External geospatial and telemetry API clients (Open-Meteo & OSM Nominatim)."""

import json
import math
import urllib.parse
import urllib.request

from .presets import STUDY_AREA_PRESETS


def _fetch_json(url, timeout=8.0, headers=None):
    req_headers = {
        "Accept": "application/json",
        "User-Agent": "GeoRisk-Landslide-Intelligence/1.0 (Civil Engineering Web GIS)",
    }
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, headers=req_headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw)


def fetch_copernicus_dem(sample_lats, sample_lngs):
    """Fetch 25-point Copernicus 90m DEM elevation from Open-Meteo Elevation API."""
    lats_str = ",".join(str(x) for x in sample_lats)
    lngs_str = ",".join(str(x) for x in sample_lngs)
    url = f"https://api.open-meteo.com/v1/elevation?latitude={lats_str}&longitude={lngs_str}"
    try:
        data = _fetch_json(url, timeout=8.0)
        elevs = data.get("elevation")
        if isinstance(elevs, list) and len(elevs) == len(sample_lats):
            cleaned = [
                round(v) if isinstance(v, (int, float)) and math.isfinite(v) else 0
                for v in elevs
            ]
            return cleaned, True
    except Exception:
        pass
    return None, False


def fetch_live_weather(lat, lng):
    """Fetch real-time rainfall, temperature, and 0-7cm soil moisture from Open-Meteo."""
    url = (
        f"https://api.open-meteo.com/v1/forecast"
        f"?latitude={lat:.4f}&longitude={lng:.4f}"
        f"&current=precipitation,rain,temperature_2m"
        f"&hourly=precipitation,soil_moisture_0_to_7cm"
        f"&daily=precipitation_sum&past_days=3&forecast_days=4&timezone=auto"
    )
    try:
        d = _fetch_json(url, timeout=8.0)
        daily = d.get("daily") or {}
        daily_times = daily.get("time") or []
        daily_sums = [round(float(v or 0.0), 1) for v in (daily.get("precipitation_sum") or [])]

        hourly = d.get("hourly") or {}
        hourly_rain = hourly.get("precipitation") or []
        hourly_soil = hourly.get("soil_moisture_0_to_7cm") or []

        today_idx = min(3, max(0, len(daily_sums) - 1))
        today_rain = daily_sums[today_idx] if daily_sums else 0.0
        hr_end = min(len(hourly_rain), (today_idx + 1) * 24)
        hr_start = max(0, hr_end - 24)
        sum_24h = round(sum(float(v or 0.0) for v in hourly_rain[hr_start:hr_end]), 1)

        valid_soils = [
            float(v) for v in hourly_soil[hr_start:hr_end]
            if isinstance(v, (int, float)) and math.isfinite(v)
        ]
        latest_soil = valid_soils[-1] if valid_soils else 0.32
        temp_c = float((d.get("current") or {}).get("temperature_2m") or 22.0)

        return {
            "current24h": round(max(today_rain, sum_24h), 1),
            "soilMoisturePct": round(latest_soil * 100.0, 1),
            "tempC": round(temp_c, 1),
            "dailyLabels": [t[5:] for t in daily_times],
            "dailyValues": daily_sums,
        }, True
    except Exception:
        return {
            "current24h": 16.4,
            "soilMoisturePct": 33.5,
            "tempC": 22.8,
            "dailyLabels": ["D-3", "D-2", "D-1", "Today", "D+1", "D+2", "D+3"],
            "dailyValues": [6.2, 11.4, 14.8, 16.4, 19.0, 12.5, 8.0],
        }, False


def geocode_nominatim(query):
    """Search OpenStreetMap Nominatim for a study area, with preset fallback if offline."""
    q = (query or "").strip()
    if not q:
        return {"results": [], "live": True, "fallbackPresets": []}

    encoded = urllib.parse.quote(q)
    url = (
        f"https://nominatim.openstreetmap.org/search"
        f"?q={encoded}&format=jsonv2&polygon_geojson=1&polygon_threshold=0.005&limit=5"
    )
    try:
        results = _fetch_json(url, timeout=8.0)
        return {"results": results if isinstance(results, list) else [], "live": True, "fallbackPresets": []}
    except Exception:
        q_low = q.lower()
        matches = [
            {
                "id": p["id"],
                "name": p["name"],
                "region": p["region"],
            }
            for p in STUDY_AREA_PRESETS
            if q_low in p["name"].lower() or q_low in p["region"].lower()
        ]
        return {"results": [], "live": False, "fallbackPresets": matches}
