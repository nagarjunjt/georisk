# GeoRisk — Landslide Intelligence: Project Handover

**Repository:** `https://github.com/nagarjunjt/landslide.git`  
**Stack:** Python 3 Standard Library (`http.server`, `sqlite3`, `urllib.request`) + Vanilla ES Modules (Tailwind CSS CDN, Leaflet 1.9.4, Chart.js 4.4.1)  
**Entrypoint:** `python run.py` (or `start.bat` on Windows) → `http://127.0.0.1:8000`

---

## 1. Architecture & File Map

```text
georisk-fullstack/
├── backend/
│   ├── __init__.py          # Backend package marker
│   ├── config.py            # Paths, default AHP weights, thresholds, RISK_COLORS, MONSOON_DEMO_RAIN
│   ├── presets.py           # 8 Indian landslide-prone study area presets & geometry helpers
│   ├── gis_engine.py        # GeoJSON normalization, 5x5 grid, DEM slope/convergence, AHP CR, LSI & validation
│   ├── external_apis.py     # Open-Meteo Copernicus 90m DEM, Open-Meteo Forecast/Soil Moisture, OSM Nominatim
│   ├── db.py                # Thread-safe SQLite repository (5 tables)
│   ├── exporters.py         # QGIS-ready GeoJSON, CSV inventory, and JSON report builders
│   └── server.py            # GeoRiskService + ThreadingHTTPServer REST API & static file server
├── frontend/
│   ├── index.html           # 7-view SPA dashboard, modals, Tailwind/Leaflet/Chart.js CDN links
│   ├── css/styles.css       # Custom scrollbars, Leaflet popups, gauge transition, print styles
│   └── js/
│       ├── api.js           # REST API fetch wrapper
│       ├── state.js         # Client state store, escapeHtml(), client-side Saaty CR helper
│       ├── map.js           # Dual Leaflet maps (dashboardMap & explorerMap), basemaps, polygon draw, point inspect
│       ├── charts.js        # 4 Chart.js visualizations (area distribution, 7-day rain, elev/slope, dynamic ROC)
│       ├── ui.js            # View switching, KPI cards, AHP sliders, inventory CRUD table, reports, toasts
│       └── app.js           # Bootstrap, Nominatim search, file upload, event handlers
├── data/
│   └── georisk.db           # SQLite database (auto-seeded offline with Kodagu preset)
├── tests/
│   └── test_backend.py      # 7 unit & HTTP API integration tests
├── .gitignore               # Ignores __pycache__/, *.pyc, venvs, IDE/OS files
├── handover.md              # This handover document
├── README.md                # Quick-start and API reference
├── run.py                   # CLI server launcher (--host, --port)
└── start.bat                # Windows launcher (uses python on PATH with fallback)
```

---

## 2. Database Schema (`data/georisk.db`)

Managed by `GeoRiskDatabase` (`backend/db.py`) with `threading.RLock()` and `PRAGMA foreign_keys = ON`:

1. **`app_config`** (singleton `id = 1`): `active_study_area_id`, `weather_mode` (`'demo'` | `'live'`), `weights_json`, `thresholds_json`, `updated_at`.
2. **`study_areas`**: `id`, `name`, `source`, `preset_id`, `geojson_json`, `bbox_json`, `centroid_json`, `area_km2`, `dem_live`, `weather_live`, `dem_grid_json`, `dem_stats_json`, `live_weather_json`, timestamps.
3. **`inventory_events`** (FK `study_area_id` `ON DELETE CASCADE`): `name`, `region`, `date`, `lat`, `lng`, `slope`, `rain`, `severity`, `notes`, `created_at`.
4. **`analysis_snapshots`** (capped at latest 50 rows): audit trail of analysis runs (`weather_mode`, `rain_24h`, `composite_score`, `overall_risk`, `high_risk_pct`, `cr`, `weights_json`).
5. **`alert_logs`** (capped at latest 50 rows): recorded whenever `overallRisk` is `'HIGH'` or `'CRITICAL'`, with `acknowledged` flag.

---

## 3. Conditioning Criteria Sources & Mathematical Models

### Criteria Data Sources

| Criterion (Default Weight) | Live Source | Fallback / Demo / Proxy | Code Location |
| --- | --- | --- | --- |
| **Slope** (`0.30`) | Open-Meteo Elevation API (`Copernicus 90m DEM`, 25-point 5×5 grid) | `synthetic_elevations()` sinusoidal terrain fallback | `backend/external_apis.py`, `backend/gis_engine.py` |
| **Rainfall** (`0.20`) | Open-Meteo Forecast API (`precipitation`, `rain`, 7-day `precipitation_sum`) in `live` mode | `MONSOON_DEMO_RAIN` (`86.0 mm` / 24h) in `demo` mode; `16.4 mm` offline fallback | `backend/config.py`, `backend/external_apis.py` |
| **Soil Stability & Moisture** (`0.10`) | Open-Meteo Forecast API (`soil_moisture_0_to_7cm`) in `live` mode | `44.5%` in `demo` mode; `33.5%` offline fallback; blended with `slope` | `backend/external_apis.py`, `backend/gis_engine.py` |
| **Drainage Convergence** (`0.10`) | Derived from Copernicus 90m DEM grid elevations | 4-neighbor convergence (`neighbor_mean - z`) + `slope` | `backend/gis_engine.py` |
| **Land Use / LULC** (`0.15`) | *No external raster/API* | Deterministic proxy from `slope` + `sin(lat * 55 + lng * 40)` | `backend/gis_engine.py` |
| **Geology / Lithology** (`0.15`) | *No external raster/API* | Deterministic proxy from normalized elevation + `cos(lat * 42 - lng * 38)` | `backend/gis_engine.py` |

### Core Calculations

1. **AHP Weight Normalization & Saaty Consistency Ratio (`CR`)**:
   - **Where calculated:**
     - Authoritative backend: `GeoRiskService.update_ahp_config()` (`backend/server.py`, `PUT /api/config/ahp`) and `compute_ahp_consistency_ratio()` (`backend/gis_engine.py`).
     - Live UI preview while adjusting sliders: `computeAhpConsistencyRatio()` (`frontend/js/state.js`), `updateAhpIndicators()` (`frontend/js/ui.js`), and `autoNormalizeWeights()` (`frontend/js/app.js`).
   - **How:** Weights are clamped ($\ge 0.01$) and normalized to sum to `1.00`. A $6 \times 6$ reciprocal Saaty matrix $A$ is reconstructed from quantized weight ratios ($q \in [1, 9]$), priority vector $p_i$ and $\lambda_{\max}$ are computed, and $\text{CR} = \max(0.012, \text{CI} / 1.24)$ is checked against `< 0.10`.
2. **Terrain Slope & Convergence (`populate_dem_slopes` in `backend/gis_engine.py`)**:
   - Finite-difference `dz/dx` and `dz/dy` scaled by `micro_slope_gain = clamp(sqrt(spacing_km) * 2.65, 1.2, 11.0)` and clamped to `[1.5°, 48.5°]`.
3. **Weighted Linear Combination (`compute_susceptibility` in `backend/gis_engine.py`)**:
   - Per-cell factor ratings $R_k \in [1.0, 5.0]$ are combined as $\text{LSI} = \text{clamp}(\sum W_k R_k, 1.0, 5.0)$.
   - Risk classes (`classify_lsi`): `Very High` ($\ge 4.05$), `High` ($\ge 3.35$), `Moderate` ($\ge 2.65$), `Low` ($\ge 1.95$), `Very Low` ($< 1.95$).
   - Composite risk score: $\text{clamp}(((0.52 \cdot \overline{\text{LSI}} + 0.48 \cdot \max \text{LSI}) - 1.0) / 4.0, 0.10, 0.98)$.
   - Overall risk tiers: `CRITICAL` (`score >= 0.80` or `rain >= 115`), `HIGH` (`score >= thresholds.riskScore` or `rain >= thresholds.rainMm`), `MODERATE` (`score >= 0.45`), else `LOW`.
4. **Validation (`compute_susceptibility` & `frontend/js/charts.js`)**:
   - `hitRatePct` checks whether each inventory point's nearest cell is `High`/`Very High` or `slope >= 34°`.
   - `rocAuc` maps `0.70 + (hitRatePct / 100) * 0.18` (clamped `[0.72, 0.95]`); the frontend ROC chart plots $TPR = FPR^{(1/\text{AUC} - 1)}$.

---

## 4. Fixes Applied During Handover Session

- **Snapshot/alert sync (`backend/server.py`)**: `analyze_study_area()` now saves the study area first, computes susceptibility against the persisted SQLite inventory, and then logs the snapshot/alert so audit records match the returned `computed` payload.
- **AHP normalization & API guards (`backend/server.py`)**: Fixed rounding overshoot when normalizing weights to `1.00`, replaced `str.startswith` with `Path.is_relative_to` in static file serving, and added explicit `404`/`400` guards for missing study areas.
- **Inventory decimal handling (`backend/db.py`)**: Changed `int(...)` to `round(float(...))` for `slope` and `rain` on create/update.
- **Dynamic ROC chart (`frontend/js/charts.js`)**: Replaced the hardcoded static curve with an AUC-calibrated curve.
- **HTML/XSS escaping & null-guards (`frontend/js/state.js`, `ui.js`, `map.js`, `app.js`)**: Added shared `escapeHtml()` across rendered dropdowns, tables, popups, and toasts, and guarded optional DOM refs.
- **Portable launcher (`start.bat`)**: Uses `python run.py` on `PATH` with fallback to the local Python 3.15 path.
- **Regression test (`tests/test_backend.py`)**: Added `test_ahp_normalization_and_decimal_inventory`.

---

## 5. Verification & Running Locally

- **Run server:**
  ```bash
  python run.py
  ```
  Default address: `http://127.0.0.1:8000`
- **Run unit & HTTP integration tests:**
  ```bash
  python -m unittest discover -s tests -v
  ```
  Verified status: **7/7 tests passing** (`Ran 7 tests in 4.651s`).

---

## 6. Known Limitations / Recommended Next Steps

1. **Real LULC & Lithology layers**: Replace the deterministic trig proxies for `lulc` and `geology` in `backend/gis_engine.py` with real thematic rasters/GeoJSON or API lookups.
2. **Higher-resolution DEM grid & interpolation**: Increase beyond the 5×5 (25-point) sampling grid and replace `inspect_point`'s trig jitter with bilinear interpolation or a live point elevation query.
3. **Empirical ROC curve**: Replace the heuristic `rocAuc` mapping with an empirical threshold-swept ROC calculation over positive/negative grid cells.
4. **Tailwind v3 utility cleanup**: `frontend/index.html` and `frontend/js/ui.js` use a few v4-style classes (`shadow-xs`, `rounded-xs`, `backdrop-blur-xs`) while loading Tailwind v3 CDN (`sm` is the smallest v3 size).
