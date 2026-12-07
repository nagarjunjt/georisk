"""Application configuration and constants for GeoRisk."""

from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "georisk.db"

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8000

RISK_COLORS = {
    "Very Low": "#15803d",
    "Low": "#84cc16",
    "Moderate": "#eab308",
    "High": "#f97316",
    "Very High": "#dc2626",
}

DEFAULT_WEIGHTS = {
    "slope": 0.30,
    "rainfall": 0.20,
    "lulc": 0.15,
    "geology": 0.15,
    "soil": 0.10,
    "drainage": 0.10,
}

DEFAULT_THRESHOLDS = {
    "rainMm": 65.0,
    "riskScore": 0.70,
}

FACTOR_KEYS = ["slope", "rainfall", "lulc", "geology", "soil", "drainage"]

MONSOON_DEMO_RAIN = {
    "current24h": 86.0,
    "soilMoisturePct": 44.5,
    "tempC": 20.4,
    "dailyLabels": ["D-3", "D-2", "D-1", "Today", "D+1", "D+2", "D+3"],
    "dailyValues": [42.5, 64.2, 78.4, 86.0, 94.0, 71.5, 53.0],
}

SOIL_PRESETS = {
    "laterite": {"label": "Laterite (φ=31°, c=14 kPa)", "phi": 31.0, "cohesionKpa": 14.0, "gamma": 18.5},
    "clay": {"label": "Clayey (φ=24°, c=18 kPa)", "phi": 24.0, "cohesionKpa": 18.0, "gamma": 19.0},
    "sandy": {"label": "Sandy Loam (φ=34°, c=8 kPa)", "phi": 34.0, "cohesionKpa": 8.0, "gamma": 17.8},
}

DEFAULT_MANUAL_RAIN = {
    "current24h": 86.0,
    "soilMoisturePct": 44.5,
    "soilType": "auto",
    "tempC": 22.0,
    "dailyLabels": ["D-3", "D-2", "D-1", "Today", "D+1", "D+2", "D+3"],
    "dailyValues": [43.0, 61.9, 77.4, 86.0, 92.9, 70.5, 51.6],
    "source": "User Input",
}
