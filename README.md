# GeoRisk — Landslide Intelligence (Full-Stack Web GIS)

A full-stack Dynamic Web GIS and Early Warning platform for landslide susceptibility modelling, transformed from a single-file prototype into a modular **Python + SQLite + ES Module Frontend** architecture.

## Architecture

```
georisk-fullstack/
├── backend/
│   ├── config.py          # App paths, default AHP weights, thresholds, demo telemetry
│   ├── presets.py         # 8 Indian landslide-prone study area presets & geometry builders
│   ├── gis_engine.py      # Polygon bbox/centroid/area, 5x5 grid, finite-difference slope, AHP LSI & Saaty CR
│   ├── external_apis.py   # Open-Meteo Copernicus 90m DEM, Weather/Soil Moisture & OSM Nominatim proxy
│   ├── db.py              # SQLite persistence (study_areas, inventory_events, app_config, snapshots, alerts)
│   ├── exporters.py       # QGIS-ready GeoJSON, CSV inventory, and JSON report builders
│   └── server.py          # ThreadingHTTPServer REST API + static file server
├── frontend/
│   ├── index.html         # Semantic dashboard layout (Tailwind CSS, Leaflet 1.9.4, Chart.js 4.4.1)
│   ├── css/styles.css     # Custom scrollbars, Leaflet styling, gauge transitions, print rules
│   └── js/
│       ├── api.js         # REST API client
│       ├── state.js       # Client state store & Saaty CR helpers
│       ├── map.js         # Dual Leaflet maps, basemaps, overlays, polygon drawing & point inspector
│       ├── charts.js      # Chart.js visualizations
│       ├── ui.js          # View renderers, modals, AHP sliders, inventory CRUD table, audit logs
│       └── app.js         # Application bootstrap & event controllers
├── tests/
│   └── test_backend.py    # Unit & HTTP API integration tests
├── data/
│   └── georisk.db         # Auto-created SQLite database
├── run.py                 # Server entry point
└── start.bat              # Windows one-click launcher
```

## Running the Application

No external `pip` packages are required — the backend runs purely on Python 3 standard library (`http.server`, `sqlite3`, `urllib.request`).

```bash
python run.py
```

Then open **http://127.0.0.1:8000** in your browser (or double-click `start.bat` on Windows).

## REST API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check and SQLite status |
| `GET` | `/api/bootstrap` | Initial workspace payload (active area, presets, config, inventory, snapshots, alerts) |
| `GET` | `/api/geocode?q=...` | Proxied OpenStreetMap Nominatim search with offline preset fallback |
| `GET` | `/api/study-areas` | List all saved study areas in SQLite |
| `POST` | `/api/study-areas/analyze` | Analyze preset, Nominatim polygon, uploaded GeoJSON, drawn polygon, or coords+radius buffer |
| `POST` | `/api/study-areas/<id>/activate` | Switch active study area from SQLite |
| `DELETE` | `/api/study-areas/<id>` | Delete a saved inactive study area |
| `PUT` | `/api/config/ahp` | Save AHP weights & alert thresholds and recompute susceptibility |
| `PUT` | `/api/config/weather-mode` | Switch between `demo` (86 mm Monsoon Peak) and `live` (Open-Meteo) |
| `GET/POST` | `/api/inventory` | List or create field landslide observations |
| `PUT/DELETE` | `/api/inventory/<id>` | Update or delete an inventory record |
| `GET` | `/api/point-inspect?lat=...&lng=...` | Sample nearest DEM node & local LSI score |
| `POST` | `/api/alerts/<id>/ack` | Acknowledge an early warning alert |
| `GET` | `/api/export/<id>/{geojson,csv,json}` | Download QGIS-ready GeoJSON, CSV inventory, or JSON report |

## Running Tests

```bash
python -m unittest discover -s tests -v
```
